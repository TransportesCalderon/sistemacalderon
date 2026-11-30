-- =====================================================================================
-- Migración 395 · Cierre con menos de 1 L de diferencia: se aprueba en primera instancia
-- =====================================================================================
-- Pedido (30/11/2026): «los cierres que tengan una diferencia de menos de 1 litro se puedan aprobar en primera instancia
-- justificando los litros del chofer, ya que la diferencia es prácticamente nula».
--
-- Hoy (migración 200): si se descuenta al chofer menos que la diferencia (por ejemplo, se justifica), el cierre lleva dos
-- aprobaciones: la de siempre y la de un gerente habilitado. Con 0,4 L eso es un trámite de más.
--
-- Qué cambia:
--   · parámetro fue.cierre_un_nivel_hasta_l = 1: con una diferencia MENOR a eso, alcanza con la aprobación de siempre
--     (la da otra persona que quien preparó el cierre), aunque se justifique;
--   · fue.fn_aprobar_cierre: con esa diferencia, no pide la segunda aprobación (cambio por texto exacto);
--   · fue.fn_segundo_nivel_cierre (lo que muestra la pantalla): con esa diferencia dice que no hace falta.
-- Sigue igual: hay que decidir la diferencia (justificar con motivo y evidencia, o descontar); de 1 L en adelante, dos
-- aprobaciones como hasta hoy. No cambia web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fue.cierre_un_nivel_hasta_l', '1'::jsonb,
       'Migración 395: un cierre con una diferencia menor a estos litros se aprueba con una sola aprobación aunque no se descuente todo (justificado).'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fue.cierre_un_nivel_hasta_l');

-- ------------------------------------------------------------------ 1 · aprobar
DO $a$
DECLARE
    v_def text := pg_get_functiondef('fue.fn_aprobar_cierre(bigint,integer)'::regprocedure);
    c_ancla CONSTANT text := '    v_desc := round(CASE WHEN cv.decision_diferencia = ''justificar'' THEN 0 ELSE greatest(coalesce((r ->> ''imputable_total_l'')::numeric, 0), 0) END, 1);';
    c_nuevo CONSTANT text := '
    -- Migración 395: con menos de fue.cierre_un_nivel_hasta_l de diferencia alcanza con la aprobación de siempre
    IF v_dif < ref.fn_parametro_num(''fue.cierre_un_nivel_hasta_l'', 1) THEN v_desc := greatest(v_desc, v_dif); END IF;';
BEGIN
    IF position('Migración 395' IN v_def) > 0 THEN
        RAISE NOTICE 'fue.fn_aprobar_cierre ya tiene la 395';
    ELSIF (length(v_def) - length(replace(v_def, c_ancla, ''))) / length(c_ancla) <> 1 THEN
        RAISE EXCEPTION 'fue.fn_aprobar_cierre no tiene el texto esperado: no se aplicó nada (avisá antes de seguir)';
    ELSE
        EXECUTE replace(v_def, c_ancla, c_ancla || c_nuevo);
    END IF;
END $a$;

-- ------------------------------------------------------------------ 2 · lo que muestra la pantalla
DO $b$
DECLARE r record;
BEGIN
    IF to_regprocedure('fue.fn_segundo_nivel_cierre(bigint)') IS NULL THEN
        RAISE NOTICE 'No está fue.fn_segundo_nivel_cierre: la pantalla no cambia';
        RETURN;
    END IF;
    IF pg_get_function_result('fue.fn_segundo_nivel_cierre(bigint)'::regprocedure) <> 'jsonb' THEN
        RAISE NOTICE 'fue.fn_segundo_nivel_cierre no devuelve jsonb: la pantalla no cambia';
        RETURN;
    END IF;
    IF to_regprocedure('fue.fn_segundo_nivel_cierre_sin_395(bigint)') IS NULL THEN
        ALTER FUNCTION fue.fn_segundo_nivel_cierre(bigint) RENAME TO fn_segundo_nivel_cierre_sin_395;
    END IF;
    EXECUTE $f$
    CREATE OR REPLACE FUNCTION fue.fn_segundo_nivel_cierre(p_id bigint)
    RETURNS jsonb
    LANGUAGE plpgsql
    STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $g$
    DECLARE r jsonb := fue.fn_segundo_nivel_cierre_sin_395(p_id);
    BEGIN
        IF r IS NOT NULL AND coalesce((r ->> 'diferencia_l')::numeric, 0) < ref.fn_parametro_num('fue.cierre_un_nivel_hasta_l', 1) THEN
            r := r || jsonb_build_object('requiere', false);
        END IF;
        RETURN r;
    END $g$;
    $f$;
    COMMENT ON FUNCTION fue.fn_segundo_nivel_cierre(bigint) IS
        'Migración 395: envoltorio. Con menos de fue.cierre_un_nivel_hasta_l de diferencia no hace falta la segunda aprobación.';
    -- Mismos permisos que la anterior
    REVOKE ALL ON FUNCTION fue.fn_segundo_nivel_cierre(bigint) FROM PUBLIC;
    FOR r IN SELECT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'fue.fn_segundo_nivel_cierre_sin_395(bigint)'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_segundo_nivel_cierre(bigint) TO %I', pg_get_userbyid(r.grantee));
    END LOOP;
END $b$;

COMMIT;

SELECT 'Migración 395 aplicada: los cierres con menos de 1 L de diferencia se aprueban con una sola aprobación' AS resultado;
