-- =====================================================================================
-- Migración 438 · La orden de pago va en la moneda de la deuda del proveedor
-- =====================================================================================
-- Caso (04/12/2026): QA Gestión salía dos veces en la cuenta corriente de proveedores: una fila en ARS (sus facturas y
-- remitos) y otra en CLP con 4 órdenes de pago «a cuenta» (OP-000033 a 36, pagadas por Vita el 01/12). Se registraron en
-- la moneda de la cuenta de la que salió la plata (Vita, CLP) en vez de la moneda de la deuda (ARS): quedaron como saldo
-- a favor en pesos chilenos y no cancelaron ninguna factura.
-- Ahora fin.fn_registrar_orden_pago (o fin.fn_registrar_orden_pago_sin_tarjeta, si está la 376 de la tarjeta prepaga: la que
-- hace la orden de verdad; la usan la pantalla, «Pagar varias cuotas» y los scripts) frena si el
-- proveedor tiene deuda (facturas sin pagar o remitos sin facturar) solo en otra moneda:
--   «QA Gestion SA tiene la deuda en ARS: hacé la orden de pago en ARS. Si la plata sale de una cuenta en CLP, escribí
--    cuántos ARS se cancelaron.»
-- Un anticipo a propósito en otra moneda se puede hacer igual con «otra_moneda_a_cuenta: true» (la web no lo manda).
-- Arreglo con ancla (saca los \r antes de buscar). No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $p$
DECLARE
    -- Con la 376 la orden la hace la «_sin_tarjeta» (la otra es un envoltorio); sin la 376, la original
    v_fn regprocedure := coalesce(to_regprocedure('fin.fn_registrar_orden_pago_sin_tarjeta(jsonb)'), to_regprocedure('fin.fn_registrar_orden_pago(jsonb)'));
    d text;
    v_ancla text := E'    IF v_moneda = cd.moneda THEN\n        v_deuda := v_monto;';
    v_bloque text := $b$    -- Migración 438: la orden de pago va en la moneda de la deuda del proveedor
    DECLARE m438_monedas text[];
    BEGIN
        IF NOT coalesce((p_datos ->> 'otra_moneda_a_cuenta')::boolean, false) THEN
            SELECT array_agg(DISTINCT x.moneda ORDER BY x.moneda) INTO m438_monedas FROM (
                SELECT g.moneda::text AS moneda FROM fin.gasto g
                 WHERE g.proveedor_id = v_prov AND g.estado = 'vigente' AND g.eliminado_en IS NULL AND fin.fn_saldo_gasto(g.id) > 0
                UNION ALL
                SELECT c.moneda::text FROM fue.carga_combustible c JOIN mae.estacion_servicio e ON e.id = c.estacion_id
                 WHERE fin.fn_proveedor_de_carga(e.id, c.medio_pago) = v_prov AND c.estado_validacion <> 'anulada' AND c.eliminado_en IS NULL
                   AND NOT EXISTS (SELECT 1 FROM fin.gasto_carga gc WHERE gc.carga_id = c.id)
                   AND (fin.fn_medio_de_carga(c.medio_pago, fin.fn_proveedor_de_carga(e.id, c.medio_pago))).tipo = 'factura_posterior') x;
            IF cardinality(m438_monedas) > 0 AND NOT (v_moneda = ANY (m438_monedas)) THEN
                RAISE EXCEPTION '% tiene la deuda en %: hacé la orden de pago en %.%', v_nom, array_to_string(m438_monedas, ' y '), m438_monedas[1],
                      CASE WHEN cd.moneda <> m438_monedas[1] THEN format(' Si la plata sale de una cuenta en %s, escribí cuántos %s se cancelaron.', cd.moneda, m438_monedas[1]) ELSE '' END
                      USING ERRCODE = '22023';
            END IF;
        END IF;
    END;
$b$;
BEGIN
    IF v_fn IS NULL THEN RAISE EXCEPTION 'Faltan las órdenes de pago (migración 281): avisar antes de seguir'; END IF;
    d := replace(pg_get_functiondef(v_fn), E'\r', '');
    IF position('Migración 438' IN d) > 0 THEN RETURN; END IF;
    IF (length(d) - length(replace(d, v_ancla, ''))) / length(v_ancla) <> 1 THEN
        RAISE EXCEPTION '% no es la que esperaba: avisar antes de seguir', v_fn;
    END IF;
    EXECUTE replace(d, v_ancla, v_bloque || v_ancla);
END $p$;

COMMIT;

SELECT 'migración 438 aplicada' AS que,
       position('Migración 438' IN pg_get_functiondef(coalesce(to_regprocedure('fin.fn_registrar_orden_pago_sin_tarjeta(jsonb)'),
                                                               to_regprocedure('fin.fn_registrar_orden_pago(jsonb)')))) > 0 AS frena_otra_moneda;
