-- Iris 25b · Permisos de los partes: que la web pueda leerlos
-- La Iris 25 copió los permisos del informe de los lunes y a la web no le alcanzaron (la_web_la_puede_usar = false).
-- Acá se suman los de las conversaciones de Iris (Iris 23), que la web sí usa. Solo agrega permisos: no quita ninguno ni toca datos.
-- Se puede correr más de una vez.
-- Resultado esperado: una fila «iris 25b aplicada | la_web_la_puede_usar = true».

BEGIN;

DO $g$
DECLARE par text[]; r record;
BEGIN
    IF to_regprocedure('ops.fn_ia_partes()') IS NULL THEN
        RAISE EXCEPTION 'Falta la Iris 25 (partes por área): correrla antes';
    END IF;
    IF to_regprocedure('ops.fn_ia_conversacion(bigint)') IS NULL OR to_regprocedure('ia.fn_conversacion(bigint)') IS NULL THEN
        RAISE EXCEPTION 'No están las funciones de las conversaciones de Iris de las que se copian los permisos: avisar antes de seguir';
    END IF;
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['ops.fn_ia_partes()', 'ops.fn_ia_conversacion(bigint)'],
        ['ops.fn_ia_parte_revisar(text)', 'ops.fn_ia_conversacion(bigint)'],
        ['ia.fn_partes()', 'ia.fn_conversacion(bigint)'],
        ['ia.fn_parte_generar(text,boolean)', 'ia.fn_conversacion(bigint)']] LOOP
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

SELECT 'iris 25b aplicada' AS resultado,
       has_function_privilege('authenticated', 'ops.fn_ia_partes()', 'EXECUTE')
       AND has_function_privilege('authenticated', 'ia.fn_partes()', 'EXECUTE')
       AND has_function_privilege('authenticated', 'ops.fn_ia_parte_revisar(text)', 'EXECUTE')
       AND has_function_privilege('authenticated', 'ia.fn_parte_generar(text,boolean)', 'EXECUTE') AS la_web_la_puede_usar,
       (SELECT string_agg(DISTINCT x.grantee::regrole::text, ', ') FROM pg_proc p, aclexplode(p.proacl) x
         WHERE p.oid = 'ops.fn_ia_partes()'::regprocedure AND x.grantee <> 0) AS roles_con_permiso;

COMMIT;
