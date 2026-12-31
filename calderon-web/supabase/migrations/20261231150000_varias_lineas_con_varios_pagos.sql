-- Bancos: unir varias líneas de la cartola con varios pagos (o cobros) que suman lo mismo.
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Pedido (31/12/2026): la cuota 40 del leasing BK (12.640.073) y su interés por mora (581.451) salieron del banco en tres
-- transferencias (7.000.000 + 6.220.524 + 1.000). Suman igual (13.221.524), pero no había forma de unirlas.
--
--   · fin.fn_conciliar_varios(cuenta, líneas[], movimientos[]): los pagos pasan a la caja «Cobros y pagos agrupados» y cada
--     línea queda como una transferencia entre el banco y esa caja (como ya se hace con los recibos). El banco baja una sola
--     vez, por lo que dice la cartola; la caja queda en 0. Los pagos toman la fecha de la última línea.
--     Las sumas tienen que ser iguales. No admite transferencias ni cobros de recibos (tienen su opción).
--   · fin.fn_desconciliar (el botón «Soltar»): si la línea es de una de estas uniones, deshace la unión entera y los pagos
--     vuelven a su banco, con su fecha. Si no, hace lo de siempre.
-- Resultado esperado: «aplicada» y los permisos iguales a los de fin.fn_conciliar.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS fin.union_cartola (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cuenta_dinero_id bigint NOT NULL,
    lineas bigint[] NOT NULL,
    movimientos jsonb NOT NULL,
    transferencias bigint[] NOT NULL,
    total numeric NOT NULL,
    creado_en timestamptz NOT NULL DEFAULT now(),
    creado_por bigint,
    deshecha_en timestamptz,
    deshecha_por bigint
);
REVOKE ALL ON fin.union_cartola FROM PUBLIC;
COMMENT ON TABLE fin.union_cartola IS '31/12/2026: varias líneas del banco unidas con varios pagos. «movimientos» guarda cómo estaba cada pago, para poder deshacer.';

CREATE OR REPLACE FUNCTION fin.fn_conciliar_varios(p_cuenta bigint, p_lineas bigint[], p_movimientos bigint[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := fin.fn_exigir_finanzas();
    cd fin.cuenta_dinero%ROWTYPE; l record; m record;
    v_lin bigint[]; v_mov bigint[]; v_tl numeric; v_tm numeric; v_n integer; v_sentidos integer; v_ultima date;
    v_caja bigint; v_sale boolean; v_numeros text; v_nota text; v_id bigint; v_trans bigint[] := '{}'; v_antes jsonb := '[]'; v_i integer := 0;
    v_sin_imputar text := coalesce(current_setting('fin.sin_imputar_cartola', true), '');
BEGIN
    SELECT array_agg(DISTINCT x) INTO v_lin FROM unnest(p_lineas) x WHERE x IS NOT NULL;
    SELECT array_agg(DISTINCT x) INTO v_mov FROM unnest(p_movimientos) x WHERE x IS NOT NULL;
    IF v_lin IS NULL THEN RAISE EXCEPTION 'Marcá las líneas del banco' USING ERRCODE = '22023'; END IF;
    IF v_mov IS NULL THEN RAISE EXCEPTION 'Marcá los pagos que son esas líneas' USING ERRCODE = '22023'; END IF;
    IF cardinality(v_lin) > 20 OR cardinality(v_mov) > 20 THEN RAISE EXCEPTION 'Hasta 20 líneas y 20 pagos por vez' USING ERRCODE = '22023'; END IF;
    IF cardinality(v_lin) = 1 AND cardinality(v_mov) = 1 THEN
        RAISE EXCEPTION 'Es una sola línea con un solo pago: usá «Un movimiento que ya cargué»' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = p_cuenta AND eliminado_en IS NULL;
    IF NOT FOUND OR cd.tipo <> 'banco' THEN RAISE EXCEPTION 'La cuenta no existe o no es un banco' USING ERRCODE = 'P0002'; END IF;

    PERFORM 1 FROM fin.cartola_linea WHERE id = ANY (v_lin) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM fin.movimiento WHERE id = ANY (v_mov) ORDER BY id FOR UPDATE;

    SELECT count(*), coalesce(sum(monto), 0), max(fecha), count(DISTINCT sign(monto)) INTO v_n, v_tl, v_ultima, v_sentidos
      FROM fin.cartola_linea WHERE id = ANY (v_lin) AND cuenta_dinero_id = cd.id;
    IF v_n <> cardinality(v_lin) THEN RAISE EXCEPTION 'Hay una línea que no es de esta cuenta' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM fin.cartola_linea WHERE id = ANY (v_lin) AND movimiento_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Una de las líneas ya está conciliada: actualizá la pantalla' USING ERRCODE = '55000';
    END IF;
    IF v_sentidos <> 1 OR v_tl = 0 THEN RAISE EXCEPTION 'Marcá líneas que sean todas salidas o todas entradas' USING ERRCODE = '22023'; END IF;
    v_sale := v_tl < 0;

    v_tm := 0; v_n := 0;
    FOR m IN SELECT x.*, fin.fn_monto_con_signo(x, cd.id) AS con_signo FROM fin.movimiento x WHERE x.id = ANY (v_mov) ORDER BY x.id LOOP
        IF m.estado <> 'vigente' OR m.eliminado_en IS NOT NULL THEN RAISE EXCEPTION 'El % está anulado', m.numero USING ERRCODE = '55000'; END IF;
        IF m.tipo = 'transferencia' THEN RAISE EXCEPTION 'El % es una transferencia entre cuentas: no se puede juntar con otros', m.numero USING ERRCODE = '22023'; END IF;
        IF m.cuenta_dinero_id <> cd.id THEN RAISE EXCEPTION 'El % está registrado en otra cuenta', m.numero USING ERRCODE = '22023'; END IF;
        IF m.recibo_id IS NOT NULL THEN
            RAISE EXCEPTION 'El % es de un recibo de cobranza: usá «Un recibo de cobranza» en la línea', m.numero USING ERRCODE = '22023';
        END IF;
        IF EXISTS (SELECT 1 FROM fin.cartola_linea WHERE movimiento_id = m.id) THEN
            RAISE EXCEPTION 'El % ya está conciliado con otra línea', m.numero USING ERRCODE = '55000';
        END IF;
        IF (m.con_signo < 0) <> v_sale THEN RAISE EXCEPTION 'El % va en el otro sentido que las líneas', m.numero USING ERRCODE = '22023'; END IF;
        v_tm := v_tm + m.con_signo; v_n := v_n + 1;
        v_numeros := concat_ws(', ', v_numeros, m.numero);
        v_antes := v_antes || jsonb_build_object('id', m.id, 'fecha', m.fecha, 'descripcion', m.descripcion);
    END LOOP;
    IF v_n <> cardinality(v_mov) THEN RAISE EXCEPTION 'Uno de los pagos no existe' USING ERRCODE = 'P0002'; END IF;
    IF v_tm <> v_tl THEN
        RAISE EXCEPTION 'Las líneas suman % y los pagos %: la diferencia es %', abs(v_tl), abs(v_tm), abs(v_tl - v_tm) USING ERRCODE = '22023';
    END IF;

    v_caja := fin.fn_caja_de_ajuste('Cobros y pagos agrupados', cd.moneda::text);
    PERFORM set_config('fin.sin_imputar_cartola', '1', true);

    -- 1 · Los pagos pasan a la caja, con la fecha en que terminaron de salir
    v_nota := cardinality(v_lin) || CASE WHEN cardinality(v_lin) = 1 THEN ' línea' ELSE ' líneas' END || ' de ' || cd.nombre;
    FOR m IN SELECT x.id FROM fin.movimiento x WHERE x.id = ANY (v_mov) ORDER BY x.id LOOP
        PERFORM set_config('fin.cont_fn', '1', true);
        UPDATE fin.movimiento SET cuenta_dinero_id = v_caja, fecha = v_ultima,
               descripcion = CASE WHEN length(concat_ws(' · ', nullif(descripcion, ''), v_nota)) <= 200
                                  THEN concat_ws(' · ', nullif(descripcion, ''), v_nota) ELSE descripcion END
         WHERE id = m.id;
        PERFORM fin.fn_contabilizar_movimiento(m.id);
    END LOOP;

    -- 2 · Cada línea, una transferencia entre el banco y la caja
    FOR l IN SELECT * FROM fin.cartola_linea WHERE id = ANY (v_lin) ORDER BY fecha, id LOOP
        v_i := v_i + 1;
        PERFORM set_config('fin.cont_fn', '1', true);
        INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, destino_id, monto_destino, descripcion)
        VALUES (l.fecha, 'transferencia', CASE WHEN v_sale THEN cd.id ELSE v_caja END, abs(l.monto),
                CASE WHEN v_sale THEN v_caja ELSE cd.id END, abs(l.monto),
                left(CASE WHEN v_sale THEN 'Pago de ' ELSE 'Cobro de ' END || v_numeros
                     || CASE WHEN cardinality(v_lin) > 1 THEN ' (parte ' || v_i || ' de ' || cardinality(v_lin) || ')' ELSE '' END, 200))
        RETURNING id INTO v_id;
        PERFORM fin.fn_contabilizar_movimiento(v_id);
        PERFORM set_config('fin.cont_fn', '1', true);
        UPDATE fin.cartola_linea SET movimiento_id = v_id, ignorada = false WHERE id = l.id;
        v_trans := v_trans || v_id;
    END LOOP;

    INSERT INTO fin.union_cartola (cuenta_dinero_id, lineas, movimientos, transferencias, total, creado_por)
    VALUES (cd.id, v_lin, v_antes, v_trans, v_tl, v_usr) RETURNING id INTO v_id;
    PERFORM set_config('fin.sin_imputar_cartola', v_sin_imputar, true);
    RETURN jsonb_build_object('union', v_id, 'lineas', cardinality(v_lin), 'pagos', cardinality(v_mov), 'total', v_tl);
END $function$;
COMMENT ON FUNCTION fin.fn_conciliar_varios(bigint, bigint[], bigint[]) IS '31/12/2026: une varias líneas de la cartola con varios pagos o cobros que suman lo mismo.';

-- «Soltar»: la de siempre queda como fn_desconciliar_una y la nueva mira antes si es una unión
DO $r$
BEGIN
    IF to_regprocedure('fin.fn_desconciliar_una(bigint)') IS NULL THEN
        IF to_regprocedure('fin.fn_desconciliar(bigint)') IS NULL
           OR (SELECT prorettype FROM pg_proc WHERE oid = to_regprocedure('fin.fn_desconciliar(bigint)')) <> 'void'::regtype THEN
            RAISE EXCEPTION 'fin.fn_desconciliar no es como se esperaba: avisame antes de seguir';
        END IF;
        ALTER FUNCTION fin.fn_desconciliar(bigint) RENAME TO fn_desconciliar_una;
    END IF;
END $r$;

CREATE OR REPLACE FUNCTION fin.fn_desconciliar(p_linea bigint)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE u fin.union_cartola%ROWTYPE; v_usr bigint; v_id bigint; x jsonb;
        v_sin_imputar text := coalesce(current_setting('fin.sin_imputar_cartola', true), '');
BEGIN
    SELECT q.* INTO u FROM fin.union_cartola q JOIN fin.cartola_linea l ON l.id = p_linea AND l.movimiento_id = ANY (q.transferencias)
     WHERE q.deshecha_en IS NULL;
    IF u.id IS NULL THEN
        PERFORM fin.fn_desconciliar_una(p_linea);
        RETURN;
    END IF;
    v_usr := fin.fn_exigir_finanzas();
    PERFORM set_config('fin.sin_imputar_cartola', '1', true);
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.cartola_linea SET movimiento_id = NULL WHERE movimiento_id = ANY (u.transferencias);
    FOREACH v_id IN ARRAY u.transferencias LOOP
        IF EXISTS (SELECT 1 FROM fin.movimiento WHERE id = v_id AND estado = 'vigente' AND eliminado_en IS NULL) THEN
            PERFORM fin.fn_anular_movimiento(v_id, 'Se soltó la unión de varias líneas del banco con varios pagos');
        END IF;
    END LOOP;
    FOR x IN SELECT * FROM jsonb_array_elements(u.movimientos) LOOP
        PERFORM set_config('fin.cont_fn', '1', true);
        UPDATE fin.movimiento SET cuenta_dinero_id = u.cuenta_dinero_id, fecha = (x ->> 'fecha')::date, descripcion = x ->> 'descripcion'
         WHERE id = (x ->> 'id')::bigint AND estado = 'vigente' AND eliminado_en IS NULL;
        IF FOUND THEN PERFORM fin.fn_contabilizar_movimiento((x ->> 'id')::bigint); END IF;
    END LOOP;
    UPDATE fin.union_cartola SET deshecha_en = now(), deshecha_por = v_usr WHERE id = u.id;
    PERFORM set_config('fin.sin_imputar_cartola', v_sin_imputar, true);
END $function$;

-- Permisos: unir, como fin.fn_conciliar; soltar, los que ya tenía
DO $permisos$
DECLARE a record; par record; v_acl aclitem[];
BEGIN
    FOR par IN SELECT * FROM (VALUES ('fin.fn_conciliar_varios(bigint,bigint[],bigint[])', 'fin.fn_conciliar(bigint,bigint)'),
                                     ('fin.fn_desconciliar(bigint)', 'fin.fn_desconciliar_una(bigint)')) t(nueva, modelo) LOOP
        SELECT p.proacl INTO v_acl FROM pg_proc p WHERE p.oid = par.modelo::regprocedure;
        EXECUTE 'REVOKE ALL ON FUNCTION ' || par.nueva || ' FROM PUBLIC';
        FOR a IN SELECT x.rolname FROM pg_roles x WHERE x.rolname LIKE 'tc\_%' LOOP
            EXECUTE 'REVOKE ALL ON FUNCTION ' || par.nueva || ' FROM ' || quote_ident(a.rolname);
        END LOOP;
        IF v_acl IS NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO PUBLIC'; CONTINUE; END IF;
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO ' || a.rol;
        END LOOP;
    END LOOP;
END $permisos$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'aplicada'
       || E'\npermisos · unir varios: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_conciliar_varios(bigint,bigint[],bigint[])'::regprocedure), 'cualquiera')
       || E'\npermisos · modelo (conciliar): ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_conciliar(bigint,bigint)'::regprocedure), 'cualquiera')
       || E'\npermisos · soltar: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_desconciliar(bigint)'::regprocedure), 'cualquiera') AS resultado;
