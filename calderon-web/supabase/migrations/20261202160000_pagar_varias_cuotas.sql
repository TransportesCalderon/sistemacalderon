-- =====================================================================================
-- Migración 403 · Pagar varias cuotas (o facturas) de un proveedor de una vez
-- =====================================================================================
-- Pedido (02/12/2026): «necesito que me permita elegir más de una cuota para pagar».
-- En Cobros y pagos › Por pagar › cuenta del proveedor se tildan las cuotas y se pagan juntas: misma cuenta y fecha, con
-- el monto de cada una y, si se pagó con atraso, el interés por mora de cada una.
--   · fin.fn_pagar_varios_gastos(datos): para cada cuota hace lo mismo que «Pagar esta» (fin.fn_pagar_gasto_con_recargos).
--     Todo o nada: si una falla, no se registra ninguna y el mensaje dice cuál.
--   · Las cuotas tienen que ser de un mismo proveedor y estar en la moneda de la cuenta con que se paga.
-- Necesita la 402 (20261202140000_pago_con_recargos_permiso.sql). No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_pagar_gasto_con_recargos(jsonb)') IS NULL
       OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'fin.fn_pagar_gasto_con_recargos(jsonb)'::regprocedure) THEN
        RAISE EXCEPTION 'Falta la migración 402 (20261202140000_pago_con_recargos_permiso.sql): correrla antes';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION fin.fn_pagar_varios_gastos(p_datos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    cd fin.cuenta_dinero%ROWTYPE; x jsonb; g fin.gasto%ROWTYPE; v_prov bigint; v_n integer := 0; v_total numeric := 0; v_recargos numeric := 0;
    v_monto numeric; v_mora numeric; v_ids bigint[] := '{}'; r jsonb;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    IF jsonb_typeof(p_datos -> 'cuotas') IS DISTINCT FROM 'array' OR jsonb_array_length(p_datos -> 'cuotas') = 0 THEN
        RAISE EXCEPTION 'Elegí al menos una cuota para pagar' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_datos -> 'cuotas') > 60 THEN
        RAISE EXCEPTION 'Son muchas de una vez: pagá hasta 60 juntas' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = nullif(p_datos ->> 'cuenta_dinero_id', '')::bigint AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Elegí la cuenta (banco o caja)' USING ERRCODE = '22023'; END IF;
    IF nullif(p_datos ->> 'fecha', '') IS NULL THEN RAISE EXCEPTION 'Elegí la fecha del pago' USING ERRCODE = '23502'; END IF;

    -- Controles de todas antes de registrar nada
    FOR x IN SELECT * FROM jsonb_array_elements(p_datos -> 'cuotas') LOOP
        SELECT * INTO g FROM fin.gasto WHERE id = nullif(x ->> 'gasto_id', '')::bigint AND eliminado_en IS NULL;
        IF NOT FOUND OR g.estado = 'anulado' THEN RAISE EXCEPTION 'Una de las cuotas elegidas ya no existe: volvé a abrir la cuenta' USING ERRCODE = '22023'; END IF;
        IF g.id = ANY (v_ids) THEN RAISE EXCEPTION '% está elegida dos veces', g.numero USING ERRCODE = '22023'; END IF;
        v_ids := v_ids || g.id;
        IF v_prov IS NULL THEN v_prov := g.proveedor_id;
        ELSIF g.proveedor_id IS DISTINCT FROM v_prov THEN
            RAISE EXCEPTION 'Las cuotas tienen que ser de un mismo proveedor' USING ERRCODE = '22023';
        END IF;
        IF g.moneda::text <> cd.moneda::text THEN
            RAISE EXCEPTION '% está en % y la cuenta en %: elegí una cuenta en %', g.numero, g.moneda, cd.moneda, g.moneda USING ERRCODE = '22023';
        END IF;
        v_monto := nullif(x ->> 'monto', '')::numeric;
        IF v_monto IS NULL OR v_monto <= 0 THEN RAISE EXCEPTION 'Escribí cuánto se pagó de %', g.numero USING ERRCODE = '22023'; END IF;
    END LOOP;

    -- Cada una, como «Pagar esta»
    FOR x IN SELECT * FROM jsonb_array_elements(p_datos -> 'cuotas') LOOP
        SELECT * INTO g FROM fin.gasto WHERE id = (x ->> 'gasto_id')::bigint;
        v_monto := (x ->> 'monto')::numeric;
        v_mora := coalesce(nullif(x ->> 'mora', '')::numeric, 0);
        BEGIN
            r := fin.fn_pagar_gasto_con_recargos(jsonb_build_object('gasto_id', g.id, 'cuenta_dinero_id', cd.id, 'fecha', p_datos ->> 'fecha',
                                                                    'monto', v_monto, 'monto_documento', v_monto,
                                                                    'mora', CASE WHEN v_mora > 0 THEN v_mora END));
        EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION '%: %', g.numero, SQLERRM USING ERRCODE = SQLSTATE;
        END;
        v_n := v_n + 1;
        v_total := v_total + v_monto;
        v_recargos := v_recargos + coalesce((r ->> 'total_recargos')::numeric, 0);
    END LOOP;
    RETURN jsonb_build_object('cuotas', v_n, 'pagado', v_total, 'recargos', v_recargos, 'moneda', cd.moneda);
END $function$;
COMMENT ON FUNCTION fin.fn_pagar_varios_gastos(jsonb) IS
    'Migración 403: paga varias cuotas o facturas de un proveedor juntas (misma cuenta y fecha), cada una con su monto y su interés por mora. Todo o nada. Finanzas o TI.';

-- Los mismos roles que pueden registrar un pago
REVOKE ALL ON FUNCTION fin.fn_pagar_varios_gastos(jsonb) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper AND (rolname LIKE 'tc\_%' OR rolname = 'authenticated')
                AND has_function_privilege(oid, 'fin.fn_registrar_movimiento(jsonb)', 'EXECUTE') LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_pagar_varios_gastos(jsonb) TO %I', r.rolname);
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 403 aplicada' AS que, 'Se pueden pagar varias cuotas juntas' AS detalle;
