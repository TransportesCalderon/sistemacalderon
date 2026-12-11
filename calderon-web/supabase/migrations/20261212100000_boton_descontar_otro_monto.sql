-- Migración 464 · Fondos de choferes: botón «Descontar otro monto en la liquidación»
-- No cambia web.version_base. Necesita la 462.
--
-- Pedido (11/12/2026): poner desde la pantalla cuántos CLP se le descuentan al chofer por una entrega en otra moneda
-- (como el pasaporte), sin pedir un script.
--
-- Qué hace:
--   1 · fin.fn_fondo_al_costo_de(chofer): para la pantalla, cada entrega vigente en otra moneda del chofer: si está
--       marcada, el monto fijo, cuánto se descuenta hoy y cuánto sería con el valor de Gerencia.
--   2 · fin.fn_fondo_marcar_al_costo(entrega, marcar, monto) con las validaciones en la base:
--       · solo una entrega vigente y en otra moneda;
--       · al marcar, el monto es obligatorio y mayor que cero;
--       · si la liquidación de ese mes del chofer ya está cerrada o pagada, no deja (hay que reabrirla).
-- Lo usan RRHH, Finanzas o TI, como el resto de los fondos. El borrador se pone al día solo (trigger de la 461/462).
-- No toca datos. No activa RLS. Se puede correr más de una vez.
-- Resultado: «migración 464 aplicada» y si la web la puede usar.

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_fondo_marcar_al_costo(bigint,boolean,numeric)') IS NULL
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'fin' AND table_name = 'fondo_al_costo' AND column_name = 'monto_fijo') THEN
        RAISE EXCEPTION 'Falta la migración 462: correrla primero';
    END IF;
END $do$;

CREATE OR REPLACE FUNCTION fin.fn_fondo_al_costo_de(p_chofer bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    PERFORM fin.fn_exigir_fondos();
    RETURN coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                   'movimiento_id', m.id,
                   'marcada', a.movimiento_id IS NOT NULL,
                   'monto_fijo', a.monto_fijo,
                   'descuento', CASE WHEN a.movimiento_id IS NOT NULL THEN fin.fn_fondo_costo_base(m.id, m.importe, m.moneda::text, m.fecha)
                                     ELSE fin.fn_liq_a_base(m.importe, m.moneda::text, m.periodo) END,
                   'gerencia', fin.fn_liq_a_base(m.importe, m.moneda::text, m.periodo),
                   'moneda_base', ref.fn_moneda_base()) ORDER BY m.id)
          FROM fin.movimiento_fondo_chofer m
          LEFT JOIN fin.fondo_al_costo a ON a.movimiento_id = m.id
         WHERE m.chofer_id = p_chofer AND m.tipo = 'entrega' AND m.estado = 'registrado' AND m.eliminado_en IS NULL
           AND m.moneda::text <> ref.fn_moneda_base()), '[]'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION fin.fn_fondo_marcar_al_costo(p_movimiento bigint, p_marcar boolean, p_monto_fijo numeric)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_fondos(); m fin.movimiento_fondo_chofer%ROWTYPE; v_liq text;
BEGIN
    SELECT * INTO m FROM fin.movimiento_fondo_chofer WHERE id = p_movimiento AND eliminado_en IS NULL;
    IF m.id IS NULL OR m.tipo <> 'entrega' OR m.estado <> 'registrado' THEN
        RAISE EXCEPTION 'Solo se cambia el descuento de una entrega de dinero vigente' USING ERRCODE = 'P0002';
    END IF;
    IF m.moneda::text = ref.fn_moneda_base() THEN
        RAISE EXCEPTION 'Esta entrega ya está en %: se descuenta tal cual', ref.fn_moneda_base() USING ERRCODE = '22023';
    END IF;
    SELECT l.numero INTO v_liq FROM fin.liquidacion_mensual l
     WHERE l.chofer_id = m.chofer_id AND l.periodo = m.periodo AND l.estado IN ('aprobada', 'pagada') AND l.eliminado_en IS NULL LIMIT 1;
    IF v_liq IS NOT NULL THEN
        RAISE EXCEPTION 'La liquidación % de ese mes ya está cerrada: reabrila para cambiar cuánto se descuenta', v_liq USING ERRCODE = '55000';
    END IF;
    IF coalesce(p_marcar, false) THEN
        IF p_monto_fijo IS NULL OR p_monto_fijo <= 0 THEN
            RAISE EXCEPTION 'Escribí cuántos % se le descuentan', ref.fn_moneda_base() USING ERRCODE = '22023';
        END IF;
        INSERT INTO fin.fondo_al_costo (movimiento_id, marcado_por, monto_fijo) VALUES (p_movimiento, v_usr, round(p_monto_fijo, 2))
        ON CONFLICT (movimiento_id) DO UPDATE SET monto_fijo = EXCLUDED.monto_fijo, marcado_por = EXCLUDED.marcado_por, marcado_en = now();
    ELSE
        DELETE FROM fin.fondo_al_costo WHERE movimiento_id = p_movimiento;
    END IF;
END $function$;

DO $g$
DECLARE r record; f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['fin.fn_fondo_al_costo_de(bigint)', 'fin.fn_fondo_marcar_al_costo(bigint,boolean,numeric)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = 'fin.fn_fondo_marcar_clase(bigint,text)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, r.rol);
        END LOOP;
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 464 aplicada' AS resultado,
       CASE WHEN to_regrole('tc_app') IS NULL THEN 'no existe el rol tc_app'
            WHEN has_function_privilege('tc_app', 'fin.fn_fondo_al_costo_de(bigint)', 'EXECUTE')
             AND has_function_privilege('tc_app', 'fin.fn_fondo_marcar_al_costo(bigint,boolean,numeric)', 'EXECUTE') THEN 'sí' ELSE 'NO: avisar' END AS la_web_la_puede_usar,
       (SELECT count(*) FROM fin.fondo_al_costo) AS entregas_marcadas;

COMMIT;
