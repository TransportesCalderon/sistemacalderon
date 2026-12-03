-- =====================================================================================
-- Iris 22 · Las lecturas de Iris no se cortan por tiempo (03/12/2026)
-- Síntoma: una pregunta amplia («rentabilidad de la empresa… problema de caja… ¿la estructura es muy grande?») terminó en
--          «canceling statement due to statement timeout».
-- Causa: para responder, Iris pide varias lecturas juntas (proyección, situación financiera, plan de caja, reparto…) y la
--        base las hace todas dentro de una sola consulta. La suma pasó el tiempo máximo de una consulta de la web.
-- Arreglo:
--   1) Las funciones que llama la web para preguntar y para avanzar la respuesta piden más tiempo (55 s) solo para ellas.
--   2) Si las lecturas ya llevan más de ia.asistente_lecturas_seg (35 s), las que faltan no se hacen: Iris recibe el aviso,
--      responde con lo que ya leyó y dice qué le faltó. Una pregunta nunca más queda sin respuesta por una lectura lenta.
-- No toca web.version_base, ni datos, ni lo que ve cada rol. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $guard$
BEGIN
    IF to_regprocedure('ia.fn_respuesta(bigint)') IS NULL OR to_regprocedure('ops.fn_ia_respuesta(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta el asistente (Iris): no se aplicó nada';
    END IF;
END $guard$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'ia.asistente_lecturas_seg', '35'::jsonb,
       'Iris 22 · Segundos que pueden llevar las lecturas de un paso de Iris. Pasado ese tiempo, las que faltan no se hacen y responde con lo que ya leyó.'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'ia.asistente_lecturas_seg');

-- 2) El tope de tiempo dentro del paso (parche con ancla: la función puede tener cambios de otras Iris)
DO $parche$
DECLARE v_def text; v_nuevo text;
    v_ancla constant text := '''resultado'', ia.fn_herramienta(p ->> ''herramienta'', coalesce(p -> ''entrada'', ''{}''))';
BEGIN
    v_def := replace(pg_get_functiondef('ia.fn_respuesta(bigint)'::regprocedure), E'\r', '');
    IF position('ia.asistente_lecturas_seg' IN v_def) = 0 THEN
        v_nuevo := replace(v_def, v_ancla,
            '''resultado'', CASE WHEN clock_timestamp() - statement_timestamp() > make_interval(secs => coalesce(ref.fn_parametro_num(''ia.asistente_lecturas_seg'', 35), 35))
                                      THEN jsonb_build_object(''ok'', false, ''error'', ''Esta lectura no se hizo: las anteriores tardaron demasiado. Respondé con lo que ya leíste y decí qué dato faltó mirar; no la vuelvas a pedir en esta respuesta.'')
                                      ELSE ia.fn_herramienta(p ->> ''herramienta'', coalesce(p -> ''entrada'', ''{}'')) END');
        IF v_nuevo = v_def THEN
            RAISE EXCEPTION 'ia.fn_respuesta cambió: no encontré dónde poner el tope de tiempo. No se aplicó nada';
        END IF;
        EXECUTE v_nuevo;
    END IF;
END $parche$;

-- 1) Más tiempo solo para estas funciones (la web lo aplica al llamarlas)
DO $tiempo$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['ops.fn_ia_respuesta(bigint)', 'ops.fn_ia_preguntar(text,bigint,text)', 'ia.fn_respuesta(bigint)', 'ia.fn_preguntar(text,bigint,text)'] LOOP
        IF to_regprocedure(f) IS NOT NULL THEN
            EXECUTE format('ALTER FUNCTION %s SET statement_timeout = ''55s''', f);
        END IF;
    END LOOP;
END $tiempo$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: las cuatro funciones con «statement_timeout=55s» y «tope de lecturas = sí»
SELECT p.oid::regprocedure::text AS funcion,
       (SELECT c FROM unnest(p.proconfig) c WHERE c LIKE 'statement_timeout%') AS tiempo,
       CASE WHEN position('ia.asistente_lecturas_seg' IN pg_get_functiondef('ia.fn_respuesta(bigint)'::regprocedure)) > 0 THEN 'sí' ELSE 'no' END AS "tope de lecturas"
  FROM pg_proc p
 WHERE p.oid IN (to_regprocedure('ops.fn_ia_respuesta(bigint)'), to_regprocedure('ops.fn_ia_preguntar(text,bigint,text)'),
                 to_regprocedure('ia.fn_respuesta(bigint)'), to_regprocedure('ia.fn_preguntar(text,bigint,text)'))
 ORDER BY 1;
