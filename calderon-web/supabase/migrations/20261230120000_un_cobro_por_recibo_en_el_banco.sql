-- Recibos de cobranza: en el banco, un solo movimiento por recibo.
-- No cambia web.version_base. Convierte los recibos ya hechos (no cambia el saldo de ninguna cuenta: lo controla y, si
-- alguno cambiara, no guarda nada). Se puede correr más de una vez.
--
-- Pedido (30/12/2026): el recibo RC-000009 (dos facturas) figuraba en el banco como dos cobros sueltos, cada uno «No está
-- en la cartola», y en el banco entró una sola plata. «Tendría que ser un cobro por recibo».
--
-- Cómo queda (un recibo con dos o más facturas que entró en un banco):
--   · Cada factura sigue teniendo su cobro (es lo que la marca como cobrada y hace su asiento), pero en la caja interna
--     «Cobros y pagos agrupados», que no se muestra como banco.
--   · En el banco queda UN movimiento por el total: una transferencia de esa caja al banco, «Recibo RC-… · cliente».
--     Queda anotado en el recibo (fin.recibo_cobro.movimiento_banco_id).
--   · Si la cartola ya tiene una línea pendiente por ese total (± fin.reimputar_dias días), se une sola.
--   · Si el banco acreditó menos, se une con «Un recibo de cobranza» (fin.fn_conciliar_con_recibo): el movimiento del
--     banco pasa a lo acreditado y la diferencia sale de la caja como gasto bancario (fin.recibo_cobro.descuento_movimiento_id).
--   · Anular el recibo anula también el movimiento del banco y el del descuento, y suelta la línea de la cartola.
-- Los recibos de una sola factura, los que entran en una caja y los que ya tienen cobros conciliados no cambian.
--
-- Resultado esperado: una fila con «hecho» (o «ya estaba») para cada función, la lista de recibos convertidos y
-- «saldos de las cuentas: iguales antes y después».

ALTER TABLE fin.recibo_cobro ADD COLUMN IF NOT EXISTS movimiento_banco_id bigint REFERENCES fin.movimiento (id) ON DELETE RESTRICT;
ALTER TABLE fin.recibo_cobro ADD COLUMN IF NOT EXISTS descuento_movimiento_id bigint REFERENCES fin.movimiento (id) ON DELETE RESTRICT;
COMMENT ON COLUMN fin.recibo_cobro.movimiento_banco_id IS '30/12/2026: el movimiento único del recibo en el banco (transferencia desde «Cobros y pagos agrupados»).';
COMMENT ON COLUMN fin.recibo_cobro.descuento_movimiento_id IS '30/12/2026: el egreso por lo que descontó el banco al acreditar el recibo.';

CREATE TEMP TABLE IF NOT EXISTS zz_res_recibos (o serial, t text);
DELETE FROM zz_res_recibos WHERE true;

-- 1 · Agrupar un recibo: los cobros a la caja interna y un solo movimiento en el banco
CREATE OR REPLACE FUNCTION fin.fn_recibo_agrupar(p_recibo bigint)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    r fin.recibo_cobro%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; l fin.cartola_linea%ROWTYPE; c record;
    v_n integer; v_total numeric; v_en_cuenta integer; v_conc integer; v_caja bigint; v_id bigint; v_cliente text;
    v_dias integer := greatest(coalesce(ref.fn_parametro_num('fin.reimputar_dias', 7), 7)::integer, 0);
BEGIN
    SELECT * INTO r FROM fin.recibo_cobro WHERE id = p_recibo AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND OR r.estado <> 'vigente' THEN RETURN 'no: el recibo no existe o está anulado'; END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = r.cuenta_dinero_id;
    IF cd.tipo <> 'banco' OR coalesce((to_jsonb(cd) ->> 'de_ajuste')::boolean, false) THEN RETURN 'no: no entró en un banco'; END IF;
    IF EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = r.movimiento_banco_id AND m.estado = 'vigente' AND m.eliminado_en IS NULL) THEN
        RETURN 'ya estaba';
    END IF;
    SELECT count(*), coalesce(sum(m.monto), 0), count(*) FILTER (WHERE m.cuenta_dinero_id = cd.id),
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = m.id))
      INTO v_n, v_total, v_en_cuenta, v_conc
      FROM fin.movimiento m
     WHERE m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL;
    IF v_n < 2 THEN RETURN 'no: tiene una sola factura (ya es un solo movimiento)'; END IF;
    IF v_conc > 0 THEN RETURN 'no: tiene cobros ya conciliados con la cartola'; END IF;
    IF v_en_cuenta <> v_n THEN RETURN 'no: sus cobros ya no están en la cuenta del recibo'; END IF;

    v_caja := fin.fn_caja_de_ajuste('Cobros y pagos agrupados', cd.moneda::text);
    PERFORM set_config('fin.cont_fn', '1', true);
    FOR c IN SELECT m.id FROM fin.movimiento m
              WHERE m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL ORDER BY m.id LOOP
        UPDATE fin.movimiento SET cuenta_dinero_id = v_caja WHERE id = c.id;
        PERFORM fin.fn_contabilizar_movimiento(c.id);
    END LOOP;

    -- Si la cartola ya trae una línea pendiente por el total, el movimiento del banco nace unido a ella
    SELECT * INTO l FROM fin.cartola_linea cl
     WHERE cl.cuenta_dinero_id = cd.id AND cl.movimiento_id IS NULL AND NOT cl.ignorada AND cl.monto = v_total
       AND abs(cl.fecha - r.fecha) <= v_dias
     ORDER BY abs(cl.fecha - r.fecha), cl.id LIMIT 1 FOR UPDATE;

    SELECT coalesce(to_jsonb(k) ->> 'razon_social', to_jsonb(k) ->> 'nombre', '') INTO v_cliente FROM mae.cliente k WHERE k.id = r.cliente_id;
    PERFORM set_config('fin.cont_fn', '1', true);
    INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, destino_id, monto_destino, descripcion)
    VALUES (coalesce(l.fecha, r.fecha), 'transferencia', v_caja, v_total, cd.id, v_total,
            left('Recibo ' || r.numero || coalesce(' · ' || nullif(v_cliente, ''), '') || ' (' || v_n || ' facturas)', 200))
    RETURNING id INTO v_id;
    PERFORM fin.fn_contabilizar_movimiento(v_id);
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.recibo_cobro SET movimiento_banco_id = v_id WHERE id = r.id;
    IF l.id IS NOT NULL THEN
        UPDATE fin.cartola_linea SET movimiento_id = v_id, ignorada = false WHERE id = l.id;
        RETURN 'agrupado y unido a la línea del banco del ' || to_char(l.fecha, 'DD/MM/YYYY');
    END IF;
    RETURN 'agrupado';
END $function$;
COMMENT ON FUNCTION fin.fn_recibo_agrupar(bigint) IS '30/12/2026: deja un solo movimiento del recibo en el banco (uso interno de los recibos).';
REVOKE ALL ON FUNCTION fin.fn_recibo_agrupar(bigint) FROM PUBLIC;

-- 2 · Hacer un recibo: como siempre, y después se agrupa
DO $envolver$
DECLARE v_acl aclitem[]; a record;
BEGIN
    IF to_regprocedure('fin.fn_registrar_recibo_sin_agrupar(jsonb)') IS NOT NULL THEN
        INSERT INTO zz_res_recibos (t) VALUES ('Hacer un recibo (un solo movimiento en el banco): ya estaba');
        RETURN;
    END IF;
    IF to_regprocedure('fin.fn_registrar_recibo(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'No encontré fin.fn_registrar_recibo(jsonb): avisar antes de seguir';
    END IF;
    SELECT proacl INTO v_acl FROM pg_proc WHERE oid = 'fin.fn_registrar_recibo(jsonb)'::regprocedure;
    ALTER FUNCTION fin.fn_registrar_recibo(jsonb) RENAME TO fn_registrar_recibo_sin_agrupar;
    EXECUTE $crear$
        CREATE FUNCTION fin.fn_registrar_recibo(p_datos jsonb)
        RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path TO 'pg_catalog', 'public', 'extensions'
        AS $f$
        DECLARE v jsonb; v_que text;
        BEGIN
            v := fin.fn_registrar_recibo_sin_agrupar(p_datos);
            v_que := fin.fn_recibo_agrupar((v ->> 'id')::bigint);
            -- Agrupado: los cobros ya no están en el banco, así que la imputación automática (429) no los toca
            IF v_que LIKE 'agrupado%' THEN PERFORM set_config('fin.sin_imputar_cartola', '1', true); END IF;
            RETURN v;
        END $f$
    $crear$;
    COMMENT ON FUNCTION fin.fn_registrar_recibo(jsonb) IS '30/12/2026: recibo de cobranza; con varias facturas en un banco, deja un solo movimiento en el banco.';
    REVOKE ALL ON FUNCTION fin.fn_registrar_recibo(jsonb) FROM PUBLIC;
    IF v_acl IS NULL THEN
        GRANT EXECUTE ON FUNCTION fin.fn_registrar_recibo(jsonb) TO PUBLIC;
    ELSE
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_registrar_recibo(jsonb) TO ' || a.rol;
        END LOOP;
    END IF;
    INSERT INTO zz_res_recibos (t) VALUES ('Hacer un recibo (un solo movimiento en el banco): hecho');
END $envolver$;

-- 3 · Anular un recibo: también su movimiento del banco y el descuento
DO $envolver$
DECLARE v_acl aclitem[]; a record;
BEGIN
    IF to_regprocedure('fin.fn_anular_recibo_sin_banco(bigint, text)') IS NOT NULL THEN
        INSERT INTO zz_res_recibos (t) VALUES ('Anular un recibo (anula también el movimiento del banco): ya estaba');
        RETURN;
    END IF;
    IF to_regprocedure('fin.fn_anular_recibo(bigint, text)') IS NULL THEN
        RAISE EXCEPTION 'No encontré fin.fn_anular_recibo(bigint, text): avisar antes de seguir';
    END IF;
    SELECT proacl INTO v_acl FROM pg_proc WHERE oid = 'fin.fn_anular_recibo(bigint, text)'::regprocedure;
    ALTER FUNCTION fin.fn_anular_recibo(bigint, text) RENAME TO fn_anular_recibo_sin_banco;
    EXECUTE $crear$
        CREATE FUNCTION fin.fn_anular_recibo(p_recibo bigint, p_motivo text)
        RETURNS void
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path TO 'pg_catalog', 'public', 'extensions'
        AS $f$
        DECLARE r fin.recibo_cobro%ROWTYPE; v_id bigint;
        BEGIN
            PERFORM fin.fn_exigir_finanzas();
            SELECT * INTO r FROM fin.recibo_cobro WHERE id = p_recibo AND eliminado_en IS NULL FOR UPDATE;
            IF FOUND AND r.estado = 'vigente' AND nullif(btrim(p_motivo), '') IS NOT NULL THEN
                FOREACH v_id IN ARRAY ARRAY[r.movimiento_banco_id, r.descuento_movimiento_id] LOOP
                    CONTINUE WHEN v_id IS NULL
                               OR NOT EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = v_id AND m.estado = 'vigente' AND m.eliminado_en IS NULL);
                    PERFORM set_config('fin.cont_fn', '1', true);
                    UPDATE fin.cartola_linea SET movimiento_id = NULL WHERE movimiento_id = v_id;
                    PERFORM fin.fn_anular_movimiento(v_id, left('Recibo ' || r.numero || ' anulado: ' || btrim(p_motivo), 500));
                END LOOP;
                PERFORM set_config('fin.cont_fn', '1', true);
                UPDATE fin.recibo_cobro SET movimiento_banco_id = NULL, descuento_movimiento_id = NULL WHERE id = r.id;
            END IF;
            PERFORM fin.fn_anular_recibo_sin_banco(p_recibo, p_motivo);
        END $f$
    $crear$;
    COMMENT ON FUNCTION fin.fn_anular_recibo(bigint, text) IS '30/12/2026: anula el recibo, sus cobros, su movimiento del banco y el descuento del banco.';
    REVOKE ALL ON FUNCTION fin.fn_anular_recibo(bigint, text) FROM PUBLIC;
    IF v_acl IS NULL THEN
        GRANT EXECUTE ON FUNCTION fin.fn_anular_recibo(bigint, text) TO PUBLIC;
    ELSE
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_anular_recibo(bigint, text) TO ' || a.rol;
        END LOOP;
    END IF;
    INSERT INTO zz_res_recibos (t) VALUES ('Anular un recibo (anula también el movimiento del banco): hecho');
END $envolver$;

-- 4 · Los recibos que pueden ser una línea del banco: ahora miran el movimiento único del recibo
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
                   AND r.cuenta_dinero_id IN (cd.id, coalesce(v_caja, 0))
                   AND NOT EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = r.movimiento_banco_id)
                 GROUP BY r.id, r.numero, r.fecha, r.cliente_id
                HAVING bool_and(m.cuenta_dinero_id IN (cd.id, coalesce(v_caja, 0)))
                   AND NOT bool_or(EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = m.id))
                   AND sum(m.monto) >= l.monto AND sum(m.monto) - l.monto <= sum(m.monto) * v_pct / 100) q
    ), '[]'::jsonb);
END $function$;

-- 5 · Conciliar la línea con el recibo: usa el movimiento único del recibo (o lo crea, si el recibo es de los de antes)
CREATE OR REPLACE FUNCTION fin.fn_conciliar_con_recibo(p_linea bigint, p_recibo bigint, p_cuenta_descuento bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := fin.fn_exigir_finanzas();
    l fin.cartola_linea%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; r fin.recibo_cobro%ROWTYPE; c record;
    v_caja bigint; v_total numeric := 0; v_n integer := 0; v_dif numeric; v_id bigint; v_gasto bigint; v_nota text; v_desc text;
    v_pct numeric := least(greatest(coalesce(ref.fn_parametro_num('fin.recibo_descuento_banco_pct', 5), 5), 0), 30);
    v_sin_imputar text := coalesce(current_setting('fin.sin_imputar_cartola', true), '');
BEGIN
    PERFORM set_config('fin.cont_fn', '1', true);
    SELECT * INTO l FROM fin.cartola_linea WHERE id = p_linea FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La línea de la cartola no existe' USING ERRCODE = 'P0002'; END IF;
    IF l.movimiento_id IS NOT NULL THEN RAISE EXCEPTION 'La línea ya está conciliada' USING ERRCODE = '55000'; END IF;
    IF l.monto <= 0 THEN RAISE EXCEPTION 'Un recibo de cobranza se une con una línea de plata que entró' USING ERRCODE = '22023'; END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = l.cuenta_dinero_id;
    SELECT * INTO r FROM fin.recibo_cobro WHERE id = p_recibo AND estado = 'vigente' AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El recibo no existe o está anulado' USING ERRCODE = 'P0002'; END IF;
    IF r.moneda <> cd.moneda THEN RAISE EXCEPTION 'El recibo % está en % y la cuenta en %', r.numero, r.moneda, cd.moneda USING ERRCODE = '22023'; END IF;

    v_caja := fin.fn_caja_de_ajuste('Cobros y pagos agrupados', cd.moneda::text);
    IF r.cuenta_dinero_id NOT IN (cd.id, v_caja) THEN
        RAISE EXCEPTION 'El recibo % entró en otra cuenta: no es de esta línea', r.numero USING ERRCODE = '22023';
    END IF;
    -- El movimiento único del recibo en el banco, si ya lo tiene
    SELECT m.id INTO v_id FROM fin.movimiento m WHERE m.id = r.movimiento_banco_id AND m.estado = 'vigente' AND m.eliminado_en IS NULL FOR UPDATE;
    IF v_id IS NOT NULL AND EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = v_id) THEN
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
    -- Un descuento de una conciliación anterior de este recibo (que después se soltó) ya no vale
    IF EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = r.descuento_movimiento_id AND m.estado = 'vigente' AND m.eliminado_en IS NULL) THEN
        PERFORM fin.fn_anular_movimiento(r.descuento_movimiento_id, 'El recibo ' || r.numero || ' se volvió a conciliar con el banco');
        PERFORM set_config('fin.cont_fn', '1', true);
    END IF;
    v_nota := 'Acreditado por el banco el ' || to_char(l.fecha, 'DD/MM/YYYY') || ' junto con el resto del recibo ' || r.numero;
    FOR c IN SELECT m.id FROM fin.movimiento m
              WHERE m.recibo_id = r.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL AND m.cuenta_dinero_id <> v_caja ORDER BY m.id LOOP
        UPDATE fin.movimiento SET cuenta_dinero_id = v_caja, descripcion = left(concat_ws(' · ', nullif(descripcion, ''), v_nota), 200) WHERE id = c.id;
        PERFORM fin.fn_contabilizar_movimiento(c.id);
    END LOOP;

    v_desc := left('Recibo ' || r.numero || ' (' || v_n || CASE WHEN v_n = 1 THEN ' factura' ELSE ' facturas' END || '): lo que acreditó el banco', 200);
    IF v_id IS NOT NULL THEN
        UPDATE fin.movimiento SET fecha = l.fecha, monto = l.monto, monto_destino = l.monto, descripcion = v_desc WHERE id = v_id;
    ELSE
        INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, destino_id, monto_destino, descripcion)
        VALUES (l.fecha, 'transferencia', v_caja, l.monto, cd.id, l.monto, v_desc)
        RETURNING id INTO v_id;
    END IF;
    PERFORM fin.fn_contabilizar_movimiento(v_id);
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.cartola_linea SET movimiento_id = v_id, ignorada = false WHERE id = l.id;

    IF v_dif > 0 THEN
        INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, cuenta_id, descripcion)
        VALUES (l.fecha, 'egreso', v_caja, v_dif, p_cuenta_descuento::smallint,
                left('Descuento del banco en el cobro del recibo ' || r.numero || ': acreditó ' || l.monto || ' de ' || v_total, 200))
        RETURNING id INTO v_gasto;
        PERFORM fin.fn_contabilizar_movimiento(v_gasto);
    END IF;
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.recibo_cobro SET movimiento_banco_id = v_id, descuento_movimiento_id = v_gasto WHERE id = r.id;
    PERFORM set_config('fin.sin_imputar_cartola', v_sin_imputar, true);

    RETURN jsonb_build_object('recibo', r.numero, 'total', v_total, 'acreditado', l.monto, 'descuento', v_dif, 'movimiento_id', v_id, 'gasto_id', v_gasto);
END $function$;

-- Permisos de las dos anteriores: la que lee, los de fin.fn_cartola; la que concilia, los de fin.fn_conciliar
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
        FOR a IN SELECT x.rolname FROM pg_roles x WHERE x.rolname LIKE 'tc\_%' LOOP
            EXECUTE 'REVOKE ALL ON FUNCTION ' || par.nueva || ' FROM ' || quote_ident(a.rolname);
        END LOOP;
        IF v_acl IS NULL THEN
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO PUBLIC';
            CONTINUE;
        END IF;
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO ' || a.rol;
        END LOOP;
    END LOOP;
END $permisos$;

-- 6 · Los recibos ya hechos, a la forma nueva. Ningún saldo puede cambiar: si cambia, no se guarda nada.
DO $convertir$
DECLARE r record; v_que text; v_antes jsonb; v_despues jsonb; v_n integer := 0;
BEGIN
    SELECT jsonb_object_agg(c.id, fin.fn_saldo_cuenta_dinero(c.id)) INTO v_antes FROM fin.cuenta_dinero c WHERE c.eliminado_en IS NULL;
    PERFORM set_config('fin.sin_imputar_cartola', '1', true);
    FOR r IN SELECT x.id, x.numero, x.fecha, cd.nombre AS cuenta
               FROM fin.recibo_cobro x JOIN fin.cuenta_dinero cd ON cd.id = x.cuenta_dinero_id
              WHERE x.estado = 'vigente' AND x.eliminado_en IS NULL
                AND (SELECT count(*) FROM fin.movimiento m
                      WHERE m.recibo_id = x.id AND m.tipo = 'cobro' AND m.estado = 'vigente' AND m.eliminado_en IS NULL) > 1
              ORDER BY x.id LOOP
        BEGIN
            v_que := fin.fn_recibo_agrupar(r.id);
        EXCEPTION WHEN OTHERS THEN
            v_que := 'NO CONVERTIDO, dio error: ' || SQLERRM;
        END;
        IF v_que LIKE 'agrupado%' THEN v_n := v_n + 1; END IF;
        INSERT INTO zz_res_recibos (t) VALUES (r.numero || ' · ' || to_char(r.fecha, 'DD/MM/YYYY') || ' · ' || r.cuenta || ' · ' || v_que);
    END LOOP;
    SELECT jsonb_object_agg(c.id, fin.fn_saldo_cuenta_dinero(c.id)) INTO v_despues FROM fin.cuenta_dinero c WHERE c.eliminado_en IS NULL;
    IF EXISTS (SELECT 1 FROM jsonb_each_text(v_antes) a
                WHERE (v_despues ->> a.key)::numeric IS DISTINCT FROM a.value::numeric) THEN
        RAISE EXCEPTION 'La conversión cambiaría el saldo de alguna cuenta (%): no se guardó nada, avisar',
            (SELECT string_agg(a.key || ': ' || a.value || ' → ' || coalesce(v_despues ->> a.key, '?'), ', ')
               FROM jsonb_each_text(v_antes) a WHERE (v_despues ->> a.key)::numeric IS DISTINCT FROM a.value::numeric);
    END IF;
    INSERT INTO zz_res_recibos (t) VALUES ('Recibos convertidos ahora: ' || v_n || ' · saldos de las cuentas: iguales antes y después');
END $convertir$;

NOTIFY pgrst, 'reload schema';

SELECT string_agg(t, E'\n' ORDER BY o)
       || E'\npermisos · hacer recibo: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_registrar_recibo(jsonb)'::regprocedure), 'cualquiera')
       || ' (antes: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_registrar_recibo_sin_agrupar(jsonb)'::regprocedure), 'cualquiera') || ')'
       || E'\npermisos · anular recibo: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_anular_recibo(bigint,text)'::regprocedure), 'cualquiera')
       || ' (antes: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_anular_recibo_sin_banco(bigint,text)'::regprocedure), 'cualquiera') || ')'
       || E'\npermisos · conciliar con recibo: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_conciliar_con_recibo(bigint,bigint,bigint)'::regprocedure), 'cualquiera')
       AS resultado
  FROM zz_res_recibos;
