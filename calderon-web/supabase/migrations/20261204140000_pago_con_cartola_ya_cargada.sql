-- =====================================================================================
-- Migración 429 · Pago o cobro de un período con la cartola ya cargada: se imputa a la línea del banco
-- =====================================================================================
-- Pedido (03/12/2026): «Hay pagos que todavía no registro, que son de períodos en donde ya subí la cartola. Cuando
-- registre un pago de un período ya cerrado, que solo lo reimpute a lo que salió del banco.» Hoy cada pago crea otro
-- movimiento en el banco: la plata sale dos veces (la línea de la cartola ya está conciliada, casi siempre como
-- «Pagos por aclarar» o «Pagos sin identificar»).
--
-- Decisiones del usuario: vale para pagos de gastos y facturas de proveedores (también órdenes de pago y cuotas),
-- cobros de facturas (también recibos), sueldos de choferes y fondos a choferes (entregas y vueltos). Si no se encuentra la línea, queda
-- como pagado por fuera del banco, contra una cuenta de ajuste.
--
-- Cómo: disparador diferido tg_96_imputar_a_cartola (AFTER INSERT en fin.movimiento, al final de la transacción,
-- cuando la función que registró el pago ya terminó). Para un pago o cobro nuevo en una cuenta cuya cartola ya llega
-- a esa fecha (hay líneas de ese día en adelante), busca la línea del banco (misma cuenta, mismo monto con signo,
-- ±7 días; fin.reimputar_dias):
--   1 · Una línea pendiente de conciliar → se concilia con el pago.
--   2 · Una línea conciliada con un «otro egreso/ingreso» suelto (Pagos por aclarar, sin identificar o cargado a mano):
--       la línea pasa al pago y ese otro egreso se anula («Reimputado a MV-…»). La plata sale una sola vez.
--   3 · Ninguna: pagado por fuera del banco. El pago pasa a la caja de ajuste «Pagos sin banco (dados por cancelados)
--       · MONEDA» y la caja vuelve a 0 con un ingreso (o egreso) contra TRANSITORIA. El banco no cambia.
--   Varios pagos de una misma vez (un recibo con varias facturas, varias cuotas): se busca una línea por el total; si
--   está, los pagos pasan a la caja «Cobros y pagos agrupados · MONEDA» y la línea queda como transferencia banco ↔ caja
--   (como en la 413).
-- Cada pago queda con la nota de lo que pasó en su descripción. No toca lo que crea la conciliación desde la cartola
-- (ya está unido a su línea), ni transferencias, ni otros egresos/ingresos a mano. Si algo falla, el pago queda como
-- antes (avisa con WARNING) y no frena el registro. Para un script: SET LOCAL fin.sin_imputar_cartola = '1'.
--
-- También fin.fn_cartola_cubre(cuenta, fecha) para que la web avise al cargar el pago.
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_contabilizar_movimiento(bigint)') IS NULL OR to_regprocedure('fin.fn_monto_con_signo(fin.movimiento,bigint)') IS NULL
       OR to_regprocedure('fin.fn_cuenta_uso(text)') IS NULL OR to_regclass('fin.cartola_linea') IS NULL OR to_regclass('fin.orden_pago') IS NULL THEN
        RAISE EXCEPTION 'Faltan partes de Finanzas que este cambio usa (movimientos, cartolas, órdenes de pago)';
    END IF;
    IF fin.fn_cuenta_uso('TRANSITORIA') IS NULL THEN RAISE EXCEPTION 'Falta la cuenta contable de uso TRANSITORIA'; END IF;
END $v$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fin.reimputar_dias', '7'::jsonb,
       'Migración 429: días de diferencia entre un pago y la línea de la cartola que se le imputa (período con la cartola ya cargada).'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.reimputar_dias');

-- ------------------------------------------------------------------ ¿La cartola de la cuenta ya llega a esa fecha?
CREATE OR REPLACE FUNCTION fin.fn_cartola_cubre(p_cuenta bigint, p_fecha date)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT jsonb_build_object('cubre', coalesce(max(l.fecha) >= p_fecha, false), 'hasta', max(l.fecha))
      FROM fin.cartola_linea l WHERE l.cuenta_dinero_id = p_cuenta AND p_fecha IS NOT NULL
$f$;
COMMENT ON FUNCTION fin.fn_cartola_cubre(bigint, date) IS
    'Migración 429: si la cartola de la cuenta ya llega a esa fecha (entonces un pago nuevo se imputa a su línea) y hasta qué día llega.';
REVOKE ALL ON FUNCTION fin.fn_cartola_cubre(bigint, date) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE (rolname LIKE 'tc\_%' AND rolname <> 'tc_cliente') OR rolname = 'authenticated' LOOP
        -- Quien ve los bancos o elige de qué cuenta sale la plata (fondos y sueldos)
        IF (to_regprocedure('fin.fn_cuentas_dinero()') IS NOT NULL AND has_function_privilege(r.rolname, 'fin.fn_cuentas_dinero()', 'EXECUTE'))
           OR (to_regprocedure('fin.fn_cuentas_para_elegir()') IS NOT NULL AND has_function_privilege(r.rolname, 'fin.fn_cuentas_para_elegir()', 'EXECUTE')) THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_cartola_cubre(bigint, date) TO %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

-- ------------------------------------------------------------------ ¿Es un pago o cobro de los que se imputan?
CREATE OR REPLACE FUNCTION fin.fn_es_pago_para_cartola(m fin.movimiento)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT m.estado = 'vigente' AND m.eliminado_en IS NULL
       AND (m.tipo IN ('pago', 'cobro')
            OR (m.tipo = 'egreso' AND (m.origen IN ('liquidacion', 'fondo')
                                       OR EXISTS (SELECT 1 FROM fin.orden_pago o WHERE o.movimiento_id = m.id)))
            OR (m.tipo = 'ingreso' AND m.origen = 'fondo'))   -- vuelto de un fondo
$f$;
REVOKE ALL ON FUNCTION fin.fn_es_pago_para_cartola(fin.movimiento) FROM PUBLIC;

-- ------------------------------------------------------------------ Caja de ajuste (la busca o la crea)
CREATE OR REPLACE FUNCTION fin.fn_caja_de_ajuste(p_nombre text, p_moneda text)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_id bigint; v_cta smallint;
BEGIN
    SELECT id INTO v_id FROM fin.cuenta_dinero
     WHERE nombre ILIKE p_nombre || '%' AND moneda::text = p_moneda AND eliminado_en IS NULL ORDER BY activa DESC, id LIMIT 1;
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    -- La cuenta contable: la de otra caja de ajuste con ese nombre; si no hay, la transitoria
    SELECT cuenta_contable_id INTO v_cta FROM fin.cuenta_dinero WHERE nombre ILIKE p_nombre || '%' AND eliminado_en IS NULL ORDER BY id LIMIT 1;
    v_cta := coalesce(v_cta, fin.fn_cuenta_uso('TRANSITORIA'));
    PERFORM set_config('fin.cont_fn', '1', true);
    INSERT INTO fin.cuenta_dinero (nombre, tipo, moneda, cuenta_contable_id, saldo_inicial, saldo_inicial_fecha, activa)
    VALUES (p_nombre || ' · ' || p_moneda, 'caja', p_moneda, v_cta, 0, DATE '2026-01-01', false)
    RETURNING id INTO v_id;
    -- Cuenta interna de ajustes (422): no se muestra en Bancos
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'fin' AND table_name = 'cuenta_dinero' AND column_name = 'de_ajuste') THEN
        EXECUTE 'UPDATE fin.cuenta_dinero SET de_ajuste = true WHERE id = $1' USING v_id;
    END IF;
    RETURN v_id;
END $f$;
REVOKE ALL ON FUNCTION fin.fn_caja_de_ajuste(text, text) FROM PUBLIC;

-- ------------------------------------------------------------------ Lo que hace con un pago nuevo
CREATE OR REPLACE FUNCTION fin.fn_imputar_a_cartola(p_mov bigint)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    m fin.movimiento%ROWTYPE;
    cd fin.cuenta_dinero%ROWTYPE;
    v_dias integer := greatest(coalesce(ref.fn_parametro_num('fin.reimputar_dias', 7), 7)::integer, 0);
    v_grupo bigint[];
    v_total numeric;
    v_sale boolean;
    l fin.cartola_linea%ROWTYPE;
    o fin.movimiento%ROWTYPE;
    v_caja bigint;
    v_nota text;
    v_id bigint;
    r record;
BEGIN
    IF coalesce(current_setting('fin.sin_imputar_cartola', true), '') = '1' THEN RETURN NULL; END IF;
    SELECT * INTO m FROM fin.movimiento WHERE id = p_mov;
    IF NOT FOUND OR NOT fin.fn_es_pago_para_cartola(m) THEN RETURN NULL; END IF;
    -- Lo que crea la conciliación desde la cartola ya está unido a su línea
    IF EXISTS (SELECT 1 FROM fin.cartola_linea WHERE movimiento_id = m.id) THEN RETURN NULL; END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = m.cuenta_dinero_id;
    IF NOT coalesce((fin.fn_cartola_cubre(cd.id, m.fecha) ->> 'cubre')::boolean, false) THEN RETURN NULL; END IF;

    -- Los pagos de una misma vez en esta cuenta (un recibo, varias cuotas): mismo momento, mismo sentido
    v_sale := fin.fn_monto_con_signo(m, cd.id) < 0;
    SELECT array_agg(x.id ORDER BY x.id), sum(fin.fn_monto_con_signo(x, cd.id))
      INTO v_grupo, v_total
      FROM fin.movimiento x
     WHERE x.cuenta_dinero_id = cd.id AND x.creado_en = m.creado_en AND fin.fn_es_pago_para_cartola(x)
       AND (fin.fn_monto_con_signo(x, cd.id) < 0) = v_sale
       AND NOT EXISTS (SELECT 1 FROM fin.cartola_linea cl WHERE cl.movimiento_id = x.id);
    IF v_grupo IS NULL OR v_grupo[1] <> m.id THEN RETURN NULL; END IF;   -- el grupo lo resuelve su primer pago

    PERFORM set_config('fin.cont_fn', '1', true);

    -- 1 · Línea pendiente de conciliar con ese monto
    SELECT * INTO l FROM fin.cartola_linea cl
     WHERE cl.cuenta_dinero_id = cd.id AND cl.movimiento_id IS NULL AND NOT cl.ignorada AND cl.monto = v_total
       AND abs(cl.fecha - m.fecha) <= v_dias
     ORDER BY abs(cl.fecha - m.fecha), cl.id LIMIT 1;

    -- 2 · Línea conciliada con un otro egreso/ingreso suelto (primero los «por aclarar» y «sin identificar»)
    IF l.id IS NULL THEN
        SELECT cl.* INTO l
          FROM fin.cartola_linea cl
          JOIN fin.movimiento x ON x.id = cl.movimiento_id
          LEFT JOIN fin.cuenta_contable c ON c.id = x.cuenta_id
         WHERE cl.cuenta_dinero_id = cd.id AND cl.monto = v_total AND abs(cl.fecha - m.fecha) <= v_dias
           AND x.estado = 'vigente' AND x.eliminado_en IS NULL AND x.cuenta_dinero_id = cd.id
           AND x.tipo = CASE WHEN v_sale THEN 'egreso' ELSE 'ingreso' END AND x.origen IS NULL
           AND NOT EXISTS (SELECT 1 FROM fin.orden_pago op WHERE op.movimiento_id = x.id)
         ORDER BY (coalesce(c.nombre, '') ILIKE '%aclarar%' OR coalesce(c.nombre, '') ILIKE '%identificar%'
                   OR coalesce(x.descripcion, '') ILIKE '%aclarar%' OR coalesce(x.descripcion, '') ILIKE '%identificar%') DESC,
                  abs(cl.fecha - m.fecha), cl.id
         LIMIT 1;
        IF l.id IS NOT NULL THEN SELECT * INTO o FROM fin.movimiento WHERE id = l.movimiento_id FOR UPDATE; END IF;
    END IF;

    IF l.id IS NOT NULL THEN
        v_nota := 'Imputado a la línea del banco del ' || to_char(l.fecha, 'DD/MM/YYYY')
                  || CASE WHEN o.id IS NOT NULL THEN ' (antes ' || o.numero || coalesce(' «' || left(o.descripcion, 60) || '»', '') || ')' ELSE '' END;
        IF cardinality(v_grupo) = 1 THEN
            -- Un pago: la línea pasa al pago
            IF o.id IS NOT NULL THEN
                UPDATE fin.cartola_linea SET movimiento_id = NULL WHERE id = l.id;
                UPDATE fin.movimiento SET estado = 'anulado', motivo = left('Reimputado a ' || m.numero || ': era ' || coalesce(m.descripcion, m.tipo), 500)
                 WHERE id = o.id;
                PERFORM fin.fn_contabilizar_movimiento(o.id);
                -- Si tenía asiento de devengo (408), también se saca
                IF EXISTS (SELECT 1 FROM fin.asiento WHERE origen = 'devengo_movimiento' AND origen_id = o.id) THEN
                    EXECUTE $x$SELECT fin.fn_grabar_asiento('devengo_movimiento', $1, current_date, '', '[]')$x$ USING o.id;
                END IF;
            END IF;
            UPDATE fin.movimiento SET fecha = l.fecha, descripcion = left(concat_ws(' · ', nullif(descripcion, ''), v_nota), 400) WHERE id = m.id;
            UPDATE fin.cartola_linea SET movimiento_id = m.id, ignorada = false WHERE id = l.id;
            PERFORM fin.fn_contabilizar_movimiento(m.id);
            RETURN 'imputado';
        END IF;
        -- Varios pagos y una línea: los pagos pasan a «Cobros y pagos agrupados» y la línea queda como transferencia
        v_caja := fin.fn_caja_de_ajuste('Cobros y pagos agrupados', cd.moneda::text);
        FOR r IN SELECT unnest(v_grupo) AS id LOOP
            UPDATE fin.movimiento SET cuenta_dinero_id = v_caja, fecha = l.fecha,
                   descripcion = left(concat_ws(' · ', nullif(descripcion, ''), v_nota || ', junto con otros ' || (cardinality(v_grupo) - 1)), 400)
             WHERE id = r.id;
            PERFORM fin.fn_contabilizar_movimiento(r.id);
        END LOOP;
        IF o.id IS NOT NULL THEN
            UPDATE fin.movimiento
               SET tipo = 'transferencia', cuenta_id = NULL, tercero_tipo = NULL, tercero_id = NULL, camion_id = NULL,
                   cuenta_dinero_id = CASE WHEN v_sale THEN cd.id ELSE v_caja END,
                   destino_id = CASE WHEN v_sale THEN v_caja ELSE cd.id END, monto_destino = o.monto,
                   descripcion = left(CASE WHEN v_sale THEN 'Pagos' ELSE 'Cobros' END || ' agrupados (' || cardinality(v_grupo) || ') · antes: ' || coalesce(o.descripcion, ''), 400)
             WHERE id = o.id;
            PERFORM fin.fn_contabilizar_movimiento(o.id);
        ELSE
            INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, destino_id, monto_destino, descripcion)
            VALUES (l.fecha, 'transferencia', CASE WHEN v_sale THEN cd.id ELSE v_caja END, abs(v_total),
                    CASE WHEN v_sale THEN v_caja ELSE cd.id END, abs(v_total), left(CASE WHEN v_sale THEN 'Pagos' ELSE 'Cobros' END || ' agrupados (' || cardinality(v_grupo) || ')', 400))
            RETURNING id INTO v_id;
            PERFORM fin.fn_contabilizar_movimiento(v_id);
            UPDATE fin.cartola_linea SET movimiento_id = v_id, ignorada = false WHERE id = l.id;
        END IF;
        RETURN 'agrupado';
    END IF;

    -- 3 · No está en la cartola: pagado por fuera del banco (el banco no cambia)
    v_caja := fin.fn_caja_de_ajuste('Pagos sin banco (dados por cancelados)', cd.moneda::text);
    v_nota := CASE WHEN v_sale THEN 'Pagado' ELSE 'Cobrado' END || ' por fuera del banco: la cartola de ' || cd.nombre || ' ya llega a esa fecha y no tiene este '
              || CASE WHEN v_sale THEN 'pago' ELSE 'cobro' END;
    FOR r IN SELECT unnest(v_grupo) AS id LOOP
        UPDATE fin.movimiento SET cuenta_dinero_id = v_caja, descripcion = left(concat_ws(' · ', nullif(descripcion, ''), v_nota), 400)
         WHERE id = r.id;
        PERFORM fin.fn_contabilizar_movimiento(r.id);
    END LOOP;
    INSERT INTO fin.movimiento (fecha, tipo, cuenta_dinero_id, monto, cuenta_id, descripcion)
    VALUES (m.fecha, CASE WHEN v_sale THEN 'ingreso' ELSE 'egreso' END, v_caja, abs(v_total), fin.fn_cuenta_uso('TRANSITORIA'),
            left('Ajuste de ' || array_to_string(ARRAY(SELECT numero FROM fin.movimiento WHERE id = ANY (v_grupo) ORDER BY id), ', ')
                 || ': ' || CASE WHEN v_sale THEN 'pagado' ELSE 'cobrado' END || ' por fuera del banco (a revisar)', 400))
    RETURNING id INTO v_id;
    PERFORM fin.fn_contabilizar_movimiento(v_id);
    RETURN 'por_fuera';
END $f$;
COMMENT ON FUNCTION fin.fn_imputar_a_cartola(bigint) IS
    'Migración 429: un pago o cobro nuevo de un período con la cartola ya cargada se imputa a su línea del banco (o queda pagado por fuera del banco).';
REVOKE ALL ON FUNCTION fin.fn_imputar_a_cartola(bigint) FROM PUBLIC;

CREATE OR REPLACE FUNCTION fin.fn_tg_imputar_a_cartola()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_err text;
BEGIN
    BEGIN
        PERFORM fin.fn_imputar_a_cartola(NEW.id);
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
        RAISE WARNING 'Migración 429: el movimiento % no se pudo imputar a la cartola: %', NEW.id, v_err;
    END;
    RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION fin.fn_tg_imputar_a_cartola() FROM PUBLIC;
DROP TRIGGER IF EXISTS tg_96_imputar_a_cartola ON fin.movimiento;
CREATE CONSTRAINT TRIGGER tg_96_imputar_a_cartola AFTER INSERT ON fin.movimiento
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION fin.fn_tg_imputar_a_cartola();

COMMIT;

SELECT 'migración 429 aplicada' AS que,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tg_96_imputar_a_cartola' AND tgrelid = 'fin.movimiento'::regclass) AS con_imputar_a_cartola,
       (SELECT string_agg(cd.nombre || ' hasta ' || to_char(x.hasta, 'DD/MM'), ' · ' ORDER BY cd.nombre)
          FROM (SELECT cuenta_dinero_id, max(fecha) AS hasta FROM fin.cartola_linea GROUP BY 1) x
          JOIN fin.cuenta_dinero cd ON cd.id = x.cuenta_dinero_id) AS cartolas_cargadas_hasta;
