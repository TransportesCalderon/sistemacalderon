-- =====================================================================================
-- Migración 411 · Apartado «Órdenes de pago» (como el de Recibos)
-- =====================================================================================
-- Pedido (03/12/2026): «necesitamos crear un apartado de ordenes de pago, así como existe el de los recibos».
--   · fin.fn_ordenes_pago(desde, hasta): las órdenes de pago del período (por defecto, los últimos 90 días), con el
--     proveedor, de qué cuenta salió y cuánto, a qué facturas o cuotas se aplicó, lo que quedó a cuenta y si está anulada.
-- Solo lectura (anular sigue con fin.fn_anular_orden_pago). No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regclass('fin.orden_pago') IS NULL OR to_regprocedure('fin.fn_orden_pago_disponible(bigint)') IS NULL
       OR to_regprocedure('fin.fn_exigir_lectura_finanzas()') IS NULL THEN
        RAISE EXCEPTION 'Faltan las órdenes de pago (migración 20261119210000): avisar antes de seguir';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION fin.fn_ordenes_pago(p_desde date DEFAULT NULL, p_hasta date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_hasta date := coalesce(p_hasta, mae.fn_hoy()); v_desde date;
BEGIN
    PERFORM fin.fn_exigir_lectura_finanzas();
    v_desde := coalesce(p_desde, v_hasta - 90);
    IF v_hasta < v_desde THEN RAISE EXCEPTION 'Elegí bien el período' USING ERRCODE = '22023'; END IF;
    RETURN coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                   'id', o.id, 'numero', o.numero, 'fecha', o.fecha, 'estado', o.estado, 'motivo_anulacion', o.motivo_anulacion,
                   'proveedor_id', o.proveedor_id, 'proveedor', p.razon_social,
                   'moneda', o.moneda, 'monto', o.monto,
                   'cuenta', cd.nombre, 'cuenta_moneda', cd.moneda, 'salio', m.monto,
                   'observacion', o.observacion,
                   'a_cuenta', CASE WHEN o.estado = 'vigente' THEN fin.fn_orden_pago_disponible(o.id) ELSE 0 END,
                   'conciliado', EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = o.movimiento_id),
                   'aplicaciones', coalesce((
                       SELECT jsonb_agg(jsonb_build_object('gasto_id', g.id, 'numero', g.numero, 'descripcion', g.descripcion,
                                                           'documento', g.numero_documento, 'monto', a.monto, 'interes', g.recargo_de_id IS NOT NULL)
                                        ORDER BY g.recargo_de_id IS NOT NULL, coalesce(g.vence, g.fecha), g.id)
                         FROM fin.orden_pago_aplicacion a JOIN fin.gasto g ON g.id = a.gasto_id
                        WHERE a.orden_pago_id = o.id), '[]'::jsonb))
               ORDER BY o.fecha DESC, o.id DESC)
          FROM fin.orden_pago o
          JOIN mae.proveedor p ON p.id = o.proveedor_id
          JOIN fin.cuenta_dinero cd ON cd.id = o.cuenta_dinero_id
          LEFT JOIN fin.movimiento m ON m.id = o.movimiento_id
         WHERE o.fecha BETWEEN v_desde AND v_hasta), '[]'::jsonb);
END $function$;
COMMENT ON FUNCTION fin.fn_ordenes_pago(date, date) IS
    'Migración 411: órdenes de pago del período (por defecto, últimos 90 días) con proveedor, cuenta, lo que salió, a qué facturas se aplicó y lo que quedó a cuenta.';

REVOKE ALL ON FUNCTION fin.fn_ordenes_pago(date, date) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname = 'authenticated') LOOP
        IF has_function_privilege(r.rolname, 'fin.fn_orden_pago_disponible(bigint)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_ordenes_pago(date, date) TO %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 411 aplicada' AS que,
       (SELECT count(*) FROM fin.orden_pago WHERE fecha >= mae.fn_hoy() - 90) AS ordenes_ultimos_90_dias;
