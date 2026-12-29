-- Bancos: conciliar una línea del banco con un recibo de cobranza, con el descuento del banco como gasto bancario.
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Pedido (29/12/2026): el recibo RC-000009 (dos facturas, US$ 5.200) es la línea «Rec Or de Pago» de US$ 5.054,15 del
-- 02/12: el banco acreditó menos por sus costos. Cada cobro del recibo quedaba como «No está en la cartola» y la línea,
-- sin conciliar. Una línea se une con un solo movimiento, así que no había forma de unirla con el recibo entero.
--
-- Cómo queda (mismo mecanismo que usa el sistema cuando agrupa varios pagos de una misma línea, migración 429):
--   · Los cobros del recibo pasan a la caja interna «Cobros y pagos agrupados» (las facturas siguen cobradas, sin cambios).
--   · Se crea una transferencia de esa caja al banco por lo que el banco acreditó, unida a la línea.
--   · La diferencia (lo que descontó el banco) sale de esa caja como egreso a la cuenta contable que se elija (gastos bancarios).
--   La caja queda en cero y el banco, con lo que de verdad entró.
--
--   fin.fn_recibos_para_linea(línea): los recibos que pueden ser esa línea (misma moneda, cobros sin conciliar, suman lo
--       acreditado o hasta fin.recibo_descuento_banco_pct % más; por defecto 5).
--   fin.fn_conciliar_con_recibo(línea, recibo, cuenta contable del descuento): lo hace. Finanzas o TI.
-- Resultado esperado: «aplicada» y, para cada función nueva, los mismos permisos que su modelo.

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fin.recibo_descuento_banco_pct', '5'::jsonb,
       'Bancos: hasta qué % menos que el total del recibo puede acreditar el banco para conciliar la línea con ese recibo (costos bancarios).'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.recibo_descuento_banco_pct');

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
        SELECT jsonb_agg(jsonb_build_object('id', q.id, 'numero', q.numero, 'fecha', q.fecha, 'cliente', q.cliente,
                                            'facturas', q.n, 'total', q.total, 'descuento', q.total - l.monto)
                         ORDER BY abs(q.fecha - l.fecha), q.total - l.monto, q.id)
          FROM (SELECT r.id, r.numero, r.fecha, count(*) AS n, sum(m.monto) AS total,
                       (SELECT coalesce(to_jsonb(c) ->> 'razon_social', to_jsonb(c) ->> 'nombre', '') FROM mae.cliente c WHERE c.id = r.cliente_id) AS cliente
                  FROM fin.recibo_cobro r
                  JOIN fin.movimiento m ON m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL
                 WHERE r.estado = 'vigente' AND r.eliminado_en IS NULL AND r.moneda = cd.moneda
                 GROUP BY r.id, r.numero, r.fecha, r.cliente_id
                HAVING bool_and(m.cuenta_dinero_id IN (cd.id, coalesce(v_caja, 0)))
                   AND NOT bool_or(EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = m.id))
                   AND sum(m.monto) >= l.monto AND sum(m.monto) - l.monto <= sum(m.monto) * v_pct / 100) q
    ), '[]'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION fin.fn_conciliar_con_recibo(p_linea bigint, p_recibo bigint, p_cuenta_descuento bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := fin.fn_exigir_finanzas();
    l fin.cartola_linea%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; r fin.recibo_cobro%ROWTYPE; c record;
    v_caja bigint; v_total numeric := 0; v_n integer := 0; v_dif numeric; v_id bigint; v_gasto bigint; v_nota text;
    v_pct numeric := least(greatest(coalesce(ref.fn_parametro_num('fin.recibo_descuento_banco_pct', 5), 5), 0), 30);
    v_sin_imputar text := coalesce(current_setting('fin.sin_imputar_cartola', true), '');
BEGIN
    PERFORM set_config('fin.cont_fn', '1', true);
    SELECT * INTO l FROM fin.cartola_linea WHERE id = p_linea FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La línea de la cartola no existe' USING ERRCODE = 'P0002'; END IF;
    IF l.movimiento_id IS NOT NULL THEN RAISE EXCEPTION 'La línea ya está conciliada' USING ERRCODE = '55000'; END IF;
    IF l.monto <= 0 THEN RAISE EXCEPTION 'Un recibo de cobranza se une con una línea de plata que entró' USING ERRCODE = '22023'; END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = l.cuenta_dinero_id;
    SELECT * INTO r FROM fin.recibo_cobro WHERE id = p_recibo AND estado = 'vigente' AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'El recibo no existe o está anulado' USING ERRCODE = 'P0002'; END IF;
    IF r.moneda <> cd.moneda THEN RAISE EXCEPTION 'El recibo % está en % y la cuenta en %', r.numero, r.moneda, cd.moneda USING ERRCODE = '22023'; END IF;

    v_caja := fin.fn_caja_de_ajuste('Cobros y pagos agrupados', cd.moneda::text);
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

    v_dif := v_total - l.monto;
    IF v_dif < 0 THEN
        RAISE EXCEPTION 'El banco acreditó % y el recibo % suma %: entró más de lo cobrado, no es un descuento del banco', l.monto, r.numero, v_total USING ERRCODE = '22023';
    END IF;
    IF v_dif > v_total * v_pct / 100 THEN
        RAISE EXCEPTION 'El banco acreditó % y el recibo % suma %: la diferencia (%) es más del % %% del recibo. Revisá que sea el recibo de esta línea',
            l.monto, r.numero, v_total, v_dif, v_pct USING ERRCODE = '22023';
    END IF;
    IF v_dif > 0 THEN
        IF p_cuenta_descuento IS NULL THEN RAISE EXCEPTION 'Elegí la cuenta contable del descuento del banco (gastos bancarios)' USING ERRCODE = '22023'; END IF;
        IF NOT EXISTS (SELECT 1 FROM fin.cuenta_contable k WHERE k.id = p_cuenta_descuento AND k.eliminado_en IS NULL AND k.imputable) THEN
            RAISE EXCEPTION 'La cuenta contable del descuento no existe o no admite movimientos' USING ERRCODE = '22023';
        END IF;
    END IF;

    -- Estos movimientos los arma esta función: que la imputación automática (429) no los toque
    PERFORM set_config('fin.sin_imputar_cartola', '1', true);
    v_nota := 'Acreditado por el banco el ' || to_char(l.fecha, 'DD/MM/YYYY') || ' junto con el resto del recibo ' || r.numero;
    FOR c IN SELECT m.id FROM fin.movimiento m
              WHERE m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL AND m.cuenta_dinero_id <> v_caja ORDER BY m.id LOOP
        UPDATE fin.movimiento SET cuenta_dinero_id = v_caja, descripcion = left(concat_ws(' · ', nullif(descripcion, ''), v_nota), 400) WHERE id = c.id;
        PERFORM fin.fn_contabilizar_movimiento(c.id);
    END LOOP;

    INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, destino_id, monto_destino, descripcion)
    VALUES (l.fecha, 'transferencia', v_caja, l.monto, cd.id, l.monto,
            left('Cobro del recibo ' || r.numero || ' (' || v_n || CASE WHEN v_n = 1 THEN ' factura' ELSE ' facturas' END || '): lo que acreditó el banco', 400))
    RETURNING id INTO v_id;
    PERFORM fin.fn_contabilizar_movimiento(v_id);
    UPDATE fin.cartola_linea SET movimiento_id = v_id, ignorada = false WHERE id = l.id;

    IF v_dif > 0 THEN
        INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, cuenta_id, descripcion)
        VALUES (l.fecha, 'egreso', v_caja, v_dif, p_cuenta_descuento::smallint,
                left('Descuento del banco en el cobro del recibo ' || r.numero || ': acreditó ' || l.monto || ' de ' || v_total, 400))
        RETURNING id INTO v_gasto;
        PERFORM fin.fn_contabilizar_movimiento(v_gasto);
    END IF;
    PERFORM set_config('fin.sin_imputar_cartola', v_sin_imputar, true);

    RETURN jsonb_build_object('recibo', r.numero, 'total', v_total, 'acreditado', l.monto, 'descuento', v_dif, 'movimiento_id', v_id, 'gasto_id', v_gasto);
END $function$;

-- Permisos: la que lee, los de fin.fn_cartola (la lectura de esa misma pantalla); la que concilia, los de fin.fn_conciliar.
-- Si la función modelo no tiene permisos propios (la ejecuta cualquiera), se copia eso.
DO $permisos$
DECLARE a record; par record; v_acl aclitem[];
BEGIN
    FOR par IN SELECT * FROM (VALUES
            ('fin.fn_recibos_para_linea(bigint)', 'fn_cartola'),
            ('fin.fn_conciliar_con_recibo(bigint, bigint, bigint)', 'fn_conciliar')) AS t(nueva, modelo)
    LOOP
        SELECT p.proacl INTO v_acl FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'fin' AND p.proname = par.modelo ORDER BY p.oid LIMIT 1;
        EXECUTE 'REVOKE ALL ON FUNCTION ' || par.nueva || ' FROM PUBLIC';
        FOR a IN SELECT r.rolname FROM pg_roles r WHERE r.rolname IN ('tc_app', 'tc_admin') LOOP
            EXECUTE 'REVOKE ALL ON FUNCTION ' || par.nueva || ' FROM ' || quote_ident(a.rolname);
        END LOOP;
        IF v_acl IS NULL THEN
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO PUBLIC';
            CONTINUE;
        END IF;
        FOR a IN
            SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
              FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE'
        LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO ' || a.rol;
        END LOOP;
    END LOOP;
END $permisos$;

SELECT 'aplicada'
       || ' · leer recibos: ' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = 'fin.fn_recibos_para_linea(bigint)'::regprocedure), 'cualquiera')
       || ' (modelo fn_cartola: ' || coalesce((SELECT p.proacl::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'fin' AND p.proname = 'fn_cartola' LIMIT 1), 'cualquiera') || ')'
       || ' · conciliar con recibo: ' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = 'fin.fn_conciliar_con_recibo(bigint,bigint,bigint)'::regprocedure), 'cualquiera')
       || ' (modelo fn_conciliar: ' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = 'fin.fn_conciliar(bigint,bigint)'::regprocedure), 'cualquiera') || ')' AS resultado;
