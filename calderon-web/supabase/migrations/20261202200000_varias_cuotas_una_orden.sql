-- =====================================================================================
-- Migración 405 · Pagar varias cuotas = UNA orden de pago
-- =====================================================================================
-- Pedido (02/12/2026): «hice solo dos órdenes de pago, y me toma mucho más pagos, 1 orden de pago puede tener varias cuotas».
-- La 403 registraba un pago por cada cuota tildada. Ahora «Pagar las elegidas» registra UNA orden de pago (un solo egreso
-- del banco, como sale en la cartola) aplicada a cada cuota con su monto.
--   · El interés por mora de cada cuota queda como recargo (gasto aparte, unido a la cuota) y se paga con la misma orden:
--     el egreso es cuotas + interés.
--   · Anular la orden de pago (botón «Anular» en su fila) devuelve la plata, deja las cuotas por pagar y anula también
--     esos recargos de interés.
-- Necesita la 403. No cambia datos: los pagos ya hechos de a uno se anulan con «Anular» y se vuelven a pagar juntos.
-- Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_pagar_varios_gastos(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 403 (20261202160000_pagar_varias_cuotas.sql): correrla antes';
    END IF;
    IF to_regprocedure('fin.fn_registrar_orden_pago(jsonb)') IS NULL OR to_regprocedure('fin.fn_aplicar_orden_pago(bigint, bigint, numeric)') IS NULL
       OR to_regprocedure('fin.fn_anular_orden_pago(bigint, text)') IS NULL OR to_regprocedure('fin.fn_montos_gasto(text, text, numeric, numeric, numeric)') IS NULL
       OR to_regprocedure('fin.fn_anular_gasto(bigint, text)') IS NULL OR to_regprocedure('fin.fn_pagado_gasto(bigint, bigint)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de órdenes de pago: avisar antes de seguir';
    END IF;
    IF to_regprocedure('fin.fn_anular_orden_pago_sin_recargos(bigint, text)') IS NULL THEN
        ALTER FUNCTION fin.fn_anular_orden_pago(bigint, text) RENAME TO fn_anular_orden_pago_sin_recargos;
    END IF;
END $v$;

-- ---------------------------------------------------------------------------------
-- 1 · Pagar las cuotas elegidas con una sola orden de pago
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_pagar_varios_gastos(p_datos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    cd fin.cuenta_dinero%ROWTYPE; x jsonb; g fin.gasto%ROWTYPE; v_prov bigint; v_total numeric := 0; v_mora_total numeric := 0;
    v_monto numeric; v_mora numeric; v_ids bigint[] := '{}'; v_fecha date; v_op jsonb; v_op_id bigint; v_cuenta smallint; m record; v_rec bigint;
    v_dec integer; v_aplicar jsonb := '[]';
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    IF jsonb_typeof(p_datos -> 'cuotas') IS DISTINCT FROM 'array' OR jsonb_array_length(p_datos -> 'cuotas') = 0 THEN
        RAISE EXCEPTION 'Elegí al menos una cuota para pagar' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_datos -> 'cuotas') > 60 THEN
        RAISE EXCEPTION 'Son muchas de una vez: pagá hasta 60 juntas' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = nullif(p_datos ->> 'cuenta_dinero_id', '')::bigint AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Elegí la cuenta (banco o caja)' USING ERRCODE = '22023'; END IF;
    v_fecha := nullif(p_datos ->> 'fecha', '')::date;
    IF v_fecha IS NULL THEN RAISE EXCEPTION 'Elegí la fecha del pago' USING ERRCODE = '23502'; END IF;
    v_dec := CASE WHEN cd.moneda = 'CLP' THEN 0 ELSE 2 END;

    -- Controles de todas antes de registrar nada
    FOR x IN SELECT * FROM jsonb_array_elements(p_datos -> 'cuotas') LOOP
        SELECT * INTO g FROM fin.gasto WHERE id = nullif(x ->> 'gasto_id', '')::bigint AND eliminado_en IS NULL;
        IF NOT FOUND OR g.estado = 'anulado' THEN RAISE EXCEPTION 'Una de las cuotas elegidas ya no existe: volvé a abrir la cuenta' USING ERRCODE = '22023'; END IF;
        IF g.id = ANY (v_ids) THEN RAISE EXCEPTION '% está elegida dos veces', g.numero USING ERRCODE = '22023'; END IF;
        v_ids := v_ids || g.id;
        IF g.proveedor_id IS NULL THEN RAISE EXCEPTION '% no tiene proveedor: pagala sola con «Pagar esta»', g.numero USING ERRCODE = '22023'; END IF;
        IF v_prov IS NULL THEN v_prov := g.proveedor_id;
        ELSIF g.proveedor_id <> v_prov THEN RAISE EXCEPTION 'Las cuotas tienen que ser de un mismo proveedor' USING ERRCODE = '22023';
        END IF;
        IF g.moneda::text <> cd.moneda::text THEN
            RAISE EXCEPTION '% está en % y la cuenta en %: elegí una cuenta en %', g.numero, g.moneda, cd.moneda, g.moneda USING ERRCODE = '22023';
        END IF;
        v_monto := round(nullif(x ->> 'monto', '')::numeric, v_dec);
        IF v_monto IS NULL OR v_monto <= 0 THEN RAISE EXCEPTION 'Escribí cuánto se pagó de %', g.numero USING ERRCODE = '22023'; END IF;
        IF v_monto > fin.fn_saldo_gasto(g.id) THEN
            RAISE EXCEPTION '%: el pago (% %) supera lo que falta pagar (% %)', g.numero, v_monto, g.moneda, fin.fn_saldo_gasto(g.id), g.moneda USING ERRCODE = '22023';
        END IF;
        v_mora := round(coalesce(nullif(x ->> 'mora', '')::numeric, 0), v_dec);
        IF v_mora < 0 THEN RAISE EXCEPTION 'El interés no puede ser negativo' USING ERRCODE = '22023'; END IF;
        v_total := v_total + v_monto;
        v_mora_total := v_mora_total + v_mora;
    END LOOP;

    -- El interés por mora de cada cuota: un recargo aparte, unido a la cuota (como «Se pagó con atraso»)
    PERFORM set_config('fin.cont_fn', '1', true);
    FOR x IN SELECT * FROM jsonb_array_elements(p_datos -> 'cuotas') LOOP
        SELECT * INTO g FROM fin.gasto WHERE id = (x ->> 'gasto_id')::bigint;
        v_aplicar := v_aplicar || jsonb_build_object('gasto_id', g.id, 'monto', round((x ->> 'monto')::numeric, v_dec));
        v_mora := round(coalesce(nullif(x ->> 'mora', '')::numeric, 0), v_dec);
        CONTINUE WHEN v_mora <= 0;
        v_cuenta := NULL;
        SELECT c.id INTO v_cuenta FROM fin.cuenta_contable c
         WHERE c.codigo = nullif(btrim(ref.fn_parametro_texto('fin.recargo_cuenta_mora', '')), '') AND c.imputable AND c.activa AND c.eliminado_en IS NULL;
        v_cuenta := coalesce(v_cuenta, g.cuenta_id);
        SELECT * INTO m FROM fin.fn_montos_gasto('sin_documento', g.moneda::text, v_mora, 0, v_mora);
        INSERT INTO fin.gasto (fecha, proveedor_id, proveedor_nombre, tipo_documento, numero_documento, descripcion, cuenta_id, camion_id, moneda,
                               exento, neto, iva, retencion, total, tc_clp, vence, recargo_de_id, recargo_tipo)
        VALUES (v_fecha, g.proveedor_id, g.proveedor_nombre, 'sin_documento', NULL, left('Interés por mora · ' || g.descripcion || ' · ' || g.numero, 300),
                v_cuenta, g.camion_id, g.moneda, m.exento, m.neto, m.iva, m.retencion, m.total, fin.fn_tc_clp(g.moneda::text, v_fecha), v_fecha, g.id, 'mora')
        RETURNING id INTO v_rec;
        v_aplicar := v_aplicar || jsonb_build_object('gasto_id', v_rec, 'monto', v_mora);
    END LOOP;

    -- Una sola orden de pago (un egreso del banco) aplicada a cada cuota y a cada interés
    v_op := fin.fn_registrar_orden_pago(jsonb_build_object('proveedor_id', v_prov, 'cuenta_dinero_id', cd.id, 'fecha', v_fecha,
                'monto', v_total + v_mora_total, 'moneda', cd.moneda, 'aplicar', false,
                'observacion', left(nullif(btrim(p_datos ->> 'observacion'), ''), 500)));
    v_op_id := nullif(v_op ->> 'id', '')::bigint;
    IF v_op_id IS NULL THEN
        RAISE EXCEPTION 'Este proveedor se paga con tarjeta prepaga: pagá con «Pagar» en su fila' USING ERRCODE = '22023';
    END IF;
    FOR x IN SELECT * FROM jsonb_array_elements(v_aplicar) LOOP
        BEGIN
            PERFORM fin.fn_aplicar_orden_pago(v_op_id, (x ->> 'gasto_id')::bigint, (x ->> 'monto')::numeric);
        EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION '%: %', (SELECT numero FROM fin.gasto WHERE id = (x ->> 'gasto_id')::bigint), SQLERRM USING ERRCODE = SQLSTATE;
        END;
    END LOOP;
    RETURN jsonb_build_object('orden_pago_id', v_op_id, 'numero', v_op ->> 'numero', 'cuotas', jsonb_array_length(p_datos -> 'cuotas'),
                              'pagado', v_total, 'recargos', v_mora_total, 'total', v_total + v_mora_total, 'moneda', cd.moneda);
END $function$;
COMMENT ON FUNCTION fin.fn_pagar_varios_gastos(jsonb) IS
    'Migración 405: paga varias cuotas o facturas de un proveedor con UNA orden de pago (un egreso), aplicada a cada una con su monto; el interés por mora de cada cuota queda como recargo pagado con la misma orden. Todo o nada. Finanzas o TI.';

-- ---------------------------------------------------------------------------------
-- 2 · Anular la orden de pago: también los recargos de interés que pagó
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_anular_orden_pago(p_op bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_rec bigint[]; r bigint;
BEGIN
    SELECT coalesce(array_agg(a.gasto_id), '{}') INTO v_rec
      FROM fin.orden_pago_aplicacion a JOIN fin.gasto g ON g.id = a.gasto_id
     WHERE a.orden_pago_id = p_op AND g.recargo_de_id IS NOT NULL AND g.estado <> 'anulado';
    PERFORM fin.fn_anular_orden_pago_sin_recargos(p_op, p_motivo);
    FOREACH r IN ARRAY v_rec LOOP
        IF fin.fn_pagado_gasto(r) = 0 THEN
            PERFORM fin.fn_anular_gasto(r, btrim(p_motivo) || ' (se anuló la orden de pago)');
        END IF;
    END LOOP;
END $function$;

-- ---------------------------------------------------------------------------------
-- 3 · Permisos (los de antes)
-- ---------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION fin.fn_anular_orden_pago(bigint, text) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname = 'authenticated') LOOP
        IF has_function_privilege(r.rolname, 'fin.fn_anular_orden_pago_sin_recargos(bigint, text)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_anular_orden_pago(bigint, text) TO %I', r.rolname);
        ELSE
            EXECUTE format('REVOKE ALL ON FUNCTION fin.fn_anular_orden_pago(bigint, text) FROM %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 405 aplicada' AS que, 'Pagar las cuotas elegidas registra una sola orden de pago' AS detalle;
