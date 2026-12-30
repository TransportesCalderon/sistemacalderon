-- Bancos: los movimientos que «no están en la cartola» se buscan en los otros bancos, y se les puede cambiar el banco.
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Pedido (30/12/2026): entregas de fondo, pagos y sueldos registrados en un banco que no aparecen en su cartola: «tal vez
-- haya salido de otro banco, podríamos agregar la opción de cambiar el origen de los fondos y volver a comparar».
--
--   · fin.fn_movimientos_sin_cartola(cuenta): los movimientos de esa cuenta sin línea del banco (dentro de las fechas de su
--     cartola) y, para cada uno, las líneas que pueden ser: mismo importe exacto y moneda, ± fin.reimputar_dias días, en
--     cualquier banco. «coincide» = el nombre de la línea aparece en el movimiento. «segura» = es la única línea pendiente
--     con ese nombre e importe, y ningún otro movimiento de la cuenta la disputa.
--     También muestra líneas ya registradas a mano como «otro egreso/ingreso», si coincide el nombre: es el mismo pago
--     cargado dos veces.
--   · fin.fn_cambiar_banco(items): pasa cada movimiento al banco elegido y, si se indicó la línea, lo concilia. Todo o nada.
--     Si la línea estaba registrada como «otro egreso/ingreso», ese movimiento se anula y la línea queda con el pago real.
--   No se mueven: transferencias, movimientos ya conciliados, ni cobros de recibos de varias facturas.
-- Resultado esperado: «aplicada», los permisos iguales a sus modelos y, por banco, cuántos se encontraron.

CREATE OR REPLACE FUNCTION fin.fn_palabras_nombre(p_texto text)
RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
    SELECT coalesce(array_agg(DISTINCT w), '{}')
      FROM regexp_split_to_table(translate(lower(coalesce(p_texto, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z]+') w
     WHERE length(w) >= 4
       AND w <> ALL (ARRAY['fondo', 'fondos', 'entregado', 'entrega', 'rendir', 'chofer', 'choferes', 'transferencia', 'transf', 'internet', 'cargo',
                           'abono', 'banco', 'bancos', 'cuenta', 'cuentas', 'pago', 'pagos', 'pagado', 'cobro', 'liquidacion', 'sueldo', 'saldo', 'anticipo',
                           'pesos', 'dolares', 'recibo', 'factura', 'linea', 'desde', 'hacia', 'para', 'antes', 'viaje', 'vuelto', 'solutions', 'vita', 'wallet',
                           'transportes', 'calderon', 'aurea', 'iridion', 'capital', 'limitada', 'ltda', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                           'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'])
$function$;

-- Un «otro egreso/ingreso» cargado a mano (o desde la cartola), que se puede reemplazar por el pago real
CREATE OR REPLACE FUNCTION fin.fn_movimiento_reemplazable(p_mov bigint)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v boolean;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = p_mov AND m.tipo IN ('egreso', 'ingreso') AND m.origen IS NULL
                      AND m.estado = 'vigente' AND m.eliminado_en IS NULL) THEN RETURN false; END IF;
    IF to_regclass('fin.orden_pago') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM fin.orden_pago WHERE movimiento_id = $1)' INTO v USING p_mov;
        IF v THEN RETURN false; END IF;
    END IF;
    IF to_regclass('fin.reintegro') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM fin.reintegro WHERE movimiento_id = $1)' INTO v USING p_mov;
        IF v THEN RETURN false; END IF;
    END IF;
    RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION fin.fn_movimientos_sin_cartola(p_cuenta bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE cd fin.cuenta_dinero%ROWTYPE; v_desde date; v_hasta date;
        v_dias integer := greatest(coalesce(ref.fn_parametro_num('fin.reimputar_dias', 7), 7)::integer, 0);
BEGIN
    PERFORM fin.fn_exigir_lectura_finanzas();
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = p_cuenta AND eliminado_en IS NULL;
    IF NOT FOUND OR cd.tipo <> 'banco' THEN RETURN '[]'::jsonb; END IF;
    SELECT min(fecha), max(fecha) INTO v_desde, v_hasta FROM fin.cartola_linea WHERE cuenta_dinero_id = cd.id;
    IF v_hasta IS NULL THEN RETURN '[]'::jsonb; END IF;
    RETURN coalesce((
        WITH mv AS (
            SELECT m.id, m.numero, m.fecha, coalesce(nullif(m.descripcion, ''), m.tipo) AS detalle,
                   fin.fn_monto_con_signo(m, cd.id) AS monto, fin.fn_palabras_nombre(m.descripcion) AS palabras
              FROM fin.movimiento m
             WHERE m.cuenta_dinero_id = cd.id AND m.tipo <> 'transferencia' AND m.estado = 'vigente' AND m.eliminado_en IS NULL
               AND m.fecha BETWEEN v_desde AND v_hasta
               AND NOT EXISTS (SELECT 1 FROM fin.cartola_linea l WHERE l.movimiento_id = m.id)
             ORDER BY m.fecha DESC, m.id DESC LIMIT 200),
        ca AS (
            SELECT mv.id AS mov, l.id AS linea, l.cuenta_dinero_id AS cuenta, c.nombre AS cuenta_nombre, l.fecha, l.descripcion,
                   abs(l.fecha - mv.fecha) AS lejos, mv.palabras && fin.fn_palabras_nombre(l.descripcion) AS coincide, x.numero AS ya_como
              FROM mv
              JOIN fin.cartola_linea l ON l.monto = mv.monto AND abs(l.fecha - mv.fecha) <= v_dias AND NOT l.ignorada
              JOIN fin.cuenta_dinero c ON c.id = l.cuenta_dinero_id AND c.eliminado_en IS NULL AND c.tipo = 'banco' AND c.moneda = cd.moneda
              LEFT JOIN fin.movimiento x ON x.id = l.movimiento_id
             WHERE l.movimiento_id IS NULL
                OR (mv.palabras && fin.fn_palabras_nombre(l.descripcion) AND fin.fn_movimiento_reemplazable(l.movimiento_id))),
        cs AS (
            SELECT ca.*, coincide AND ya_como IS NULL
                         AND count(*) FILTER (WHERE coincide) OVER (PARTITION BY mov) = 1
                         AND count(*) FILTER (WHERE coincide) OVER (PARTITION BY linea) = 1 AS segura
              FROM ca)
        SELECT jsonb_agg(jsonb_build_object('id', mv.id, 'numero', mv.numero, 'fecha', mv.fecha, 'detalle', mv.detalle, 'monto', mv.monto,
                   'candidatas', coalesce((
                       SELECT jsonb_agg(jsonb_build_object('linea', k.linea, 'cuenta', k.cuenta, 'cuenta_nombre', k.cuenta_nombre, 'fecha', k.fecha,
                                                           'descripcion', k.descripcion, 'coincide', k.coincide, 'segura', k.segura, 'ya_como', k.ya_como)
                                        ORDER BY k.coincide DESC, k.ya_como IS NOT NULL, k.lejos, k.linea)
                         FROM (SELECT * FROM cs WHERE cs.mov = mv.id ORDER BY cs.coincide DESC, cs.ya_como IS NOT NULL, cs.lejos, cs.linea LIMIT 8) k), '[]'::jsonb))
                   ORDER BY mv.fecha DESC, mv.id DESC)
          FROM mv), '[]'::jsonb);
END $function$;
COMMENT ON FUNCTION fin.fn_movimientos_sin_cartola(bigint) IS '30/12/2026: movimientos de un banco que no están en su cartola, con las líneas de todos los bancos que pueden ser.';

CREATE OR REPLACE FUNCTION fin.fn_cambiar_banco(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE x jsonb; m fin.movimiento%ROWTYPE; de fin.cuenta_dinero%ROWTYPE; a fin.cuenta_dinero%ROWTYPE; l fin.cartola_linea%ROWTYPE;
        v_linea bigint; v_n integer := 0; v_c integer := 0; v_viejo bigint;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Elegí al menos un movimiento' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_items) > 200 THEN RAISE EXCEPTION 'Hasta 200 movimientos por vez' USING ERRCODE = '22023'; END IF;
    PERFORM set_config('fin.sin_imputar_cartola', '1', true);
    FOR x IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        v_linea := nullif(x ->> 'linea', '')::bigint;
        SELECT * INTO m FROM fin.movimiento WHERE id = (x ->> 'movimiento')::bigint AND estado = 'vigente' AND eliminado_en IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'El movimiento no existe o está anulado' USING ERRCODE = 'P0002'; END IF;
        IF m.tipo = 'transferencia' THEN RAISE EXCEPTION 'El % es una transferencia entre cuentas: anulala y hacela de nuevo', m.numero USING ERRCODE = '22023'; END IF;
        IF EXISTS (SELECT 1 FROM fin.cartola_linea WHERE movimiento_id = m.id) THEN
            RAISE EXCEPTION 'El % ya está conciliado con su banco: primero soltá la línea', m.numero USING ERRCODE = '55000';
        END IF;
        SELECT * INTO de FROM fin.cuenta_dinero WHERE id = m.cuenta_dinero_id;
        SELECT * INTO a FROM fin.cuenta_dinero WHERE id = (x ->> 'cuenta')::bigint AND activa AND eliminado_en IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'Elegí de qué banco salió' USING ERRCODE = '22023'; END IF;
        IF a.moneda <> de.moneda THEN
            RAISE EXCEPTION 'El % es en % y % está en %: tienen que ser de la misma moneda', m.numero, de.moneda, a.nombre, a.moneda USING ERRCODE = '22023';
        END IF;
        IF a.id = de.id AND v_linea IS NULL THEN RAISE EXCEPTION 'El % ya está en ese banco', m.numero USING ERRCODE = '22023'; END IF;
        IF m.recibo_id IS NOT NULL AND a.id <> de.id THEN
            IF (SELECT count(*) FROM fin.movimiento q WHERE q.recibo_id = m.recibo_id AND q.estado = 'vigente' AND q.eliminado_en IS NULL) > 1 THEN
                RAISE EXCEPTION 'El % es parte de un recibo de varias facturas: anulá el recibo y hacelo en el otro banco', m.numero USING ERRCODE = '22023';
            END IF;
            PERFORM set_config('fin.cont_fn', '1', true);
            UPDATE fin.recibo_cobro SET cuenta_dinero_id = a.id WHERE id = m.recibo_id;
        END IF;

        IF v_linea IS NOT NULL THEN
            SELECT * INTO l FROM fin.cartola_linea WHERE id = v_linea FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'La línea de la cartola no existe' USING ERRCODE = 'P0002'; END IF;
            IF l.cuenta_dinero_id <> a.id THEN RAISE EXCEPTION 'La línea es de otro banco' USING ERRCODE = '22023'; END IF;
            IF l.monto <> fin.fn_monto_con_signo(m, de.id) THEN
                RAISE EXCEPTION 'Los montos no coinciden (cartola %, movimiento %)', l.monto, fin.fn_monto_con_signo(m, de.id) USING ERRCODE = '22023';
            END IF;
            IF l.movimiento_id IS NOT NULL THEN
                -- Solo si se eligió sabiendo que ya estaba registrada, y es un «otro egreso/ingreso» suelto
                IF NOT coalesce((x ->> 'reemplaza')::boolean, false) OR NOT fin.fn_movimiento_reemplazable(l.movimiento_id) THEN
                    RAISE EXCEPTION 'La línea elegida para el % ya está conciliada con otro movimiento', m.numero USING ERRCODE = '55000';
                END IF;
                v_viejo := l.movimiento_id;
                PERFORM set_config('fin.cont_fn', '1', true);
                UPDATE fin.cartola_linea SET movimiento_id = NULL WHERE id = l.id;
                PERFORM fin.fn_anular_movimiento(v_viejo, 'Estaba cargado dos veces: es el ' || m.numero);
            END IF;
        END IF;

        PERFORM set_config('fin.cont_fn', '1', true);
        IF a.id <> de.id THEN
            UPDATE fin.movimiento SET cuenta_dinero_id = a.id,
                   descripcion = CASE WHEN length(concat_ws(' · ', nullif(descripcion, ''), 'antes en ' || de.nombre)) <= 200
                                      THEN concat_ws(' · ', nullif(descripcion, ''), 'antes en ' || de.nombre) ELSE descripcion END
             WHERE id = m.id;
            PERFORM fin.fn_contabilizar_movimiento(m.id);
            PERFORM set_config('fin.cont_fn', '1', true);
            v_n := v_n + 1;
        END IF;
        IF v_linea IS NOT NULL THEN
            UPDATE fin.cartola_linea SET movimiento_id = m.id, ignorada = false WHERE id = v_linea;
            v_c := v_c + 1;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('movidos', v_n, 'conciliados', v_c);
END $function$;
COMMENT ON FUNCTION fin.fn_cambiar_banco(jsonb) IS '30/12/2026: pasa movimientos al banco del que salieron de verdad y, si se indica la línea, los concilia.';

-- Permisos: leer como fin.fn_cartola; cambiar como fin.fn_conciliar; las dos auxiliares, internas
DO $permisos$
DECLARE a record; par record; v_acl aclitem[];
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_palabras_nombre(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION fin.fn_movimiento_reemplazable(bigint) FROM PUBLIC;
    FOR par IN SELECT * FROM (VALUES ('fin.fn_movimientos_sin_cartola(bigint)', 'fn_cartola'), ('fin.fn_cambiar_banco(jsonb)', 'fn_conciliar')) t(nueva, modelo) LOOP
        SELECT p.proacl INTO v_acl FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'fin' AND p.proname = par.modelo ORDER BY p.oid LIMIT 1;
        EXECUTE 'REVOKE ALL ON FUNCTION ' || par.nueva || ' FROM PUBLIC';
        IF v_acl IS NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO PUBLIC'; CONTINUE; END IF;
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO ' || a.rol;
        END LOOP;
    END LOOP;
END $permisos$;

NOTIFY pgrst, 'reload schema';

SELECT 'aplicada'
       || E'\npermisos · buscar: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_movimientos_sin_cartola(bigint)'::regprocedure), 'cualquiera')
       || E'\npermisos · cambiar de banco: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_cambiar_banco(jsonb)'::regprocedure), 'cualquiera') AS resultado;
