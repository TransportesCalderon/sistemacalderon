-- =====================================================================================
-- Migración 404 · Anular pagos de cuotas y facturas (con su interés por mora)
-- =====================================================================================
-- Pedido (02/12/2026): «Necesito anular pagos».
-- En Cobros y pagos › Por pagar › cuenta del proveedor, cada pago tiene «Anular» (antes solo se podía desde Bancos).
-- Al anular el pago de una cuota, si ese día se pagó también su interés por mora / cobranza / otros recargos
-- («Se pagó con atraso» o «Pagar las elegidas»), se anulan también esos pagos y esos recargos: la cuota vuelve a quedar
-- por pagar como estaba y la plata vuelve entera a la cuenta.
--   · fin.fn_anular_movimiento: envoltorio (la de antes queda como fin.fn_anular_movimiento_sin_recargos).
-- Mismos controles que antes (Finanzas o TI, con motivo). Todo o nada. No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_anular_movimiento(bigint, text)') IS NULL OR to_regprocedure('fin.fn_anular_gasto(bigint, text)') IS NULL
       OR to_regprocedure('fin.fn_pagado_gasto(bigint, bigint)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de pagos de Finanzas: avisar antes de seguir';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'fin' AND table_name = 'gasto' AND column_name = 'recargo_de_id') THEN
        RAISE EXCEPTION 'Falta la migración 20261117190000_pago_con_recargos.sql: avisar antes de seguir';
    END IF;
    IF to_regprocedure('fin.fn_anular_movimiento_sin_recargos(bigint, text)') IS NULL THEN
        ALTER FUNCTION fin.fn_anular_movimiento(bigint, text) RENAME TO fn_anular_movimiento_sin_recargos;
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION fin.fn_anular_movimiento(p_id bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE m fin.movimiento%ROWTYPE; r record; x record;
BEGIN
    SELECT * INTO m FROM fin.movimiento WHERE id = p_id AND eliminado_en IS NULL;
    PERFORM fin.fn_anular_movimiento_sin_recargos(p_id, p_motivo);
    IF m.tipo <> 'pago' OR m.gasto_id IS NULL THEN RETURN; END IF;
    -- Los recargos (interés por mora, cobranza, otros) de esa cuota pagados el mismo día desde la misma cuenta
    FOR r IN SELECT g.id, g.numero FROM fin.gasto g
              WHERE g.recargo_de_id = m.gasto_id AND g.estado <> 'anulado' AND g.eliminado_en IS NULL AND g.fecha = m.fecha LOOP
        FOR x IN SELECT mm.id FROM fin.movimiento mm
                  WHERE mm.gasto_id = r.id AND mm.tipo = 'pago' AND mm.estado = 'vigente' AND mm.eliminado_en IS NULL
                    AND mm.origen IS NULL AND mm.fecha = m.fecha AND mm.cuenta_dinero_id = m.cuenta_dinero_id LOOP
            PERFORM fin.fn_anular_movimiento_sin_recargos(x.id, btrim(p_motivo) || ' (se anuló el pago de la cuota)');
        END LOOP;
        IF fin.fn_pagado_gasto(r.id) = 0 THEN
            PERFORM fin.fn_anular_gasto(r.id, btrim(p_motivo) || ' (se anuló el pago de la cuota)');
        END IF;
    END LOOP;
END $function$;
COMMENT ON FUNCTION fin.fn_anular_movimiento(bigint, text) IS
    'Migración 404: anula un movimiento; si es el pago de una cuota, anula también los recargos por atraso pagados ese día con la misma cuenta. Finanzas o TI.';

-- Los mismos permisos que la de antes
REVOKE ALL ON FUNCTION fin.fn_anular_movimiento(bigint, text) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname = 'authenticated') LOOP
        IF has_function_privilege(r.rolname, 'fin.fn_anular_movimiento_sin_recargos(bigint, text)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_anular_movimiento(bigint, text) TO %I', r.rolname);
        ELSE
            EXECUTE format('REVOKE ALL ON FUNCTION fin.fn_anular_movimiento(bigint, text) FROM %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 404 aplicada' AS que, 'Los pagos se anulan desde la cuenta del proveedor (con su interés por mora)' AS detalle;
