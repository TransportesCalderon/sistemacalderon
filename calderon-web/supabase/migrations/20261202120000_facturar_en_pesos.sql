-- =====================================================================================
-- Migración 401 · Facturar en pesos chilenos
-- =====================================================================================
-- Pedido (02/12/2026): «necesito que se pueda facturar en pesos chilenos».
-- Decisiones del usuario: se elige en cada prefactura (arranca en dólares, como siempre); si la operación tiene el
-- precio en dólares, se pasa a pesos con el dólar del día de la factura.
--
--   · ven.fn_moneda_factura(id, versión, moneda): pasa una prefactura a CLP o de vuelta a USD.
--       - A pesos: cada renglón guarda su precio en dólares (precio_usd) y muestra un estimado con el dólar de hoy. Si la
--         operación tiene el precio pactado en pesos, va ese precio tal cual (y no se recalcula).
--       - A dólares: vuelve al precio en dólares guardado (o, si se escribió en pesos, lo pasa con el dólar de hoy).
--   · Al emitir (marcar emitida o emitir en el SII), los renglones que vienen de dólares se recalculan con el dólar de la
--     fecha de la factura. Lo escrito a mano en pesos queda como está.
--   · Guardar la prefactura conserva el precio en dólares de los renglones cuyo precio no se tocó.
--   · SII: la factura exenta (34) en pesos se manda en pesos, sin «Valor flete U$D» ni «T/C». La de exportación (110)
--     va en dólares: en pesos no se emite.
--   · ven.factura acepta CLP en cualquier factura (antes, solo en la venta de un activo, migración 400). Los números de
--     Facturación y del tablero de Ventas ya pasan los pesos a dólares (400); acá también el facturado del mes.
-- Necesita la 400. Después de esta, NO volver a correr la 400 (volvería a limitar los pesos a la venta de activos).
-- No cambia datos ni web.version_base. Se puede correr más de una vez. Antes de terminar prueba una prefactura en pesos
-- (que se deshace) con los datos de la base: si falla, no deja nada aplicado.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regclass('fin.venta_activo') IS NULL OR to_regprocedure('ven.fn_tablero_sin_activo()') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 400 (20261202100000_venta_de_activos.sql): correrla antes';
    END IF;
    IF to_regprocedure('ven.fn_guardar_factura(bigint, integer, jsonb, text)') IS NULL AND to_regprocedure('ven.fn_guardar_factura_sin_pesos(bigint, integer, jsonb, text)') IS NULL
       OR to_regprocedure('ven.fn_emitir_factura(bigint, integer, text, date)') IS NULL AND to_regprocedure('ven.fn_emitir_factura_sin_pesos(bigint, integer, text, date)') IS NULL
       OR to_regprocedure('ven.fn_emitir_sii(bigint, integer, date)') IS NULL OR to_regprocedure('ven.fn_sii_renglones(bigint, smallint, numeric)') IS NULL
       OR to_regprocedure('ven.fn_sii_vista_previa(bigint, date)') IS NULL OR to_regprocedure('ven.fn_sii_glosa(bigint)') IS NULL
       OR to_regprocedure('ops.fn_ven_guardar_factura(bigint, integer, jsonb, text)') IS NULL
       OR to_regprocedure('ven.fn_sii_factura(bigint)') IS NULL AND to_regprocedure('ven.fn_sii_factura_sin_pesos(bigint)') IS NULL
       OR to_regprocedure('ven.fn_sii_faltantes(bigint)') IS NULL AND to_regprocedure('ven.fn_sii_faltantes_sin_pesos(bigint)') IS NULL OR to_regprocedure('ven.fn_exigir_facturacion()') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de Facturación y del SII: avisar antes de seguir';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION pg_temp.fn_copiar_permisos(p_de regprocedure, p_a regprocedure)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE g text;
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', p_a);
    FOR g IN SELECT r.rolname FROM pg_roles r
              WHERE (r.rolname LIKE 'tc\_%' AND r.rolname <> 'tc_cliente') OR r.rolname = 'authenticated' LOOP
        IF has_function_privilege(g, p_de, 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', p_a, g);
        ELSE
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', p_a, g);
        END IF;
    END LOOP;
END $fn$;

CREATE OR REPLACE FUNCTION pg_temp.fn_solo_interna(p_fn regprocedure)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE g text;
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', p_fn);
    FOR g IN SELECT r.rolname FROM pg_roles r WHERE r.rolname LIKE 'tc\_%' OR r.rolname IN ('authenticated', 'anon') LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', p_fn, g);
    END LOOP;
END $fn$;

-- Arreglo con ancla: reemplaza un texto que tiene que aparecer una sola vez (si ya está el nuevo, no hace nada)
CREATE OR REPLACE FUNCTION pg_temp.fn_parchar(p_fn regprocedure, p_ancla text, p_nuevo text, p_marca text)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE v_def text := pg_get_functiondef(p_fn);
BEGIN
    IF position(p_marca IN v_def) > 0 THEN RETURN; END IF;
    IF (length(v_def) - length(replace(v_def, p_ancla, ''))) / length(p_ancla) <> 1 THEN
        RAISE EXCEPTION '% no es la que esperaba (no encontré «%»): avisar antes de seguir', p_fn, left(p_ancla, 60);
    END IF;
    EXECUTE replace(v_def, p_ancla, p_nuevo);
END $fn$;

-- ---------------------------------------------------------------------------------
-- 1 · Facturas en pesos chilenos
-- ---------------------------------------------------------------------------------
ALTER TABLE ven.factura DROP CONSTRAINT IF EXISTS ck_vf_moneda;
ALTER TABLE ven.factura ADD CONSTRAINT ck_vf_moneda CHECK (moneda IN ('USD', 'CLP'));
ALTER TABLE ven.factura_renglon ADD COLUMN IF NOT EXISTS precio_usd numeric(14,2);
COMMENT ON COLUMN ven.factura_renglon.precio_usd IS
    'Migración 401: en una factura en pesos, el precio en dólares del renglón; al emitir se pasa a pesos con el dólar de la fecha de la factura. Vacío = el precio en pesos es fijo.';

-- ---------------------------------------------------------------------------------
-- 2 · Pasar a pesos con el dólar de una fecha (interna)
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ven.fn_factura_pesos_al(p_id bigint, p_fecha date)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE f ven.factura%ROWTYPE; v_tc numeric; v_n integer; v_ver integer;
BEGIN
    SELECT * INTO f FROM ven.factura WHERE id = p_id;
    IF NOT FOUND OR f.moneda <> 'CLP' OR f.estado <> 'borrador' OR p_fecha IS NULL THEN RETURN; END IF;
    IF NOT EXISTS (SELECT 1 FROM ven.factura_renglon WHERE factura_id = p_id AND precio_usd IS NOT NULL) THEN RETURN; END IF;
    v_tc := fin.fn_tc_clp_o_null('USD', p_fecha);
    IF v_tc IS NULL THEN
        RAISE EXCEPTION 'La factura va en pesos y falta el dólar del % para pasar los precios: cargalo en Configuración › Monedas y tipos de cambio',
            to_char(p_fecha, 'DD/MM/YYYY') USING ERRCODE = '55000';
    END IF;
    PERFORM set_config('ven.fn', '1', true);
    UPDATE ven.factura_renglon SET precio = round(precio_usd * v_tc), importe = round(cantidad * round(precio_usd * v_tc))
     WHERE factura_id = p_id AND precio_usd IS NOT NULL
       AND (precio <> round(precio_usd * v_tc) OR importe <> round(cantidad * round(precio_usd * v_tc)));
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 THEN
        PERFORM ven.fn_factura_totales(p_id);
        SELECT version_fila INTO v_ver FROM ven.factura WHERE id = p_id;
        -- Quien venía con la versión de antes (emitir en el SII llama después a marcar emitida) sigue con la nueva
        PERFORM set_config('ven.pesos_version', format('%s:%s:%s', p_id, f.version_fila, v_ver), true);
    END IF;
END $function$;

-- ---------------------------------------------------------------------------------
-- 3 · Cambiar la moneda de una prefactura
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ven.fn_moneda_factura(p_id bigint, p_version integer, p_moneda text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE f ven.factura%ROWTYPE; v_m text := upper(btrim(coalesce(p_moneda, ''))); v_tc numeric; v_hoy date := (now() AT TIME ZONE 'America/Santiago')::date;
BEGIN
    PERFORM ven.fn_exigir_facturacion();
    IF v_m NOT IN ('USD', 'CLP') THEN RAISE EXCEPTION 'La factura va en dólares (USD) o en pesos chilenos (CLP)' USING ERRCODE = '22023'; END IF;
    SELECT * INTO f FROM ven.factura WHERE id = p_id AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La prefactura no existe' USING ERRCODE = 'P0002'; END IF;
    IF f.version_fila <> p_version THEN RAISE EXCEPTION 'La prefactura cambió mientras la mirabas: volvé a abrirla' USING ERRCODE = '40001'; END IF;
    IF f.estado <> 'borrador' THEN RAISE EXCEPTION 'La moneda se cambia en la prefactura, antes de emitirla (está %)', f.estado USING ERRCODE = '55000'; END IF;
    IF f.moneda = v_m THEN RETURN jsonb_build_object('moneda', v_m, 'total', f.total); END IF;
    v_tc := fin.fn_tc_clp_o_null('USD', v_hoy);
    IF v_tc IS NULL THEN
        RAISE EXCEPTION 'Falta el dólar de hoy para pasar los precios: cargalo en Configuración › Monedas y tipos de cambio' USING ERRCODE = '55000';
    END IF;
    PERFORM set_config('ven.fn', '1', true);
    IF v_m = 'CLP' THEN
        -- Precio pactado en pesos en la operación (por viaje): va tal cual y no se recalcula
        UPDATE ven.factura_renglon r SET precio_usd = NULL, precio = s.precio_viaje, importe = s.precio_viaje
          FROM ops.servicio_comercial s
         WHERE r.factura_id = p_id AND s.id = r.servicio_id AND s.precio_moneda = 'CLP' AND s.precio_viaje > 0 AND r.cantidad = 1;
        UPDATE ven.factura_renglon r SET precio_usd = r.precio, precio = round(r.precio * v_tc), importe = round(r.cantidad * round(r.precio * v_tc))
         WHERE r.factura_id = p_id
           AND NOT EXISTS (SELECT 1 FROM ops.servicio_comercial s WHERE s.id = r.servicio_id AND s.precio_moneda = 'CLP' AND s.precio_viaje > 0 AND r.cantidad = 1);
    ELSE
        UPDATE ven.factura_renglon r SET precio = coalesce(r.precio_usd, round(r.precio / v_tc, 2)), precio_usd = NULL
         WHERE r.factura_id = p_id;
        UPDATE ven.factura_renglon r SET importe = round(r.cantidad * r.precio, 2) WHERE r.factura_id = p_id;
    END IF;
    UPDATE ven.factura SET moneda = v_m WHERE id = p_id;
    PERFORM ven.fn_factura_totales(p_id);
    RETURN jsonb_build_object('moneda', v_m, 'tc_hoy', v_tc, 'total', (SELECT total FROM ven.factura WHERE id = p_id));
END $function$;
COMMENT ON FUNCTION ven.fn_moneda_factura(bigint, integer, text) IS
    'Migración 401: pasa una prefactura a pesos chilenos (CLP) o a dólares (USD). En pesos, los precios en dólares se muestran con el dólar de hoy y se recalculan al emitir con el de la fecha de la factura. Finanzas o TI.';

-- La web llama por el esquema ops, como el resto de Facturación
CREATE OR REPLACE FUNCTION ops.fn_ven_moneda_factura(p_id bigint, p_version integer, p_moneda text)
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$SELECT ven.fn_moneda_factura(p_id => p_id, p_version => p_version, p_moneda => p_moneda)$function$;

-- ---------------------------------------------------------------------------------
-- 4 · Guardar la prefactura: conservar el precio en dólares de lo que no se tocó (envoltorio)
-- ---------------------------------------------------------------------------------
DO $r$
BEGIN
    IF to_regprocedure('ven.fn_guardar_factura_sin_pesos(bigint, integer, jsonb, text)') IS NULL THEN
        ALTER FUNCTION ven.fn_guardar_factura(bigint, integer, jsonb, text) RENAME TO fn_guardar_factura_sin_pesos;
    END IF;
    IF to_regprocedure('ven.fn_emitir_factura_sin_pesos(bigint, integer, text, date)') IS NULL THEN
        ALTER FUNCTION ven.fn_emitir_factura(bigint, integer, text, date) RENAME TO fn_emitir_factura_sin_pesos;
    END IF;
    IF to_regprocedure('ven.fn_sii_factura_sin_pesos(bigint)') IS NULL THEN
        ALTER FUNCTION ven.fn_sii_factura(bigint) RENAME TO fn_sii_factura_sin_pesos;
    END IF;
    IF to_regprocedure('ven.fn_sii_faltantes_sin_pesos(bigint)') IS NULL THEN
        ALTER FUNCTION ven.fn_sii_faltantes(bigint) RENAME TO fn_sii_faltantes_sin_pesos;
    END IF;
END $r$;

CREATE OR REPLACE FUNCTION ven.fn_guardar_factura(p_id bigint, p_version integer, p_renglones jsonb, p_observacion text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_antes jsonb; v_moneda text;
BEGIN
    SELECT moneda INTO v_moneda FROM ven.factura WHERE id = p_id;
    SELECT coalesce(jsonb_agg(jsonb_build_object('s', servicio_id, 'd', descripcion, 'p', precio, 'u', precio_usd)), '[]'::jsonb) INTO v_antes
      FROM ven.factura_renglon WHERE factura_id = p_id AND precio_usd IS NOT NULL;
    PERFORM ven.fn_guardar_factura_sin_pesos(p_id, p_version, p_renglones, p_observacion);
    IF v_moneda = 'CLP' AND jsonb_array_length(v_antes) > 0 THEN
        PERFORM set_config('ven.fn', '1', true);
        UPDATE ven.factura_renglon r SET precio_usd = (a ->> 'u')::numeric
          FROM jsonb_array_elements(v_antes) a
         WHERE r.factura_id = p_id AND r.precio = (a ->> 'p')::numeric
           AND ((r.servicio_id IS NOT NULL AND r.servicio_id = nullif(a ->> 's', '')::bigint)
                OR (r.servicio_id IS NULL AND a ->> 's' IS NULL AND r.descripcion = a ->> 'd'));
    END IF;
END $function$;

-- ---------------------------------------------------------------------------------
-- 5 · Marcar emitida: en pesos, primero con el dólar de la fecha de la factura (envoltorio)
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ven.fn_emitir_factura(p_id bigint, p_version integer, p_numero_fiscal text, p_fecha date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE f ven.factura%ROWTYPE; v_ver integer := p_version;
BEGIN
    SELECT * INTO f FROM ven.factura WHERE id = p_id AND eliminado_en IS NULL;
    IF FOUND AND f.moneda = 'CLP' AND f.estado = 'borrador' THEN
        PERFORM ven.fn_exigir_facturacion();
        IF f.version_fila <> p_version AND coalesce(current_setting('ven.pesos_version', true), '') = format('%s:%s:%s', p_id, p_version, f.version_fila) THEN
            v_ver := f.version_fila;   -- ya se pasó a pesos en esta misma operación (emitir en el SII)
        END IF;
        IF f.version_fila = v_ver AND p_fecha IS NOT NULL AND p_fecha <= (now() AT TIME ZONE 'America/Argentina/Mendoza')::date + 1 THEN
            PERFORM ven.fn_factura_pesos_al(p_id, p_fecha);
            SELECT version_fila INTO v_ver FROM ven.factura WHERE id = p_id;
        END IF;
    END IF;
    PERFORM ven.fn_emitir_factura_sin_pesos(p_id, v_ver, p_numero_fiscal, p_fecha);
END $function$;

-- ---------------------------------------------------------------------------------
-- 6 · SII: la exenta en pesos va en pesos; la de exportación, solo en dólares
-- ---------------------------------------------------------------------------------
SELECT pg_temp.fn_parchar('ven.fn_emitir_sii(bigint, integer, date)'::regprocedure,
    $a$    v_tc := fin.fn_tc_clp_o_null('USD', p_fecha);$a$,
    $a$    -- Migración 401: factura en pesos chilenos
    IF f.moneda = 'CLP' THEN
        IF v_tipo IN (110, 112) THEN
            RAISE EXCEPTION 'La factura de exportación va en dólares: pasala a dólares antes de emitirla' USING ERRCODE = '55000';
        END IF;
        PERFORM ven.fn_factura_pesos_al(p_id, p_fecha);
    END IF;
    v_tc := CASE WHEN f.moneda = 'CLP' THEN 1 ELSE fin.fn_tc_clp_o_null('USD', p_fecha) END;$a$,
    'Migración 401: factura en pesos chilenos');

SELECT pg_temp.fn_parchar('ven.fn_sii_renglones(bigint, smallint, numeric)'::regprocedure,
    $a$    v_usd := 'valor_usd' = ANY (ven.fn_campos_cliente(f.cliente_id));$a$,
    $a$    v_usd := f.moneda = 'USD' AND 'valor_usd' = ANY (ven.fn_campos_cliente(f.cliente_id));   -- Migración 401: en pesos no va el valor en dólares$a$,
    'Migración 401: en pesos no va el valor en dólares');
SELECT pg_temp.fn_parchar('ven.fn_sii_renglones(bigint, smallint, numeric)'::regprocedure,
    $a$CASE WHEN NOT v_exp AND p_tc > 0 THEN$a$,
    $a$CASE WHEN NOT v_exp AND p_tc > 0 AND f.moneda = 'USD' THEN$a$,
    $a$p_tc > 0 AND f.moneda = 'USD' THEN$a$);

-- La leyenda «pactado en dólares» solo va si la factura está en dólares
SELECT pg_temp.fn_parchar('ven.fn_sii_glosa(bigint)'::regprocedure,
    $a$WHEN ven.fn_sii_tipo(f.cliente_id) = 34$a$,
    $a$WHEN f.moneda = 'USD' AND ven.fn_sii_tipo(f.cliente_id) = 34$a$,
    $a$f.moneda = 'USD' AND ven.fn_sii_tipo$a$);

SELECT pg_temp.fn_parchar('ven.fn_sii_vista_previa(bigint, date)'::regprocedure,
    $a$    v_tc := fin.fn_tc_clp_o_null('USD', coalesce(p_fecha, (now() AT TIME ZONE 'America/Santiago')::date));$a$,
    $a$    v_tc := CASE WHEN f.moneda = 'CLP' THEN 1 ELSE fin.fn_tc_clp_o_null('USD', coalesce(p_fecha, (now() AT TIME ZONE 'America/Santiago')::date)) END;   -- Migración 401$a$,
    'Migración 401');
SELECT pg_temp.fn_parchar('ven.fn_sii_vista_previa(bigint, date)'::regprocedure,
    $a$'tc_clp', v_tc,$a$,
    $a$'tc_clp', CASE WHEN f.moneda = 'CLP' THEN NULL ELSE v_tc END,$a$,
    $a$'tc_clp', CASE WHEN f.moneda = 'CLP'$a$);
SELECT pg_temp.fn_parchar('ven.fn_sii_vista_previa(bigint, date)'::regprocedure,
    $a$'moneda', CASE WHEN v_tipo = 34 THEN 'CLP'$a$,
    $a$'moneda', CASE WHEN v_tipo = 34 OR f.moneda = 'CLP' THEN 'CLP'$a$,
    $a$v_tipo = 34 OR f.moneda = 'CLP' THEN 'CLP'$a$);

-- Lo que falta para emitir: en pesos, la de exportación no se puede
CREATE OR REPLACE FUNCTION ven.fn_sii_faltantes(p_factura bigint)
RETURNS text[]
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r text[] := ven.fn_sii_faltantes_sin_pesos(p_factura);
BEGIN
    IF EXISTS (SELECT 1 FROM ven.factura f WHERE f.id = p_factura AND f.moneda = 'CLP' AND ven.fn_sii_tipo(f.cliente_id) IN (110, 112)) THEN
        r := r || 'La factura de exportación va en dólares: pasala a dólares'::text;
    END IF;
    RETURN r;
END $function$;

CREATE OR REPLACE FUNCTION ven.fn_sii_factura(p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r jsonb := ven.fn_sii_factura_sin_pesos(p_id); f ven.factura%ROWTYPE;
BEGIN
    SELECT * INTO f FROM ven.factura WHERE id = p_id;
    IF f.moneda = 'CLP' THEN
        r := r || jsonb_build_object('moneda', 'CLP', 'tc_clp', NULL, 'total_clp', CASE WHEN (r ->> 'tipo')::integer = 34 THEN f.total END);
    END IF;
    RETURN r;
END $function$;

-- ---------------------------------------------------------------------------------
-- 7 · Tablero de Ventas: el facturado del mes también pasa los pesos a dólares
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ven.fn_tablero()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_hoy date := (now() AT TIME ZONE 'America/Argentina/Mendoza')::date; v_mes date := date_trunc('month', (now() AT TIME ZONE 'America/Argentina/Mendoza'))::date;
BEGIN
    -- La venta de un activo no es un flete: no cuenta como facturado del mes; lo que está en pesos, en dólares
    RETURN ven.fn_tablero_sin_activo() || jsonb_build_object(
        'facturado_mes_usd', (SELECT coalesce(sum(ven.fn_a_usd(total, moneda::text, fecha_emision)), 0) FROM ven.factura
                               WHERE estado IN ('emitida', 'cobrada') AND fecha_emision >= v_mes AND eliminado_en IS NULL AND NOT venta_activo),
        'por_cobrar_usd', (SELECT coalesce(sum(ven.fn_a_usd(total, moneda::text, v_hoy)), 0) FROM ven.factura WHERE estado = 'emitida' AND eliminado_en IS NULL),
        'vencido_usd', (SELECT coalesce(sum(ven.fn_a_usd(total, moneda::text, v_hoy)), 0) FROM ven.factura
                         WHERE estado = 'emitida' AND vence < v_hoy AND eliminado_en IS NULL));
END $function$;

-- ---------------------------------------------------------------------------------
-- 8 · Permisos
-- ---------------------------------------------------------------------------------
SELECT pg_temp.fn_copiar_permisos('ven.fn_guardar_factura_sin_pesos(bigint, integer, jsonb, text)', 'ven.fn_moneda_factura(bigint, integer, text)');
SELECT pg_temp.fn_copiar_permisos('ven.fn_guardar_factura_sin_pesos(bigint, integer, jsonb, text)', 'ven.fn_guardar_factura(bigint, integer, jsonb, text)');
SELECT pg_temp.fn_copiar_permisos('ops.fn_ven_guardar_factura(bigint, integer, jsonb, text)', 'ops.fn_ven_moneda_factura(bigint, integer, text)');
SELECT pg_temp.fn_copiar_permisos('ven.fn_emitir_factura_sin_pesos(bigint, integer, text, date)', 'ven.fn_emitir_factura(bigint, integer, text, date)');
SELECT pg_temp.fn_copiar_permisos('ven.fn_sii_factura_sin_pesos(bigint)', 'ven.fn_sii_factura(bigint)');
SELECT pg_temp.fn_copiar_permisos('ven.fn_sii_faltantes_sin_pesos(bigint)', 'ven.fn_sii_faltantes(bigint)');
SELECT pg_temp.fn_copiar_permisos('ven.fn_tablero_sin_activo()', 'ven.fn_tablero()');
SELECT pg_temp.fn_solo_interna('ven.fn_factura_pesos_al(bigint, date)');

-- ---------------------------------------------------------------------------------
-- 9 · Prueba con los datos de esta base: una prefactura en pesos, emitida y deshecha
-- ---------------------------------------------------------------------------------
DO $t$
DECLARE v_usr bigint; v_cli bigint; v_fac bigint; v_ver integer; v_tc numeric; f ven.factura%ROWTYPE;
        v_hoy date := (now() AT TIME ZONE 'America/Argentina/Mendoza')::date;
BEGIN
    SELECT min(ur.usuario_id) INTO v_usr FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id WHERE ur.rol_codigo IN ('ti', 'finanzas') AND u.activo;
    SELECT id INTO v_cli FROM mae.cliente WHERE eliminado_en IS NULL ORDER BY id LIMIT 1;
    v_tc := fin.fn_tc_clp_o_null('USD', v_hoy);
    IF v_usr IS NULL OR v_cli IS NULL OR v_tc IS NULL THEN RETURN; END IF;
    PERFORM set_config('app.usuario_id', v_usr::text, true);
    BEGIN
        v_fac := ven.fn_crear_factura_libre(v_cli, '[{"descripcion": "Prueba migración 401", "cantidad": 2, "precio": 100}]'::jsonb, NULL);
        SELECT version_fila INTO v_ver FROM ven.factura WHERE id = v_fac;
        PERFORM ven.fn_moneda_factura(v_fac, v_ver, 'CLP');
        SELECT * INTO f FROM ven.factura WHERE id = v_fac;
        IF f.moneda <> 'CLP' OR f.total <> 2 * round(100 * v_tc) THEN RAISE EXCEPTION 'la prefactura no quedó en pesos (%)', f.total; END IF;
        PERFORM ven.fn_guardar_factura(v_fac, f.version_fila,
                jsonb_build_array(jsonb_build_object('descripcion', 'Prueba migración 401', 'cantidad', 2, 'precio', round(100 * v_tc))), NULL);
        IF (SELECT precio_usd FROM ven.factura_renglon WHERE factura_id = v_fac) IS DISTINCT FROM 100 THEN RAISE EXCEPTION 'guardar perdió el precio en dólares'; END IF;
        SELECT * INTO f FROM ven.factura WHERE id = v_fac;
        PERFORM ven.fn_emitir_factura(v_fac, f.version_fila, NULL, v_hoy);
        IF (SELECT estado FROM ven.factura WHERE id = v_fac) <> 'emitida' THEN RAISE EXCEPTION 'no se emitió'; END IF;
        RAISE EXCEPTION USING ERRCODE = 'ZZ401', MESSAGE = 'deshacer';
    EXCEPTION WHEN SQLSTATE 'ZZ401' THEN NULL;
    END;
    PERFORM set_config('app.usuario_id', '', true);
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'No se pudo probar la factura en pesos con los datos de esta base (%). No se aplicó nada: avisar antes de seguir.', SQLERRM;
END $t$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 401 aplicada' AS que,
       'Las prefacturas se pueden pasar a pesos chilenos (CLP)' AS detalle,
       'USD → CLP hoy: ' || coalesce(fin.fn_tc_clp_o_null('USD', (now() AT TIME ZONE 'America/Argentina/Mendoza')::date)::text, 'FALTA CARGARLO') AS dolar,
       (SELECT count(*) FROM ven.factura WHERE moneda = 'CLP' AND eliminado_en IS NULL) AS facturas_en_pesos;
