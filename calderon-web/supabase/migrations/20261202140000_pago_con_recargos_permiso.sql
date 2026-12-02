-- =====================================================================================
-- Migración 402 · Pagar con recargos (interés por mora, cobranza, otros): «No tenés permiso para esta acción»
-- =====================================================================================
-- Al registrar un pago tildando «Se pagó con atraso» la web mostraba «No tenés permiso para esta acción».
-- Causa: fin.fn_pagar_gasto_con_recargos (migración 20261117190000) se creó sin SECURITY DEFINER: corría con el usuario
-- de la web, que no puede usar las funciones internas que llama (fin.fn_exigir_finanzas, fin.fn_registrar_movimiento_interno…).
-- Arreglo: que corra como el resto de las funciones de Finanzas. Los controles siguen iguales (Finanzas o TI, lo valida la base).
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_pagar_gasto_con_recargos(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 20261117190000_pago_con_recargos.sql: avisar antes de seguir';
    END IF;
END $v$;

ALTER FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) OWNER TO postgres;
ALTER FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) SECURITY DEFINER;

-- Los mismos roles que pueden registrar un pago
REVOKE ALL ON FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname = 'authenticated')
                AND has_function_privilege(oid, 'fin.fn_registrar_movimiento(jsonb)', 'EXECUTE') LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) TO %I', r.rolname);
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 402 aplicada' AS que,
       CASE WHEN p.prosecdef THEN 'Ya se puede pagar con recargos' ELSE 'NO QUEDÓ: avisar' END AS detalle
  FROM pg_proc p WHERE p.oid = 'fin.fn_pagar_gasto_con_recargos(jsonb)'::regprocedure;
