-- Migración 452 · Liquidación: pasar el «Combustible a descontar» de un viaje a la liquidación siguiente
-- No cambia web.version_base. Necesita la 449 y la 451.
--
-- Pedido (10/12/2026): el viaje de un chofer no se liquidó en noviembre (pasó a diciembre, igual que su fondo fijo),
-- pero el combustible a descontar de ese viaje (CV-000063) seguía en la liquidación de noviembre. El descuento tiene
-- que ir con el viaje.
-- Por qué pasaba: el combustible entra en el período en que se APROBÓ el cierre de combustible, sin mirar en qué
-- liquidación se paga el viaje. No había forma de moverlo.
--
-- Qué cambia:
--   · fin.cierre_viaje_liquidacion: en qué período se descuenta un cierre cuando no es el de su aprobación.
--   · fin.fn_combustible_pasar(cierre, sentido, motivo): lo pasa a la liquidación siguiente («siguiente») o lo devuelve
--     («anterior», nunca antes de su período original). Con motivo. Solo si las dos liquidaciones (la que lo pierde y
--     la que lo recibe) no están aprobadas ni pagadas. RRHH, Finanzas, Gerencia o TI. Queda quién y cuándo.
--   · fin.fn_combustible_de_liquidacion(liquidación): los cierres que se descuentan en esa liquidación (para la web).
--   · El resumen para liquidar y la cuenta de la 451 respetan ese cambio. Los borradores se ponen al día solos.
-- El cierre de combustible no se toca (litros, aprobación, asiento): solo cambia en qué liquidación se descuenta.
-- No toca datos. No activa RLS. Se puede correr más de una vez.
-- Resultado esperado: «migración 452 aplicada | resumen_respeta_el_cambio = true | la_web_la_puede_usar = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_liq_poner_al_dia(bigint,date,boolean)') IS NULL OR to_regprocedure('fin.fn_liq_combustible_de(bigint,date)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 451 (liquidaciones en borrador al día): correrla primero';
    END IF;
END $do$;

CREATE TABLE IF NOT EXISTS fin.cierre_viaje_liquidacion (
    cierre_id  bigint PRIMARY KEY REFERENCES fue.cierre_viaje (id),
    periodo    date NOT NULL CHECK (periodo = date_trunc('month', periodo)::date),
    motivo     text NOT NULL,
    pasado_por bigint,
    pasado_en  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE fin.cierre_viaje_liquidacion IS 'Migración 452 · En qué período de liquidación se descuenta el combustible de un cierre de viaje cuando no es el de su aprobación (el viaje se liquidó en otra liquidación).';

-- ¿Este cierre se descuenta en este período?
CREATE OR REPLACE FUNCTION fin.fn_cierre_en_periodo(p_cierre bigint, p_aprobado timestamptz, p_periodo date, p_desde timestamptz, p_hasta timestamptz)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((SELECT x.periodo = p_periodo FROM fin.cierre_viaje_liquidacion x WHERE x.cierre_id = p_cierre),
                    p_aprobado >= p_desde AND p_aprobado < p_hasta)
$function$;

-- El resumen para liquidar (parche con ancla de una línea)
DO $do$
DECLARE v text;
    a constant text := $a$AND coalesce(c.imputable_total_l, 0) > 0 AND c.aprobado_en >= v_desde AND c.aprobado_en < v_hasta$a$;
    n constant text := $n$AND coalesce(c.imputable_total_l, 0) > 0 AND fin.fn_cierre_en_periodo(c.id, c.aprobado_en, v_per, v_desde, v_hasta)$n$;
BEGIN
    v := replace(pg_get_functiondef('fin.fn_resumen_liquidacion(date)'::regprocedure), E'\r', '');
    IF position('fin.fn_cierre_en_periodo(c.id' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a, ''))) / length(a) <> 1 THEN
            RAISE EXCEPTION 'Migración 452: fin.fn_resumen_liquidacion no es la que esperaba (combustible por fecha de aprobación): avisar antes de seguir';
        END IF;
        EXECUTE replace(v, a, n);
    END IF;
END $do$;

-- La cuenta por chofer de la 451, con la misma regla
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
       AND coalesce(c.imputable_total_l, 0) > 0 AND fin.fn_cierre_en_periodo(c.id, c.aprobado_en, r.v_per, r.v_desde, r.v_hasta)
$function$;

-- Lo que ve la web: los cierres que se descuentan en una liquidación
CREATE OR REPLACE FUNCTION fin.fn_combustible_de_liquidacion(p_liq bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l fin.liquidacion_mensual%ROWTYPE; r record; v_desde timestamptz; v_hasta timestamptz; v jsonb;
BEGIN
    IF aud.fn_usuario_actual() IS NULL THEN RAISE EXCEPTION 'Iniciá sesión' USING ERRCODE = '42501'; END IF;
    SELECT * INTO l FROM fin.liquidacion_mensual WHERE id = p_liq AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'La liquidación no existe' USING ERRCODE = 'P0002'; END IF;
    SELECT * INTO r FROM fin.fn_rango_periodo(l.periodo);
    v_desde := r.desde::timestamp AT TIME ZONE 'America/Argentina/Mendoza';
    v_hasta := (r.hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Mendoza';
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id, 'numero', c.numero, 'litros', c.imputable_total_l,
               'importe', round(c.imputable_total_l * fin.fn_liq_precio_combustible(l.periodo), 2),
               'llegada', (c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date,
               'periodo_original', fin.fn_periodo_de((c.aprobado_en AT TIME ZONE 'America/Argentina/Mendoza')::date),
               'pasado', x.cierre_id IS NOT NULL, 'motivo', x.motivo) ORDER BY c.aprobado_en), '[]'::jsonb)
      INTO v
      FROM fue.cierre_viaje c
      LEFT JOIN fin.cierre_viaje_liquidacion x ON x.cierre_id = c.id
     WHERE c.estado = 'aprobado' AND c.eliminado_en IS NULL AND c.chofer_responsable_id = l.chofer_id
       AND coalesce(c.imputable_total_l, 0) > 0 AND fin.fn_cierre_en_periodo(c.id, c.aprobado_en, l.periodo, v_desde, v_hasta);
    RETURN jsonb_build_object('liquidacion', l.id, 'periodo', l.periodo, 'se_puede_cambiar', l.estado = 'borrador', 'cierres', v);
END $function$;

-- Pasarlo a la liquidación siguiente o devolverlo
CREATE OR REPLACE FUNCTION fin.fn_combustible_pasar(p_cierre bigint, p_sentido text, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_rol_liq(ARRAY['rrhh','finanzas','gerencia','ti'], 'El combustible a descontar lo cambian RRHH, Finanzas, Gerencia o TI');
    c fue.cierre_viaje%ROWTYPE; v_orig date; v_hoy date; v_nuevo date; v_mal text;
BEGIN
    SELECT * INTO c FROM fue.cierre_viaje WHERE id = p_cierre AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'El cierre de combustible no existe' USING ERRCODE = 'P0002'; END IF;
    IF c.estado <> 'aprobado' OR c.chofer_responsable_id IS NULL OR coalesce(c.imputable_total_l, 0) <= 0 THEN
        RAISE EXCEPTION '% no tiene combustible a descontar a un chofer', c.numero USING ERRCODE = '55000';
    END IF;
    IF p_sentido IS NULL OR p_sentido NOT IN ('siguiente', 'anterior') THEN
        RAISE EXCEPTION 'Elegí si pasa a la liquidación siguiente o vuelve a la anterior' USING ERRCODE = '22023';
    END IF;
    IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'Escribí por qué (por ejemplo: el viaje se liquida el mes que viene)' USING ERRCODE = '22023'; END IF;
    v_orig := fin.fn_periodo_de((c.aprobado_en AT TIME ZONE 'America/Argentina/Mendoza')::date);
    v_hoy := coalesce((SELECT x.periodo FROM fin.cierre_viaje_liquidacion x WHERE x.cierre_id = c.id), v_orig);
    v_nuevo := (v_hoy + CASE p_sentido WHEN 'siguiente' THEN interval '1 month' ELSE interval '-1 month' END)::date;
    IF v_nuevo < v_orig THEN
        RAISE EXCEPTION '% ya está en su período original (%): no puede ir más atrás', c.numero, to_char(v_orig, 'MM/YYYY') USING ERRCODE = '55000';
    END IF;
    IF v_nuevo > (v_orig + interval '3 months')::date THEN
        RAISE EXCEPTION '% ya se pasó tres veces: no puede ir más adelante', c.numero USING ERRCODE = '55000';
    END IF;
    SELECT string_agg(l.numero || ' (' || to_char(l.periodo, 'MM/YYYY') || ', ' || l.estado || ')', ', ') INTO v_mal
      FROM fin.liquidacion_mensual l
     WHERE l.chofer_id = c.chofer_responsable_id AND l.periodo IN (v_hoy, v_nuevo) AND l.estado IN ('aprobada', 'pagada') AND l.eliminado_en IS NULL;
    IF v_mal IS NOT NULL THEN
        RAISE EXCEPTION 'No se puede: % ya está cerrada. Reabrila primero', v_mal USING ERRCODE = '55000';
    END IF;
    IF v_nuevo = v_orig THEN
        DELETE FROM fin.cierre_viaje_liquidacion WHERE cierre_id = c.id;
    ELSE
        INSERT INTO fin.cierre_viaje_liquidacion (cierre_id, periodo, motivo, pasado_por) VALUES (c.id, v_nuevo, left(btrim(p_motivo), 300), v_usr)
        ON CONFLICT (cierre_id) DO UPDATE SET periodo = EXCLUDED.periodo, motivo = EXCLUDED.motivo, pasado_por = EXCLUDED.pasado_por, pasado_en = now();
    END IF;
    -- Los borradores del chofer se ponen al día (fondo y combustible)
    PERFORM fin.fn_liq_poner_al_dia(c.chofer_responsable_id, least(v_hoy, v_nuevo), true);
    RETURN jsonb_build_object('cierre', c.numero, 'de', v_hoy, 'a', v_nuevo);
END $function$;

-- Permisos
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_cierre_en_periodo(bigint,timestamptz,date,timestamptz,timestamptz)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_combustible_de_liquidacion(bigint)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_combustible_pasar(bigint,text,text)', 'fin.fn_guardar_valores_gerencia(date,numeric,numeric)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    REVOKE ALL ON FUNCTION fin.fn_liq_combustible_de(bigint, date) FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x WHERE c.oid = 'fin.liquidacion_valor_gerencia'::regclass LOOP
        EXECUTE format('GRANT %s ON fin.cierre_viaje_liquidacion TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- Control (no guarda nada)
DO $t$
BEGIN
    IF jsonb_typeof(fin.fn_resumen_liquidacion(DATE '2026-11-01') -> 'choferes') <> 'array' THEN
        RAISE EXCEPTION 'Migración 452: el resumen para liquidar dejó de funcionar';
    END IF;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 452 aplicada' AS resultado,
       position('fin.fn_cierre_en_periodo(c.id' IN pg_get_functiondef('fin.fn_resumen_liquidacion(date)'::regprocedure)) > 0 AS resumen_respeta_el_cambio,
       has_function_privilege('tc_app', 'fin.fn_combustible_pasar(bigint,text,text)', 'EXECUTE')
         AND has_function_privilege('tc_app', 'fin.fn_combustible_de_liquidacion(bigint)', 'EXECUTE') AS la_web_la_puede_usar;

COMMIT;
