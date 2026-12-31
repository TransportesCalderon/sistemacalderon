-- Pagar una cuota con interés por mora (u otros recargos) = UN solo pago.
-- No cambia web.version_base ni datos ya cargados. Se puede correr más de una vez.
--
-- Pedido (31/12/2026): «yo hice un solo pago, la cuota más el interés; ahora tengo 3 transferencias y 2 pagos distintos».
--   · fin.fn_pagar_gasto_con_recargos («Se pagó con atraso», al pagar una sola factura): el interés sigue siendo un gasto
--     aparte, unido a la cuota, pero los dos se pagan con UNA orden de pago por el total (como «Pagar las elegidas», 405).
--     Sin proveedor, con otra moneda o con tarjeta prepaga sigue como antes (la de antes: _por_separado).
--   · fin.fn_imputar_a_cartola: un pago de fecha ya cubierta por la cartola, sin una línea igual pero con 2 a 4 líneas
--     pendientes que suman lo mismo, queda en el banco para unirlo en Bancos (antes pasaba a «Pagos sin banco»).
-- Resultado esperado: «aplicada», los permisos iguales y «pago en varias transferencias: hecho» (o «ya estaba»).
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $r$
BEGIN
    IF to_regprocedure('fin.fn_registrar_orden_pago(jsonb)') IS NULL OR to_regprocedure('fin.fn_aplicar_orden_pago(bigint, bigint, numeric)') IS NULL
       OR to_regprocedure('fin.fn_montos_gasto(text, text, numeric, numeric, numeric)') IS NULL OR to_regprocedure('fin.fn_pagar_gasto_con_recargos(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de órdenes de pago: avisame antes de seguir';
    END IF;
    IF to_regprocedure('fin.fn_pagar_gasto_con_recargos_por_separado(jsonb)') IS NULL THEN
        ALTER FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) RENAME TO fn_pagar_gasto_con_recargos_por_separado;
    END IF;
END $r$;

CREATE OR REPLACE FUNCTION fin.fn_pagar_gasto_con_recargos(p_datos jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    g fin.gasto%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; r record; m record; x jsonb;
    v_fecha date := nullif(p_datos ->> 'fecha', '')::date; v_det text := nullif(btrim(p_datos ->> 'otros_detalle'), '');
    v_dec integer; v_monto numeric; v_imp numeric; v_total numeric := 0; v_cuenta smallint; v_id bigint;
    v_aplicar jsonb := '[]'; v_recargos jsonb := '[]'; v_op jsonb; v_op_id bigint;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    SELECT * INTO g FROM fin.gasto WHERE id = nullif(p_datos ->> 'gasto_id', '')::bigint AND eliminado_en IS NULL;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = nullif(p_datos ->> 'cuenta_dinero_id', '')::bigint AND eliminado_en IS NULL;
    v_dec := CASE WHEN g.moneda = 'CLP' THEN 0 ELSE 2 END;
    v_total := round(coalesce(nullif(p_datos ->> 'mora', '')::numeric, 0), v_dec) + round(coalesce(nullif(p_datos ->> 'cobranza', '')::numeric, 0), v_dec)
             + round(coalesce(nullif(p_datos ->> 'otros', '')::numeric, 0), v_dec);
    -- Lo que no va por orden de pago (y los datos que faltan) lo resuelve la de antes, con sus mismos avisos
    IF g.id IS NULL OR cd.id IS NULL OR g.estado = 'anulado' OR g.recargo_de_id IS NOT NULL OR g.proveedor_id IS NULL OR g.moneda <> cd.moneda OR v_total = 0
       OR v_fecha IS NULL THEN
        RETURN fin.fn_pagar_gasto_con_recargos_por_separado(p_datos);
    END IF;
    IF least(coalesce(nullif(p_datos ->> 'mora', '')::numeric, 0), coalesce(nullif(p_datos ->> 'cobranza', '')::numeric, 0),
             coalesce(nullif(p_datos ->> 'otros', '')::numeric, 0)) < 0 THEN
        RAISE EXCEPTION 'Los recargos no pueden ser negativos' USING ERRCODE = '22023';
    END IF;
    IF coalesce(nullif(p_datos ->> 'otros', '')::numeric, 0) > 0 AND v_det IS NULL THEN
        RAISE EXCEPTION 'Escribí de qué son los otros recargos' USING ERRCODE = '23502';
    END IF;
    v_monto := round(nullif(p_datos ->> 'monto', '')::numeric, v_dec);
    IF v_monto IS NULL OR v_monto <= 0 THEN RAISE EXCEPTION 'Escribí cuánto se pagó' USING ERRCODE = '22023'; END IF;
    IF v_monto > fin.fn_saldo_gasto(g.id) THEN
        RAISE EXCEPTION 'El pago (% %) supera lo que falta pagar (% %). En «Monto pagado» va solo la cuota, sin los recargos',
            v_monto, g.moneda, fin.fn_saldo_gasto(g.id), g.moneda USING ERRCODE = '22023';
    END IF;

    BEGIN
        v_aplicar := jsonb_build_array(jsonb_build_object('gasto_id', g.id, 'monto', v_monto));
        -- 1 · Cada recargo, un gasto aparte unido a la cuota (para ver cuánto costó el atraso)
        FOR r IN SELECT * FROM (VALUES ('mora', 'Interés por mora', 'fin.recargo_cuenta_mora'),
                                       ('cobranza', 'Gastos de cobranza', 'fin.recargo_cuenta_cobranza'),
                                       ('otros', 'Otros recargos', 'fin.recargo_cuenta_otros')) q(tipo, nombre, parametro) LOOP
            v_imp := round(coalesce(nullif(p_datos ->> r.tipo, '')::numeric, 0), v_dec);
            CONTINUE WHEN v_imp <= 0;
            v_cuenta := NULL;
            SELECT c.id INTO v_cuenta FROM fin.cuenta_contable c
             WHERE c.codigo = nullif(btrim(ref.fn_parametro_texto(r.parametro, '')), '') AND c.imputable AND c.activa AND c.eliminado_en IS NULL;
            SELECT * INTO m FROM fin.fn_montos_gasto('sin_documento', g.moneda::text, v_imp, 0, v_imp);
            PERFORM set_config('fin.cont_fn', '1', true);
            INSERT INTO fin.gasto (fecha, proveedor_id, proveedor_nombre, tipo_documento, numero_documento, descripcion, cuenta_id, camion_id, moneda,
                                   exento, neto, iva, retencion, total, tc_clp, vence, recargo_de_id, recargo_tipo)
            VALUES (v_fecha, g.proveedor_id, g.proveedor_nombre, 'sin_documento', NULL,
                    left(r.nombre || CASE WHEN r.tipo = 'otros' THEN ' (' || v_det || ')' ELSE '' END || ' · ' || g.descripcion || ' · ' || g.numero, 300),
                    coalesce(v_cuenta, g.cuenta_id), g.camion_id, g.moneda, m.exento, m.neto, m.iva, m.retencion, m.total,
                    fin.fn_tc_clp(g.moneda::text, v_fecha), v_fecha, g.id, r.tipo)
            RETURNING id INTO v_id;
            v_aplicar := v_aplicar || jsonb_build_object('gasto_id', v_id, 'monto', v_imp);
            v_recargos := v_recargos || jsonb_build_object('tipo', r.tipo, 'gasto_id', v_id, 'importe', v_imp);
        END LOOP;
        -- 2 · Un solo egreso por el total, aplicado a la cuota y a cada recargo
        v_op := fin.fn_registrar_orden_pago(jsonb_build_object('proveedor_id', g.proveedor_id, 'cuenta_dinero_id', cd.id, 'fecha', v_fecha,
                    'monto', v_monto + v_total, 'moneda', cd.moneda, 'aplicar', false, 'observacion', left(g.numero || ' con recargos por atraso', 500)));
        v_op_id := nullif(v_op ->> 'id', '')::bigint;
        IF v_op_id IS NULL THEN RAISE EXCEPTION 'tarjeta prepaga' USING ERRCODE = 'TC001'; END IF;
        FOR x IN SELECT * FROM jsonb_array_elements(v_aplicar) LOOP
            PERFORM fin.fn_aplicar_orden_pago(v_op_id, (x ->> 'gasto_id')::bigint, (x ->> 'monto')::numeric);
        END LOOP;
    EXCEPTION WHEN SQLSTATE 'TC001' THEN
        RETURN fin.fn_pagar_gasto_con_recargos_por_separado(p_datos);
    END;
    RETURN jsonb_build_object('orden_pago_id', v_op_id, 'numero', v_op ->> 'numero', 'movimiento_id', v_op -> 'movimiento_id',
                              'recargos', v_recargos, 'total_recargos', v_total, 'total', v_monto + v_total);
END $function$;
COMMENT ON FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) IS '31/12/2026: paga un gasto con sus recargos por atraso con UNA orden de pago por el total.';

-- ¿Hay de 2 a 4 líneas pendientes que suman justo ese importe?
CREATE OR REPLACE FUNCTION fin.fn_hay_lineas_que_suman(p_cuenta bigint, p_total numeric, p_fecha date, p_dias integer)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH RECURSIVE l AS (
        SELECT id, monto FROM fin.cartola_linea
         WHERE cuenta_dinero_id = p_cuenta AND movimiento_id IS NULL AND NOT ignorada AND sign(monto) = sign(p_total)
           AND abs(monto) < abs(p_total) AND abs(fecha - p_fecha) <= p_dias
         ORDER BY abs(fecha - p_fecha), id LIMIT 16),
    s AS (
        SELECT id, monto AS suma, 1 AS n FROM l
        UNION ALL
        SELECT l.id, s.suma + l.monto, s.n + 1 FROM s JOIN l ON l.id > s.id WHERE s.n < 4 AND abs(s.suma + l.monto) <= abs(p_total))
    SELECT EXISTS (SELECT 1 FROM s WHERE n >= 2 AND suma = p_total)
$function$;
REVOKE ALL ON FUNCTION fin.fn_hay_lineas_que_suman(bigint, numeric, date, integer) FROM PUBLIC;

DO $p$
DECLARE d text; v_ancla text := '    -- 3 · No está en la cartola: pagado por fuera del banco'; v_res text;
BEGIN
    IF to_regprocedure('fin.fn_imputar_a_cartola(bigint)') IS NULL THEN v_res := 'NO CAMBIADO (no existe la función)';
    ELSE
        d := replace(pg_get_functiondef('fin.fn_imputar_a_cartola(bigint)'::regprocedure), E'\r', '');
        IF position('fn_hay_lineas_que_suman' IN d) > 0 THEN v_res := 'ya estaba';
        ELSIF (length(d) - length(replace(d, v_ancla, ''))) / length(v_ancla) <> 1 THEN v_res := 'NO CAMBIADO (la función es distinta a la esperada)';
        ELSE
            EXECUTE replace(d, v_ancla, '    -- 31/12/2026 · Salió en varias transferencias: queda en el banco para unirlo en Bancos' || E'\n'
                || '    IF fin.fn_hay_lineas_que_suman(cd.id, v_total, m.fecha, v_dias) THEN RETURN ''varias_lineas''; END IF;' || E'\n\n' || v_ancla);
            v_res := 'hecho';
        END IF;
    END IF;
    PERFORM set_config('zz.imputar', v_res, false);
END $p$;

-- Permisos: los que ya tenía
DO $permisos$
DECLARE a record; v_acl aclitem[];
BEGIN
    SELECT p.proacl INTO v_acl FROM pg_proc p WHERE p.oid = 'fin.fn_pagar_gasto_con_recargos_por_separado(jsonb)'::regprocedure;
    REVOKE ALL ON FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) FROM PUBLIC;
    FOR a IN SELECT x.rolname FROM pg_roles x WHERE x.rolname LIKE 'tc\_%' LOOP
        EXECUTE 'REVOKE ALL ON FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) FROM ' || quote_ident(a.rolname);
    END LOOP;
    IF v_acl IS NULL THEN GRANT EXECUTE ON FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) TO PUBLIC;
    ELSE
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_pagar_gasto_con_recargos(jsonb) TO ' || a.rol;
        END LOOP;
    END IF;
END $permisos$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'aplicada'
       || E'\npermisos · pagar con recargos: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_pagar_gasto_con_recargos(jsonb)'::regprocedure), 'cualquiera')
       || E'\npermisos · la de antes: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_pagar_gasto_con_recargos_por_separado(jsonb)'::regprocedure), 'cualquiera')
       || E'\npago en varias transferencias: ' || current_setting('zz.imputar') AS resultado;
