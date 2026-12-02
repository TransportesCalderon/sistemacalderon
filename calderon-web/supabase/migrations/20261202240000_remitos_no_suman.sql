-- =====================================================================================
-- Migración 407 · Los remitos de combustible no suman a la deuda con la estación
-- =====================================================================================
-- Pedido (02/12/2026): «los remitos de combustible, no deben sumar a la cuenta, ya que después cargo la factura y se suman
-- los montos de las facturas y los remitos y da un monto incorrecto al ver cuánto debemos a la estación».
-- Las cargas en cuenta corriente sin factura (remitos) se sumaban al saldo del proveedor hasta vincularlas a su factura; si
-- la factura se cargaba sin vincularlas, se contaba dos veces. Desde ahora lo que se debe es solo lo facturado:
--   · fin.fn_cuenta_proveedor: los remitos ya no aparecen como movimientos ni suman al saldo.
--   · fin.fn_cuenta_proveedores: el saldo es facturas sin pagar − pagado a cuenta (los remitos quedan como dato aparte).
--   · fin.fn_cuenta_estaciones: el total es lo facturado sin pagar (los remitos quedan como dato aparte).
-- No toca la contabilidad ni el Planificador de caja. No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.fn_parchar(p_fn regprocedure, p_ancla text, p_nuevo text, p_marca text)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE v_def text := pg_get_functiondef(p_fn);
BEGIN
    IF position(p_marca IN v_def) > 0 THEN RETURN; END IF;
    IF (length(v_def) - length(replace(v_def, p_ancla, ''))) / length(p_ancla) <> 1 THEN
        RAISE EXCEPTION '% no es la que esperaba (no encontré «%»): avisar antes de seguir', p_fn, left(p_ancla, 70);
    END IF;
    EXECUTE replace(v_def, p_ancla, p_nuevo);
END $fn$;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_cuenta_proveedor(bigint, text)') IS NULL OR to_regprocedure('fin.fn_cuenta_proveedores()') IS NULL
       OR to_regprocedure('fin.fn_cuenta_estaciones()') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de la cuenta de proveedores y estaciones: avisar antes de seguir';
    END IF;
END $v$;

SELECT pg_temp.fn_parchar('fin.fn_cuenta_proveedor(bigint, text)'::regprocedure,
    $a$AND NOT EXISTS (SELECT 1 FROM fin.gasto_carga gc WHERE gc.carga_id = c.id)),$a$,
    $a$AND NOT EXISTS (SELECT 1 FROM fin.gasto_carga gc WHERE gc.carga_id = c.id)
               AND false /* Migración 407: los remitos no suman, solo las facturas */),$a$,
    'Migración 407');

SELECT pg_temp.fn_parchar('fin.fn_cuenta_proveedores()'::regprocedure,
    $a$'saldo', coalesce(fac.saldo, 0) + coalesce(car.importe, 0) - coalesce(ant.disponible, 0),$a$,
    $a$'saldo', coalesce(fac.saldo, 0) - coalesce(ant.disponible, 0),   -- Migración 407: los remitos no suman$a$,
    'Migración 407');

SELECT pg_temp.fn_parchar('fin.fn_cuenta_estaciones()'::regprocedure,
    $a$'total', x.cargas_importe + x.facturas_saldo)$a$,
    $a$'total', x.facturas_saldo /* Migración 407: los remitos no suman */)$a$,
    'Migración 407');

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 407 aplicada' AS que, 'Lo que se debe a cada proveedor y estación es solo lo facturado' AS detalle;
