-- =====================================================================================
-- Migración 406 · Gasto al contado: se registra el gasto y su pago de una vez
-- =====================================================================================
-- Pedido (02/12/2026): «necesito poder registrar un gasto y seleccionar si es cta cte o pago de contado, en caso de que
-- sea pago de contado me aparezca con qué se pagó».
--   · fin.fn_guardar_gasto_contado(datos del gasto, pago): guarda el gasto nuevo (igual que «Guardar el gasto») y registra
--     su pago total el mismo día desde la cuenta elegida (banco, caja o tarjeta). Todo o nada.
--   · Si la cuenta está en otra moneda, se pide cuánto salió de la cuenta (lo que cancela se calcula con el tipo de cambio).
--   · Cuenta corriente: como siempre (fin.fn_guardar_gasto), queda por pagar.
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_guardar_gasto(bigint, integer, jsonb)') IS NULL OR to_regprocedure('fin.fn_registrar_movimiento_interno(jsonb)') IS NULL
       OR to_regprocedure('fin.fn_registrar_movimiento(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de gastos y pagos: avisar antes de seguir';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION fin.fn_guardar_gasto_contado(p_datos jsonb, p_pago jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_id bigint; g fin.gasto%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; v_monto numeric;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = nullif(p_pago ->> 'cuenta_dinero_id', '')::bigint AND eliminado_en IS NULL AND activa;
    IF NOT FOUND THEN RAISE EXCEPTION 'Elegí con qué se pagó (banco, caja o tarjeta)' USING ERRCODE = '22023'; END IF;
    -- Al contado vence el mismo día
    v_id := fin.fn_guardar_gasto(NULL, NULL, p_datos || jsonb_build_object('vence', coalesce(nullif(p_datos ->> 'vence', ''), p_datos ->> 'fecha')));
    SELECT * INTO g FROM fin.gasto WHERE id = v_id;
    IF g.moneda::text = cd.moneda::text THEN
        v_monto := g.total;
    ELSE
        v_monto := nullif(p_pago ->> 'monto', '')::numeric;
        IF v_monto IS NULL OR v_monto <= 0 THEN
            RAISE EXCEPTION 'El gasto está en % y se pagó desde una cuenta en %: escribí cuánto salió (en %)', g.moneda, cd.moneda, cd.moneda USING ERRCODE = '22023';
        END IF;
    END IF;
    PERFORM fin.fn_registrar_movimiento_interno(jsonb_build_object('tipo', 'pago', 'fecha', g.fecha, 'cuenta_dinero_id', cd.id, 'monto', v_monto,
                'gasto_id', g.id, 'monto_documento', g.total));
    RETURN v_id;
END $function$;
COMMENT ON FUNCTION fin.fn_guardar_gasto_contado(jsonb, jsonb) IS
    'Migración 406: gasto al contado. Guarda el gasto nuevo y su pago total el mismo día desde la cuenta elegida. Todo o nada. Finanzas o TI.';

REVOKE ALL ON FUNCTION fin.fn_guardar_gasto_contado(jsonb, jsonb) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname = 'authenticated') LOOP
        IF has_function_privilege(r.rolname, 'fin.fn_guardar_gasto(bigint, integer, jsonb)', 'EXECUTE')
           AND has_function_privilege(r.rolname, 'fin.fn_registrar_movimiento(jsonb)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_guardar_gasto_contado(jsonb, jsonb) TO %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 406 aplicada' AS que, 'Los gastos se pueden registrar al contado' AS detalle;
