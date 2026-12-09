-- Migración 450 · Fondos de choferes: la entrega va en la moneda que recibió el chofer, aunque salga de una cuenta en otra moneda
-- No cambia web.version_base.
--
-- Problema (09/12/2026): hay entregas que figuran en CLP en la cuenta del chofer (FF-000965: CLP 122.769) y en realidad
-- son pesos argentinos transferidos por Vita. A la empresa le salen CLP de Vita; el chofer recibe ARS y tiene que
-- rendir ARS.
-- Causa: «Entregar dinero» exigía que la cuenta fuera de la misma moneda que el fondo («elegí una cuenta de la misma
-- moneda»). Para que saliera de Vita había que cargarlo en CLP.
--
-- Qué cambia:
--   1) fin.fn_entregar_fondo_cuenta: igual que «Entregar dinero», pero si la cuenta es de otra moneda se escribe cuánto
--      salió de la cuenta. El chofer queda debiendo lo que recibió (ARS); del banco sale lo que salió (CLP).
--   2) fin.fn_fondo_corregir_moneda: para las que ya quedaron mal. La entrega se reemplaza por otra en la moneda y el
--      importe que recibió el chofer; el movimiento del banco NO se toca (misma cuenta, mismo monto, misma línea de la
--      cartola: pasa a la entrega nueva). La anterior queda anulada con la nota. Solo con el período abierto y la
--      liquidación sin aprobar; con motivo. Queda quién y cuándo.
-- No toca datos. No activa RLS. Se puede correr más de una vez.
-- Resultado esperado: «migración 450 aplicada | la_web_la_puede_usar = true | entregas_en_clp_desde_vita = (las que hay hoy)».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_entregar_fondo(bigint,text,numeric,date,text,bigint,bigint)') IS NULL
       OR to_regprocedure('fin.fn_movimiento_de_origen(text,bigint,text,date,bigint,numeric,smallint,text,text,bigint)') IS NULL
       OR to_regprocedure('fin.fn_insertar_movimiento(bigint,text,date,text,numeric,text,text,jsonb)') IS NULL
       OR to_regprocedure('fin.fn_ultimo_cierre_fondo(bigint)') IS NULL OR to_regclass('fin.fondo_clase') IS NULL THEN
        RAISE EXCEPTION 'Faltan los fondos de choferes con banco (migraciones 61, 278 y 446): avisar antes de seguir';
    END IF;
END $do$;

-- 1) Entregar dinero desde una cuenta de cualquier moneda
CREATE OR REPLACE FUNCTION fin.fn_entregar_fondo_cuenta(p_chofer bigint, p_moneda text, p_importe numeric, p_fecha date, p_detalle text,
                                                        p_cuenta bigint, p_monto_cuenta numeric)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE cd fin.cuenta_dinero%ROWTYPE; v record; v_id bigint; v_numero text; v_monto numeric;
BEGIN
    PERFORM fin.fn_exigir_fondos();
    PERFORM fin.fn_validar_movimiento(p_chofer, p_moneda, p_importe, p_fecha);
    IF p_cuenta IS NULL THEN
        IF EXISTS (SELECT 1 FROM fin.cuenta_dinero WHERE activa AND eliminado_en IS NULL) THEN
            RAISE EXCEPTION 'Elegí de qué banco o caja sale la plata' USING ERRCODE = '22023';
        END IF;
    ELSE
        SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = p_cuenta AND activa AND eliminado_en IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'El banco o la caja no existe' USING ERRCODE = 'P0002'; END IF;
        IF cd.moneda = p_moneda THEN
            IF p_monto_cuenta IS NOT NULL AND round(p_monto_cuenta, 2) <> round(p_importe, 2) THEN
                RAISE EXCEPTION 'La cuenta es en %, igual que el fondo: sale el mismo importe', cd.moneda USING ERRCODE = '22023';
            END IF;
            v_monto := p_importe;
        ELSE
            IF p_monto_cuenta IS NULL OR p_monto_cuenta <= 0 THEN
                RAISE EXCEPTION 'El chofer recibe % y % es en %: escribí cuánto salió de la cuenta (en %)', p_moneda, cd.nombre, cd.moneda, cd.moneda
                    USING ERRCODE = '22023';
            END IF;
            v_monto := p_monto_cuenta;
        END IF;
    END IF;
    SELECT * INTO v FROM fin.fn_viaje_en(p_chofer, p_fecha);
    v_id := fin.fn_insertar_movimiento(p_chofer, 'entrega', p_fecha, p_moneda, p_importe, 'registrado', p_detalle,
                jsonb_build_object('viaje_id', v.viaje_id, 'camion_id', v.camion_id));
    IF p_cuenta IS NOT NULL THEN
        SELECT numero INTO v_numero FROM fin.movimiento_fondo_chofer WHERE id = v_id;
        PERFORM fin.fn_movimiento_de_origen('fondo', v_id, 'egreso', p_fecha, cd.id, v_monto, fin.fn_cuenta_uso('FONDOS_CHOFERES'),
            v_numero || ' · Fondo entregado a ' || ops.fn_nombre_chofer(p_chofer)
            || CASE WHEN cd.moneda <> p_moneda THEN format(' · recibió %s %s', p_moneda, translate(to_char(round(p_importe, 2), 'FM999,999,999,990.00'), ',.', '.,')) ELSE '' END,
            'chofer', p_chofer);
        PERFORM fin.fn_contabilizar_fondo(v_id);
    END IF;
    RETURN v_id;
END $function$;

-- 2) Corregir una entrega que quedó en la moneda de la cuenta
CREATE OR REPLACE FUNCTION fin.fn_fondo_corregir_moneda(p_movimiento bigint, p_moneda text, p_importe numeric, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE f fin.movimiento_fondo_chofer%ROWTYPE; v_usr bigint; v_id bigint; v_numero text; v_cierre date; v_nota text; v_mov record;
BEGIN
    v_usr := fin.fn_exigir_fondos();
    SELECT * INTO f FROM fin.movimiento_fondo_chofer WHERE id = p_movimiento AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El movimiento no existe' USING ERRCODE = 'P0002'; END IF;
    IF f.tipo <> 'entrega' OR f.estado <> 'registrado' THEN
        RAISE EXCEPTION '% no es una entrega de dinero registrada: no se corrige así', f.numero USING ERRCODE = '55000';
    END IF;
    IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'Escribí por qué se corrige' USING ERRCODE = '22023'; END IF;
    IF p_moneda IS NULL OR NOT EXISTS (SELECT 1 FROM ref.moneda WHERE codigo = p_moneda) THEN
        RAISE EXCEPTION 'Elegí la moneda que recibió el chofer' USING ERRCODE = '22023';
    END IF;
    IF p_importe IS NULL OR p_importe <= 0 OR p_importe >= 1e11 THEN
        RAISE EXCEPTION 'Escribí cuánto recibió el chofer' USING ERRCODE = '22023';
    END IF;
    IF p_moneda = f.moneda THEN
        RAISE EXCEPTION '% ya está en %: para cambiar solo el importe, anulala y cargala de nuevo', f.numero, f.moneda USING ERRCODE = '22023';
    END IF;
    v_cierre := fin.fn_ultimo_cierre_fondo(f.chofer_id);
    IF v_cierre IS NOT NULL AND v_cierre >= f.periodo THEN
        RAISE EXCEPTION 'El período % de ese chofer está cerrado: reabrilo primero', to_char(f.periodo, 'MM/YYYY') USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM fin.liquidacion_mensual l WHERE l.chofer_id = f.chofer_id AND l.periodo = f.periodo
                  AND l.estado IN ('aprobada', 'pagada') AND l.eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'La liquidación de % ya está aprobada o pagada: reabrila primero', to_char(f.periodo, 'MM/YYYY') USING ERRCODE = '55000';
    END IF;

    -- La entrega nueva, en lo que recibió el chofer (mismo día, mismo viaje, mismo detalle)
    v_id := fin.fn_insertar_movimiento(f.chofer_id, 'entrega', f.fecha, p_moneda, p_importe, 'registrado', f.detalle,
                jsonb_build_object('servicio_id', f.servicio_id, 'viaje_id', f.viaje_chofer_id, 'camion_id', f.camion_id));
    SELECT numero INTO v_numero FROM fin.movimiento_fondo_chofer WHERE id = v_id;
    v_nota := format('Era %s %s (lo que salió de la cuenta); el chofer recibió %s %s', f.moneda, translate(to_char(f.importe, 'FM999,999,999,990.00'), ',.', '.,'),
                     p_moneda, translate(to_char(round(p_importe, 2), 'FM999,999,999,990.00'), ',.', '.,'));
    -- Si la anterior estaba pasada a otro período, la nueva queda en el mismo
    IF f.periodo IS DISTINCT FROM (SELECT periodo FROM fin.movimiento_fondo_chofer WHERE id = v_id) THEN
        PERFORM set_config('fin.fondo_fn', '1', true);
        PERFORM set_config('fin.fondo_periodo_fn', '1', true);
        UPDATE fin.movimiento_fondo_chofer SET periodo = f.periodo, periodo_cambio = f.periodo_cambio WHERE id = v_id;
        PERFORM set_config('fin.fondo_periodo_fn', '', true);
    END IF;
    -- El movimiento del banco pasa a la entrega nueva, tal cual (cuenta, monto, fecha y línea de la cartola no cambian)
    FOR v_mov IN SELECT m.id, m.descripcion FROM fin.movimiento m WHERE m.origen = 'fondo' AND m.origen_id = f.id AND m.estado = 'vigente' AND m.eliminado_en IS NULL LOOP
        PERFORM set_config('fin.cont_fn', '1', true);
        UPDATE fin.movimiento SET origen_id = v_id, descripcion = left(replace(coalesce(v_mov.descripcion, ''), f.numero, v_numero), 200) WHERE id = v_mov.id;
    END LOOP;
    -- Lo que apuntaba a la anterior: la clase (viaje o extraordinario) y el pedido del chofer
    INSERT INTO fin.fondo_clase (movimiento_id, clase, marcado_por)
    SELECT v_id, c.clase, c.marcado_por FROM fin.fondo_clase c WHERE c.movimiento_id = f.id
    ON CONFLICT (movimiento_id) DO NOTHING;
    IF to_regclass('fin.pedido_fondo') IS NOT NULL THEN
        UPDATE fin.pedido_fondo SET movimiento_id = v_id WHERE movimiento_id = f.id;
    END IF;
    -- La anterior queda anulada (ya sin banco: no arrastra el movimiento)
    PERFORM set_config('fin.fondo_fn', '1', true);
    UPDATE fin.movimiento_fondo_chofer SET estado = 'anulado', motivo = left(v_nota || ': reemplazada por ' || v_numero || ' · ' || btrim(p_motivo), 500)
     WHERE id = f.id;
    PERFORM fin.fn_contabilizar_fondo(v_id);
    RETURN jsonb_build_object('id', v_id, 'numero', v_numero, 'anterior', f.numero, 'nota', v_nota);
END $function$;

-- 3) Permisos: los mismos que «Entregar dinero»
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_entregar_fondo_cuenta(bigint,text,numeric,date,text,bigint,numeric)', 'fin.fn_entregar_fondo(bigint,text,numeric,date,text,bigint,bigint)'],
        ['fin.fn_fondo_corregir_moneda(bigint,text,numeric,text)', 'fin.fn_entregar_fondo(bigint,text,numeric,date,text,bigint,bigint)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 450 aplicada' AS resultado,
       has_function_privilege('tc_app', 'fin.fn_entregar_fondo_cuenta(bigint,text,numeric,date,text,bigint,numeric)', 'EXECUTE')
         AND has_function_privilege('tc_app', 'fin.fn_fondo_corregir_moneda(bigint,text,numeric,text)', 'EXECUTE') AS la_web_la_puede_usar,
       (SELECT count(*) FROM fin.movimiento_fondo_chofer f
          JOIN fin.movimiento mv ON mv.origen = 'fondo' AND mv.origen_id = f.id AND mv.estado = 'vigente' AND mv.eliminado_en IS NULL
          JOIN fin.cuenta_dinero cd ON cd.id = mv.cuenta_dinero_id AND cd.nombre ILIKE '%vita%'
         WHERE f.tipo = 'entrega' AND f.moneda = 'CLP' AND f.estado = 'registrado' AND f.eliminado_en IS NULL) AS entregas_en_clp_desde_vita;

COMMIT;
