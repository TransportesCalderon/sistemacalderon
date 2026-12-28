-- =====================================================================================
-- Migración 481 · Bomba de la base: el precio de lo que se carga sale solo (promedio ponderado) y es un activo
-- =====================================================================================
-- Pedido (17/12/2026): en Nueva carga › Al tractor con la «Bomba Transportes Calderon · surtidor propio», el precio
-- unitario tiene que ponerse solo: lo que costó por litro lo que hay en el tanque. Entra combustible de dos formas:
-- se le baja a un camión (vale lo que costó la última carga de ese camión) o se compra a granel (vale lo que costó esa
-- compra). El valor del tanque se lleva en pesos chilenos (decisión del usuario) y es un activo hasta que se usa.
--
-- Cómo estaba (consulta 480, base real 17/12):
--   · La bomba es el depósito 5 (tanque_base, estación 10). Los litros se llevan en fue.movimiento_combustible:
--     entradas por descarga de camión (fue.fn_descargar_combustible: «entrada_camion»), ajustes por medición y
--     salidas por carga («salida_carga_propia»). Saldo hoy: 1.542 L.
--   · Las cargas del surtidor ya se contabilizan contra «Combustible en tanques propios» (1.1.10, activo) al costo de
--     fin.fn_costo_medio_tanques, pero esa función solo miraba compras con importe y compras a granel. Las descargas
--     de camión no tenían valor: el costo daba vacío y las 10 cargas del surtidor quedaron «sin costo» (pendientes).
--   · La descarga no tenía asiento: los litros seguían en el gasto del camión aunque estuvieran en la bomba.
--   · El precio de la carga del surtidor se escribía a mano (1.401 en todas).
--
-- Qué hace:
--   · fue.fn_precio_carga_camion(camión, momento): CLP por litro de la última carga pagada del camión antes de ese
--     momento (si no hay, la primera después).
--   · fue.fn_costo_bomba(hasta): recorre en orden todo lo que entró y salió de los tanques de la base y lleva el
--     promedio ponderado: cada entrada con precio se mezcla con lo que había; las salidas, ajustes y entradas sin
--     precio van al promedio del momento (no lo cambian). Lo que entró sin precio cuando el tanque no tenía costo
--     toma el precio de la primera entrada con precio. Devuelve litros, valor en CLP y costo por litro.
--   · fin.fn_costo_medio_tanques(hasta) pasa a usar ese promedio (la contabilización de las cargas ya la usaba).
--   · Descarga de un camión a la bomba: asiento Debe 1.1.10 (combustible en tanques propios) / Haber 5.1.01
--     (combustible, con el camión) por litros × precio de la última carga del camión. Origen «descarga_combustible».
--     Al registrar o anular una descarga se recontabilizan las cargas del surtidor desde esa fecha.
--   · tg_29_precio_bomba (BEFORE INSERT en fue.carga_combustible): en una carga del surtidor propio el precio
--     unitario lo pone la base = costo promedio del momento, en la moneda de la carga (cotización del día).
--   · fue.fn_precio_bomba(fecha, moneda): lo que muestra la pantalla de Nueva carga.
--   · Al final: contabiliza las 3 descargas de camión que ya hay y vuelve a contabilizar las cargas del surtidor.
--     NO cambia el precio de las cargas viejas (siguen a 1.401 en la carga; el asiento va al costo promedio).
-- Va en dos partes con lock_timeout, como la 475 y la 478. Se puede correr más de una vez.
-- =====================================================================================

-- ===================================== PARTE 1 =====================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1) Precio por litro (CLP) de la carga pagada de un camión -------------------------------
CREATE OR REPLACE FUNCTION fue.fn_precio_carga_camion(p_camion bigint, p_momento timestamptz)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE c record; v numeric;
BEGIN
    FOR c IN
        (SELECT x.importe_original, x.moneda, x.litros, x.fecha_hora, 0 AS orden, -extract(epoch FROM x.fecha_hora) AS clave
           FROM fue.carga_combustible x
           JOIN mae.estacion_servicio e ON e.id = x.estacion_id
           LEFT JOIN fue.deposito_combustible d ON d.id = x.deposito_id
          WHERE x.camion_id = p_camion AND x.fecha_hora <= p_momento AND NOT e.es_tanque_propio
            AND coalesce(d.tipo, '') <> 'tanque_base' AND x.importe_original > 0 AND x.litros > 0
            AND x.estado_validacion <> 'anulada' AND x.eliminado_en IS NULL
          ORDER BY x.fecha_hora DESC, x.id DESC LIMIT 3)
        UNION ALL
        (SELECT x.importe_original, x.moneda, x.litros, x.fecha_hora, 1, extract(epoch FROM x.fecha_hora)
           FROM fue.carga_combustible x
           JOIN mae.estacion_servicio e ON e.id = x.estacion_id
           LEFT JOIN fue.deposito_combustible d ON d.id = x.deposito_id
          WHERE x.camion_id = p_camion AND x.fecha_hora > p_momento AND NOT e.es_tanque_propio
            AND coalesce(d.tipo, '') <> 'tanque_base' AND x.importe_original > 0 AND x.litros > 0
            AND x.estado_validacion <> 'anulada' AND x.eliminado_en IS NULL
          ORDER BY x.fecha_hora, x.id LIMIT 3)
        ORDER BY 5, 6
    LOOP
        BEGIN
            v := fin.fn_a_clp(c.importe_original, c.moneda, (c.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date) / c.litros;
            IF v > 0 THEN RETURN round(v, 4); END IF;
        EXCEPTION WHEN OTHERS THEN
            NULL;   -- sin cotización de ese día: se prueba la siguiente
        END;
    END LOOP;
    RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION fue.fn_precio_carga_camion(bigint, timestamptz) FROM PUBLIC;

-- 2) Promedio ponderado de los tanques de la base -----------------------------------------
CREATE OR REPLACE FUNCTION fue.fn_costo_bomba(p_hasta timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    e record; v_p numeric; v_q numeric;
    v_l numeric := 0;      -- litros con costo
    v_v numeric := 0;      -- su valor en CLP
    v_s numeric := 0;      -- litros sin costo todavía
    v_ult numeric;         -- último costo por litro conocido
    v_sale numeric;
BEGIN
    FOR e IN
        SELECT m.fecha_hora AS ts, m.id, m.tipo, m.litros, m.carga_id, m.camion_id, m.anula_id, NULL::numeric AS clp
          FROM fue.movimiento_combustible m JOIN fue.deposito_combustible d ON d.id = m.deposito_id
         WHERE d.tipo = 'tanque_base' AND m.eliminado_en IS NULL AND m.fecha_hora <= p_hasta
           AND (m.categoria IS NULL OR m.estado_aprobacion = 'aprobado')
        UNION ALL
        -- Compras a granel: la plata por los gastos a la cuenta de inventario (los litros, por su movimiento)
        SELECT (g.fecha::timestamp + time '12:00') AT TIME ZONE 'America/Argentina/Mendoza', -g.id, 'gasto_granel', 0, NULL, NULL, NULL,
               round(g.total * g.tc_clp) - round(g.iva * g.tc_clp)
               - coalesce((SELECT sum(fin.fn_por_facturar_de_carga(gc.carga_id)) FROM fin.gasto_carga gc WHERE gc.gasto_id = g.id), 0)
          FROM fin.gasto g
         WHERE g.cuenta_id = fin.fn_cuenta_uso('INVENTARIO_COMBUSTIBLE') AND g.estado = 'vigente' AND g.eliminado_en IS NULL
           AND g.fecha <= (p_hasta AT TIME ZONE 'America/Argentina/Mendoza')::date
        ORDER BY 1, 2
    LOOP
        v_q := coalesce(e.litros, 0);
        IF e.tipo = 'gasto_granel' THEN
            IF v_l <= 0 AND v_s > 0 THEN v_l := v_s; v_s := 0; END IF;
            v_v := v_v + coalesce(e.clp, 0);
            IF v_l > 0 THEN v_ult := v_v / v_l; END IF;
            CONTINUE;
        END IF;

        IF v_q > 0 AND e.anula_id IS NULL THEN
            -- Precio de la entrada
            v_p := NULL;
            IF e.tipo = 'entrada_carga' AND e.carga_id IS NOT NULL THEN
                BEGIN
                    SELECT fin.fn_a_clp(c.importe_original, c.moneda, (c.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date) / nullif(c.litros, 0)
                      INTO v_p FROM fue.carga_combustible c WHERE c.id = e.carga_id AND c.importe_original > 0;
                EXCEPTION WHEN OTHERS THEN v_p := NULL;
                END;
            ELSIF e.tipo = 'entrada_camion' AND e.camion_id IS NOT NULL THEN
                v_p := fue.fn_precio_carga_camion(e.camion_id, e.ts);
            END IF;

            IF v_p IS NOT NULL AND v_p > 0 THEN
                IF v_s > 0 THEN v_l := v_l + v_s; v_v := v_v + v_s * v_p; v_s := 0; END IF;
                v_l := v_l + v_q; v_v := v_v + v_q * v_p;
            ELSIF v_l > 0 THEN
                v_v := v_v + v_q * (v_v / v_l); v_l := v_l + v_q;          -- al promedio del momento
            ELSIF v_ult IS NOT NULL THEN
                v_l := v_l + v_q; v_v := v_v + v_q * v_ult;
            ELSE
                v_s := v_s + v_q;                                          -- sin costo todavía
            END IF;
        ELSIF v_q <> 0 THEN
            -- Salida (o reverso de una entrada): al promedio del momento, no lo cambia
            v_sale := -v_q;   -- positivo si sale
            IF v_sale > 0 THEN
                IF v_l > 0 THEN
                    IF v_sale <= v_l THEN
                        v_v := v_v - v_sale * (v_v / v_l); v_l := v_l - v_sale;
                    ELSE
                        v_sale := v_sale - v_l; v_l := 0; v_v := 0;
                        v_s := greatest(v_s - v_sale, 0);
                    END IF;
                ELSE
                    v_s := greatest(v_s - v_sale, 0);
                END IF;
            ELSE
                -- reverso de una salida (vuelve al tanque): al promedio del momento
                IF v_l > 0 THEN v_v := v_v + (-v_sale) * (v_v / v_l); v_l := v_l - v_sale;
                ELSIF v_ult IS NOT NULL THEN v_l := v_l - v_sale; v_v := v_v - v_sale * v_ult;
                ELSE v_s := v_s - v_sale; END IF;
            END IF;
        END IF;
        IF v_l > 0 THEN v_ult := v_v / v_l; END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'litros', round(v_l + v_s, 2),
        'litros_con_costo', round(v_l, 2),
        'litros_sin_costo', round(v_s, 2),
        'valor_clp', round(v_v),
        'costo_litro', CASE WHEN v_l > 0 THEN round(v_v / v_l, 4) ELSE round(v_ult, 4) END);
END $function$;
REVOKE ALL ON FUNCTION fue.fn_costo_bomba(timestamptz) FROM PUBLIC;

-- 3) La contabilidad usa el promedio ponderado ---------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_costo_medio_tanques(p_hasta timestamp with time zone)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    -- Migración 481: promedio ponderado de lo que hay en los tanques de la base (compras, compras a granel y
    -- combustible bajado de los camiones al precio de su última carga)
    SELECT (fue.fn_costo_bomba(p_hasta) ->> 'costo_litro')::numeric;
$function$;

-- 4) Asiento de la descarga de un camión a la bomba ----------------------------------------
ALTER TABLE fin.asiento DROP CONSTRAINT IF EXISTS ck_as_origen;
ALTER TABLE fin.asiento ADD CONSTRAINT ck_as_origen CHECK (origen = ANY ('{factura,factura_cobro,gasto,movimiento,cargo_chofer,orden_pago,apertura,carga,fondo,liquidacion,liquidacion_pago,servicio,insumo,rodado,depreciacion,devengo_gasto,devengo_movimiento,descarga_combustible}'::text[])) NOT VALID;

CREATE OR REPLACE FUNCTION fin.fn_contabilizar_descarga(p_mov bigint)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE m fue.movimiento_combustible%ROWTYPE; v_fecha date; v_p numeric; v_clp numeric; v_pat text;
BEGIN
    SELECT * INTO m FROM fue.movimiento_combustible WHERE id = p_mov;
    IF m.id IS NULL OR m.tipo <> 'entrada_camion' OR m.anula_id IS NOT NULL OR m.eliminado_en IS NOT NULL
       OR EXISTS (SELECT 1 FROM fue.movimiento_combustible r WHERE r.anula_id = m.id AND r.eliminado_en IS NULL)
       OR NOT EXISTS (SELECT 1 FROM fue.deposito_combustible d WHERE d.id = m.deposito_id AND d.tipo = 'tanque_base') THEN
        PERFORM fin.fn_grabar_asiento('descarga_combustible', p_mov, current_date, '', '[]');
        RETURN;
    END IF;
    v_fecha := (m.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date;
    IF v_fecha < fin.fn_contabilidad_desde() THEN
        PERFORM fin.fn_grabar_asiento('descarga_combustible', p_mov, v_fecha, '', '[]');
        RETURN;
    END IF;
    v_p := fue.fn_precio_carga_camion(m.camion_id, m.fecha_hora);
    IF v_p IS NULL THEN
        PERFORM fin.fn_grabar_asiento('descarga_combustible', p_mov, v_fecha, '', '[]');
        PERFORM fin.fn_anotar_pendiente('descarga_combustible', p_mov,
            'Combustible bajado a la bomba sin precio: el camión no tiene cargas pagadas para saber a cuánto se compró');
        RETURN;
    END IF;
    v_clp := round(m.litros * v_p);
    SELECT patente INTO v_pat FROM mae.camion WHERE id = m.camion_id;
    PERFORM fin.fn_grabar_asiento('descarga_combustible', p_mov, v_fecha,
        format('Combustible bajado a la bomba · %s L · %s (a %s el litro, lo que pagó el camión)', to_char(m.litros, 'FM999990.0'),
               coalesce(v_pat, 'camión'), round(v_p, 2)),
        jsonb_build_array(
            fin.fn_linea(fin.fn_cuenta_uso('INVENTARIO_COMBUSTIBLE'), v_clp, 0),
            fin.fn_linea(fin.fn_cuenta_uso('COMBUSTIBLE'), 0, v_clp, 'Bajado a la bomba', m.camion_id)));
END $function$;

-- Cargas del surtidor propio desde un momento: se vuelven a contabilizar (su costo cambió)
CREATE OR REPLACE FUNCTION fin.fn_recontabilizar_surtidor(p_desde timestamptz)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE c record; n int := 0;
BEGIN
    FOR c IN SELECT x.id FROM fue.carga_combustible x LEFT JOIN mae.estacion_servicio e ON e.id = x.estacion_id
              WHERE (coalesce(e.es_tanque_propio, false) OR x.medio_pago = 'surtidor_propio') AND x.fecha_hora >= p_desde AND x.eliminado_en IS NULL AND x.estado_validacion <> 'anulada'
              ORDER BY x.fecha_hora, x.id LOOP
        BEGIN
            PERFORM fin.fn_contabilizar_carga(c.id);
            n := n + 1;
        EXCEPTION WHEN OTHERS THEN
            PERFORM fin.fn_anotar_pendiente('carga', c.id, SQLERRM);
        END;
    END LOOP;
    RETURN n;
END $function$;

CREATE OR REPLACE FUNCTION fin.tg_contabilizar_descarga()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_id bigint := coalesce(NEW.anula_id, NEW.id); v_ts timestamptz := NEW.fecha_hora;
BEGIN
    IF NEW.tipo <> 'entrada_camion' THEN RETURN NULL; END IF;
    BEGIN
        PERFORM fin.fn_contabilizar_descarga(v_id);
        PERFORM fin.fn_recontabilizar_surtidor(v_ts);
    EXCEPTION WHEN OTHERS THEN
        PERFORM fin.fn_anotar_pendiente('descarga_combustible', v_id, SQLERRM);
    END;
    RETURN NULL;
END $function$;

CREATE OR REPLACE TRIGGER tg_70_contabilizar_descarga AFTER INSERT ON fue.movimiento_combustible
    FOR EACH ROW EXECUTE FUNCTION fin.tg_contabilizar_descarga();

-- 5) El precio de la carga del surtidor propio lo pone la base -------------------------------
CREATE OR REPLACE FUNCTION fue.fn_tg_precio_bomba()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_costo numeric; v_tc numeric;
BEGIN
    IF coalesce(NEW.relevo, false) OR NEW.eliminado_en IS NOT NULL OR NEW.estado_validacion = 'anulada'
       OR NEW.deposito_id IS NOT NULL OR NEW.estacion_id IS NULL OR coalesce(NEW.litros, 0) <= 0 THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM mae.estacion_servicio e WHERE e.id = NEW.estacion_id AND e.es_tanque_propio) THEN
        RETURN NEW;
    END IF;
    BEGIN
        v_costo := fin.fn_costo_medio_tanques(NEW.fecha_hora);
        IF v_costo IS NULL OR v_costo <= 0 THEN RETURN NEW; END IF;   -- sin costo todavía: queda lo escrito
        v_tc := CASE WHEN NEW.moneda = 'CLP' THEN 1
                     ELSE fin.fn_tc_clp(NEW.moneda, (NEW.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date) END;
        NEW.precio_unitario := round(v_costo / v_tc, 4);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Carga del surtidor propio: no se pudo poner el precio promedio: %', SQLERRM;
    END;
    RETURN NEW;
END $function$;

CREATE OR REPLACE TRIGGER tg_29_precio_bomba BEFORE INSERT ON fue.carga_combustible
    FOR EACH ROW EXECUTE FUNCTION fue.fn_tg_precio_bomba();

-- 6) Para la pantalla de Nueva carga ---------------------------------------------------------
CREATE OR REPLACE FUNCTION fue.fn_precio_bomba(p_fecha timestamptz DEFAULT now(), p_moneda text DEFAULT 'CLP')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE j jsonb := fue.fn_costo_bomba(coalesce(p_fecha, now())); v_costo numeric := (j ->> 'costo_litro')::numeric; v_tc numeric;
BEGIN
    IF v_costo IS NOT NULL AND coalesce(p_moneda, 'CLP') <> 'CLP' THEN
        v_tc := fin.fn_tc_clp_o_null(p_moneda, (coalesce(p_fecha, now()) AT TIME ZONE 'America/Argentina/Mendoza')::date);
    END IF;
    RETURN j || jsonb_build_object(
        'moneda', coalesce(p_moneda, 'CLP'),
        'precio', CASE WHEN v_costo IS NULL THEN NULL
                       WHEN coalesce(p_moneda, 'CLP') = 'CLP' THEN round(v_costo, 4)
                       WHEN v_tc IS NOT NULL THEN round(v_costo / v_tc, 4) END,
        'falta_cotizacion', v_costo IS NOT NULL AND coalesce(p_moneda, 'CLP') <> 'CLP' AND v_tc IS NULL);
END $function$;
REVOKE ALL ON FUNCTION fue.fn_precio_bomba(timestamptz, text) FROM PUBLIC;

DO $do$
DECLARE g record;
BEGIN
    FOR g IN SELECT DISTINCT r.rolname FROM pg_proc p, aclexplode(p.proacl) a JOIN pg_roles r ON r.oid = a.grantee
              WHERE p.oid = 'fue.fn_descargar_combustible(bigint,numeric,timestamp with time zone,bigint,bigint,bigint,text)'::regprocedure
                AND a.privilege_type = 'EXECUTE' AND r.rolname <> 'postgres' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_precio_bomba(timestamptz, text) TO %I', g.rolname);
    END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- ===================================== PARTE 2 =====================================
-- Contabiliza las descargas que ya hay y vuelve a contabilizar las cargas del surtidor
BEGIN;
SET LOCAL lock_timeout = '10s';
ALTER TABLE fin.asiento VALIDATE CONSTRAINT ck_as_origen;
SELECT fin.fn_contabilizar_descarga(m.id) FROM fue.movimiento_combustible m
 WHERE m.tipo = 'entrada_camion' AND m.anula_id IS NULL ORDER BY m.fecha_hora;
SELECT fin.fn_recontabilizar_surtidor('-infinity');
COMMIT;

SELECT 'migración 481 aplicada' AS que,
       (fue.fn_costo_bomba(now()) ->> 'litros')::numeric AS litros_en_la_bomba,
       (fue.fn_costo_bomba(now()) ->> 'costo_litro')::numeric AS costo_litro_clp,
       (fue.fn_costo_bomba(now()) ->> 'valor_clp')::numeric AS valor_clp,
       (SELECT count(*) FROM fin.asiento WHERE origen = 'descarga_combustible') AS descargas_contabilizadas,
       (SELECT count(*) FROM fin.asiento a JOIN fue.carga_combustible c ON c.id = a.origen_id AND a.origen = 'carga'
          JOIN mae.estacion_servicio e ON e.id = c.estacion_id WHERE e.es_tanque_propio) AS cargas_surtidor_contabilizadas,
       (SELECT string_agg(origen || ' ' || origen_id || ': ' || motivo, ' | ') FROM fin.pendiente_contable
         WHERE origen = 'descarga_combustible'
            OR (origen = 'carga' AND origen_id IN (SELECT c.id FROM fue.carga_combustible c JOIN mae.estacion_servicio e
                                                    ON e.id = c.estacion_id WHERE e.es_tanque_propio))) AS siguen_pendientes;
