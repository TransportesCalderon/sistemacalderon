-- =====================================================================================
-- Migración 410 · Cuánto es un monto en otra moneda (para completar solo el pago en otra moneda)
-- =====================================================================================
-- Pedido (03/12/2026): al pagar a un proveedor en ARS desde Vita (CLP), que «Salió del banco o de la caja (CLP)» se
-- complete solo con lo que se le pagó en ARS.
--   · fin.fn_equivalente(monto, de, a, fecha): el monto pasado con el tipo de cambio de esa fecha (el último cargado hasta
--     ese día, igual que el resto del sistema; si no hay directo, pasa por el dólar). Devuelve el monto, la tasa y la fecha
--     del tipo de cambio usado; null si falta.
-- Solo lectura. No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_tc_clp_o_null(text, date)') IS NULL OR to_regprocedure('fin.fn_exigir_lectura_finanzas()') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de tipo de cambio: avisar antes de seguir';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION fin.fn_equivalente(p_monto numeric, p_de text, p_a text, p_fecha date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_de numeric; v_a numeric; v_tasa numeric; v_dia date; v_m text := upper(btrim(p_de)); v_d text := upper(btrim(p_a));
BEGIN
    PERFORM fin.fn_exigir_lectura_finanzas();
    IF p_monto IS NULL OR p_monto <= 0 OR v_m IS NULL OR v_d IS NULL OR p_fecha IS NULL THEN RETURN NULL; END IF;
    IF v_m = v_d THEN RETURN jsonb_build_object('monto', p_monto, 'tasa', 1, 'fecha_tc', p_fecha); END IF;
    v_de := fin.fn_tc_clp_o_null(v_m, p_fecha);
    v_a := fin.fn_tc_clp_o_null(v_d, p_fecha);
    IF v_de IS NULL OR v_a IS NULL OR v_a = 0 THEN RETURN NULL; END IF;
    v_tasa := v_de / v_a;
    -- Fecha del tipo de cambio usado: el último hasta ese día de la moneda que no es peso chileno
    SELECT max(tc.fecha) INTO v_dia FROM fin.tipo_cambio tc
     WHERE tc.eliminado_en IS NULL AND tc.fecha <= p_fecha AND tc.tasa > 0
       AND ((tc.moneda_origen IN (v_m, v_d) AND tc.moneda_origen <> 'CLP') OR (tc.moneda_destino IN (v_m, v_d) AND tc.moneda_destino <> 'CLP'));
    RETURN jsonb_build_object('monto', round(p_monto * v_tasa, CASE WHEN v_d = 'CLP' THEN 0 ELSE 2 END), 'tasa', round(v_tasa, 6),
                              'fecha_tc', v_dia);
END $function$;
COMMENT ON FUNCTION fin.fn_equivalente(numeric, text, text, date) IS
    'Migración 410: un monto pasado a otra moneda con el tipo de cambio de la fecha (el último cargado hasta ese día). Solo lectura.';

REVOKE ALL ON FUNCTION fin.fn_equivalente(numeric, text, text, date) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname = 'authenticated') LOOP
        IF has_function_privilege(r.rolname, 'fin.fn_estado_resultados(date, date)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_equivalente(numeric, text, text, date) TO %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 410 aplicada' AS que,
       'ARS 1.000.000 hoy ≈ ' || coalesce(round(1000000 * fin.fn_tc_clp_o_null('ARS', mae.fn_hoy()))::text || ' CLP', 'falta el tipo de cambio ARS') AS prueba;
