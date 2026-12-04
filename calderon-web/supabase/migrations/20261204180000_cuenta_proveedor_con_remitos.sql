-- =====================================================================================
-- Migración 435 · Cuenta corriente del proveedor: el saldo con los remitos (como en un ERP)
-- =====================================================================================
-- Pedido (04/12/2026): «poder ver el saldo con los remitos, porque ya el remito tiene el monto de lo que cuesta, solo que no
-- está facturado. Que el sistema me permita ver las dos cosas: solo facturas y O/P, y si quiero, incluir los remitos (con sus
-- valores). Al final yo necesito ir sabiendo cuánto le estoy debiendo a la estación, por más que no se haya facturado aún.»
--
-- Es el criterio de Odoo / Flexxus («recepciones sin facturar»): con remitos, cada remito suma a la deuda el día de la carga
-- y, cuando llega la factura, la factura suma su total y resta los remitos que trae («remitos que entran en esta factura»).
-- Así la diferencia (IVA, ajustes de precio) queda a la vista y nada se cuenta dos veces.
--   · fin.fn_cuenta_proveedor_movimientos(proveedor, moneda, desde, hasta, remitos): con remitos = true los remitos ya no son
--     informativos: entran al debe y al saldo. Renglón nuevo «remitos_facturados» (haber) en cada factura con remitos.
--     Saldo final con remitos = facturas sin pagar + remitos sin factura − pagado a cuenta. Sin remitos, igual que antes.
--   · El listado de proveedores ya trae los remitos sin factura: la web muestra «Con remitos» = saldo + remitos.
-- No cambia datos ni la contabilidad (cada carga ya tiene su asiento contra «Compras por facturar»). Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_cuenta_proveedor_movimientos(bigint,text,date,date,boolean)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 417 (20261203200000_cuenta_proveedor_movimientos.sql): correla antes';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION fin.fn_cuenta_proveedor_movimientos(p_proveedor bigint, p_moneda text, p_desde date DEFAULT NULL, p_hasta date DEFAULT NULL,
                                                              p_remitos boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
-- Migración 435: con remitos, los remitos suman al saldo y la factura descuenta los que trae
DECLARE
    v_mon text := upper(coalesce(nullif(btrim(p_moneda), ''), 'CLP'));
    v_hasta date := coalesce(p_hasta, mae.fn_hoy());
    v_desde date := coalesce(p_desde, date_trunc('month', coalesce(p_hasta, mae.fn_hoy()))::date - interval '2 months');
    v_rem boolean := coalesce(p_remitos, false);
BEGIN
    PERFORM fin.fn_exigir_lectura_finanzas();
    IF p_proveedor IS NULL OR NOT EXISTS (SELECT 1 FROM mae.proveedor WHERE id = p_proveedor) THEN
        RAISE EXCEPTION 'El proveedor no existe' USING ERRCODE = 'P0002';
    END IF;
    IF v_hasta < v_desde THEN RAISE EXCEPTION 'Elegí bien el período: «desde» va antes que «hasta»' USING ERRCODE = '22023'; END IF;
    IF v_hasta - v_desde > 3660 THEN RAISE EXCEPTION 'El período puede ser de hasta 10 años' USING ERRCODE = '22023'; END IF;

    RETURN (
        WITH rem AS (
            -- remitos: cargas de combustible en cuenta corriente de este proveedor, en esta moneda
            SELECT (c.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date AS fecha, c.id, coalesce(c.importe_original, 0) AS importe,
                   e.nombre || coalesce(' · ' || cm.patente, '') || ' · ' || translate(to_char(c.litros, 'FM999G990D00'), ',.', '.,') || ' L' AS detalle,
                   (SELECT string_agg(dc.numero_documento, ', ') FROM fue.documento_carga dc WHERE dc.carga_id = c.id AND dc.numero_documento IS NOT NULL) AS guia,
                   g.id AS gasto_id, g.numero AS factura, g.numero_documento AS factura_documento, g.fecha AS factura_fecha
              FROM fue.carga_combustible c JOIN mae.estacion_servicio e ON e.id = c.estacion_id LEFT JOIN mae.camion cm ON cm.id = c.camion_id
              LEFT JOIN fin.gasto_carga gc ON gc.carga_id = c.id
              LEFT JOIN fin.gasto g ON g.id = gc.gasto_id AND g.estado = 'vigente' AND g.eliminado_en IS NULL
             WHERE v_rem AND fin.fn_proveedor_de_carga(e.id, c.medio_pago) = p_proveedor AND c.moneda = v_mon
               AND c.estado_validacion <> 'anulada' AND c.eliminado_en IS NULL
               AND (fin.fn_medio_de_carga(c.medio_pago, fin.fn_proveedor_de_carga(e.id, c.medio_pago))).tipo = 'factura_posterior'
               AND (c.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date <= v_hasta),
        mov AS (
            -- remitos (debe; solo con remitos)
            SELECT r.fecha, 0 AS orden, r.id AS ref, 'remito'::text AS tipo, coalesce(r.guia, 'Carga ' || r.id) AS numero, r.detalle,
                   r.importe AS debe, 0::numeric AS haber, NULL::date AS vence, NULL::numeric AS pendiente, NULL::text AS cuenta,
                   r.gasto_id, NULL::bigint AS orden_pago_id, NULL::bigint AS remitos, r.importe, r.factura, r.factura_documento
              FROM rem r
            UNION ALL
            -- facturas (debe)
            SELECT g.fecha, 1, g.id, 'factura', g.numero, coalesce(nullif(g.numero_documento, '') || ' · ', '') || g.descripcion, g.total, 0,
                   g.vence, fin.fn_saldo_gasto(g.id), NULL, g.id, NULL, (SELECT count(*) FROM fin.gasto_carga gc WHERE gc.gasto_id = g.id), NULL, NULL, NULL
              FROM fin.gasto g
             WHERE g.proveedor_id = p_proveedor AND g.moneda = v_mon AND g.estado = 'vigente' AND g.eliminado_en IS NULL AND g.fecha <= v_hasta
            UNION ALL
            -- los remitos que trae cada factura (haber; solo con remitos): la factura los reemplaza
            SELECT r.factura_fecha, 1, r.gasto_id, 'remitos_facturados', r.factura,
                   count(*) || CASE WHEN count(*) = 1 THEN ' remito que entra' ELSE ' remitos que entran' END || ' en la factura '
                       || coalesce(max(r.factura_documento), r.factura),
                   0, sum(r.importe), NULL, NULL, NULL, r.gasto_id, NULL, count(*), sum(r.importe), r.factura, max(r.factura_documento)
              FROM rem r WHERE r.gasto_id IS NOT NULL AND r.factura_fecha <= v_hasta
             GROUP BY r.gasto_id, r.factura, r.factura_fecha
            UNION ALL
            -- pagos hechos directo sobre una factura (haber)
            SELECT m.fecha, 2, m.id, 'pago', m.numero, 'Pago de ' || g.numero || coalesce(' · ' || nullif(g.numero_documento, ''), ''), 0, m.monto_documento,
                   NULL, NULL, cd.nombre, g.id, NULL, NULL, NULL, NULL, NULL
              FROM fin.movimiento m JOIN fin.gasto g ON g.id = m.gasto_id JOIN fin.cuenta_dinero cd ON cd.id = m.cuenta_dinero_id
             WHERE m.tipo = 'pago' AND m.estado = 'vigente' AND m.eliminado_en IS NULL AND m.fecha <= v_hasta
               AND g.proveedor_id = p_proveedor AND g.moneda = v_mon AND g.estado = 'vigente' AND g.eliminado_en IS NULL
            UNION ALL
            -- órdenes de pago (haber)
            SELECT o.fecha, 3, o.id, 'orden_pago', o.numero,
                   coalesce(o.observacion, 'Orden de pago') || coalesce(' · aplicada a ' || (SELECT string_agg(g.numero, ', ' ORDER BY g.numero)
                       FROM fin.orden_pago_aplicacion a JOIN fin.gasto g ON g.id = a.gasto_id WHERE a.orden_pago_id = o.id), ''),
                   0, o.monto, NULL, fin.fn_orden_pago_disponible(o.id), cd.nombre, NULL, o.id, NULL, NULL, NULL, NULL
              FROM fin.orden_pago o JOIN fin.cuenta_dinero cd ON cd.id = o.cuenta_dinero_id
             WHERE o.proveedor_id = p_proveedor AND o.moneda = v_mon AND o.estado = 'vigente' AND o.fecha <= v_hasta),
        -- el remito facturado va antes de su factura; el «remitos que entran» va justo después de la factura
        ord AS (SELECT mov.*, CASE tipo WHEN 'remitos_facturados' THEN 1.5 ELSE orden END AS o2 FROM mov),
        ant AS (SELECT coalesce(sum(debe - haber), 0) AS s FROM ord WHERE fecha < v_desde),
        per AS (SELECT ord.*, (SELECT s FROM ant) + sum(debe - haber) OVER (ORDER BY fecha, o2, ref, tipo) AS saldo FROM ord WHERE fecha >= v_desde)
        SELECT jsonb_build_object(
            'proveedor_id', p_proveedor, 'proveedor', (SELECT razon_social FROM mae.proveedor WHERE id = p_proveedor), 'moneda', v_mon,
            'desde', v_desde, 'hasta', v_hasta, 'con_remitos', v_rem, 'remitos_suman', true,
            'saldo_anterior', (SELECT s FROM ant),
            'debe', coalesce((SELECT sum(debe) FROM per), 0), 'haber', coalesce((SELECT sum(haber) FROM per), 0),
            'saldo_final', (SELECT s FROM ant) + coalesce((SELECT sum(debe - haber) FROM per), 0),
            -- lo que se debe hoy, separado: facturas (y pagos a cuenta) y remitos todavía sin factura
            'saldo_facturas', coalesce((SELECT sum(debe - haber) FROM ord WHERE tipo NOT IN ('remito', 'remitos_facturados')), 0),
            'remitos', jsonb_build_object('cantidad', (SELECT count(*) FROM rem WHERE fecha >= v_desde), 'importe', coalesce((SELECT sum(importe) FROM rem WHERE fecha >= v_desde), 0),
                                          'sin_factura', (SELECT count(*) FROM rem WHERE gasto_id IS NULL),
                                          'sin_factura_importe', coalesce((SELECT sum(importe) FROM rem WHERE gasto_id IS NULL), 0)),
            'movimientos', coalesce((SELECT jsonb_agg(jsonb_build_object('tipo', tipo, 'id', ref, 'fecha', fecha, 'numero', numero, 'detalle', detalle,
                                        'debe', debe, 'haber', haber, 'saldo', saldo, 'vence', vence, 'pendiente', pendiente, 'cuenta', cuenta,
                                        'gasto_id', gasto_id, 'orden_pago_id', orden_pago_id, 'remitos', remitos, 'importe', importe,
                                        'factura', factura, 'factura_documento', factura_documento)
                                     ORDER BY fecha, o2, ref, tipo) FROM per), '[]'::jsonb)));
END $function$;
COMMENT ON FUNCTION fin.fn_cuenta_proveedor_movimientos(bigint, text, date, date, boolean) IS
    'Migración 435: mayor del proveedor por fecha. Con remitos: los remitos suman a la deuda y cada factura descuenta los que trae (como «recepciones sin facturar» de un ERP).';

-- Prueba (solo lee): para los 5 proveedores con más documentos, sin remitos el saldo es el de siempre y con remitos es
-- ese saldo más los remitos sin factura
DO $t$
DECLARE v_usr bigint; r record; a jsonb; b jsonb; c jsonb;
BEGIN
    SELECT min(ur.usuario_id) INTO v_usr FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id WHERE ur.rol_codigo IN ('finanzas', 'ti') AND u.activo;
    IF v_usr IS NULL THEN RETURN; END IF;
    PERFORM set_config('app.usuario_id', v_usr::text, true);
    FOR r IN SELECT g.proveedor_id, g.moneda FROM fin.gasto g WHERE g.proveedor_id IS NOT NULL AND g.estado = 'vigente' AND g.eliminado_en IS NULL
              GROUP BY 1, 2 ORDER BY count(*) DESC LIMIT 5 LOOP
        a := fin.fn_cuenta_proveedor(r.proveedor_id, r.moneda);
        b := fin.fn_cuenta_proveedor_movimientos(r.proveedor_id, r.moneda, DATE '2026-09-01', mae.fn_hoy() + 3000, false);
        c := fin.fn_cuenta_proveedor_movimientos(r.proveedor_id, r.moneda, DATE '2026-09-01', mae.fn_hoy() + 3000, true);
        IF abs((a ->> 'saldo')::numeric - (b ->> 'saldo_final')::numeric) > 0.01 THEN
            RAISE EXCEPTION 'Prueba: sin remitos el saldo del proveedor % no coincide (% contra %)', r.proveedor_id, a ->> 'saldo', b ->> 'saldo_final';
        END IF;
        IF abs((c ->> 'saldo_final')::numeric - (b ->> 'saldo_final')::numeric - (c #>> '{remitos,sin_factura_importe}')::numeric) > 0.01 THEN
            RAISE EXCEPTION 'Prueba: con remitos el saldo del proveedor % no es el de las facturas más los remitos sin factura', r.proveedor_id;
        END IF;
    END LOOP;
    PERFORM set_config('app.usuario_id', '', true);
END $t$;

COMMIT;
NOTIFY pgrst, 'reload schema';

SELECT 'migración 435 aplicada' AS que,
       position('Migración 435' IN pg_get_functiondef('fin.fn_cuenta_proveedor_movimientos(bigint,text,date,date,boolean)'::regprocedure)) > 0 AS remitos_suman;
