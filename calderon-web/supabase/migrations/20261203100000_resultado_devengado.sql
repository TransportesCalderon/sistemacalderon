-- =====================================================================================
-- Migración 408 · El resultado por lo devengado (no por lo pagado)
-- =====================================================================================
-- Pedido (03/12/2026): «El resultado del ejercicio debe ser por el principio de devengado… Si yo lo pago en diciembre, algo
-- de noviembre, no me tiene que afectar al resultado de diciembre… estamos duplicando los costos».
--
-- El estado de resultados, el tablero de Finanzas y los informes salen de los asientos. Hay dos casos que caían en el mes
-- del pago o del papel en vez del mes en que se produjo el costo:
--   1) «Otro egreso» (u «otro ingreso») cargado directo a una cuenta de costo o gasto (por ejemplo, al conciliar la cartola):
--      va al mes del pago. Si además ese costo ya estaba como gasto, se cuenta dos veces.
--   2) Un gasto cuyo documento tiene fecha de un mes posterior al costo (la factura de noviembre que llega en diciembre).
--
-- Arreglo:
--   · «Mes al que corresponde» (devengado) en gastos y en otros egresos/ingresos. Si es un mes anterior al del documento o del
--     pago, el costo va a ESE mes (asiento de devengo al último día del mes, contra «Costos y gastos devengados por pagar») y
--     el documento o el pago solo cancela esa deuda: no vuelve a tocar el resultado.
--   · «Era el pago de un gasto»: un otro egreso que en realidad pagó un gasto ya cargado pasa a ser el pago de ese gasto
--     (deja de ser costo; se arregla el doble conteo). Mantiene el número, la cuenta y la conciliación.
--   · fin.fn_revisar_devengado(desde, hasta): lo que cayó al resultado de un mes por pagos directos, con los gastos impagos
--     que podrían ser lo que se pagó. Lo usa Finanzas › Informes.
--   · Nueva cuenta 2.1.x «Costos y gastos devengados por pagar» (uso DEVENGADO).
-- La diferencia de cambio del pago sigue en el mes del pago (es de ese mes). No cambia datos existentes. Se puede correr
-- más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_contabilizar_gasto(bigint)') IS NULL AND to_regprocedure('fin.fn_contabilizar_gasto_sin_devengo(bigint)') IS NULL
       OR to_regprocedure('fin.fn_contabilizar_movimiento(bigint)') IS NULL AND to_regprocedure('fin.fn_contabilizar_movimiento_sin_devengo(bigint)') IS NULL
       OR to_regprocedure('fin.fn_guardar_gasto(bigint, integer, jsonb)') IS NULL AND to_regprocedure('fin.fn_guardar_gasto_sin_devengo(bigint, integer, jsonb)') IS NULL
       OR to_regprocedure('fin.fn_registrar_movimiento(jsonb)') IS NULL AND to_regprocedure('fin.fn_registrar_movimiento_sin_devengo(jsonb)') IS NULL
       OR to_regprocedure('fin.fn_gasto(bigint)') IS NULL AND to_regprocedure('fin.fn_gasto_sin_devengo(bigint)') IS NULL
       OR to_regprocedure('fin.fn_grabar_asiento(text, bigint, date, text, jsonb)') IS NULL OR to_regprocedure('fin.fn_saldo_gasto(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de contabilidad de Finanzas: avisar antes de seguir';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION pg_temp.fn_copiar_permisos(p_de regprocedure, p_a regprocedure)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE g text;
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', p_a);
    FOR g IN SELECT r.rolname FROM pg_roles r WHERE NOT r.rolsuper AND (r.rolname LIKE 'tc\_%' OR r.rolname = 'authenticated') LOOP
        IF has_function_privilege(g, p_de, 'EXECUTE') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', p_a, g);
        ELSE EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', p_a, g); END IF;
    END LOOP;
END $fn$;

-- ---------------------------------------------------------------------------------
-- 1 · Cuenta, columnas y orígenes de asiento
-- ---------------------------------------------------------------------------------
DO $c$
DECLARE v_padre smallint; v_cod text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM fin.cuenta_contable WHERE uso = 'DEVENGADO' AND eliminado_en IS NULL) THEN
        SELECT id INTO v_padre FROM fin.cuenta_contable WHERE codigo = '2.1' AND eliminado_en IS NULL;
        IF v_padre IS NULL THEN RAISE EXCEPTION 'Falta la cuenta 2.1 (Pasivo corriente): avisar antes de seguir'; END IF;
        SELECT '2.1.' || lpad((coalesce(max(split_part(codigo, '.', 3)::int), 0) + 1)::text, 2, '0') INTO v_cod
          FROM fin.cuenta_contable WHERE codigo ~ '^2\.1\.[0-9]+$';
        PERFORM set_config('fin.cont_fn', '1', true);
        INSERT INTO fin.cuenta_contable (codigo, nombre, tipo, padre_id, imputable, uso)
        VALUES (v_cod, 'Costos y gastos devengados por pagar', 'pasivo', v_padre, true, 'DEVENGADO');
    END IF;
END $c$;

ALTER TABLE fin.gasto ADD COLUMN IF NOT EXISTS devengado date;
ALTER TABLE fin.movimiento ADD COLUMN IF NOT EXISTS devengado date;
COMMENT ON COLUMN fin.gasto.devengado IS 'Migración 408: mes al que corresponde el costo (1° del mes) cuando es anterior al mes del documento. Vacío = el del documento.';
COMMENT ON COLUMN fin.movimiento.devengado IS 'Migración 408: mes al que corresponde un otro egreso/ingreso (1° del mes) cuando es anterior al del pago. Vacío = el del pago.';
DO $k$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_gasto_devengado') THEN
        ALTER TABLE fin.gasto ADD CONSTRAINT ck_gasto_devengado CHECK (devengado IS NULL OR devengado = date_trunc('month', devengado)::date);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_mv_devengado') THEN
        ALTER TABLE fin.movimiento ADD CONSTRAINT ck_mv_devengado CHECK (devengado IS NULL OR devengado = date_trunc('month', devengado)::date);
    END IF;
END $k$;

ALTER TABLE fin.asiento DROP CONSTRAINT IF EXISTS ck_as_origen;
DO $o$
DECLARE v text[];
BEGIN
    SELECT array_agg(DISTINCT origen) INTO v FROM fin.asiento;
    v := ARRAY['factura','factura_cobro','gasto','movimiento','cargo_chofer','orden_pago','apertura','carga','fondo','liquidacion',
               'liquidacion_pago','servicio','insumo','rodado','depreciacion','devengo_gasto','devengo_movimiento']
         || coalesce((SELECT array_agg(x) FROM unnest(v) x WHERE x NOT IN ('factura','factura_cobro','gasto','movimiento','cargo_chofer','orden_pago','apertura',
              'carga','fondo','liquidacion','liquidacion_pago','servicio','insumo','rodado','depreciacion','devengo_gasto','devengo_movimiento')), '{}');
    EXECUTE format('ALTER TABLE fin.asiento ADD CONSTRAINT ck_as_origen CHECK (origen = ANY (%L::text[]))', v);
END $o$;

-- ---------------------------------------------------------------------------------
-- 2 · Pasar el costo al mes en que se devengó (interna)
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_aplicar_devengo(p_origen text, p_id bigint, p_mes date, p_fecha date)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE a fin.asiento%ROWTYPE; v_dev smallint; v_dif smallint; v_princ jsonb; v_devengo jsonb; v_res numeric;
BEGIN
    IF p_mes IS NULL OR p_fecha IS NULL OR p_mes >= date_trunc('month', p_fecha)::date THEN
        PERFORM fin.fn_grabar_asiento('devengo_' || p_origen, p_id, current_date, '', '[]');
        RETURN;
    END IF;
    SELECT * INTO a FROM fin.asiento WHERE origen = p_origen AND origen_id = p_id;
    IF NOT FOUND THEN
        PERFORM fin.fn_grabar_asiento('devengo_' || p_origen, p_id, current_date, '', '[]');
        RETURN;
    END IF;
    v_dev := fin.fn_cuenta_uso('DEVENGADO');
    v_dif := fin.fn_cuenta_uso('DIF_CAMBIO');
    -- Las líneas de resultado (menos la diferencia de cambio) pasan al devengo; en el documento o el pago van contra la deuda
    SELECT jsonb_agg(CASE WHEN c.tipo IN ('ingreso', 'costo', 'gasto') AND c.id <> v_dif
                          THEN fin.fn_linea(v_dev, l.debe, l.haber, l.detalle, l.camion_id, l.tercero_tipo, l.tercero_id)
                          ELSE fin.fn_linea(l.cuenta_id, l.debe, l.haber, l.detalle, l.camion_id, l.tercero_tipo, l.tercero_id) END ORDER BY l.id),
           jsonb_agg(fin.fn_linea(l.cuenta_id, l.debe, l.haber, l.detalle, l.camion_id, l.tercero_tipo, l.tercero_id) ORDER BY l.id)
               FILTER (WHERE c.tipo IN ('ingreso', 'costo', 'gasto') AND c.id <> v_dif),
           coalesce(sum(l.debe - l.haber) FILTER (WHERE c.tipo IN ('ingreso', 'costo', 'gasto') AND c.id <> v_dif), 0)
      INTO v_princ, v_devengo, v_res
      FROM fin.asiento_linea l JOIN fin.cuenta_contable c ON c.id = l.cuenta_id
     WHERE l.asiento_id = a.id AND c.id <> v_dev;
    IF v_devengo IS NULL THEN
        PERFORM fin.fn_grabar_asiento('devengo_' || p_origen, p_id, current_date, '', '[]');
        RETURN;
    END IF;
    -- Ya pasado (vuelve a pasar por acá cuando se contabiliza otra vez): las líneas contra la deuda quedan como están
    v_princ := v_princ || coalesce((SELECT jsonb_agg(fin.fn_linea(l.cuenta_id, l.debe, l.haber, l.detalle, l.camion_id, l.tercero_tipo, l.tercero_id))
                                      FROM fin.asiento_linea l WHERE l.asiento_id = a.id AND l.cuenta_id = v_dev), '[]');
    PERFORM fin.fn_grabar_asiento(p_origen, p_id, a.fecha, a.glosa, v_princ);
    PERFORM fin.fn_grabar_asiento('devengo_' || p_origen, p_id, (p_mes + interval '1 month' - interval '1 day')::date,
        'Devengado ' || to_char(p_mes, 'MM/YYYY') || ' · ' || coalesce(a.glosa, ''),
        v_devengo || jsonb_build_array(fin.fn_linea(v_dev, greatest(-v_res, 0), greatest(v_res, 0), 'Se paga o documenta después')));
END $function$;

-- ---------------------------------------------------------------------------------
-- 3 · Contabilizar con el devengado (envoltorios)
-- ---------------------------------------------------------------------------------
DO $r$
BEGIN
    IF to_regprocedure('fin.fn_contabilizar_gasto_sin_devengo(bigint)') IS NULL THEN
        ALTER FUNCTION fin.fn_contabilizar_gasto(bigint) RENAME TO fn_contabilizar_gasto_sin_devengo;
    END IF;
    IF to_regprocedure('fin.fn_contabilizar_movimiento_sin_devengo(bigint)') IS NULL THEN
        ALTER FUNCTION fin.fn_contabilizar_movimiento(bigint) RENAME TO fn_contabilizar_movimiento_sin_devengo;
    END IF;
    IF to_regprocedure('fin.fn_guardar_gasto_sin_devengo(bigint, integer, jsonb)') IS NULL THEN
        ALTER FUNCTION fin.fn_guardar_gasto(bigint, integer, jsonb) RENAME TO fn_guardar_gasto_sin_devengo;
    END IF;
    IF to_regprocedure('fin.fn_registrar_movimiento_sin_devengo(jsonb)') IS NULL THEN
        ALTER FUNCTION fin.fn_registrar_movimiento(jsonb) RENAME TO fn_registrar_movimiento_sin_devengo;
    END IF;
END $r$;

CREATE OR REPLACE FUNCTION fin.fn_contabilizar_gasto(p_gasto bigint)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE g fin.gasto%ROWTYPE;
BEGIN
    PERFORM fin.fn_contabilizar_gasto_sin_devengo(p_gasto);
    SELECT * INTO g FROM fin.gasto WHERE id = p_gasto;
    PERFORM fin.fn_aplicar_devengo('gasto', p_gasto, CASE WHEN g.estado <> 'anulado' AND g.eliminado_en IS NULL THEN g.devengado END, g.fecha);
END $function$;

CREATE OR REPLACE FUNCTION fin.fn_contabilizar_movimiento(p_mov bigint)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE m fin.movimiento%ROWTYPE;
BEGIN
    PERFORM fin.fn_contabilizar_movimiento_sin_devengo(p_mov);
    SELECT * INTO m FROM fin.movimiento WHERE id = p_mov;
    PERFORM fin.fn_aplicar_devengo('movimiento', p_mov,
        CASE WHEN m.estado = 'vigente' AND m.eliminado_en IS NULL AND m.tipo IN ('ingreso', 'egreso') THEN m.devengado END, m.fecha);
END $function$;

-- ---------------------------------------------------------------------------------
-- 4 · Elegir el mes al que corresponde
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_mes_devengado(p_tipo text, p_id bigint, p_mes date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_mes date := date_trunc('month', p_mes)::date; v_fecha date; v_estado text; v_tipo text; v_cuenta text;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    IF p_tipo = 'gasto' THEN
        SELECT fecha, estado INTO v_fecha, v_estado FROM fin.gasto WHERE id = p_id AND eliminado_en IS NULL FOR UPDATE;
        IF NOT FOUND OR v_estado = 'anulado' THEN RAISE EXCEPTION 'El gasto no existe o está anulado' USING ERRCODE = 'P0002'; END IF;
    ELSIF p_tipo = 'movimiento' THEN
        SELECT m.fecha, m.estado, m.tipo, c.tipo INTO v_fecha, v_estado, v_tipo, v_cuenta
          FROM fin.movimiento m LEFT JOIN fin.cuenta_contable c ON c.id = m.cuenta_id WHERE m.id = p_id AND m.eliminado_en IS NULL FOR UPDATE OF m;
        IF NOT FOUND OR v_estado = 'anulado' THEN RAISE EXCEPTION 'El movimiento no existe o está anulado' USING ERRCODE = 'P0002'; END IF;
        IF v_tipo NOT IN ('ingreso', 'egreso') THEN
            RAISE EXCEPTION 'El mes se elige en un otro egreso u otro ingreso. Un pago o un cobro sigue al mes de su gasto o su factura' USING ERRCODE = '22023';
        END IF;
        IF v_mes IS NOT NULL AND coalesce(v_cuenta, '') NOT IN ('ingreso', 'costo', 'gasto') THEN
            RAISE EXCEPTION 'Este movimiento no va a una cuenta de resultado: no cambia ningún mes' USING ERRCODE = '22023';
        END IF;
    ELSE
        RAISE EXCEPTION 'Es un gasto o un movimiento' USING ERRCODE = '22023';
    END IF;
    IF v_mes IS NOT NULL AND v_mes > date_trunc('month', v_fecha)::date THEN
        RAISE EXCEPTION 'El mes al que corresponde no puede ser posterior al de la fecha (%)', to_char(v_fecha, 'MM/YYYY') USING ERRCODE = '22023';
    END IF;
    IF v_mes IS NOT NULL AND v_mes < (date_trunc('month', v_fecha) - interval '24 months')::date THEN
        RAISE EXCEPTION 'Es de hace más de dos años: hablalo con el contador' USING ERRCODE = '22023';
    END IF;
    -- Mismo mes que la fecha = como si no tuviera
    IF v_mes = date_trunc('month', v_fecha)::date THEN v_mes := NULL; END IF;
    PERFORM set_config('fin.cont_fn', '1', true);
    IF p_tipo = 'gasto' THEN
        UPDATE fin.gasto SET devengado = v_mes WHERE id = p_id AND devengado IS DISTINCT FROM v_mes;
        PERFORM fin.fn_contabilizar_gasto(p_id);
    ELSE
        UPDATE fin.movimiento SET devengado = v_mes WHERE id = p_id AND devengado IS DISTINCT FROM v_mes;
        PERFORM fin.fn_contabilizar_movimiento(p_id);
    END IF;
END $function$;
COMMENT ON FUNCTION fin.fn_mes_devengado(text, bigint, date) IS
    'Migración 408: mes al que corresponde un gasto o un otro egreso/ingreso (vacío = el de su fecha). El costo va a ese mes. Finanzas o TI.';

-- Guardar un gasto y registrar un movimiento aceptan «devengado» (AAAA-MM o una fecha del mes)
CREATE OR REPLACE FUNCTION fin.fn_guardar_gasto(p_id bigint, p_version integer, p_datos jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_id bigint;
BEGIN
    v_id := fin.fn_guardar_gasto_sin_devengo(p_id, p_version, p_datos - 'devengado');
    IF p_datos ? 'devengado' THEN
        PERFORM fin.fn_mes_devengado('gasto', v_id, fin.fn_leer_mes(p_datos ->> 'devengado'));
    END IF;
    RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION fin.fn_registrar_movimiento(p_datos jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_id bigint;
BEGIN
    v_id := fin.fn_registrar_movimiento_sin_devengo(p_datos - 'devengado');
    IF nullif(p_datos ->> 'devengado', '') IS NOT NULL AND (SELECT tipo FROM fin.movimiento WHERE id = v_id) IN ('ingreso', 'egreso') THEN
        PERFORM fin.fn_mes_devengado('movimiento', v_id, fin.fn_leer_mes(p_datos ->> 'devengado'));
    END IF;
    RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION fin.fn_leer_mes(p text)
RETURNS date
LANGUAGE sql
IMMUTABLE
AS $function$
    SELECT CASE WHEN nullif(btrim(p), '') IS NULL THEN NULL
                WHEN btrim(p) ~ '^\d{4}-\d{2}$' THEN (btrim(p) || '-01')::date
                ELSE date_trunc('month', btrim(p)::date)::date END
$function$;

-- ---------------------------------------------------------------------------------
-- 5 · «Era el pago de un gasto»: el otro egreso pasa a ser el pago de ese gasto
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_egreso_a_pago(p_mov bigint, p_gasto bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE m fin.movimiento%ROWTYPE; g fin.gasto%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; v_saldo numeric; v_doc numeric; v_tol numeric;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    SELECT * INTO m FROM fin.movimiento WHERE id = p_mov AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND OR m.estado <> 'vigente' THEN RAISE EXCEPTION 'El movimiento no existe o está anulado' USING ERRCODE = 'P0002'; END IF;
    IF m.tipo <> 'egreso' OR m.origen IS NOT NULL THEN
        RAISE EXCEPTION 'Solo un otro egreso cargado a mano o desde la cartola se puede pasar a pago de un gasto' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO g FROM fin.gasto WHERE id = p_gasto AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND OR g.estado = 'anulado' THEN RAISE EXCEPTION 'Elegí el gasto que se pagó' USING ERRCODE = 'P0002'; END IF;
    IF g.fecha > m.fecha THEN RAISE EXCEPTION 'El gasto % es posterior al pago', g.numero USING ERRCODE = '22023'; END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = m.cuenta_dinero_id;
    v_saldo := fin.fn_saldo_gasto(g.id);
    IF v_saldo <= 0 THEN RAISE EXCEPTION 'El gasto % ya está pagado', g.numero USING ERRCODE = '55000'; END IF;
    v_doc := CASE WHEN cd.moneda::text = g.moneda::text THEN m.monto
                  ELSE round(m.monto * fin.fn_tc_clp(cd.moneda::text, m.fecha) / fin.fn_tc_clp(g.moneda::text, m.fecha), CASE WHEN g.moneda = 'CLP' THEN 0 ELSE 2 END) END;
    v_tol := CASE WHEN g.moneda = 'CLP' THEN 1 ELSE 0.01 END + CASE WHEN cd.moneda::text = g.moneda::text THEN 0 ELSE v_saldo * 0.02 END;
    IF v_doc > v_saldo + v_tol THEN
        RAISE EXCEPTION 'El egreso (% %) es más de lo que falta pagar de % (% %)', m.monto, cd.moneda, g.numero, v_saldo, g.moneda USING ERRCODE = '22023';
    END IF;
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.movimiento
       SET tipo = 'pago', gasto_id = g.id, cuenta_id = NULL, monto_documento = least(v_doc, v_saldo), camion_id = NULL,
           tercero_tipo = NULL, tercero_id = NULL, devengado = NULL
     WHERE id = m.id;
    -- El asiento de «otro egreso» se reemplaza por el del pago
    PERFORM fin.fn_grabar_asiento('movimiento', m.id, current_date, '', '[]');
    PERFORM fin.fn_grabar_asiento('devengo_movimiento', m.id, current_date, '', '[]');
    PERFORM fin.fn_contabilizar_pagos(g.id);
END $function$;
COMMENT ON FUNCTION fin.fn_egreso_a_pago(bigint, bigint) IS
    'Migración 408: un otro egreso que en realidad pagó un gasto ya cargado pasa a ser el pago de ese gasto (sale del resultado). Finanzas o TI.';

-- ---------------------------------------------------------------------------------
-- 6 · Revisar un período: pagos directos que cayeron al resultado, y gastos del período
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_revisar_devengado(p_desde date, p_hasta date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    PERFORM fin.fn_exigir_lectura_finanzas();
    IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde OR p_hasta - p_desde > 400 THEN
        RAISE EXCEPTION 'Elegí el período (hasta un año)' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object(
        'desde', p_desde, 'hasta', p_hasta,
        'movimientos', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'id', m.id, 'numero', m.numero, 'fecha', m.fecha, 'tipo', m.tipo, 'monto', m.monto, 'moneda', cd.moneda,
                       'cuenta_dinero', cd.nombre, 'cuenta', c.codigo || ' ' || c.nombre, 'descripcion', m.descripcion, 'devengado', m.devengado,
                       'conciliado', EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = m.id),
                       'candidatos', CASE WHEN m.tipo = 'egreso' AND m.origen IS NULL THEN coalesce((
                           SELECT jsonb_agg(x.j ORDER BY x.orden) FROM (
                               SELECT jsonb_build_object('id', g.id, 'numero', g.numero, 'fecha', g.fecha, 'descripcion', g.descripcion,
                                          'proveedor', coalesce(p.razon_social, g.proveedor_nombre), 'saldo', fin.fn_saldo_gasto(g.id), 'moneda', g.moneda) AS j,
                                      (CASE WHEN m.tercero_tipo = 'proveedor' AND m.tercero_id = g.proveedor_id THEN 0 ELSE 1 END) * 1e15
                                        + abs(fin.fn_saldo_gasto(g.id) - m.monto) AS orden
                                 FROM fin.gasto g LEFT JOIN mae.proveedor p ON p.id = g.proveedor_id
                                WHERE g.estado <> 'anulado' AND g.eliminado_en IS NULL AND g.fecha <= m.fecha AND g.moneda::text = cd.moneda::text
                                  AND fin.fn_saldo_gasto(g.id) > 0
                                  AND ((m.tercero_tipo = 'proveedor' AND m.tercero_id = g.proveedor_id)
                                       OR abs(fin.fn_saldo_gasto(g.id) - m.monto) <= greatest(1, m.monto * 0.01))
                                ORDER BY 2 LIMIT 5) x), '[]'::jsonb) ELSE '[]'::jsonb END)
                   ORDER BY m.fecha, m.id)
              FROM fin.movimiento m
              JOIN fin.cuenta_dinero cd ON cd.id = m.cuenta_dinero_id
              JOIN fin.cuenta_contable c ON c.id = m.cuenta_id
             WHERE m.tipo IN ('ingreso', 'egreso') AND m.estado = 'vigente' AND m.eliminado_en IS NULL
               AND m.fecha BETWEEN p_desde AND p_hasta AND c.tipo IN ('ingreso', 'costo', 'gasto')), '[]'::jsonb),
        'gastos', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'id', g.id, 'numero', g.numero, 'fecha', g.fecha, 'descripcion', g.descripcion,
                       'proveedor', coalesce(p.razon_social, g.proveedor_nombre), 'total', g.total, 'moneda', g.moneda,
                       'cuenta', c.codigo || ' ' || c.nombre, 'devengado', g.devengado) ORDER BY g.fecha, g.id)
              FROM fin.gasto g LEFT JOIN mae.proveedor p ON p.id = g.proveedor_id JOIN fin.cuenta_contable c ON c.id = g.cuenta_id
             WHERE g.estado <> 'anulado' AND g.eliminado_en IS NULL AND g.fecha BETWEEN p_desde AND p_hasta
               AND c.tipo IN ('costo', 'gasto')), '[]'::jsonb));
END $function$;
COMMENT ON FUNCTION fin.fn_revisar_devengado(date, date) IS
    'Migración 408: otros egresos/ingresos que fueron directo al resultado en el período (con los gastos impagos que podrían ser lo que se pagó) y los gastos del período, para elegir el mes al que corresponden.';

-- La ficha del gasto muestra el mes al que corresponde
DO $g$
BEGIN
    IF to_regprocedure('fin.fn_gasto_sin_devengo(bigint)') IS NULL THEN
        ALTER FUNCTION fin.fn_gasto(bigint) RENAME TO fn_gasto_sin_devengo;
    END IF;
END $g$;
CREATE OR REPLACE FUNCTION fin.fn_gasto(p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r jsonb := fin.fn_gasto_sin_devengo(p_id);
BEGIN
    IF r IS NULL OR jsonb_typeof(r) <> 'object' THEN RETURN r; END IF;
    RETURN r || jsonb_build_object('devengado', (SELECT devengado FROM fin.gasto WHERE id = p_id));
END $function$;

-- ---------------------------------------------------------------------------------
-- 7 · Permisos
-- ---------------------------------------------------------------------------------
SELECT pg_temp.fn_copiar_permisos('fin.fn_guardar_gasto_sin_devengo(bigint, integer, jsonb)', 'fin.fn_guardar_gasto(bigint, integer, jsonb)');
SELECT pg_temp.fn_copiar_permisos('fin.fn_registrar_movimiento_sin_devengo(jsonb)', 'fin.fn_registrar_movimiento(jsonb)');
SELECT pg_temp.fn_copiar_permisos('fin.fn_registrar_movimiento_sin_devengo(jsonb)', 'fin.fn_mes_devengado(text, bigint, date)');
SELECT pg_temp.fn_copiar_permisos('fin.fn_registrar_movimiento_sin_devengo(jsonb)', 'fin.fn_egreso_a_pago(bigint, bigint)');
SELECT pg_temp.fn_copiar_permisos('fin.fn_estado_resultados(date, date)', 'fin.fn_revisar_devengado(date, date)');
SELECT pg_temp.fn_copiar_permisos('fin.fn_gasto_sin_devengo(bigint)', 'fin.fn_gasto(bigint)');
REVOKE ALL ON FUNCTION fin.fn_aplicar_devengo(text, bigint, date, date) FROM PUBLIC;
SELECT pg_temp.fn_copiar_permisos('fin.fn_contabilizar_gasto_sin_devengo(bigint)', 'fin.fn_contabilizar_gasto(bigint)');
SELECT pg_temp.fn_copiar_permisos('fin.fn_contabilizar_movimiento_sin_devengo(bigint)', 'fin.fn_contabilizar_movimiento(bigint)');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Para mirar: lo que este mes y el anterior fue directo al resultado por pagos (otros egresos a cuentas de costo o gasto)
SELECT 'migración 408 aplicada' AS que,
       to_char(date_trunc('month', mae.fn_hoy()), 'MM/YYYY') AS mes,
       (SELECT count(*) FROM fin.movimiento m JOIN fin.cuenta_contable c ON c.id = m.cuenta_id
         WHERE m.tipo = 'egreso' AND m.estado = 'vigente' AND m.eliminado_en IS NULL AND c.tipo IN ('costo', 'gasto')
           AND m.fecha >= date_trunc('month', mae.fn_hoy())) AS otros_egresos_al_resultado_este_mes,
       (SELECT count(*) FROM fin.movimiento m JOIN fin.cuenta_contable c ON c.id = m.cuenta_id
         WHERE m.tipo = 'egreso' AND m.estado = 'vigente' AND m.eliminado_en IS NULL AND c.tipo IN ('costo', 'gasto')
           AND m.fecha >= (date_trunc('month', mae.fn_hoy()) - interval '1 month') AND m.fecha < date_trunc('month', mae.fn_hoy())) AS otros_egresos_al_resultado_mes_anterior;
