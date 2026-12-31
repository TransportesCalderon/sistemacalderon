-- Compras: seguir desde la orden de compra (cargar la factura y pagarla) y ver en qué paso está cada pedido.
-- No cambia web.version_base ni datos. Se puede correr más de una vez. Necesita la 282 (compras y cotizaciones).
--
-- Pedido (30/12/2026): «esto está aprobado, cómo sigo?» «desde acá deberíamos poder continuar».
--   · fin.fn_unir_orden_compra(orden, gasto): une la factura (gasto) a la orden de compra (fin.orden_compra.gasto_id).
--     La factura tiene que ser del mismo proveedor, estar vigente y no ser de otra orden. Si la que tenía se anuló, se reemplaza.
--   · fin.fn_pedido_compra: además devuelve de la orden el proveedor, el camión, qué se compró, la factura con lo que falta
--     pagar y, si no tiene, las facturas ya cargadas de ese proveedor que se le pueden unir.
--   · fin.fn_pedidos_compra: además, el paso de cada pedido aprobado: falta_factura, por_pagar o pagado.
-- Resultado esperado: «hecho» (o «ya estaba») y los permisos nuevos iguales a los de antes.

BEGIN;

CREATE TEMP TABLE IF NOT EXISTS zz_res_oc (o serial, t text);
DELETE FROM zz_res_oc WHERE true;

DO $previo$
BEGIN
    IF to_regclass('fin.orden_compra') IS NULL OR to_regprocedure('fin.fn_pedido_compra(bigint)') IS NULL OR to_regprocedure('fin.fn_pedidos_compra(boolean)') IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'fin' AND p.proname = 'fn_pagado_gasto') THEN
        RAISE EXCEPTION 'No encontré las funciones de compras o de gastos que se esperan: no se cambió nada, avisar';
    END IF;
END $previo$;

CREATE OR REPLACE FUNCTION fin.fn_unir_orden_compra(p_orden bigint, p_gasto bigint)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE oc fin.orden_compra%ROWTYPE; g fin.gasto%ROWTYPE; v_otra text;
BEGIN
    PERFORM fin.fn_exigir_finanzas();
    SELECT * INTO oc FROM fin.orden_compra WHERE id = p_orden FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La orden de compra no existe' USING ERRCODE = 'P0002'; END IF;
    IF oc.estado <> 'emitida' THEN RAISE EXCEPTION 'La orden de compra % está anulada', oc.numero USING ERRCODE = '55000'; END IF;
    IF oc.gasto_id = p_gasto THEN RETURN; END IF;
    IF oc.gasto_id IS NOT NULL AND EXISTS (SELECT 1 FROM fin.gasto x WHERE x.id = oc.gasto_id AND x.estado <> 'anulado' AND x.eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'La orden de compra % ya tiene su factura cargada', oc.numero USING ERRCODE = '55000';
    END IF;
    SELECT * INTO g FROM fin.gasto WHERE id = p_gasto AND eliminado_en IS NULL;
    IF NOT FOUND OR g.estado = 'anulado' THEN RAISE EXCEPTION 'La factura no existe o está anulada' USING ERRCODE = 'P0002'; END IF;
    IF g.proveedor_id IS DISTINCT FROM oc.proveedor_id THEN
        RAISE EXCEPTION 'La factura % es de otro proveedor que la orden de compra %', g.numero, oc.numero USING ERRCODE = '22023';
    END IF;
    SELECT x.numero INTO v_otra FROM fin.orden_compra x WHERE x.gasto_id = g.id AND x.id <> oc.id AND x.estado = 'emitida' LIMIT 1;
    IF v_otra IS NOT NULL THEN RAISE EXCEPTION 'La factura % ya es de la orden de compra %', g.numero, v_otra USING ERRCODE = '23505'; END IF;
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.orden_compra SET gasto_id = g.id WHERE id = oc.id;
END $function$;
COMMENT ON FUNCTION fin.fn_unir_orden_compra(bigint, bigint) IS '30/12/2026: une la factura del proveedor (gasto) a su orden de compra.';

-- Las dos lecturas: la de antes queda como «_sin_factura» y la nueva la completa
DO $envolver$
DECLARE a record; par record; v_acl aclitem[];
BEGIN
    IF to_regprocedure('fin.fn_pedido_compra_sin_factura(bigint)') IS NULL THEN
        ALTER FUNCTION fin.fn_pedido_compra(bigint) RENAME TO fn_pedido_compra_sin_factura;
        INSERT INTO zz_res_oc (t) VALUES ('El pedido muestra su factura y el pago: hecho');
    ELSE INSERT INTO zz_res_oc (t) VALUES ('El pedido muestra su factura y el pago: ya estaba'); END IF;
    IF to_regprocedure('fin.fn_pedidos_compra_sin_factura(boolean)') IS NULL THEN
        ALTER FUNCTION fin.fn_pedidos_compra(boolean) RENAME TO fn_pedidos_compra_sin_factura;
        INSERT INTO zz_res_oc (t) VALUES ('La lista muestra en qué paso está cada compra: hecho');
    ELSE INSERT INTO zz_res_oc (t) VALUES ('La lista muestra en qué paso está cada compra: ya estaba'); END IF;

    EXECUTE $crear$
    CREATE OR REPLACE FUNCTION fin.fn_pedido_compra(p_id bigint)
    RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $f$
    DECLARE v jsonb := fin.fn_pedido_compra_sin_factura(p_id); oc fin.orden_compra%ROWTYPE; v_factura jsonb;
    BEGIN
        IF v IS NULL OR jsonb_typeof(v -> 'orden') IS DISTINCT FROM 'object' THEN RETURN v; END IF;
        SELECT * INTO oc FROM fin.orden_compra WHERE id = (v #>> '{orden,id}')::bigint;
        SELECT jsonb_build_object('id', g.id, 'numero', g.numero, 'numero_documento', g.numero_documento, 'fecha', g.fecha, 'moneda', g.moneda,
                                  'total', g.total, 'saldo', g.total - fin.fn_pagado_gasto(g.id))
          INTO v_factura FROM fin.gasto g WHERE g.id = oc.gasto_id AND g.estado <> 'anulado' AND g.eliminado_en IS NULL;
        RETURN jsonb_set(v, '{orden}', (v -> 'orden') || jsonb_build_object(
            'proveedor_id', oc.proveedor_id, 'camion_id', oc.camion_id, 'descripcion', oc.descripcion, 'factura', v_factura,
            'sin_unir', CASE WHEN v_factura IS NOT NULL OR oc.estado <> 'emitida' THEN '[]'::jsonb ELSE coalesce((
                SELECT jsonb_agg(jsonb_build_object('id', q.id, 'numero', q.numero, 'fecha', q.fecha, 'descripcion', q.descripcion, 'moneda', q.moneda, 'total', q.total) ORDER BY q.fecha DESC, q.id DESC)
                  FROM (SELECT g.* FROM fin.gasto g
                         WHERE g.proveedor_id = oc.proveedor_id AND g.estado <> 'anulado' AND g.eliminado_en IS NULL
                           AND NOT EXISTS (SELECT 1 FROM fin.orden_compra x WHERE x.gasto_id = g.id AND x.estado = 'emitida')
                         ORDER BY g.fecha DESC, g.id DESC LIMIT 20) q), '[]'::jsonb) END));
    END $f$
    $crear$;

    EXECUTE $crear$
    CREATE OR REPLACE FUNCTION fin.fn_pedidos_compra(p_todos boolean)
    RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $f$
    DECLARE v jsonb := fin.fn_pedidos_compra_sin_factura(p_todos);
    BEGIN
        IF jsonb_typeof(v) IS DISTINCT FROM 'array' THEN RETURN v; END IF;
        RETURN coalesce((
            SELECT jsonb_agg(e.x || jsonb_build_object('paso', CASE WHEN e.x ->> 'estado' = 'aprobado' AND o.id IS NOT NULL THEN
                                 CASE WHEN g.id IS NULL THEN 'falta_factura' WHEN g.total - fin.fn_pagado_gasto(g.id) > 0 THEN 'por_pagar' ELSE 'pagado' END END)
                             ORDER BY e.n)
              FROM jsonb_array_elements(v) WITH ORDINALITY e(x, n)
              LEFT JOIN fin.orden_compra o ON o.pedido_id = (e.x ->> 'id')::bigint AND o.estado = 'emitida'
              LEFT JOIN fin.gasto g ON g.id = o.gasto_id AND g.estado <> 'anulado' AND g.eliminado_en IS NULL), '[]'::jsonb);
    END $f$
    $crear$;

    -- Permisos: las lecturas, los de antes; unir, los de cargar un pedido de compra
    FOR par IN SELECT * FROM (VALUES
            ('fin.fn_pedido_compra(bigint)', 'fin.fn_pedido_compra_sin_factura(bigint)'),
            ('fin.fn_pedidos_compra(boolean)', 'fin.fn_pedidos_compra_sin_factura(boolean)'),
            ('fin.fn_unir_orden_compra(bigint, bigint)', 'fin.fn_guardar_pedido_compra(bigint, integer, jsonb)')) x(nueva, modelo) LOOP
        SELECT p.proacl INTO v_acl FROM pg_proc p WHERE p.oid = par.modelo::regprocedure;
        EXECUTE 'REVOKE ALL ON FUNCTION ' || par.nueva || ' FROM PUBLIC';
        IF v_acl IS NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO PUBLIC'; CONTINUE; END IF;
        FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                   FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || par.nueva || ' TO ' || a.rol;
        END LOOP;
    END LOOP;
END $envolver$;

-- Comprobar que las cuentas de los gastos funcionan con las funciones y columnas de esta base (si no, no se guarda nada)
DO $probar$
BEGIN
    PERFORM g.total - fin.fn_pagado_gasto(g.id), g.numero_documento, g.proveedor_id, g.moneda, g.descripcion FROM fin.gasto g ORDER BY g.id DESC LIMIT 5;
END $probar$;

NOTIFY pgrst, 'reload schema';

COMMIT;

SELECT string_agg(t, E'\n' ORDER BY o)
       || E'\npermisos · unir la factura: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_unir_orden_compra(bigint,bigint)'::regprocedure), 'cualquiera')
       || E'\npermisos · ver el pedido: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_pedido_compra(bigint)'::regprocedure), 'cualquiera')
       || ' (antes: ' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid = 'fin.fn_pedido_compra_sin_factura(bigint)'::regprocedure), 'cualquiera') || ')' AS resultado
  FROM zz_res_oc;
