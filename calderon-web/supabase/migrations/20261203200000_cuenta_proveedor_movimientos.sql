-- =====================================================================================
-- Migración 417 · Cuenta corriente del proveedor como en un ERP, y la factura de combustible con sus remitos
-- =====================================================================================
-- Pedido (03/12/2026): «sigue sin parecerse a un ERP el tema de las cuentas de los proveedores, necesito la opción de ver
-- movimientos. Que la cuenta cte me de la opción de ver remitos, o solo facturas. Quiero cargar la factura de combustible
-- y no me deja poner qué remitos entraron».
--   · fin.fn_cuenta_proveedor_movimientos(proveedor, moneda, desde, hasta, remitos): el mayor del proveedor por fecha:
--     saldo anterior, cada factura (debe), pago y orden de pago (haber) con el saldo después de cada una, totales del
--     período y saldo final. Con remitos = true agrega las cargas de combustible del período (cuenta corriente) como
--     renglones informativos: no suman al saldo (migración 407) y dicen en qué factura entraron o si están sin factura.
--     Los montos y el saldo son los mismos de fin.fn_cuenta_proveedor (facturas, pagos sobre una factura, órdenes de pago).
--   · fin.fn_guardar_gasto_con_cargas(datos, pago, cargas): guarda una factura nueva (de cuenta corriente o al contado) y
--     le vincula los remitos (cargas) en la misma transacción: si un remito no corresponde, no se guarda nada.
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_cuenta_proveedor(bigint,text)') IS NULL OR to_regprocedure('fin.fn_vincular_cargas(bigint,bigint[])') IS NULL
       OR to_regprocedure('fin.fn_orden_pago_disponible(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Faltan la cuenta corriente de proveedores (migración 281) o las cargas de la factura: avisar antes de seguir';
    END IF;
    IF to_regprocedure('fin.fn_guardar_gasto_contado(jsonb,jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 406 (20261202220000_gasto_al_contado.sql): correla antes';
    END IF;
END $v$;

-- ── 1 · El mayor del proveedor, por fecha ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fin.fn_cuenta_proveedor_movimientos(p_proveedor bigint, p_moneda text, p_desde date DEFAULT NULL, p_hasta date DEFAULT NULL,
                                                              p_remitos boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_mon text := upper(coalesce(nullif(btrim(p_moneda), ''), 'CLP'));
    v_hasta date := coalesce(p_hasta, mae.fn_hoy());
    v_desde date := coalesce(p_desde, date_trunc('month', coalesce(p_hasta, mae.fn_hoy()))::date - interval '2 months');
    v_ant numeric;
BEGIN
    PERFORM fin.fn_exigir_lectura_finanzas();
    IF p_proveedor IS NULL OR NOT EXISTS (SELECT 1 FROM mae.proveedor WHERE id = p_proveedor) THEN
        RAISE EXCEPTION 'El proveedor no existe' USING ERRCODE = 'P0002';
    END IF;
    IF v_hasta < v_desde THEN RAISE EXCEPTION 'Elegí bien el período: «desde» va antes que «hasta»' USING ERRCODE = '22023'; END IF;
    IF v_hasta - v_desde > 3660 THEN RAISE EXCEPTION 'El período puede ser de hasta 10 años' USING ERRCODE = '22023'; END IF;

    RETURN (
        WITH mov AS (
            -- facturas (debe)
            SELECT g.fecha, 1 AS orden, g.id AS ref, 'factura'::text AS tipo, g.numero,
                   coalesce(nullif(g.numero_documento, '') || ' · ', '') || g.descripcion AS detalle, g.total AS debe, 0::numeric AS haber,
                   g.vence, fin.fn_saldo_gasto(g.id) AS pendiente, NULL::text AS cuenta, g.id AS gasto_id, NULL::bigint AS orden_pago_id,
                   (SELECT count(*) FROM fin.gasto_carga gc WHERE gc.gasto_id = g.id) AS remitos
              FROM fin.gasto g
             WHERE g.proveedor_id = p_proveedor AND g.moneda = v_mon AND g.estado = 'vigente' AND g.eliminado_en IS NULL AND g.fecha <= v_hasta
            UNION ALL
            -- pagos hechos directo sobre una factura (haber)
            SELECT m.fecha, 2, m.id, 'pago', m.numero, 'Pago de ' || g.numero || coalesce(' · ' || nullif(g.numero_documento, ''), ''), 0, m.monto_documento,
                   NULL, NULL, cd.nombre, g.id, NULL, NULL
              FROM fin.movimiento m JOIN fin.gasto g ON g.id = m.gasto_id JOIN fin.cuenta_dinero cd ON cd.id = m.cuenta_dinero_id
             WHERE m.tipo = 'pago' AND m.estado = 'vigente' AND m.eliminado_en IS NULL AND m.fecha <= v_hasta
               AND g.proveedor_id = p_proveedor AND g.moneda = v_mon AND g.estado = 'vigente' AND g.eliminado_en IS NULL
            UNION ALL
            -- órdenes de pago (haber)
            SELECT o.fecha, 3, o.id, 'orden_pago', o.numero,
                   coalesce(o.observacion, 'Orden de pago') || coalesce(' · aplicada a ' || (SELECT string_agg(g.numero, ', ' ORDER BY g.numero)
                       FROM fin.orden_pago_aplicacion a JOIN fin.gasto g ON g.id = a.gasto_id WHERE a.orden_pago_id = o.id), ''),
                   0, o.monto, NULL, fin.fn_orden_pago_disponible(o.id), cd.nombre, NULL, o.id, NULL
              FROM fin.orden_pago o JOIN fin.cuenta_dinero cd ON cd.id = o.cuenta_dinero_id
             WHERE o.proveedor_id = p_proveedor AND o.moneda = v_mon AND o.estado = 'vigente' AND o.fecha <= v_hasta),
        ant AS (SELECT coalesce(sum(debe - haber), 0) AS s FROM mov WHERE fecha < v_desde),
        per AS (SELECT mov.*, (SELECT s FROM ant) + sum(debe - haber) OVER (ORDER BY fecha, orden, ref) AS saldo FROM mov WHERE fecha >= v_desde),
        -- remitos: cargas de combustible en cuenta corriente de este proveedor (no suman al saldo)
        rem AS (
            SELECT (c.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date AS fecha, c.id, c.litros, coalesce(c.importe_original, 0) AS importe,
                   e.nombre || coalesce(' · ' || cm.patente, '') || ' · ' || translate(to_char(c.litros, 'FM999G990D00'), ',.', '.,') || ' L' AS detalle,
                   (SELECT string_agg(dc.numero_documento, ', ') FROM fue.documento_carga dc WHERE dc.carga_id = c.id AND dc.numero_documento IS NOT NULL) AS guia,
                   g.id AS gasto_id, g.numero AS factura, g.numero_documento AS factura_documento
              FROM fue.carga_combustible c JOIN mae.estacion_servicio e ON e.id = c.estacion_id LEFT JOIN mae.camion cm ON cm.id = c.camion_id
              LEFT JOIN fin.gasto_carga gc ON gc.carga_id = c.id
              LEFT JOIN fin.gasto g ON g.id = gc.gasto_id AND g.estado = 'vigente' AND g.eliminado_en IS NULL
             WHERE p_remitos AND fin.fn_proveedor_de_carga(e.id, c.medio_pago) = p_proveedor AND c.moneda = v_mon
               AND c.estado_validacion <> 'anulada' AND c.eliminado_en IS NULL
               AND (fin.fn_medio_de_carga(c.medio_pago, fin.fn_proveedor_de_carga(e.id, c.medio_pago))).tipo = 'factura_posterior'
               AND (c.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date BETWEEN v_desde AND v_hasta),
        filas AS (
            SELECT fecha, orden, ref, jsonb_build_object('tipo', tipo, 'id', ref, 'fecha', fecha, 'numero', numero, 'detalle', detalle,
                       'debe', debe, 'haber', haber, 'saldo', saldo, 'vence', vence, 'pendiente', pendiente, 'cuenta', cuenta,
                       'gasto_id', gasto_id, 'orden_pago_id', orden_pago_id, 'remitos', remitos) AS j
              FROM per
            UNION ALL
            -- el remito va justo antes de las facturas del mismo día; lleva el saldo del renglón anterior (no lo cambia)
            SELECT r.fecha, 0, r.id, jsonb_build_object('tipo', 'remito', 'id', r.id, 'fecha', r.fecha, 'numero', coalesce(r.guia, 'Carga ' || r.id),
                       'detalle', r.detalle, 'debe', 0, 'haber', 0, 'importe', r.importe, 'gasto_id', r.gasto_id, 'factura', r.factura,
                       'factura_documento', r.factura_documento,
                       'saldo', coalesce((SELECT p.saldo FROM per p WHERE (p.fecha, p.orden, p.ref) < (r.fecha, 0, r.id) ORDER BY p.fecha DESC, p.orden DESC, p.ref DESC LIMIT 1),
                                         (SELECT s FROM ant)))
              FROM rem r)
        SELECT jsonb_build_object(
            'proveedor_id', p_proveedor, 'proveedor', (SELECT razon_social FROM mae.proveedor WHERE id = p_proveedor), 'moneda', v_mon,
            'desde', v_desde, 'hasta', v_hasta, 'con_remitos', p_remitos,
            'saldo_anterior', (SELECT s FROM ant),
            'debe', coalesce((SELECT sum(debe) FROM per), 0), 'haber', coalesce((SELECT sum(haber) FROM per), 0),
            'saldo_final', (SELECT s FROM ant) + coalesce((SELECT sum(debe - haber) FROM per), 0),
            'remitos', jsonb_build_object('cantidad', (SELECT count(*) FROM rem), 'importe', coalesce((SELECT sum(importe) FROM rem), 0),
                                          'sin_factura', (SELECT count(*) FROM rem WHERE gasto_id IS NULL),
                                          'sin_factura_importe', coalesce((SELECT sum(importe) FROM rem WHERE gasto_id IS NULL), 0)),
            'movimientos', coalesce((SELECT jsonb_agg(j ORDER BY fecha, orden, ref) FROM filas), '[]'::jsonb)));
END $function$;
COMMENT ON FUNCTION fin.fn_cuenta_proveedor_movimientos(bigint, text, date, date, boolean) IS
    'Migración 417: mayor del proveedor por fecha (saldo anterior, debe, haber, saldo), con los remitos de combustible como renglones informativos si se piden.';

-- ── 2 · Factura nueva con sus remitos, todo junto ──────────────────────────────────────
CREATE OR REPLACE FUNCTION fin.fn_guardar_gasto_con_cargas(p_datos jsonb, p_pago jsonb, p_cargas bigint[])
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_id bigint;
BEGIN
    IF p_pago IS NOT NULL AND jsonb_typeof(p_pago) = 'object' THEN
        v_id := fin.fn_guardar_gasto_contado(p_datos, p_pago);
    ELSE
        v_id := fin.fn_guardar_gasto(NULL, NULL, p_datos);
    END IF;
    IF cardinality(coalesce(p_cargas, '{}')) > 0 THEN
        IF nullif(p_datos ->> 'proveedor_id', '') IS NULL THEN
            RAISE EXCEPTION 'Para poner los remitos de la factura, elegí el proveedor' USING ERRCODE = '22023';
        END IF;
        PERFORM fin.fn_vincular_cargas(v_id, p_cargas);
    END IF;
    RETURN v_id;
END $function$;
COMMENT ON FUNCTION fin.fn_guardar_gasto_con_cargas(jsonb, jsonb, bigint[]) IS
    'Migración 417: guarda una factura nueva (cuenta corriente o al contado) y le vincula los remitos (cargas) en la misma transacción.';

-- ── Permisos: los mismos que la cuenta del proveedor y que guardar un gasto ───────────────
REVOKE ALL ON FUNCTION fin.fn_cuenta_proveedor_movimientos(bigint, text, date, date, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION fin.fn_guardar_gasto_con_cargas(jsonb, jsonb, bigint[]) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname IN ('authenticated', 'service_role')) LOOP
        IF has_function_privilege(r.rolname, 'fin.fn_cuenta_proveedor(bigint,text)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_cuenta_proveedor_movimientos(bigint, text, date, date, boolean) TO %I', r.rolname);
        END IF;
        IF has_function_privilege(r.rolname, 'fin.fn_guardar_gasto(bigint,integer,jsonb)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_guardar_gasto_con_cargas(jsonb, jsonb, bigint[]) TO %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

-- ── Prueba con los datos de la base (solo lee): el saldo final es el mismo que el de la cuenta de siempre ──
DO $t$
DECLARE v_usr bigint; r record; a jsonb; b jsonb;
BEGIN
    SELECT min(ur.usuario_id) INTO v_usr FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id WHERE ur.rol_codigo IN ('finanzas', 'ti') AND u.activo;
    IF v_usr IS NULL THEN RETURN; END IF;
    PERFORM set_config('app.usuario_id', v_usr::text, true);
    FOR r IN SELECT g.proveedor_id, g.moneda FROM fin.gasto g WHERE g.proveedor_id IS NOT NULL AND g.estado = 'vigente' AND g.eliminado_en IS NULL
              GROUP BY 1, 2 ORDER BY count(*) DESC LIMIT 5 LOOP
        a := fin.fn_cuenta_proveedor(r.proveedor_id, r.moneda);
        -- hasta muy adelante: entran también las facturas con fecha futura
        b := fin.fn_cuenta_proveedor_movimientos(r.proveedor_id, r.moneda, DATE '2026-09-01', mae.fn_hoy() + 3000, true);
        IF abs((a ->> 'saldo')::numeric - (b ->> 'saldo_final')::numeric) > 0.01 THEN
            RAISE EXCEPTION 'Prueba: el saldo del proveedor % no coincide (% contra %)', r.proveedor_id, a ->> 'saldo', b ->> 'saldo_final';
        END IF;
    END LOOP;
    PERFORM set_config('app.usuario_id', '', true);
END $t$;

COMMIT;
NOTIFY pgrst, 'reload schema';

SELECT 'migración 417 aplicada' AS que,
       to_regprocedure('fin.fn_cuenta_proveedor_movimientos(bigint,text,date,date,boolean)') IS NOT NULL AS con_movimientos,
       to_regprocedure('fin.fn_guardar_gasto_con_cargas(jsonb,jsonb,bigint[])') IS NOT NULL AS con_remitos_al_cargar;
