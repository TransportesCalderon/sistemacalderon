-- Migración 451 · Liquidaciones en borrador: el fondo fijo y el combustible se ponen al día solos
-- No cambia web.version_base. Necesita la 449 (valores que fija Gerencia).
--
-- Problema (10/12/2026): la liquidación guardaba el «Fondo fijo sin rendir» del día en que se preparó. Si después se
-- pasaban movimientos a otro período, se cerraba o se reabría el fondo, se anulaba algo o Gerencia cambiaba el valor
-- del peso argentino, la liquidación seguía mostrando el número viejo hasta tocar «Volver a preparar». De las 22 de
-- noviembre, 21 estaban con el número del 27/11.
--
-- Qué cambia: mientras la liquidación está en BORRADOR,
--   · cada cambio en el fondo del chofer (entrega, gasto aprobado, vuelto, anulación, pasar de período, cerrar, reabrir,
--     corregir la moneda) vuelve a calcular su renglón «Fondo fijo sin rendir» / «Reintegro de gastos» y sus avisos;
--   · cada cambio de los valores de Gerencia (precio del combustible, ARS → CLP) vuelve a calcular el fondo y el
--     «Combustible a descontar» de los borradores desde ese período.
-- Las aprobadas y pagadas no se tocan nunca. El resto de la liquidación (sueldo, viajes, bono, días) sigue con
-- «Volver a preparar». Si el recálculo falla, el movimiento del fondo se guarda igual (solo queda un aviso en el registro).
-- Al correrla, pone al día los borradores que hay hoy (solo esos dos renglones).
-- No activa RLS. Se puede correr más de una vez.
-- Resultado esperado: «migración 451 aplicada | borradores_puestos_al_dia = N | la_cuenta_coincide = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_liq_a_base(numeric,text,date)') IS NULL OR to_regprocedure('fin.fn_liq_precio_combustible(date)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 449 (valores que fija Gerencia): correrla primero';
    END IF;
    IF to_regprocedure('fin.fn_liq_renglon(bigint,text,text,text,text,numeric,numeric,numeric,jsonb,integer,bigint)') IS NULL
       OR to_regprocedure('fin.fn_liq_totales(bigint)') IS NULL OR to_regprocedure('fin.fn_resumen_liquidacion(date)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las liquidaciones (migración 63 y siguientes): avisar antes de seguir';
    END IF;
END $do$;

-- 1) El fondo de UN chofer para un período: la misma cuenta que fin.fn_resumen_liquidacion
CREATE OR REPLACE FUNCTION fin.fn_liq_fondo_de(p_chofer bigint, p_periodo date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH per AS (SELECT date_trunc('month', p_periodo)::date AS v_per),
    ff AS (
        SELECT m.moneda,
               sum(fin.fn_efecto_fondo(m.tipo, m.estado, m.importe)) FILTER (WHERE m.tipo <> 'cierre') AS saldo_abierto,
               sum(m.importe) FILTER (WHERE m.tipo = 'cierre' AND m.estado = 'registrado' AND m.periodo = per.v_per) AS cerrado,
               count(*) FILTER (WHERE m.estado IN ('por_revisar','apelado'))::integer AS por_revisar
          FROM fin.movimiento_fondo_chofer m, per
         WHERE m.chofer_id = p_chofer AND m.eliminado_en IS NULL AND m.periodo <= per.v_per
           AND (m.tipo = 'cierre' OR m.periodo > coalesce((SELECT max(z.periodo) FROM fin.movimiento_fondo_chofer z
                                                           WHERE z.chofer_id = m.chofer_id AND z.tipo = 'cierre' AND z.estado = 'registrado'
                                                             AND z.eliminado_en IS NULL AND z.periodo < per.v_per), '-infinity'::date))
         GROUP BY m.moneda)
    SELECT jsonb_build_object(
               'fondo', coalesce(jsonb_agg(jsonb_build_object('moneda', f.moneda, 'saldo', coalesce(f.cerrado, f.saldo_abierto, 0),
                                              'saldo_base', fin.fn_liq_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, per.v_per))
                                 ORDER BY f.moneda) FILTER (WHERE coalesce(f.cerrado, f.saldo_abierto, 0) <> 0), '[]'::jsonb),
               'fondo_base', sum(fin.fn_liq_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, per.v_per)),
               'fondo_sin_cotizacion', coalesce(bool_or(coalesce(f.cerrado, f.saldo_abierto, 0) <> 0
                                                        AND fin.fn_liq_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, per.v_per) IS NULL), false),
               'gastos_por_revisar', coalesce(sum(f.por_revisar), 0)::integer,
               'fondo_cerrado', coalesce(bool_or(f.cerrado IS NOT NULL), false))
      FROM ff f, per
$function$;

-- 2) El combustible a descontar de UN chofer para un período: la misma cuenta que el resumen
CREATE OR REPLACE FUNCTION fin.fn_liq_combustible_de(p_chofer bigint, p_periodo date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH per AS (SELECT date_trunc('month', p_periodo)::date AS v_per),
    r AS (SELECT per.v_per, x.desde::timestamp AT TIME ZONE 'America/Argentina/Mendoza' AS v_desde,
                 (x.hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Mendoza' AS v_hasta
            FROM per, LATERAL fin.fn_rango_periodo(per.v_per) x)
    SELECT jsonb_build_object('litros', round(sum(c.imputable_total_l), 2),
                              'importe', round(sum(c.imputable_total_l * fin.fn_liq_precio_combustible(r.v_per)), 2),
                              'sin_precio', coalesce(bool_or(fin.fn_liq_precio_combustible(r.v_per) IS NULL), false),
                              'cierres', string_agg(c.numero, ', ' ORDER BY c.aprobado_en))
      FROM fue.cierre_viaje c, r
     WHERE c.estado = 'aprobado' AND c.eliminado_en IS NULL AND c.chofer_responsable_id = p_chofer
       AND coalesce(c.imputable_total_l, 0) > 0 AND c.aprobado_en >= r.v_desde AND c.aprobado_en < r.v_hasta
$function$;

-- 3) Poner al día los borradores de un chofer desde un período (solo fondo; con p_combustible, también el combustible)
CREATE OR REPLACE FUNCTION fin.fn_liq_poner_al_dia(p_chofer bigint, p_desde date, p_combustible boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l record; f jsonb; c jsonb; v_imp numeric; v_hoy numeric; v_avisos jsonb; v_n integer := 0; v_cambio boolean;
BEGIN
    FOR l IN SELECT x.id, x.periodo, x.avisos FROM fin.liquidacion_mensual x
              WHERE x.chofer_id = p_chofer AND x.estado = 'borrador' AND x.eliminado_en IS NULL
                AND x.periodo >= date_trunc('month', coalesce(p_desde, '-infinity'::date))::date
              ORDER BY x.periodo FOR UPDATE LOOP
        v_cambio := false;
        PERFORM set_config('fin.liq_fn', '1', true);
        -- Fondo fijo
        f := fin.fn_liq_fondo_de(p_chofer, l.periodo);
        v_imp := coalesce((f ->> 'fondo_base')::numeric, 0);
        SELECT coalesce(sum(CASE WHEN g.codigo = 'REINTEGRO' THEN -g.importe ELSE g.importe END), 0) INTO v_hoy
          FROM fin.liquidacion_renglon g
         WHERE g.liquidacion_id = l.id AND g.origen = 'sistema' AND g.codigo IN ('FONDO', 'REINTEGRO') AND g.eliminado_en IS NULL;
        IF round(v_imp, 2) <> round(v_hoy, 2)
           OR EXISTS (SELECT 1 FROM fin.liquidacion_renglon g WHERE g.liquidacion_id = l.id AND g.origen = 'sistema' AND g.codigo IN ('FONDO', 'REINTEGRO')
                         AND g.eliminado_en IS NULL AND g.referencia IS DISTINCT FROM (f -> 'fondo')) THEN
            UPDATE fin.liquidacion_renglon SET eliminado_en = now()
             WHERE liquidacion_id = l.id AND origen = 'sistema' AND codigo IN ('FONDO', 'REINTEGRO') AND eliminado_en IS NULL;
            IF v_imp > 0 THEN
                PERFORM fin.fn_liq_renglon(l.id, 'sistema', 'FONDO', 'Fondo fijo sin rendir', 'descuento', NULL, NULL, v_imp, f -> 'fondo', 62);
            ELSIF v_imp < 0 THEN
                PERFORM fin.fn_liq_renglon(l.id, 'sistema', 'REINTEGRO', 'Reintegro de gastos (fondo fijo)', 'no_remunerativo', NULL, NULL, -v_imp, f -> 'fondo', 40);
            END IF;
            v_cambio := true;
        END IF;
        -- Avisos del fondo: se sacan los viejos y se ponen los de hoy
        SELECT coalesce(jsonb_agg(a.value), '[]'::jsonb) INTO v_avisos
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(l.avisos) = 'array' THEN l.avisos ELSE '[]'::jsonb END) a
         WHERE NOT ((a.value #>> '{}') LIKE 'Saldo del fondo en otra moneda%' OR (a.value #>> '{}') LIKE 'El fondo del período no está cerrado%'
                    OR (a.value #>> '{}') ~ '^[0-9]+ gasto\(s\) del chofer por revisar'
                    OR (p_combustible AND ((a.value #>> '{}') LIKE 'Combustible a descontar sin precio%' OR (a.value #>> '{}') LIKE 'Falta el precio del combustible%')));
        IF (f ->> 'fondo_sin_cotizacion')::boolean THEN
            v_avisos := v_avisos || to_jsonb('Saldo del fondo en otra moneda sin valor: la conversión de pesos argentinos la carga Gerencia en Administración › Liquidaciones (otras monedas, en Tipos de cambio)'::text);
        END IF;
        IF v_imp <> 0 AND NOT (f ->> 'fondo_cerrado')::boolean THEN
            v_avisos := v_avisos || to_jsonb('El fondo del período no está cerrado: el saldo puede cambiar (Administración › Fondos de choferes › Cerrar el período)'::text);
        END IF;
        IF (f ->> 'gastos_por_revisar')::integer > 0 THEN
            v_avisos := v_avisos || to_jsonb(format('%s gasto(s) del chofer por revisar', f ->> 'gastos_por_revisar'));
        END IF;
        -- Combustible a descontar (solo cuando cambia el precio de Gerencia)
        IF p_combustible THEN
            c := fin.fn_liq_combustible_de(p_chofer, l.periodo);
            v_imp := coalesce((c ->> 'importe')::numeric, 0);
            SELECT coalesce(sum(g.importe), 0) INTO v_hoy FROM fin.liquidacion_renglon g
             WHERE g.liquidacion_id = l.id AND g.origen = 'sistema' AND g.codigo = 'COMBUSTIBLE' AND g.eliminado_en IS NULL;
            IF round(v_imp, 2) <> round(v_hoy, 2) THEN
                UPDATE fin.liquidacion_renglon SET eliminado_en = now()
                 WHERE liquidacion_id = l.id AND origen = 'sistema' AND codigo = 'COMBUSTIBLE' AND eliminado_en IS NULL;
                PERFORM fin.fn_liq_renglon(l.id, 'sistema', 'COMBUSTIBLE',
                    format('Combustible a descontar (%s L · %s)', c ->> 'litros', coalesce(c ->> 'cierres', '')),
                    'descuento', (c ->> 'litros')::numeric, NULL, v_imp, jsonb_build_object('cierres', c ->> 'cierres'), 60);
                v_cambio := true;
            END IF;
            IF coalesce((c ->> 'sin_precio')::boolean, false) THEN
                v_avisos := v_avisos || to_jsonb('Falta el precio del combustible a descontar: lo carga Gerencia en Administración › Liquidaciones'::text);
            END IF;
        END IF;
        IF v_avisos IS DISTINCT FROM l.avisos THEN
            UPDATE fin.liquidacion_mensual SET avisos = v_avisos WHERE id = l.id;
        END IF;
        IF v_cambio THEN
            PERFORM fin.fn_liq_totales(l.id);
            v_n := v_n + 1;
        END IF;
    END LOOP;
    RETURN v_n;
END $function$;

-- 4) Disparadores: nunca frenan lo que se está guardando
CREATE OR REPLACE FUNCTION fin.tg_fondo_pone_al_dia_liquidacion()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    BEGIN
        PERFORM fin.fn_liq_poner_al_dia(NEW.chofer_id, least(NEW.periodo, CASE WHEN TG_OP = 'UPDATE' THEN OLD.periodo ELSE NEW.periodo END), false);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'No se pudo poner al día la liquidación del chofer %: %', NEW.chofer_id, SQLERRM;
    END;
    RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS tg_95_liquidacion_al_dia ON fin.movimiento_fondo_chofer;
CREATE TRIGGER tg_95_liquidacion_al_dia AFTER INSERT OR UPDATE ON fin.movimiento_fondo_chofer
    FOR EACH ROW EXECUTE FUNCTION fin.tg_fondo_pone_al_dia_liquidacion();

CREATE OR REPLACE FUNCTION fin.tg_valores_gerencia_ponen_al_dia()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r record;
BEGIN
    FOR r IN SELECT DISTINCT l.chofer_id FROM fin.liquidacion_mensual l
              WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL AND l.periodo >= NEW.periodo LOOP
        BEGIN
            PERFORM fin.fn_liq_poner_al_dia(r.chofer_id, NEW.periodo, true);
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'No se pudo poner al día la liquidación del chofer %: %', r.chofer_id, SQLERRM;
        END;
    END LOOP;
    RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS tg_95_liquidacion_al_dia ON fin.liquidacion_valor_gerencia;
CREATE TRIGGER tg_95_liquidacion_al_dia AFTER INSERT OR UPDATE ON fin.liquidacion_valor_gerencia
    FOR EACH ROW EXECUTE FUNCTION fin.tg_valores_gerencia_ponen_al_dia();

-- Son internas: la web no las llama
REVOKE ALL ON FUNCTION fin.fn_liq_fondo_de(bigint, date), fin.fn_liq_combustible_de(bigint, date), fin.fn_liq_poner_al_dia(bigint, date, boolean),
                       fin.tg_fondo_pone_al_dia_liquidacion(), fin.tg_valores_gerencia_ponen_al_dia() FROM PUBLIC;

-- 5) Control: la cuenta por chofer tiene que dar lo mismo que el resumen (si no, no se toca nada)
CREATE TEMP TABLE _c451 (periodo date, distintos integer, al_dia integer) ON COMMIT DROP;
DO $t$
DECLARE p date; v_dist integer; v_n integer := 0; r record;
BEGIN
    FOR p IN SELECT DISTINCT l.periodo FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL LOOP
        SELECT count(*) INTO v_dist
          FROM jsonb_array_elements(fin.fn_resumen_liquidacion(p) -> 'choferes') x
          CROSS JOIN LATERAL (SELECT fin.fn_liq_fondo_de((x.value ->> 'chofer_id')::bigint, p) AS f,
                                     fin.fn_liq_combustible_de((x.value ->> 'chofer_id')::bigint, p) AS c) y
         WHERE (x.value -> 'fondo') IS DISTINCT FROM (y.f -> 'fondo')
            OR coalesce((x.value ->> 'fondo_base')::numeric, 0) <> coalesce((y.f ->> 'fondo_base')::numeric, 0)
            OR (x.value ->> 'fondo_cerrado')::boolean IS DISTINCT FROM (y.f ->> 'fondo_cerrado')::boolean
            OR coalesce((x.value ->> 'combustible_importe')::numeric, 0) <> coalesce((y.c ->> 'importe')::numeric, 0);
        IF v_dist > 0 THEN
            RAISE EXCEPTION 'Migración 451: la cuenta por chofer no coincide con el resumen en % (% choferes): avisar antes de seguir', to_char(p, 'MM/YYYY'), v_dist;
        END IF;
        v_n := 0;
        FOR r IN SELECT DISTINCT l.chofer_id FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL AND l.periodo = p LOOP
            v_n := v_n + fin.fn_liq_poner_al_dia(r.chofer_id, p, true);
        END LOOP;
        INSERT INTO _c451 VALUES (p, v_dist, v_n);
    END LOOP;
END $t$;

SELECT 'migración 451 aplicada' AS resultado,
       coalesce((SELECT sum(al_dia) FROM _c451), 0) AS borradores_puestos_al_dia,
       coalesce((SELECT bool_and(distintos = 0) FROM _c451), true) AS la_cuenta_coincide,
       (SELECT count(*) FROM pg_trigger WHERE tgname = 'tg_95_liquidacion_al_dia' AND NOT tgisinternal) = 2 AS disparadores_puestos;

COMMIT;
