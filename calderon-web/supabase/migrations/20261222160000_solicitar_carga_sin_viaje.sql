-- =====================================================================================
-- Migración 503 · Solicitar una carga para cualquier camión, tenga o no viaje y chofer
-- =====================================================================================
-- Pedido (22/12/2026): la solicitud de carga se hacía solo desde Seguimiento de viajes, atada a un viaje en curso, y
-- por eso sí o sí con un chofer asociado. Un camión sin viaje (en la base, lo mueve un mecánico, todavía sin chofer)
-- no se podía pedir.
-- Decisiones del usuario: se puede pedir también desde Órdenes de carga, la Pizarra y el Mapa; se pide sin chofer y
-- lo elige quien aprueba; piden los mismos que hoy (Telemetría y TI) y aprueba quien tiene «Autoriza cargas».
--
-- Qué agrega (lo de Seguimiento no cambia):
--   · tel.fn_pedir_carga_camion(camión, estación, litros aproximados, qué se carga, observación): deja una solicitud
--     «por sistema» pendiente, igual que la de Seguimiento, pero sin exigir viaje ni chofer. Si el camión tiene un viaje
--     abierto lo anota; si tiene chofer en la Pizarra lo propone. Avisa a quienes autorizan cargas.
--     Se aprueba, se edita o se rechaza con lo que ya existe (fue.fn_aprobar_solicitud_carga y fn_rechazar_…):
--     al aprobar, quien autoriza elige el chofer si el camión no tiene.
--   · tel.pedido_carga: el viaje y el chofer pasan a ser opcionales.
-- Antes de terminar prueba con la base real que la tabla acepte una solicitud sin viaje ni chofer (la prueba se deshace).
-- No toca datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $do$
BEGIN
    IF to_regclass('tel.pedido_carga') IS NULL OR to_regprocedure('fue.fn_detalle_orden(bigint,jsonb)') IS NULL
       OR to_regprocedure('fue.fn_texto_detalle_carga(jsonb)') IS NULL OR to_regprocedure('fue.fn_chofer_actual(bigint)') IS NULL
       OR to_regprocedure('tel.fn_avisar_pedido_carga(bigint[],text,text,text,text,boolean)') IS NULL
       OR to_regprocedure('fue.fn_aprobar_solicitud_carga(bigint,bigint,jsonb,bigint,text)') IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'tel' AND p.proname = 'fn_pedir_carga') THEN
        RAISE EXCEPTION 'Migración 503: falta la solicitud de carga de Seguimiento (migración 259). No se cambió nada.';
    END IF;
END $do$;

ALTER TABLE tel.pedido_carga ALTER COLUMN viaje_id DROP NOT NULL;
ALTER TABLE tel.pedido_carga ALTER COLUMN chofer_id DROP NOT NULL;

CREATE OR REPLACE FUNCTION tel.fn_pedir_carga_camion(p_camion bigint, p_estacion bigint, p_litros numeric, p_detalle jsonb, p_observacion text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    v_usr bigint := aud.fn_usuario_actual();
    v_patente text; v_est text; v_det jsonb; v_texto text; v_vig text; v_obs text;
    v_chofer bigint; v_nombre text; v_viaje bigint; v_msg text; v_id bigint;
BEGIN
    -- Piden los mismos que en Seguimiento de viajes
    IF v_usr IS NULL OR NOT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr AND rol_codigo IN ('analista_control', 'ti')) THEN
        RAISE EXCEPTION 'La carga la pide Telemetría o TI' USING ERRCODE = '42501';
    END IF;
    SELECT c.patente INTO v_patente FROM mae.camion c WHERE c.id = p_camion AND c.eliminado_en IS NULL;
    IF v_patente IS NULL THEN RAISE EXCEPTION 'Elegí el camión' USING ERRCODE = '22023'; END IF;
    SELECT e.nombre INTO v_est FROM mae.estacion_servicio e WHERE e.id = p_estacion AND e.eliminado_en IS NULL;
    IF v_est IS NULL THEN RAISE EXCEPTION 'Elegí la estación donde va a cargar' USING ERRCODE = '22023'; END IF;
    IF p_detalle IS NULL THEN
        RAISE EXCEPTION 'Elegí qué se carga: solo los tanques, o los tanques y la mochila' USING ERRCODE = '22023';
    END IF;
    v_det := fue.fn_detalle_orden(p_camion, p_detalle) - 'modo' - 'litros';
    v_texto := fue.fn_texto_detalle_carga(v_det);
    IF p_litros IS NULL OR p_litros <= 0 OR p_litros > 3000 THEN
        RAISE EXCEPTION 'Indicá los litros aproximados a cargar (hasta 3.000)' USING ERRCODE = '22023';
    END IF;
    v_obs := nullif(btrim(coalesce(p_observacion, '')), '');
    IF length(v_obs) > 500 THEN RAISE EXCEPTION 'La observación es muy larga (hasta 500 letras)' USING ERRCODE = '22023'; END IF;

    SELECT o.numero INTO v_vig FROM fue.orden_carga o
     WHERE o.camion_id = p_camion AND o.genset_id IS NULL AND o.estado IN ('emitida', 'autorizada') AND o.vence_en > now()
     LIMIT 1;
    IF v_vig IS NOT NULL THEN
        RAISE EXCEPTION 'El camión ya tiene la orden % vigente: no hace falta pedir otra', v_vig USING ERRCODE = '23505';
    END IF;
    PERFORM 1 FROM tel.pedido_carga WHERE camion_id = p_camion AND estado = 'pendiente' FOR UPDATE;
    IF FOUND THEN
        RAISE EXCEPTION 'Ya hay una solicitud de carga pendiente para este camión: esperá que la aprueben o la rechacen' USING ERRCODE = '23505';
    END IF;

    -- El chofer y el viaje son opcionales: se anotan si los hay; si no, el chofer lo elige quien aprueba
    v_chofer := fue.fn_chofer_actual(p_camion);
    IF v_chofer IS NOT NULL THEN
        SELECT nullif(btrim(concat_ws(' ', c.nombre, c.apellido)), '') INTO v_nombre FROM mae.chofer c WHERE c.id = v_chofer;
    END IF;
    SELECT v.id INTO v_viaje FROM ops.viaje_chofer v
     WHERE v.camion_id = p_camion AND v.estado = 'abierto' AND v.eliminado_en IS NULL
     ORDER BY v.id DESC LIMIT 1;

    v_msg := concat_ws(E'\n',
        '*' || coalesce(v_nombre, 'SIN CHOFER (lo elige quien aprueba)') || '*',
        '*Tractor:* ' || v_patente,
        CASE WHEN v_viaje IS NULL THEN '*Sin viaje en curso*' END,
        '*A cargar:* ' || v_texto,
        '*Litros aproximados:* ' || tel.fn_num_ar(p_litros) || ' L (' || v_est || ')',
        '*Observación:* ' || v_obs);

    INSERT INTO tel.pedido_carga (viaje_id, camion_id, chofer_id, estacion_id, litros, datos, mensaje, creado_por, via, estado, detalle, observacion)
    VALUES (v_viaje, p_camion, v_chofer, p_estacion, p_litros,
            jsonb_build_object('sin_viaje', v_viaje IS NULL, 'sin_chofer', v_chofer IS NULL, 'pedida_por_camion', true),
            v_msg, v_usr, 'sistema', 'pendiente', v_det, v_obs)
    RETURNING id INTO v_id;

    PERFORM tel.fn_avisar_pedido_carga(
        ARRAY(SELECT u.id FROM seg.usuario u WHERE u.autoriza_cargas AND u.activo),
        'pedido_carga:' || v_id, 'Solicitud de carga · ' || v_patente,
        concat_ws(' · ', coalesce(v_nombre, 'sin chofer: elegilo al aprobar'), v_est, v_texto, '≈ ' || tel.fn_num_ar(p_litros) || ' L',
                  'pidió ' || (SELECT nombre FROM seg.usuario WHERE id = v_usr)),
        '/combustible/cargas?vista=ordenes', true);

    RETURN jsonb_build_object('id', v_id, 'mensaje', v_msg, 'via', 'sistema', 'estado', 'pendiente',
                              'patente', v_patente, 'chofer', v_nombre, 'sin_chofer', v_chofer IS NULL, 'sin_viaje', v_viaje IS NULL);
END $f$;
COMMENT ON FUNCTION tel.fn_pedir_carga_camion(bigint, bigint, numeric, jsonb, text) IS
    'Migración 503: solicitud de carga «por sistema» para un camión, sin exigir viaje ni chofer (el chofer lo elige quien aprueba).';

-- Permisos: los mismos que pedir la carga desde Seguimiento
DO $g$
DECLARE r record; v_oid oid;
BEGIN
    SELECT p.oid INTO v_oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'tel' AND p.proname = 'fn_pedir_carga' ORDER BY p.pronargs DESC LIMIT 1;
    REVOKE ALL ON FUNCTION tel.fn_pedir_carga_camion(bigint, bigint, numeric, jsonb, text) FROM PUBLIC;
    FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = v_oid AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION tel.fn_pedir_carga_camion(bigint, bigint, numeric, jsonb, text) TO %I', pg_get_userbyid(r.grantee));
    END LOOP;
END $g$;

-- Prueba con la base real: que la tabla acepte una solicitud sin viaje ni chofer. Se deshace siempre.
DO $t$
DECLARE v_camion bigint; v_estacion bigint; v_usr bigint;
BEGIN
    SELECT c.id INTO v_camion FROM mae.camion c
     WHERE c.eliminado_en IS NULL AND NOT EXISTS (SELECT 1 FROM tel.pedido_carga p WHERE p.camion_id = c.id AND p.estado = 'pendiente')
     ORDER BY c.id LIMIT 1;
    SELECT e.id INTO v_estacion FROM mae.estacion_servicio e WHERE e.eliminado_en IS NULL ORDER BY e.id LIMIT 1;
    SELECT u.id INTO v_usr FROM seg.usuario u WHERE u.activo ORDER BY u.id LIMIT 1;
    IF v_camion IS NULL OR v_estacion IS NULL OR v_usr IS NULL THEN
        RAISE NOTICE 'Migración 503: no hay camión, estación o usuario para la prueba; se saltea';
        RETURN;
    END IF;
    BEGIN
        INSERT INTO tel.pedido_carga (viaje_id, camion_id, chofer_id, estacion_id, litros, datos, mensaje, creado_por, via, estado, detalle, observacion)
        VALUES (NULL, v_camion, NULL, v_estacion, 100, '{"prueba_503": true}'::jsonb, 'Prueba de la migración 503', v_usr, 'sistema', 'pendiente',
                '{"destino": "tanques", "tanques": {"modo": "lleno"}}'::jsonb, NULL);
        RAISE EXCEPTION 'prueba_503_ok';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'prueba_503_ok' THEN
            RAISE EXCEPTION 'Migración 503: la base no acepta una solicitud sin viaje ni chofer (%). No se cambió nada: avisar.', SQLERRM;
        END IF;
    END;
END $t$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Resultado esperado: «migración 503 aplicada | true | 0» (la prueba no deja nada).
SELECT 'migración 503 aplicada' AS resultado,
       to_regprocedure('tel.fn_pedir_carga_camion(bigint,bigint,numeric,jsonb,text)') IS NOT NULL AS funcion_lista,
       (SELECT count(*) FROM tel.pedido_carga WHERE datos ? 'prueba_503') AS filas_de_prueba;
