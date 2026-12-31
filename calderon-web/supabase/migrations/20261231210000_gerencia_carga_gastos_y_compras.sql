-- Gerencia puede cargar gastos y compras (y aprobar las compras que carga).
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Pedido (31/12/2026): «al gerente no le aparece para cargar una compra, ni un gasto». El rol Gerencia solo leía los
-- gastos y aprobaba compras. Decisiones del usuario: que cargue gastos y compras, sin tocar bancos ni registrar pagos; y
-- que el mismo gerente pueda aprobar las compras que carga (Finanzas y TI siguen sin poder aprobar las suyas).
--   · fin.fn_exigir_carga_gastos(): deja pasar a Gerencia; al resto lo controla fin.fn_exigir_finanzas(), como siempre.
--   · La usan solo estas funciones: guardar un gasto (nuevo o corregirlo), su mes, sus remitos, el proveedor rápido y los
--     pedidos de compra, cotizaciones (con su archivo) y la factura de la orden.
--   · Siguen siendo de Finanzas o TI: el gasto «al contado» (registra un pago), pagar, anular gastos, bancos, gastos fijos.
-- Resultado esperado: «aplicada», todas las funciones en «hecho» (o «ya estaba») y la prueba en «sí».
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION fin.fn_es_gerencia(p_usuario bigint)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT EXISTS (SELECT 1 FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id AND u.activo
                    WHERE ur.usuario_id = p_usuario AND ur.rol_codigo = 'gerencia')
$f$;
REVOKE ALL ON FUNCTION fin.fn_es_gerencia(bigint) FROM PUBLIC;

CREATE OR REPLACE FUNCTION fin.fn_exigir_carga_gastos()
RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_usr bigint := aud.fn_usuario_actual();
BEGIN
    IF v_usr IS NOT NULL AND fin.fn_es_gerencia(v_usr) THEN RETURN v_usr; END IF;
    RETURN fin.fn_exigir_finanzas();
END $f$;
REVOKE ALL ON FUNCTION fin.fn_exigir_carga_gastos() FROM PUBLIC;
COMMENT ON FUNCTION fin.fn_exigir_carga_gastos() IS '31/12/2026: quién carga gastos y compras: Gerencia, Finanzas o TI.';

CREATE TEMP TABLE _ger (orden serial, que text, como text) ON COMMIT PRESERVE ROWS;

DO $p$
DECLARE r record; d text; n text; v_total integer := 0; v_rol text;
BEGIN
    -- 1 · El control de rol de las funciones de carga
    FOR r IN SELECT p.oid, p.proname, p.prosrc, p.prosecdef FROM pg_proc p
              WHERE p.pronamespace = 'fin'::regnamespace
                AND (p.proname ~ '^fn_guardar_gasto(_con_cargas|_sin_[a-z_]+)?$'
                     OR p.proname IN ('fn_mes_devengado', 'fn_vincular_cargas', 'fn_guardar_proveedor_rapido', 'fn_guardar_pedido_compra', 'fn_guardar_cotizacion_compra',
                                      'fn_anular_cotizacion_compra', 'fn_elevar_pedido_compra', 'fn_anular_pedido_compra', 'fn_unir_orden_compra'))
              ORDER BY p.proname LOOP
        IF position('fn_exigir_carga_gastos()' IN r.prosrc) > 0 THEN
            INSERT INTO _ger (que, como) VALUES (r.proname, 'ya estaba'); v_total := v_total + 1;
        ELSIF position('fin.fn_exigir_finanzas()' IN r.prosrc) > 0 THEN
            EXECUTE replace(pg_get_functiondef(r.oid), 'fin.fn_exigir_finanzas()', 'fin.fn_exigir_carga_gastos()');
            INSERT INTO _ger (que, como) VALUES (r.proname, 'hecho'); v_total := v_total + 1;
        ELSE
            INSERT INTO _ger (que, como) VALUES (r.proname, 'no controla el rol acá');
        END IF;
    END LOOP;
    IF v_total < 8 THEN RAISE EXCEPTION 'Solo encontré % funciones de carga con el control esperado: avisame antes de seguir', v_total; END IF;

    -- 2 · Gerencia aprueba también lo que cargó
    d := replace(pg_get_functiondef('fin.fn_resolver_pedido_compra(bigint,text,bigint,text)'::regprocedure), E'\r', '');
    IF position('fn_es_gerencia' IN d) > 0 THEN INSERT INTO _ger (que, como) VALUES ('aprobar la propia compra', 'ya estaba');
    ELSE
        n := replace(d, 'IF v_usr IN (pc.creado_por, pc.elevado_por) THEN', 'IF v_usr IN (pc.creado_por, pc.elevado_por) AND NOT fin.fn_es_gerencia(v_usr) THEN');
        IF n = d THEN RAISE EXCEPTION 'fin.fn_resolver_pedido_compra no es la esperada: avisame antes de seguir'; END IF;
        EXECUTE n;
        INSERT INTO _ger (que, como) VALUES ('aprobar la propia compra', 'hecho');
    END IF;

    -- 3 · Lo que la pantalla muestra de cada pedido (con la migración 20261230230000 la función original es _sin_factura)
    SELECT p.oid INTO r FROM pg_proc p WHERE p.pronamespace = 'fin'::regnamespace AND p.proname IN ('fn_pedido_compra', 'fn_pedido_compra_sin_factura')
        AND position('puedo_resolver' IN p.prosrc) > 0 LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'No encontré la lectura del pedido de compra: avisame antes de seguir'; END IF;
    d := replace(pg_get_functiondef(r.oid), E'\r', '');
    IF position('fn_es_gerencia' IN d) > 0 THEN INSERT INTO _ger (que, como) VALUES ('botones del pedido', 'ya estaba');
    ELSE
        n := replace(d, 'rol_codigo IN (''finanzas'', ''ti'')', 'rol_codigo IN (''finanzas'', ''ti'', ''gerencia'')');
        IF n = d THEN RAISE EXCEPTION 'fin.fn_pedido_compra no es la esperada (roles): avisame antes de seguir'; END IF;
        d := n;
        n := regexp_replace(d, 'AND v_usr IS DISTINCT FROM pc\.creado_por\s+AND v_usr IS DISTINCT FROM pc\.elevado_por',
                            'AND (fin.fn_es_gerencia(v_usr) OR (v_usr IS DISTINCT FROM pc.creado_por AND v_usr IS DISTINCT FROM pc.elevado_por))');
        IF n = d THEN RAISE EXCEPTION 'fin.fn_pedido_compra no es la esperada (aprobar): avisame antes de seguir'; END IF;
        EXECUTE n;
        INSERT INTO _ger (que, como) VALUES ('botones del pedido', 'hecho');
    END IF;

    -- 4 · El rol de base de Gerencia puede llamar a esas funciones (cada una controla el rol por dentro)
    SELECT rol_bd INTO v_rol FROM seg.rol_aplicacion WHERE codigo = 'gerencia';
    IF v_rol IS NULL THEN RAISE EXCEPTION 'El rol Gerencia no tiene rol de base: avisame antes de seguir'; END IF;
    FOR r IN SELECT p.oid::regprocedure::text AS f FROM pg_proc p
              WHERE p.pronamespace = 'fin'::regnamespace
                AND p.proname IN ('fn_guardar_gasto', 'fn_guardar_gasto_con_cargas', 'fn_guardar_proveedor_rapido', 'fn_guardar_pedido_compra', 'fn_guardar_cotizacion_compra',
                                  'fn_anular_cotizacion_compra', 'fn_elevar_pedido_compra', 'fn_anular_pedido_compra', 'fn_resolver_pedido_compra', 'fn_unir_orden_compra') LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', r.f, v_rol);
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'fin'::regnamespace AND NOT p.prosecdef
                AND p.proname IN ('fn_guardar_gasto', 'fn_guardar_gasto_con_cargas', 'fn_guardar_proveedor_rapido')) THEN
        INSERT INTO _ger (que, como) VALUES ('OJO', 'una función de carga corre con el usuario de la web: puede faltarle permiso a Gerencia');
    END IF;
    INSERT INTO _ger (que, como) SELECT 'puede leer proveedores', CASE WHEN has_table_privilege(v_rol, 'mae.proveedor', 'SELECT') THEN 'sí' ELSE 'NO: avisame' END;
    INSERT INTO _ger (que, como) SELECT 'puede leer remitos por facturar', CASE WHEN bool_or(has_function_privilege(v_rol, p.oid, 'EXECUTE')) THEN 'sí' ELSE 'NO: avisame' END
      FROM pg_proc p WHERE p.pronamespace = 'fin'::regnamespace AND p.proname = 'fn_cargas_por_facturar';
END $p$;

-- El archivo de la cotización: Gerencia puede subir solo a la carpeta «compras» del depósito de documentos de operación
DO $a$
DECLARE v_rol text := (SELECT rol_bd FROM seg.rol_aplicacion WHERE codigo = 'gerencia');
BEGIN
    IF to_regclass('storage.objects') IS NULL THEN INSERT INTO _ger (que, como) VALUES ('adjuntar la cotización', 'no hay depósito en esta base'); RETURN; END IF;
    EXECUTE 'DROP POLICY IF EXISTS documentos_operacion_compras_gerencia ON storage.objects';
    EXECUTE format($q$CREATE POLICY documentos_operacion_compras_gerencia ON storage.objects FOR INSERT TO authenticated
                      WITH CHECK (bucket_id = 'documentos-operacion' AND name LIKE 'compras/%%' AND coalesce((SELECT auth.jwt()) ->> 'rol_bd', '') = %L)$q$, v_rol);
    INSERT INTO _ger (que, como) VALUES ('adjuntar la cotización', 'hecho');
EXCEPTION WHEN OTHERS THEN
    INSERT INTO _ger (que, como) VALUES ('adjuntar la cotización', 'NO CAMBIADO: ' || SQLERRM);
END $a$;

-- 5 · Prueba con un usuario que es solo de Gerencia: datos vacíos, tiene que quejarse de los datos y no del rol. No guarda nada.
DO $t$
DECLARE u bigint; v_antes text := current_setting('app.usuario_id', true); v_err text; x record;
BEGIN
    SELECT ur.usuario_id INTO u FROM seg.usuario_rol ur JOIN seg.usuario s ON s.id = ur.usuario_id AND s.activo
     WHERE ur.rol_codigo = 'gerencia' AND NOT EXISTS (SELECT 1 FROM seg.usuario_rol o WHERE o.usuario_id = ur.usuario_id AND o.rol_codigo IN ('finanzas', 'ti')) LIMIT 1;
    IF u IS NULL THEN INSERT INTO _ger (que, como) VALUES ('prueba', 'no hay un usuario que sea solo de Gerencia'); RETURN; END IF;
    PERFORM set_config('app.usuario_id', u::text, true);
    IF aud.fn_usuario_actual() IS DISTINCT FROM u THEN
        INSERT INTO _ger (que, como) VALUES ('prueba', 'no se puede hacer desde acá: probá entrando como el gerente');
    ELSE
        FOR x IN SELECT * FROM (VALUES ('prueba: cargar un gasto', 'SELECT fin.fn_guardar_gasto(NULL, NULL, ''{}''::jsonb)', true),
                                       ('prueba: cargar una compra', 'SELECT fin.fn_guardar_pedido_compra(NULL, NULL, ''{}''::jsonb)', true),
                                       ('prueba: registrar pagos sigue cerrado', 'SELECT fin.fn_registrar_movimiento(''{}''::jsonb)', false)) t(que, q, deja) LOOP
            v_err := NULL;
            BEGIN
                EXECUTE x.q;
                RAISE EXCEPTION 'deshacer' USING ERRCODE = 'ZZ540';
            EXCEPTION WHEN OTHERS THEN v_err := SQLSTATE;
            END;
            INSERT INTO _ger (que, como) VALUES (x.que, CASE WHEN (v_err <> '42501') = x.deja THEN 'sí' ELSE 'NO: avisame' END);
        END LOOP;
    END IF;
    PERFORM set_config('app.usuario_id', coalesce(v_antes, ''), true);
END $t$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'aplicada' || E'\n' || string_agg(que || ': ' || como, E'\n' ORDER BY orden) AS resultado FROM _ger;
