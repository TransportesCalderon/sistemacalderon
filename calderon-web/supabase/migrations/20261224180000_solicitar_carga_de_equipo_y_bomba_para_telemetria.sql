-- =====================================================================================
-- Migración 511 · Telemetría ve las órdenes de la bomba y puede solicitar la carga de un equipo de la base
-- 24/12/2026
--   · fue.fn_ordenes_bomba: también la ven Telemetría (analista_control) y TI, solo para mirar.
--   · Orden de la bomba en estado «solicitada» (solo equipos de la base: autoelevador…):
--       fue.fn_solicitar_orden_bomba_equipo(equipo, modo, litros, observación): la pide Telemetría o TI; avisa a
--       quienes autorizan cargas.
--       fue.fn_autorizar_orden_bomba(orden): la autoriza quien tiene «Autoriza cargas»; pasa a «autorizada» (vence como
--       siempre desde ese momento) y avisa a la base y a quien la pidió.
--       Rechazar = anular con motivo (fue.fn_anular_orden_bomba ahora también anula una solicitada).
--   · Una sola solicitada o autorizada abierta por equipo.
-- No activa RLS. Se puede correr más de una vez. Va después de la 507.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE fue.orden_bomba ADD COLUMN IF NOT EXISTS solicitada_por bigint;
ALTER TABLE fue.orden_bomba ADD COLUMN IF NOT EXISTS solicitada_en timestamptz;
ALTER TABLE fue.orden_bomba DROP CONSTRAINT IF EXISTS ck_ob_estado;
ALTER TABLE fue.orden_bomba ADD CONSTRAINT ck_ob_estado CHECK (estado IN ('solicitada', 'autorizada', 'hecha', 'anulada'));
ALTER TABLE fue.orden_bomba DROP CONSTRAINT IF EXISTS ck_ob_solicitada;
ALTER TABLE fue.orden_bomba ADD CONSTRAINT ck_ob_solicitada CHECK (estado <> 'solicitada' OR (tipo = 'equipo' AND solicitada_por IS NOT NULL));
DROP INDEX IF EXISTS fue.ux_ob_equipo_abierta;
CREATE UNIQUE INDEX ux_ob_equipo_abierta ON fue.orden_bomba (equipo_base_id) WHERE estado IN ('solicitada', 'autorizada');

CREATE OR REPLACE FUNCTION fue.fn_puedo_pedir_carga()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = aud.fn_usuario_actual() AND rol_codigo IN ('analista_control', 'ti'))
$$;

DO $do$
DECLARE
  v text;
  v2 text;
BEGIN
  -- 1) Ver las órdenes de la bomba: también Telemetría y TI; y quién la pidió
  v := pg_get_functiondef('fue.fn_ordenes_bomba(integer)'::regprocedure);
  IF position('Migración 511' IN v) = 0 THEN
    v2 := replace(v, 'IF NOT (v_aut OR v_base OR seg.fn_rol_bd',
                     'IF NOT (v_aut OR v_base OR fue.fn_puedo_pedir_carga() OR seg.fn_rol_bd');
    v2 := replace(v2, '''observacion'', o.observacion,',
                     '''observacion'', o.observacion, -- Migración 511' || E'\n               '
                  || '''solicitada_por'', (SELECT su.nombre FROM seg.usuario su WHERE su.id = o.solicitada_por), ''solicitada_en'', o.solicitada_en,');
    IF v2 = v OR position('fn_puedo_pedir_carga' IN v2) = 0 OR position('solicitada_por' IN v2) = 0 THEN
      RAISE EXCEPTION 'Migración 511: no pude cambiar fue.fn_ordenes_bomba. No se cambió nada.';
    END IF;
    EXECUTE v2;
  END IF;

  -- 2) Anular (rechazar) también una solicitada
  v := pg_get_functiondef('fue.fn_anular_orden_bomba(bigint,text)'::regprocedure);
  v2 := replace(v, 'IF o.estado <> ''autorizada'' THEN', 'IF o.estado NOT IN (''autorizada'', ''solicitada'') THEN');
  IF v2 <> v THEN EXECUTE v2;
  ELSIF position('''solicitada''' IN v) = 0 THEN RAISE EXCEPTION 'Migración 511: no pude cambiar fue.fn_anular_orden_bomba. No se cambió nada.';
  END IF;

  -- 3) Crear la orden de un equipo: si ya hay una solicitada, que la autorice
  v := pg_get_functiondef('fue.fn_crear_orden_bomba_equipo(bigint,text,numeric,text)'::regprocedure);
  v2 := replace(v, 'SELECT * INTO o FROM fue.orden_bomba WHERE equipo_base_id = p_equipo AND estado = ''autorizada'';',
                   'SELECT * INTO o FROM fue.orden_bomba WHERE equipo_base_id = p_equipo AND estado IN (''autorizada'', ''solicitada'');');
  v2 := replace(v2, '% ya tiene la orden % (%): terminala o anulala antes', '% ya tiene la orden % (%): autorizala, terminala o anulala antes');
  IF v2 <> v THEN EXECUTE v2;
  ELSIF position('''solicitada''' IN v) = 0 THEN RAISE EXCEPTION 'Migración 511: no pude cambiar fue.fn_crear_orden_bomba_equipo. No se cambió nada.';
  END IF;
END $do$;

-- Telemetría o TI pide la carga de un equipo de la base
CREATE OR REPLACE FUNCTION fue.fn_solicitar_orden_bomba_equipo(p_equipo bigint, p_modo text, p_litros numeric DEFAULT NULL, p_observacion text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_usr bigint := aud.fn_usuario_actual();
  b jsonb := fue.fn_bomba_transporte();
  e mae.equipo_base%ROWTYPE;
  o fue.orden_bomba%ROWTYPE;
  v_texto text;
BEGIN
  IF v_usr IS NULL OR NOT fue.fn_puedo_pedir_carga() THEN RAISE EXCEPTION 'La carga la pide Telemetría o TI' USING ERRCODE = '42501'; END IF;
  IF b IS NULL THEN RAISE EXCEPTION 'No está dada de alta la bomba del transporte' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO e FROM mae.equipo_base WHERE id = p_equipo;
  IF e.id IS NULL OR NOT e.activo THEN RAISE EXCEPTION 'Elegí un equipo de la base activo' USING ERRCODE = '23514'; END IF;
  IF p_modo IS NULL OR p_modo NOT IN ('llenar', 'litros') THEN RAISE EXCEPTION 'Elegí cuánto: hasta llenar o litros' USING ERRCODE = '23514'; END IF;
  IF p_modo = 'litros' AND (p_litros IS NULL OR p_litros <= 0) THEN RAISE EXCEPTION 'Escribí los litros' USING ERRCODE = '23514'; END IF;
  IF p_modo = 'litros' AND e.capacidad_l IS NOT NULL AND p_litros > e.capacidad_l * 1.1 THEN
    RAISE EXCEPTION 'Revisá los litros: el tanque de % es de % L', e.nombre, tel.fn_num_ar(e.capacidad_l) USING ERRCODE = '23514';
  END IF;
  UPDATE fue.orden_bomba SET estado = 'anulada', anulada_en = now(), motivo_anulacion = 'Venció sin hacerse'
   WHERE equipo_base_id = p_equipo AND estado = 'autorizada' AND vence_en < now();
  SELECT * INTO o FROM fue.orden_bomba WHERE equipo_base_id = p_equipo AND estado IN ('solicitada', 'autorizada');
  IF o.id IS NOT NULL THEN
    RAISE EXCEPTION '% ya tiene la orden % %: no hace falta pedir otra', e.nombre, o.numero,
      CASE WHEN o.estado = 'solicitada' THEN 'pedida (falta que la autoricen)' ELSE 'habilitada' END USING ERRCODE = '23505';
  END IF;
  INSERT INTO fue.orden_bomba (tipo, modo, camion_id, equipo_base_id, estacion_id, deposito_id, litros_pedidos, litros_estimados,
                               observacion, estado, autorizada_por, vence_en, solicitada_por, solicitada_en)
  VALUES ('equipo', p_modo, NULL, p_equipo, (b ->> 'estacion_id')::bigint, (b ->> 'deposito_id')::bigint,
          CASE WHEN p_modo = 'litros' THEN p_litros END, CASE WHEN p_modo = 'litros' THEN p_litros ELSE e.capacidad_l END,
          nullif(btrim(p_observacion), ''), 'solicitada', NULL, now() + interval '7 days', v_usr, now())
  RETURNING * INTO o;
  v_texto := fue.fn_texto_orden_bomba(o);
  PERFORM ops.fn_avisar(ARRAY(SELECT u.id FROM seg.usuario u WHERE u.autoriza_cargas AND u.activo), 'orden_bomba:' || o.id || ':solicitada',
    'Solicitud de carga · ' || e.nombre,
    initcap(left(v_texto, 1)) || substr(v_texto, 2) || ' en la bomba · pidió ' || coalesce((SELECT nombre FROM seg.usuario WHERE id = v_usr), '—'),
    '/combustible/cargas?vista=ordenes', true);
  RETURN jsonb_build_object('id', o.id, 'numero', o.numero, 'texto', v_texto);
END $$;

-- Quien autoriza cargas la habilita
CREATE OR REPLACE FUNCTION fue.fn_autorizar_orden_bomba(p_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_usuario bigint := fue.fn_exigir_autoriza_cargas();
  o fue.orden_bomba%ROWTYPE;
  e mae.equipo_base%ROWTYPE;
  v_texto text;
BEGIN
  SELECT * INTO o FROM fue.orden_bomba WHERE id = p_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'La orden % no existe', p_id USING ERRCODE = 'P0002'; END IF;
  IF o.estado <> 'solicitada' THEN RAISE EXCEPTION 'La orden % ya está %', o.numero, o.estado USING ERRCODE = '55000'; END IF;
  SELECT * INTO e FROM mae.equipo_base WHERE id = o.equipo_base_id;
  UPDATE fue.orden_bomba
     SET estado = 'autorizada', autorizada_por = v_usuario, autorizada_en = now(),
         vence_en = now() + make_interval(hours => ref.fn_parametro_num('fue.orden_bomba_horas', 24)::int)
   WHERE id = o.id RETURNING * INTO o;
  DELETE FROM ops.push_saliente WHERE clave = 'orden_bomba:' || o.id || ':solicitada' AND enviado_en IS NULL;
  v_texto := fue.fn_texto_orden_bomba(o);
  PERFORM ops.fn_avisar(fue.fn_usuarios_bomba(), 'orden_bomba:' || o.id || ':base', 'Bomba · ' || o.numero || ' · ' || coalesce(e.nombre, 'equipo'),
    initcap(left(v_texto, 1)) || substr(v_texto, 2) || '. Al terminar, registrala con la foto de la bomba'
      || CASE WHEN e.con_horometro THEN ' y el horómetro.' ELSE '.' END,
    '/combustible/base', true);
  IF o.solicitada_por IS NOT NULL AND o.solicitada_por <> v_usuario THEN
    PERFORM ops.fn_avisar(ARRAY[o.solicitada_por], 'orden_bomba:' || o.id || ':autorizada', 'Autorizada · ' || o.numero || ' · ' || coalesce(e.nombre, 'equipo'),
      initcap(left(v_texto, 1)) || substr(v_texto, 2) || ' en la bomba.', '/combustible/cargas?vista=ordenes', false);
  END IF;
  RETURN jsonb_build_object('id', o.id, 'numero', o.numero, 'texto', v_texto, 'vence_en', o.vence_en);
END $$;

-- Permisos: como las de la bomba
DO $g$
DECLARE
  g record;
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['fue.fn_puedo_pedir_carga()', 'fue.fn_solicitar_orden_bomba_equipo(bigint,text,numeric,text)', 'fue.fn_autorizar_orden_bomba(bigint)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOR g IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'fue.fn_crear_orden_bomba_equipo(bigint,text,numeric,text)'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, g.rol);
    END LOOP;
  END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 511 aplicada' AS que,
       position('fn_puedo_pedir_carga' IN pg_get_functiondef('fue.fn_ordenes_bomba(integer)'::regprocedure)) > 0 AS telemetria_ve_la_bomba,
       to_regprocedure('fue.fn_solicitar_orden_bomba_equipo(bigint,text,numeric,text)') IS NOT NULL AS se_puede_solicitar_un_equipo;
