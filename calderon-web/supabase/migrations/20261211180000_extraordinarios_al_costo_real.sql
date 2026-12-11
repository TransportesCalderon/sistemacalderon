-- Migración 460 · Liquidación: lo extraordinario del chofer (adelanto, visa, pasaporte) se descuenta a lo que le costó a la empresa
-- No cambia web.version_base. Necesita la 446 (extraordinarios), la 449 (valores de Gerencia) y la 451 (borradores al día).
--
-- Pedido (11/12/2026): un adelanto hecho en pesos argentinos se descuenta por su equivalente en pesos chilenos, no con
-- el otro tipo de cambio. Hoy todo el saldo en ARS del fondo pasaba a CLP con el valor que fija Gerencia (cada
-- ARS 1.000 = CLP 1.250), que es para lo del viaje que el chofer no rindió. Un adelanto o un pasaporte no es eso: es
-- plata de la empresa que se le dio al chofer y se le descuenta tal cual salió.
--
-- Qué cambia: al pasar el fondo a la liquidación, el saldo en otra moneda se separa en dos:
--   · lo del viaje (entregas para viajes menos gastos y vueltos): con el valor de Gerencia, como hasta ahora;
--   · lo extraordinario (las entregas marcadas «extraordinario»): por los CLP que salieron del banco para esa entrega
--     (por ejemplo, lo que descontó Vita). Si la entrega no tiene salida de banco en CLP, por el tipo de cambio del día.
-- Lo que está en CLP no cambia. Los cierres del fondo no se tocan (siguen en la moneda que recibió el chofer).
-- Al correrla pone al día las liquidaciones en borrador. Las aprobadas y pagadas no cambian.
-- No activa RLS. Se puede correr más de una vez.
-- Resultado: una fila por chofer con extraordinarios en otra moneda en un borrador: cuánto era, cuánto es ahora.

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_fondo_clase_de(bigint,text)') IS NULL OR to_regprocedure('fin.fn_liq_a_base(numeric,text,date)') IS NULL
       OR to_regprocedure('fin.fn_liq_fondo_de(bigint,date)') IS NULL OR to_regprocedure('fin.fn_liq_poner_al_dia(bigint,date,boolean)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las migraciones 446, 449 o 451: correrlas primero';
    END IF;
END $do$;

-- ¿Es una entrega extraordinaria vigente?
CREATE OR REPLACE FUNCTION fin.fn_fondo_es_extraordinario(p_id bigint, p_tipo text, p_estado text, p_detalle text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT p_tipo = 'entrega' AND p_estado = 'registrado' AND fin.fn_fondo_clase_de(p_id, p_detalle) = 'extraordinario'
$function$;

-- Lo que le costó a la empresa una entrega, en la moneda base: lo que salió del banco; si no, el tipo de cambio del día
CREATE OR REPLACE FUNCTION fin.fn_fondo_costo_base(p_id bigint, p_importe numeric, p_moneda text, p_fecha date)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE WHEN btrim(p_moneda) = ref.fn_moneda_base() THEN p_importe
                ELSE coalesce(
                    (SELECT mv.monto FROM fin.movimiento mv JOIN fin.cuenta_dinero cd ON cd.id = mv.cuenta_dinero_id
                      WHERE mv.origen = 'fondo' AND mv.origen_id = p_id AND mv.estado = 'vigente' AND mv.eliminado_en IS NULL
                        AND cd.moneda = ref.fn_moneda_base() ORDER BY mv.id DESC LIMIT 1),
                    ops.fn_a_moneda_base(p_importe, btrim(p_moneda), p_fecha),
                    fin.fn_liq_a_base(p_importe, btrim(p_moneda), fin.fn_periodo_de(p_fecha))) END
$function$;

-- El saldo del fondo en la moneda base: lo del viaje con el valor de Gerencia; lo extraordinario, a su costo
CREATE OR REPLACE FUNCTION fin.fn_liq_fondo_a_base(p_saldo numeric, p_moneda text, p_periodo date, p_ext numeric, p_ext_base numeric)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE WHEN btrim(p_moneda) = ref.fn_moneda_base() OR coalesce(p_ext, 0) = 0 THEN fin.fn_liq_a_base(p_saldo, p_moneda, p_periodo)
                ELSE fin.fn_liq_a_base(p_saldo - p_ext, p_moneda, p_periodo) + p_ext_base END
$function$;

-- Antes de cambiar: cómo estaban los borradores (para mostrar el antes y el después)
CREATE TEMP TABLE _antes460 ON COMMIT DROP AS
SELECT l.id, l.numero, l.chofer_id, l.periodo, (fin.fn_liq_fondo_de(l.chofer_id, l.periodo) ->> 'fondo_base')::numeric AS antes
  FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL;

-- El resumen para liquidar (parche con anclas de una línea)
DO $do$
DECLARE v text; k integer; n integer; par text[];
    cambios constant text[] := ARRAY[
        $a$count(*) FILTER (WHERE m.estado IN ('por_revisar','apelado'))::integer AS por_revisar$a$,
        $n$count(*) FILTER (WHERE m.estado IN ('por_revisar','apelado'))::integer AS por_revisar, coalesce(sum(m.importe) FILTER (WHERE fin.fn_fondo_es_extraordinario(m.id, m.tipo, m.estado, m.detalle)), 0) AS ext, coalesce(sum(fin.fn_fondo_costo_base(m.id, m.importe, m.moneda::text, m.fecha)) FILTER (WHERE fin.fn_fondo_es_extraordinario(m.id, m.tipo, m.estado, m.detalle)), 0) AS ext_base$n$,
        $a$fin.fn_liq_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, v_per)$a$,
        $n$fin.fn_liq_fondo_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, v_per, f.ext, f.ext_base)$n$];
BEGIN
    v := replace(pg_get_functiondef('fin.fn_resumen_liquidacion(date)'::regprocedure), E'\r', '');
    IF position('fin.fn_liq_fondo_a_base(' IN v) = 0 THEN
        FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
            par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
            n := (length(v) - length(replace(v, par[1], ''))) / length(par[1]);
            IF (k = 1 AND n <> 1) OR (k = 2 AND n < 1) THEN
                RAISE EXCEPTION 'Migración 460: fin.fn_resumen_liquidacion no es la que esperaba (cambio % de 2: «%»): avisar antes de seguir', k, left(par[1], 70);
            END IF;
            v := replace(v, par[1], par[2]);
        END LOOP;
        EXECUTE v;
    END IF;
END $do$;

-- La misma cuenta para un solo chofer (la de la 451)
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
               count(*) FILTER (WHERE m.estado IN ('por_revisar','apelado'))::integer AS por_revisar,
               coalesce(sum(m.importe) FILTER (WHERE fin.fn_fondo_es_extraordinario(m.id, m.tipo, m.estado, m.detalle)), 0) AS ext,
               coalesce(sum(fin.fn_fondo_costo_base(m.id, m.importe, m.moneda::text, m.fecha))
                        FILTER (WHERE fin.fn_fondo_es_extraordinario(m.id, m.tipo, m.estado, m.detalle)), 0) AS ext_base
          FROM fin.movimiento_fondo_chofer m, per
         WHERE m.chofer_id = p_chofer AND m.eliminado_en IS NULL AND m.periodo <= per.v_per
           AND (m.tipo = 'cierre' OR m.periodo > coalesce((SELECT max(z.periodo) FROM fin.movimiento_fondo_chofer z
                                                           WHERE z.chofer_id = m.chofer_id AND z.tipo = 'cierre' AND z.estado = 'registrado'
                                                             AND z.eliminado_en IS NULL AND z.periodo < per.v_per), '-infinity'::date))
         GROUP BY m.moneda)
    SELECT jsonb_build_object(
               'fondo', coalesce(jsonb_agg(jsonb_build_object('moneda', f.moneda, 'saldo', coalesce(f.cerrado, f.saldo_abierto, 0),
                                              'saldo_base', fin.fn_liq_fondo_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, per.v_per, f.ext, f.ext_base))
                                 ORDER BY f.moneda) FILTER (WHERE coalesce(f.cerrado, f.saldo_abierto, 0) <> 0), '[]'::jsonb),
               'fondo_base', sum(fin.fn_liq_fondo_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, per.v_per, f.ext, f.ext_base)),
               'fondo_sin_cotizacion', coalesce(bool_or(coalesce(f.cerrado, f.saldo_abierto, 0) <> 0
                                                        AND fin.fn_liq_fondo_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, per.v_per, f.ext, f.ext_base) IS NULL), false),
               'gastos_por_revisar', coalesce(sum(f.por_revisar), 0)::integer,
               'fondo_cerrado', coalesce(bool_or(f.cerrado IS NOT NULL), false),
               -- para mostrar de dónde sale: lo extraordinario en otra moneda y a cuánto se descuenta
               'extraordinario', coalesce((SELECT jsonb_agg(jsonb_build_object('moneda', f2.moneda, 'importe', f2.ext, 'base', f2.ext_base) ORDER BY f2.moneda)
                                             FROM ff f2 WHERE f2.ext <> 0 AND f2.moneda::text <> ref.fn_moneda_base()), '[]'::jsonb))
      FROM ff f, per
$function$;

DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_fondo_es_extraordinario(bigint,text,text,text)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_fondo_costo_base(bigint,numeric,text,date)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_liq_fondo_a_base(numeric,text,date,numeric,numeric)', 'fin.fn_resumen_liquidacion(date)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    REVOKE ALL ON FUNCTION fin.fn_liq_fondo_de(bigint, date) FROM PUBLIC;
END $g$;

-- Marcar una entrega como extraordinaria (o de viaje) también pone al día el borrador
CREATE OR REPLACE FUNCTION fin.tg_clase_fondo_pone_al_dia_liquidacion()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r record;
BEGIN
    BEGIN
        SELECT m.chofer_id, m.periodo INTO r FROM fin.movimiento_fondo_chofer m
         WHERE m.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.movimiento_id ELSE NEW.movimiento_id END;
        IF FOUND THEN PERFORM fin.fn_liq_poner_al_dia(r.chofer_id, r.periodo, false); END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'No se pudo poner al día la liquidación: %', SQLERRM;
    END;
    RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION fin.tg_clase_fondo_pone_al_dia_liquidacion() FROM PUBLIC;
DROP TRIGGER IF EXISTS tg_95_liquidacion_al_dia ON fin.fondo_clase;
CREATE TRIGGER tg_95_liquidacion_al_dia AFTER INSERT OR UPDATE OR DELETE ON fin.fondo_clase
    FOR EACH ROW EXECUTE FUNCTION fin.tg_clase_fondo_pone_al_dia_liquidacion();

-- Control (la cuenta por chofer tiene que dar lo mismo que el resumen) y puesta al día de los borradores
DO $t$
DECLARE p date; r record; v_dist integer;
BEGIN
    FOR p IN SELECT DISTINCT periodo FROM _antes460 LOOP
        SELECT count(*) INTO v_dist
          FROM jsonb_array_elements(fin.fn_resumen_liquidacion(p) -> 'choferes') x
         WHERE coalesce((x.value ->> 'fondo_base')::numeric, 0)
               <> coalesce((fin.fn_liq_fondo_de((x.value ->> 'chofer_id')::bigint, p) ->> 'fondo_base')::numeric, 0);
        IF v_dist > 0 THEN
            RAISE EXCEPTION 'Migración 460: la cuenta por chofer no coincide con el resumen en % (% choferes): avisar antes de seguir', to_char(p, 'MM/YYYY'), v_dist;
        END IF;
    END LOOP;
    FOR r IN SELECT DISTINCT chofer_id, periodo FROM _antes460 LOOP
        PERFORM fin.fn_liq_poner_al_dia(r.chofer_id, r.periodo, false);
    END LOOP;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 460 aplicada' AS resultado, a.numero AS liquidacion, ops.fn_nombre_chofer(a.chofer_id) AS chofer,
       e.value ->> 'moneda' AS moneda, (e.value ->> 'importe')::numeric AS extraordinario,
       (e.value ->> 'base')::numeric AS se_descuenta_en_clp,
       round((e.value ->> 'base')::numeric / nullif((e.value ->> 'importe')::numeric, 0) * 1000, 1) AS clp_por_1000,
       a.antes AS fondo_antes, (f.f ->> 'fondo_base')::numeric AS fondo_ahora
  FROM _antes460 a
  CROSS JOIN LATERAL (SELECT fin.fn_liq_fondo_de(a.chofer_id, a.periodo) AS f) f
  CROSS JOIN LATERAL jsonb_array_elements(f.f -> 'extraordinario') e
UNION ALL
SELECT 'migración 460 aplicada', NULL, 'ningún borrador tiene extraordinarios en otra moneda', NULL, NULL, NULL, NULL, NULL, NULL
 WHERE NOT EXISTS (SELECT 1 FROM _antes460 a CROSS JOIN LATERAL jsonb_array_elements(fin.fn_liq_fondo_de(a.chofer_id, a.periodo) -> 'extraordinario') e)
ORDER BY 3;

COMMIT;
