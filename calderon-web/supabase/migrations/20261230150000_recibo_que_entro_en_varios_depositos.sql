-- Bancos: un recibo de cobranza que entró en el banco en más de un depósito.
-- Necesita la migración 20261230120000 (un cobro por recibo en el banco). No cambia web.version_base ni datos.
-- Se puede correr más de una vez.
--
-- Pedido (30/12/2026): el recibo RC-000017 (dos facturas, US$ 12.700) entró en dos depósitos el mismo día (US$ 682,15 y
-- US$ 11.970,25). Una línea del banco se une con un solo movimiento, así que no había forma de unir las dos con el recibo.
--
-- Cómo queda:
--   · fin.fn_conciliar_recibo_con_lineas(recibo, líneas[], cuenta del descuento): por cada línea deja un movimiento del
--     recibo en el banco (transferencia desde «Cobros y pagos agrupados») por lo que acreditó, unido a esa línea. La
--     diferencia entre el recibo y la suma de las líneas sale como gasto bancario. Los movimientos de más quedan anotados
--     en fin.recibo_cobro.movimientos_banco_extra.
--   · fin.fn_conciliar_con_recibo (la de una línea) pasa a llamar a la nueva.
--   · fin.fn_recibos_para_linea: además de los recibos que la línea cubre sola («directo»), ofrece los de hasta 15 días
--     de diferencia que suman más que la línea, con las otras líneas pendientes de esa cuenta que pueden completarlo («otras»).
--   · Anular el recibo anula todos sus movimientos del banco.
-- Resultado esperado: «aplicada» y los permisos de la nueva iguales a los de fin.fn_conciliar.

DO $previo$
BEGIN
    IF to_regprocedure('fin.fn_anular_recibo_sin_banco(bigint, text)') IS NULL OR to_regprocedure('fin.fn_recibo_agrupar(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta correr antes la migración 20261230120000 (un cobro por recibo en el banco)';
    END IF;
END $previo$;

ALTER TABLE fin.recibo_cobro ADD COLUMN IF NOT EXISTS movimientos_banco_extra bigint[];
COMMENT ON COLUMN fin.recibo_cobro.movimientos_banco_extra IS '30/12/2026: los otros movimientos del recibo en el banco, cuando entró en más de un depósito.';

-- 1 · Conciliar el recibo con una o varias líneas
CREATE OR REPLACE FUNCTION fin.fn_conciliar_recibo_con_lineas(p_recibo bigint, p_lineas bigint[], p_cuenta_descuento bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := fin.fn_exigir_finanzas();
    l record; cd fin.cuenta_dinero%ROWTYPE; r fin.recibo_cobro%ROWTYPE; c record;
    v_ids bigint[]; v_cuentas integer; v_nl integer; v_acreditado numeric; v_ultima date; v_cuenta bigint;
    v_caja bigint; v_total numeric := 0; v_n integer := 0; v_dif numeric; v_id bigint; v_gasto bigint; v_nota text;
    v_principal bigint; v_extra bigint[] := '{}'; v_viejos bigint[]; v_i integer := 0;
    v_pct numeric := least(greatest(coalesce(ref.fn_parametro_num('fin.recibo_descuento_banco_pct', 5), 5), 0), 30);
    v_sin_imputar text := coalesce(current_setting('fin.sin_imputar_cartola', true), '');
BEGIN
    PERFORM set_config('fin.cont_fn', '1', true);
    SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(p_lineas) x WHERE x IS NOT NULL;
    IF v_ids IS NULL THEN RAISE EXCEPTION 'Elegí la línea del banco' USING ERRCODE = '22023'; END IF;
    IF cardinality(v_ids) > 10 THEN RAISE EXCEPTION 'Un recibo se une con hasta 10 líneas del banco' USING ERRCODE = '22023'; END IF;
    PERFORM 1 FROM fin.cartola_linea WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;
    SELECT count(*), count(DISTINCT cuenta_dinero_id), coalesce(sum(monto), 0), max(fecha), min(cuenta_dinero_id)
      INTO v_nl, v_cuentas, v_acreditado, v_ultima, v_cuenta
      FROM fin.cartola_linea WHERE id = ANY (v_ids);
    IF v_nl <> cardinality(v_ids) THEN RAISE EXCEPTION 'La línea de la cartola no existe' USING ERRCODE = 'P0002'; END IF;
    IF v_cuentas <> 1 THEN RAISE EXCEPTION 'Las líneas tienen que ser de la misma cuenta' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM fin.cartola_linea WHERE id = ANY (v_ids) AND movimiento_id IS NOT NULL) THEN
        RAISE EXCEPTION 'La línea ya está conciliada' USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM fin.cartola_linea WHERE id = ANY (v_ids) AND monto <= 0) THEN
        RAISE EXCEPTION 'Un recibo de cobranza se une con líneas de plata que entró' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = v_cuenta;
    SELECT * INTO r FROM fin.recibo_cobro WHERE id = p_recibo AND estado = 'vigente' AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El recibo no existe o está anulado' USING ERRCODE = 'P0002'; END IF;
    IF r.moneda <> cd.moneda THEN RAISE EXCEPTION 'El recibo % está en % y la cuenta en %', r.numero, r.moneda, cd.moneda USING ERRCODE = '22023'; END IF;

    v_caja := fin.fn_caja_de_ajuste('Cobros y pagos agrupados', cd.moneda::text);
    IF r.cuenta_dinero_id NOT IN (cd.id, v_caja) THEN
        RAISE EXCEPTION 'El recibo % entró en otra cuenta: no es de esta línea', r.numero USING ERRCODE = '22023';
    END IF;
    -- Los movimientos del recibo que ya están en el banco
    SELECT array_agg(m.id ORDER BY m.id) INTO v_viejos FROM fin.movimiento m
     WHERE m.id = ANY (array_append(coalesce(r.movimientos_banco_extra, '{}'), r.movimiento_banco_id))
       AND m.estado = 'vigente' AND m.eliminado_en IS NULL;
    IF EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = ANY (coalesce(v_viejos, '{}'))) THEN
        RAISE EXCEPTION 'El recibo % ya está conciliado con otra línea', r.numero USING ERRCODE = '23505';
    END IF;

    FOR c IN SELECT m.* FROM fin.movimiento m
              WHERE m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL ORDER BY m.id FOR UPDATE LOOP
        IF c.cuenta_dinero_id NOT IN (cd.id, v_caja) THEN
            RAISE EXCEPTION 'El cobro % del recibo % está en otra cuenta: no es de esta línea', c.numero, r.numero USING ERRCODE = '22023';
        END IF;
        IF EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = c.id) THEN
            RAISE EXCEPTION 'El cobro % del recibo % ya está conciliado con otra línea', c.numero, r.numero USING ERRCODE = '23505';
        END IF;
        v_total := v_total + c.monto; v_n := v_n + 1;
    END LOOP;
    IF v_n = 0 THEN RAISE EXCEPTION 'El recibo % no tiene cobros vigentes', r.numero USING ERRCODE = '22023'; END IF;

    v_dif := v_total - v_acreditado;
    IF v_dif < 0 THEN
        RAISE EXCEPTION 'El banco acreditó % y el recibo % suma %: entró más de lo cobrado, no es un descuento del banco', v_acreditado, r.numero, v_total USING ERRCODE = '22023';
    END IF;
    IF v_dif > v_total * v_pct / 100 THEN
        RAISE EXCEPTION 'El banco acreditó % y el recibo % suma %: la diferencia (%) es más del % %% del recibo. Si entró en más de un depósito, marcá también los otros',
            v_acreditado, r.numero, v_total, v_dif, v_pct USING ERRCODE = '22023';
    END IF;
    IF v_dif > 0 THEN
        IF p_cuenta_descuento IS NULL THEN RAISE EXCEPTION 'Elegí la cuenta contable del descuento del banco (gastos bancarios)' USING ERRCODE = '22023'; END IF;
        IF NOT EXISTS (SELECT 1 FROM fin.cuenta_contable k WHERE k.id = p_cuenta_descuento AND k.eliminado_en IS NULL AND k.imputable) THEN
            RAISE EXCEPTION 'La cuenta contable del descuento no existe o no admite movimientos' USING ERRCODE = '22023';
        END IF;
    END IF;

    -- Estos movimientos los arma esta función: que la imputación automática (429) no los toque
    PERFORM set_config('fin.sin_imputar_cartola', '1', true);
    -- Lo que quedó de una conciliación anterior de este recibo (que después se soltó) ya no vale
    IF EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = r.descuento_movimiento_id AND m.estado = 'vigente' AND m.eliminado_en IS NULL) THEN
        PERFORM fin.fn_anular_movimiento(r.descuento_movimiento_id, 'El recibo ' || r.numero || ' se volvió a conciliar con el banco');
    END IF;
    v_principal := (SELECT m.id FROM fin.movimiento m WHERE m.id = r.movimiento_banco_id AND m.estado = 'vigente' AND m.eliminado_en IS NULL);
    FOR c IN SELECT x AS id FROM unnest(coalesce(v_viejos, '{}')) x WHERE x IS DISTINCT FROM v_principal LOOP
        PERFORM fin.fn_anular_movimiento(c.id, 'El recibo ' || r.numero || ' se volvió a conciliar con el banco');
    END LOOP;
    PERFORM set_config('fin.cont_fn', '1', true);

    v_nota := 'Acreditado por el banco el ' || to_char(v_ultima, 'DD/MM/YYYY') || ' junto con el resto del recibo ' || r.numero;
    FOR c IN SELECT m.id FROM fin.movimiento m
              WHERE m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL AND m.cuenta_dinero_id <> v_caja ORDER BY m.id LOOP
        UPDATE fin.movimiento SET cuenta_dinero_id = v_caja, descripcion = left(concat_ws(' · ', nullif(descripcion, ''), v_nota), 200) WHERE id = c.id;
        PERFORM fin.fn_contabilizar_movimiento(c.id);
    END LOOP;

    -- Un movimiento del recibo en el banco por cada línea
    FOR l IN SELECT * FROM fin.cartola_linea WHERE id = ANY (v_ids) ORDER BY fecha, id LOOP
        v_i := v_i + 1;
        v_nota := left('Recibo ' || r.numero || ' (' || v_n || CASE WHEN v_n = 1 THEN ' factura' ELSE ' facturas' END || '): lo que acreditó el banco'
                       || CASE WHEN v_nl > 1 THEN ' (depósito ' || v_i || ' de ' || v_nl || ')' ELSE '' END, 200);
        PERFORM set_config('fin.cont_fn', '1', true);
        IF v_i = 1 AND v_principal IS NOT NULL THEN
            UPDATE fin.movimiento SET fecha = l.fecha, monto = l.monto, monto_destino = l.monto, descripcion = v_nota WHERE id = v_principal;
            v_id := v_principal;
        ELSE
            INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, destino_id, monto_destino, descripcion)
            VALUES (l.fecha, 'transferencia', v_caja, l.monto, cd.id, l.monto, v_nota)
            RETURNING id INTO v_id;
        END IF;
        PERFORM fin.fn_contabilizar_movimiento(v_id);
        PERFORM set_config('fin.cont_fn', '1', true);
        UPDATE fin.cartola_linea SET movimiento_id = v_id, ignorada = false WHERE id = l.id;
        IF v_i = 1 THEN v_principal := v_id; ELSE v_extra := v_extra || v_id; END IF;
    END LOOP;

    IF v_dif > 0 THEN
        PERFORM set_config('fin.cont_fn', '1', true);
        INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, cuenta_id, descripcion)
        VALUES (v_ultima, 'egreso', v_caja, v_dif, p_cuenta_descuento::smallint,
                left('Descuento del banco en el cobro del recibo ' || r.numero || ': acreditó ' || v_acreditado || ' de ' || v_total, 200))
        RETURNING id INTO v_gasto;
        PERFORM fin.fn_contabilizar_movimiento(v_gasto);
    END IF;
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.recibo_cobro
       SET movimiento_banco_id = v_principal, movimientos_banco_extra = nullif(v_extra, '{}'), descuento_movimiento_id = v_gasto
     WHERE id = r.id;
    PERFORM set_config('fin.sin_imputar_cartola', v_sin_imputar, true);

    RETURN jsonb_build_object('recibo', r.numero, 'total', v_total, 'acreditado', v_acreditado, 'descuento', v_dif, 'lineas', v_nl,
                              'movimiento_id', v_principal, 'gasto_id', v_gasto);
END $function$;
COMMENT ON FUNCTION fin.fn_conciliar_recibo_con_lineas(bigint, bigint[], bigint) IS '30/12/2026: une un recibo de cobranza con una o varias líneas del banco; la diferencia va a gastos bancarios.';

-- 2 · La de una sola línea usa la nueva
CREATE OR REPLACE FUNCTION fin.fn_conciliar_con_recibo(p_linea bigint, p_recibo bigint, p_cuenta_descuento bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    RETURN fin.fn_conciliar_recibo_con_lineas(p_recibo, ARRAY[p_linea], p_cuenta_descuento);
END $function$;

-- 3 · Los recibos que pueden ser una línea: los que cubre sola y los que entraron en varios depósitos
CREATE OR REPLACE FUNCTION fin.fn_recibos_para_linea(p_linea bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l fin.cartola_linea%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; v_caja bigint;
        v_pct numeric := least(greatest(coalesce(ref.fn_parametro_num('fin.recibo_descuento_banco_pct', 5), 5), 0), 30);
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    SELECT * INTO l FROM fin.cartola_linea WHERE id = p_linea;
    IF NOT FOUND OR l.movimiento_id IS NOT NULL OR l.monto <= 0 THEN RETURN '[]'::jsonb; END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = l.cuenta_dinero_id;
    SELECT id INTO v_caja FROM fin.cuenta_dinero
     WHERE nombre ILIKE 'Cobros y pagos agrupados%' AND moneda = cd.moneda AND eliminado_en IS NULL ORDER BY activa DESC, id LIMIT 1;
    RETURN coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                   'id', q.id, 'numero', q.numero, 'fecha', q.fecha, 'cliente', q.cliente, 'facturas', q.n, 'total', q.total,
                   'descuento', q.total - l.monto, 'directo', q.directo,
                   'otras', CASE WHEN q.total - l.monto < 0.005 THEN '[]'::jsonb ELSE coalesce((
                                SELECT jsonb_agg(jsonb_build_object('id', o.id, 'fecha', o.fecha, 'descripcion', o.descripcion, 'monto', o.monto)
                                                 ORDER BY abs(o.fecha - l.fecha), o.id)
                                  FROM (SELECT x.* FROM fin.cartola_linea x
                                         WHERE x.cuenta_dinero_id = cd.id AND x.id <> l.id AND x.movimiento_id IS NULL AND NOT x.ignorada
                                           AND x.monto > 0 AND x.monto <= q.total - l.monto AND abs(x.fecha - l.fecha) <= 7
                                         ORDER BY abs(x.fecha - l.fecha), x.id LIMIT 12) o), '[]'::jsonb) END)
                         ORDER BY q.directo DESC, abs(q.fecha - l.fecha), q.total - l.monto, q.id)
          FROM (SELECT r.id, r.numero, r.fecha, count(*) AS n, sum(m.monto) AS total,
                       sum(m.monto) - l.monto <= sum(m.monto) * v_pct / 100 AS directo,
                       (SELECT coalesce(to_jsonb(c) ->> 'razon_social', to_jsonb(c) ->> 'nombre', '') FROM mae.cliente c WHERE c.id = r.cliente_id) AS cliente
                  FROM fin.recibo_cobro r
                  JOIN fin.movimiento m ON m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL
                 WHERE r.estado = 'vigente' AND r.eliminado_en IS NULL AND r.moneda = cd.moneda
                   AND r.cuenta_dinero_id IN (cd.id, coalesce(v_caja, 0))
                   AND NOT EXISTS (SELECT 1 FROM fin.cartola_linea cl
                                    WHERE cl.movimiento_id = ANY (array_append(coalesce(r.movimientos_banco_extra, '{}'), r.movimiento_banco_id)))
                 GROUP BY r.id, r.numero, r.fecha, r.cliente_id
                HAVING bool_and(m.cuenta_dinero_id IN (cd.id, coalesce(v_caja, 0)))
                   AND NOT bool_or(EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = m.id))
                   AND sum(m.monto) >= l.monto
                   AND (sum(m.monto) - l.monto <= sum(m.monto) * v_pct / 100 OR abs(r.fecha - l.fecha) <= 15)) q
    ), '[]'::jsonb);
END $function$;

-- 4 · Anular un recibo: todos sus movimientos del banco
CREATE OR REPLACE FUNCTION fin.fn_anular_recibo(p_recibo bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r fin.recibo_cobro%ROWTYPE; v_id bigint;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    SELECT * INTO r FROM fin.recibo_cobro WHERE id = p_recibo AND eliminado_en IS NULL FOR UPDATE;
    IF FOUND AND r.estado = 'vigente' AND nullif(btrim(p_motivo), '') IS NOT NULL THEN
        FOREACH v_id IN ARRAY ARRAY[r.movimiento_banco_id, r.descuento_movimiento_id] || coalesce(r.movimientos_banco_extra, '{}') LOOP
            CONTINUE WHEN v_id IS NULL
                       OR NOT EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = v_id AND m.estado = 'vigente' AND m.eliminado_en IS NULL);
            PERFORM set_config('fin.cont_fn', '1', true);
            UPDATE fin.cartola_linea SET movimiento_id = NULL WHERE movimiento_id = v_id;
            PERFORM fin.fn_anular_movimiento(v_id, left('Recibo ' || r.numero || ' anulado: ' || btrim(p_motivo), 500));
        END LOOP;
        PERFORM set_config('fin.cont_fn', '1', true);
        UPDATE fin.recibo_cobro SET movimiento_banco_id = NULL, descuento_movimiento_id = NULL, movimientos_banco_extra = NULL WHERE id = r.id;
    END IF;
    PERFORM fin.fn_anular_recibo_sin_banco(p_recibo, p_motivo);
END $function$;

-- Permisos de la nueva: los de fin.fn_conciliar (las otras tres ya existían y conservan los suyos)
DO $permisos$
DECLARE a record; v_acl aclitem[];
BEGIN
    SELECT p.proacl INTO v_acl FROM pg_proc p WHERE p.oid = 'fin.fn_conciliar(bigint,bigint)'::regprocedure;
    REVOKE ALL ON FUNCTION fin.fn_conciliar_recibo_con_lineas(bigint, bigint[], bigint) FROM PUBLIC;
    FOR a IN SELECT x.rolname FROM pg_roles x WHERE x.rolname LIKE 'tc\_%' LOOP
        EXECUTE 'REVOKE ALL ON FUNCTION fin.fn_conciliar_recibo_con_lineas(bigint, bigint[], bigint) FROM ' || quote_ident(a.rolname);
    END LOOP;
    IF v_acl IS NULL THEN
        GRANT EXECUTE ON FUNCTION fin.fn_conciliar_recibo_con_lineas(bigint, bigint[], bigint) TO PUBLIC;
    ELSE
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_conciliar_recibo_con_lineas(bigint, bigint[], bigint) TO ' || a.rol;
        END LOOP;
    END IF;
END $permisos$;

NOTIFY pgrst, 'reload schema';

SELECT 'aplicada'
       || ' · conciliar recibo con varias líneas: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_conciliar_recibo_con_lineas(bigint,bigint[],bigint)'::regprocedure), 'cualquiera')
       || ' (modelo fn_conciliar: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_conciliar(bigint,bigint)'::regprocedure), 'cualquiera') || ')'
       || ' · leer recibos: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_recibos_para_linea(bigint)'::regprocedure), 'cualquiera')
       || ' · anular recibo: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_anular_recibo(bigint,text)'::regprocedure), 'cualquiera') AS resultado;
