-- Chofer «de prueba»: sigue activo y con su usuario, pero queda fuera de las liquidaciones.
-- Etapa 1 de 3 (después: telemetría y combustible; finanzas e Iris).
--
--   1. mae.chofer gana la columna es_prueba (por defecto, no).
--   2. mae.fn_chofer_es_prueba(chofer): la pregunta en un solo lugar, para las etapas que siguen.
--   3. «Preparar todas» (fin.fn_choferes_a_preparar y fin.fn_preparar_liquidaciones) saltea a los de prueba.
--   4. fin.fn_preparar_liquidacion no le prepara liquidación a uno de prueba.
--
-- No marca a ningún chofer ni anula liquidaciones: eso va en el script aparte.
-- Se puede correr más de una vez. Resultado esperado: columna «sí» + 3 «puesto» (o «ya estaba»).

ALTER TABLE mae.chofer ADD COLUMN IF NOT EXISTS es_prueba boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN mae.chofer.es_prueba IS
    'Chofer de prueba: sigue activo y con usuario para probar la app, pero no entra en liquidaciones ni en la gestión real.';

CREATE OR REPLACE FUNCTION mae.fn_chofer_es_prueba(p_chofer bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((SELECT c.es_prueba FROM mae.chofer c WHERE c.id = p_chofer), false)
$function$;

-- Mismos permisos que la función vecina ops.fn_nombre_chofer
DO $permisos$
DECLARE a record;
BEGIN
    REVOKE ALL ON FUNCTION mae.fn_chofer_es_prueba(bigint) FROM PUBLIC;
    FOR a IN
        SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
          CROSS JOIN LATERAL aclexplode(p.proacl) x
         WHERE n.nspname = 'ops' AND p.proname = 'fn_nombre_chofer' AND x.privilege_type = 'EXECUTE'
    LOOP
        EXECUTE 'GRANT EXECUTE ON FUNCTION mae.fn_chofer_es_prueba(bigint) TO ' || a.rol;
    END LOOP;
END $permisos$;

DROP TABLE IF EXISTS pg_temp.cambios_chofer_prueba;
CREATE TEMP TABLE cambios_chofer_prueba (orden integer, cambio text, resultado text);

DO $parches$
DECLARE
    c record; v_def text; v_veces integer;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            (1, '«Preparar todas»: lista de choferes', 'fin.fn_choferes_a_preparar(date)'::regprocedure,
                'NOT c.es_prueba',
                'WHERE c.eliminado_en IS NULL AND c.fecha_ingreso <= r.hasta',
                'WHERE c.eliminado_en IS NULL AND NOT c.es_prueba AND c.fecha_ingreso <= r.hasta'),
            (2, '«Preparar todas»: la que prepara en la base', 'fin.fn_preparar_liquidaciones(date)'::regprocedure,
                'NOT c.es_prueba',
                'WHERE c.eliminado_en IS NULL AND c.fecha_ingreso <= r.hasta',
                'WHERE c.eliminado_en IS NULL AND NOT c.es_prueba AND c.fecha_ingreso <= r.hasta'),
            (3, 'Preparar una liquidación: no a un chofer de prueba', 'fin.fn_preparar_liquidacion(bigint,date)'::regprocedure,
                'fn_chofer_es_prueba',
                'v_liq := fin.fn_preparar_liquidacion_sin_pasos(p_chofer, p_periodo);',
                'IF mae.fn_chofer_es_prueba(p_chofer) THEN RAISE EXCEPTION ''Es un chofer de prueba: no se le prepara liquidación'' USING ERRCODE = ''55000''; END IF;'
                || E'\n    v_liq := fin.fn_preparar_liquidacion_sin_pasos(p_chofer, p_periodo);')
        ) AS t(orden, cambio, fn, marca, ancla, nuevo)
        ORDER BY 1
    LOOP
        v_def := replace(pg_get_functiondef(c.fn), E'\r', '');
        IF position(c.marca IN v_def) > 0 THEN
            INSERT INTO cambios_chofer_prueba VALUES (c.orden, c.cambio, 'ya estaba');
            CONTINUE;
        END IF;
        v_veces := (length(v_def) - length(replace(v_def, c.ancla, ''))) / length(c.ancla);
        IF v_veces <> 1 THEN
            RAISE EXCEPTION 'Cambio % (%): la línea que busco aparece % veces en % y tiene que aparecer una sola. No se cambió nada.',
                c.orden, c.cambio, v_veces, c.fn;
        END IF;
        EXECUTE replace(v_def, c.ancla, c.nuevo);
        INSERT INTO cambios_chofer_prueba VALUES (c.orden, c.cambio, 'puesto');
    END LOOP;
END $parches$;

SELECT 0 AS orden, 'Columna es_prueba en mae.chofer' AS cambio,
       CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_schema = 'mae' AND table_name = 'chofer' AND column_name = 'es_prueba') THEN 'sí' ELSE 'NO' END AS resultado
UNION ALL
SELECT orden, cambio, resultado FROM cambios_chofer_prueba
ORDER BY 1;
