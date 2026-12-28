-- =====================================================================================
-- Migración 483 · Objetivos del bono de todos los choferes, para Telemetría (17/12/2026)
-- =====================================================================================
-- Pedido: ver en Telemetría, al lado del Ranking del mes, cómo viene cada chofer con el objetivo del bono por desempeño.
-- Es lo mismo que cada chofer ve en su app («Cómo voy manejando», migración 387, con el objetivo según sus viajes de la
-- 442), pero de todos juntos:
--   · tel.fn_objetivos_bono(): una fila por chofer activo con lo que devuelve tel.fn_manejo_chofer (bono, consumo de los
--     cierres y del motor, faltantes, cuidado y limpieza, ralentí del mes, estilo y consejos).
--     Permisos copiados de fue.fn_ranking_mensual (los que ven el ranking). Solo lee. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $do$
BEGIN
    IF to_regproc('tel.fn_manejo_chofer') IS NULL THEN
        RAISE EXCEPTION 'Falta tel.fn_manejo_chofer (migración 387, «Cómo voy manejando»)';
    END IF;
END $do$;

CREATE OR REPLACE FUNCTION tel.fn_objetivos_bono()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE c record; j jsonb; r jsonb := '[]'::jsonb;
BEGIN
    FOR c IN SELECT ch.id FROM mae.chofer ch
              WHERE ch.eliminado_en IS NULL AND ch.estado = 'activo'
              ORDER BY ops.fn_nombre_chofer(ch.id) LOOP
        BEGIN
            j := tel.fn_manejo_chofer(c.id);
        EXCEPTION WHEN OTHERS THEN
            j := NULL;
        END;
        r := r || jsonb_build_array(jsonb_build_object(
            'chofer_id', c.id,
            'chofer', ops.fn_nombre_chofer(c.id),
            'tractor', (SELECT m.patente FROM mae.camion m WHERE m.id = ops.fn_tractor_de_chofer(c.id)),
            'manejo', j));
    END LOOP;
    RETURN r;
END $function$;
REVOKE ALL ON FUNCTION tel.fn_objetivos_bono() FROM PUBLIC;

DO $do$
DECLARE g record;
BEGIN
    FOR g IN SELECT DISTINCT r.rolname FROM pg_proc p, aclexplode(p.proacl) a JOIN pg_roles r ON r.oid = a.grantee
              WHERE p.pronamespace = 'fue'::regnamespace AND p.proname = 'fn_ranking_mensual'
                AND a.privilege_type = 'EXECUTE' AND r.rolname <> 'postgres' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION tel.fn_objetivos_bono() TO %I', g.rolname);
    END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 483 aplicada' AS que,
       count(*) AS choferes,
       count(*) FILTER (WHERE x -> 'manejo' ->> 'estado' = 'en_camino') AS en_camino,
       count(*) FILTER (WHERE x -> 'manejo' ->> 'estado' = 'cerca') AS cerca,
       count(*) FILTER (WHERE x -> 'manejo' ->> 'estado' = 'lejos') AS lejos,
       count(*) FILTER (WHERE x -> 'manejo' ->> 'estado' = 'faltante') AS con_faltante,
       count(*) FILTER (WHERE x -> 'manejo' IS NULL OR x -> 'manejo' = 'null'::jsonb) AS sin_calculo
  FROM jsonb_array_elements(tel.fn_objetivos_bono()) x;
