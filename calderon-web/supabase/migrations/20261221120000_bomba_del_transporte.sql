-- =====================================================================================
-- Migración 496 · La bomba del transporte: órdenes de carga y de descarga, sin QR ni ticket
-- 21/12/2026
--   1) En la bomba propia no hay ticket: la carga se valida con la FOTO DE LA BOMBA (documento «foto_bomba»).
--      fn_agregar_documento_carga acepta la foto sin número; fn_validar_carga pide «la foto de la bomba».
--   2) fue.orden_bomba: quien autoriza cargas habilita una carga (hasta llenar o litros) o una descarga
--      (tanques completos, mochila completa, tanques y mochila, o litros) en la bomba. Sin QR, sin mail, sin palabra.
--      El sistema calcula los litros con fn_combustible_actual. Aviso al chofer y a los encargados de la base.
--   3) La termina el encargado de la base (roles base_mendoza, adm_combustible, ti) con los litros, la hora y la
--      foto de la bomba: la carga se registra sola (carga_combustible + foto) y la descarga también
--      (fue.fn_descargar_combustible al tanque de base).
--   4) fn_crear_orden_carga no acepta la bomba propia (va por la orden de la bomba).
-- Se puede correr más de una vez. No toca web.version_base (la web se fija si las funciones existen).
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- ---------------------------------------------------------------- 1) foto de la bomba como documento
ALTER TABLE fue.documento_carga DROP CONSTRAINT IF EXISTS ck_doc_tipo;
ALTER TABLE fue.documento_carga ADD CONSTRAINT ck_doc_tipo
  CHECK (tipo = ANY (ARRAY['ticket', 'factura', 'remito', 'voucher_tarjeta', 'foto_bomba']));

CREATE OR REPLACE FUNCTION fue.fn_es_carga_de_bomba(p_carga bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT EXISTS (SELECT 1 FROM fue.carga_combustible c JOIN mae.estacion_servicio e ON e.id = c.estacion_id
                  WHERE c.id = p_carga AND e.es_tanque_propio AND c.deposito_id IS NULL)
$$;

CREATE OR REPLACE FUNCTION fue.fn_agregar_documento_carga(p_carga bigint, p_tipo text, p_numero text, p_fecha date, p_archivo text, p_hash text, p_emisor bigint DEFAULT NULL::bigint)
RETURNS bigint LANGUAGE plpgsql AS $function$
DECLARE
  v_id bigint;
  v_otra bigint;
  v_numero text := btrim(p_numero);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM fue.carga_combustible WHERE id = p_carga AND eliminado_en IS NULL AND estado_validacion <> 'anulada') THEN
    RAISE EXCEPTION 'La carga % no existe o está anulada', p_carga USING ERRCODE = 'P0002';
  END IF;
  -- Migración 496: en la bomba del transporte no hay ticket, va la foto de la bomba (sin número)
  IF p_tipo = 'foto_bomba' THEN
    IF NOT fue.fn_es_carga_de_bomba(p_carga) THEN
      RAISE EXCEPTION 'La foto de la bomba es solo para las cargas en la bomba del transporte' USING ERRCODE = '23514';
    END IF;
    IF nullif(btrim(p_archivo), '') IS NULL THEN
      RAISE EXCEPTION 'Sacale una foto a la bomba (que se vean los litros)' USING ERRCODE = '23502';
    END IF;
    v_numero := 'Bomba · carga ' || p_carga || ' · ' ||
                (1 + (SELECT count(*) FROM fue.documento_carga d WHERE d.carga_id = p_carga AND d.tipo = 'foto_bomba'));
    p_emisor := NULL;
  ELSIF nullif(v_numero, '') IS NULL THEN
    RAISE EXCEPTION 'Escribí el número del ticket' USING ERRCODE = '23502';
  END IF;
  IF nullif(btrim(p_archivo), '') IS NOT NULL AND p_archivo !~ ('^cargas/' || p_carga || '/') THEN
    RAISE EXCEPTION 'Archivo no válido para la carga %', p_carga USING ERRCODE = '23514';
  END IF;
  SELECT d.carga_id INTO v_otra FROM fue.documento_carga d
   WHERE p_hash IS NOT NULL AND d.hash_archivo = lower(p_hash) AND d.eliminado_en IS NULL AND d.carga_id <> p_carga LIMIT 1;
  IF v_otra IS NOT NULL THEN
    RAISE EXCEPTION 'Ese mismo archivo ya está adjunto a la carga %', v_otra USING ERRCODE = '23505';
  END IF;
  INSERT INTO fue.documento_carga (carga_id, tipo, numero_documento, emisor_id, fecha_documento, archivo_uri, hash_archivo)
  VALUES (p_carga, p_tipo, v_numero, p_emisor, p_fecha, nullif(btrim(p_archivo), ''), lower(nullif(btrim(p_hash), '')))
  RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION fue.fn_validar_carga(p_carga bigint, p_motivo text DEFAULT NULL::text)
RETURNS fue.carga_combustible LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $function$
DECLARE
  c fue.carga_combustible%ROWTYPE;
BEGIN
  SELECT * INTO c FROM fue.carga_combustible WHERE id = p_carga AND eliminado_en IS NULL FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'La carga % no existe', p_carga USING ERRCODE = 'P0002'; END IF;
  IF c.estado_validacion = 'validada' THEN RAISE EXCEPTION 'La carga % ya está validada', p_carga USING ERRCODE = '55000'; END IF;
  IF c.estado_validacion = 'anulada' THEN RAISE EXCEPTION 'La carga % está anulada', p_carga USING ERRCODE = '55000'; END IF;
  IF EXISTS (SELECT 1 FROM fue.solicitud_correccion s WHERE s.carga_id = p_carga AND s.estado = 'pendiente') THEN
    RAISE EXCEPTION 'La carga % tiene un pedido de anulación pendiente: resolvelo antes', p_carga USING ERRCODE = '55000';
  END IF;
  PERFORM fue.fn_validar_aprobador(c.creado_por);
  IF ref.fn_parametro_texto('fue.validar_exige_documento', 'true') = 'true' AND NOT c.tiene_documento THEN
    -- Migración 496: en la bomba del transporte no hay ticket; se pide la foto de la bomba
    IF fue.fn_es_carga_de_bomba(p_carga) THEN
      RAISE EXCEPTION 'Falta la foto de la bomba: adjuntala antes de validar la carga %', p_carga USING ERRCODE = '23514';
    END IF;
    RAISE EXCEPTION 'Falta el ticket: adjuntá la foto o el PDF antes de validar la carga %', p_carga USING ERRCODE = '23514';
  END IF;
  IF c.estado_validacion = 'observada' AND nullif(btrim(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'La carga está observada (%): escribí por qué se valida igual', c.motivo_observacion USING ERRCODE = '23514';
  END IF;
  UPDATE fue.carga_combustible
     SET estado_validacion = 'validada', validada_por = aud.fn_usuario_actual(), validada_en = now(),
         motivo_validacion = nullif(btrim(p_motivo), '')
   WHERE id = p_carga RETURNING * INTO c;
  RETURN c;
END $function$;

-- ---------------------------------------------------------------- 2) órdenes de la bomba
CREATE SEQUENCE IF NOT EXISTS fue.orden_bomba_numero_seq;

CREATE TABLE IF NOT EXISTS fue.orden_bomba (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  numero           text NOT NULL UNIQUE DEFAULT ('OB-' || lpad(nextval('fue.orden_bomba_numero_seq')::text, 6, '0')),
  tipo             text NOT NULL,
  modo             text NOT NULL,
  camion_id        bigint NOT NULL REFERENCES mae.camion (id),
  chofer_id        bigint,
  estacion_id      bigint NOT NULL REFERENCES mae.estacion_servicio (id),
  deposito_id      bigint NOT NULL REFERENCES fue.deposito_combustible (id),
  litros_pedidos   numeric(10,2),
  litros_estimados numeric(10,2),
  observacion      text,
  estado           text NOT NULL DEFAULT 'autorizada',
  autorizada_por   bigint,
  autorizada_en    timestamptz NOT NULL DEFAULT now(),
  vence_en         timestamptz NOT NULL,
  hecha_por        bigint,
  hecha_en         timestamptz,
  fecha_hora       timestamptz,
  litros_hechos    numeric(10,2),
  tanque_lleno     boolean,
  odometro_km      numeric,
  foto_uri         text,
  foto_hash        text,
  observacion_base text,
  carga_id         bigint REFERENCES fue.carga_combustible (id),
  operacion        uuid,
  anulada_por      bigint,
  anulada_en       timestamptz,
  motivo_anulacion text,
  CONSTRAINT ck_ob_tipo CHECK (tipo IN ('carga', 'descarga')),
  CONSTRAINT ck_ob_modo CHECK ((tipo = 'carga' AND modo IN ('llenar', 'litros'))
                            OR (tipo = 'descarga' AND modo IN ('tanques', 'mochila', 'todo', 'litros'))),
  CONSTRAINT ck_ob_litros CHECK (modo <> 'litros' OR litros_pedidos > 0),
  CONSTRAINT ck_ob_estado CHECK (estado IN ('autorizada', 'hecha', 'anulada')),
  CONSTRAINT ck_ob_hecha CHECK ((estado = 'hecha') = (hecha_en IS NOT NULL AND litros_hechos > 0 AND foto_uri IS NOT NULL AND fecha_hora IS NOT NULL)),
  CONSTRAINT ck_ob_anulada CHECK ((estado = 'anulada') = (anulada_en IS NOT NULL AND nullif(btrim(motivo_anulacion), '') IS NOT NULL)),
  CONSTRAINT ck_ob_registro CHECK (estado <> 'hecha' OR (tipo = 'carga' AND carga_id IS NOT NULL) OR (tipo = 'descarga' AND operacion IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ob_una_abierta ON fue.orden_bomba (camion_id) WHERE estado = 'autorizada';
CREATE INDEX IF NOT EXISTS ix_ob_autorizada_en ON fue.orden_bomba (autorizada_en DESC);
COMMENT ON TABLE fue.orden_bomba IS 'Migración 496: carga o descarga habilitada en la bomba del transporte (sin QR). La termina el encargado de la base.';

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fue.orden_bomba_horas', to_jsonb(24), 'Migración 496: horas que dura habilitada una orden de la bomba del transporte'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fue.orden_bomba_horas');

-- La bomba del transporte: la estación propia con su tanque de base
CREATE OR REPLACE FUNCTION fue.fn_bomba_transporte()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT jsonb_build_object('estacion_id', e.id, 'deposito_id', d.id, 'nombre', e.nombre,
                            'tipo_combustible_id', d.tipo_combustible_id, 'capacidad_l', d.capacidad_l)
    FROM mae.estacion_servicio e
    JOIN fue.deposito_combustible d ON d.estacion_id = e.id AND d.tipo = 'tanque_base' AND d.eliminado_en IS NULL AND d.estado = 'activo'
   WHERE e.es_tanque_propio
   ORDER BY e.id, d.id
   LIMIT 1
$$;

-- Quién atiende la bomba (el encargado de la base)
CREATE OR REPLACE FUNCTION fue.fn_puedo_operar_bomba()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT EXISTS (SELECT 1 FROM seg.usuario u JOIN seg.usuario_rol r ON r.usuario_id = u.id
                  WHERE u.id = aud.fn_usuario_actual() AND u.activo
                    AND r.rol_codigo IN ('base_mendoza', 'adm_combustible', 'ti'))
$$;

-- Lo que hay que hacer, en palabras
CREATE OR REPLACE FUNCTION fue.fn_texto_orden_bomba(o fue.orden_bomba)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN o.tipo = 'carga' AND o.modo = 'llenar' THEN 'cargar hasta llenar'
           WHEN o.tipo = 'carga' THEN 'cargar ' || tel.fn_num_ar(o.litros_pedidos) || ' L'
           WHEN o.modo = 'tanques' THEN 'descargar los tanques completos'
           WHEN o.modo = 'mochila' THEN 'descargar la mochila completa'
           WHEN o.modo = 'todo' THEN 'descargar los tanques y la mochila completos'
           ELSE 'descargar ' || tel.fn_num_ar(o.litros_pedidos) || ' L'
         END
      || CASE WHEN o.modo <> 'litros' AND o.litros_estimados IS NOT NULL
              THEN ' (≈ ' || tel.fn_num_ar(o.litros_estimados) || ' L)' ELSE '' END
$$;

-- Litros que calcula el sistema. Para llenar, lo mismo que calcula la orden común (fn_preparar_orden_carga_sin_camino:
-- capacidad del camión, tanques y mochila, menos lo que tiene); si no puede, capacidad de los tanques menos lo que tienen. Si no sabe (o da 0), NULL: no se muestra un «≈ 0 L».
CREATE OR REPLACE FUNCTION fue.fn_estimar_orden_bomba(p_camion bigint, p_tipo text, p_modo text, p_litros numeric)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  c jsonb;
  v numeric;
BEGIN
  IF p_modo = 'litros' THEN RETURN p_litros; END IF;
  IF p_tipo = 'carga' THEN
    BEGIN
      v := (fue.fn_preparar_orden_carga_sin_camino(p_camion, (fue.fn_bomba_transporte() ->> 'estacion_id')::bigint) ->> 'litros_para_llenar')::numeric;
    EXCEPTION WHEN OTHERS THEN
      v := NULL;
    END;
  END IF;
  IF v IS NULL THEN
    BEGIN
      c := fue.fn_combustible_actual(p_camion);
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
    IF c IS NULL THEN RETURN NULL; END IF;
    v := CASE
           WHEN p_tipo = 'carga' THEN (c ->> 'capacidad_tanques_l')::numeric - (c ->> 'tanques_l')::numeric
           WHEN p_modo = 'tanques' THEN (c ->> 'tanques_l')::numeric
           WHEN p_modo = 'mochila' THEN (c ->> 'mochila_l')::numeric
           WHEN p_modo = 'todo' THEN (c ->> 'tanques_l')::numeric + coalesce((c ->> 'mochila_l')::numeric, 0)
         END;
  END IF;
  IF v IS NULL OR (p_tipo = 'carga' AND v <= 0) THEN RETURN NULL; END IF;
  RETURN greatest(round(v), 0);
END $$;

-- ¿Tiene mochila el camión?
CREATE OR REPLACE FUNCTION fue.fn_tiene_mochila(p_camion bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT coalesce(fue.fn_capacidad_mochila(p_camion), 0) > 0
$$;

-- Para el formulario: cuánto tiene el camión y cuánto saldría de cada opción
CREATE OR REPLACE FUNCTION fue.fn_preparar_orden_bomba(p_camion bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  b jsonb := fue.fn_bomba_transporte();
  c jsonb;
  p jsonb;
  a fue.orden_bomba%ROWTYPE;
  v_saldo numeric;
BEGIN
  PERFORM fue.fn_exigir_autoriza_cargas();
  IF b IS NULL THEN RAISE EXCEPTION 'No está dada de alta la bomba del transporte (estación propia con tanque de base)' USING ERRCODE = 'P0002'; END IF;
  IF NOT EXISTS (SELECT 1 FROM mae.camion WHERE id = p_camion) THEN RAISE EXCEPTION 'El camión % no existe', p_camion USING ERRCODE = 'P0002'; END IF;
  BEGIN c := fue.fn_combustible_actual(p_camion); EXCEPTION WHEN OTHERS THEN c := NULL; END;
  BEGIN p := fue.fn_preparar_orden_carga_sin_camino(p_camion, (b ->> 'estacion_id')::bigint); EXCEPTION WHEN OTHERS THEN p := NULL; END;
  SELECT * INTO a FROM fue.orden_bomba WHERE camion_id = p_camion AND estado = 'autorizada';
  SELECT sum(m.litros) INTO v_saldo FROM fue.movimiento_combustible m
   WHERE m.deposito_id = (b ->> 'deposito_id')::bigint AND m.eliminado_en IS NULL
     AND coalesce(m.estado_aprobacion, 'aprobado') <> 'rechazado';
  RETURN jsonb_build_object(
    'patente', (SELECT patente FROM mae.camion WHERE id = p_camion),
    'chofer_id', p ->> 'chofer_id',
    'chofer', p ->> 'chofer',
    'bomba', b ->> 'nombre',
    'bomba_saldo_l', round(v_saldo),
    'bomba_capacidad_l', b -> 'capacidad_l',
    'tanques_l', c -> 'tanques_l',
    'capacidad_tanques_l', c -> 'capacidad_tanques_l',
    'mochila_l', c -> 'mochila_l',
    'capacidad_mochila_l', c -> 'capacidad_mochila_l',
    'aviso', c -> 'aviso',
    'tiene_mochila', fue.fn_tiene_mochila(p_camion),
    'estimado', jsonb_build_object(
      'llenar', fue.fn_estimar_orden_bomba(p_camion, 'carga', 'llenar', NULL),
      'tanques', fue.fn_estimar_orden_bomba(p_camion, 'descarga', 'tanques', NULL),
      'mochila', fue.fn_estimar_orden_bomba(p_camion, 'descarga', 'mochila', NULL),
      'todo', fue.fn_estimar_orden_bomba(p_camion, 'descarga', 'todo', NULL)),
    'abierta', CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object('id', a.id, 'numero', a.numero, 'texto', fue.fn_texto_orden_bomba(a), 'vence_en', a.vence_en) END);
END $$;

-- Los encargados de la base (para el aviso)
CREATE OR REPLACE FUNCTION fue.fn_usuarios_bomba()
RETURNS bigint[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT coalesce(array_agg(DISTINCT u.id), '{}') FROM seg.usuario u JOIN seg.usuario_rol r ON r.usuario_id = u.id
   WHERE u.activo AND r.rol_codigo = 'base_mendoza'
$$;

CREATE OR REPLACE FUNCTION fue.fn_crear_orden_bomba(p_camion bigint, p_tipo text, p_modo text, p_litros numeric DEFAULT NULL,
                                                    p_chofer bigint DEFAULT NULL, p_observacion text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_usuario bigint := fue.fn_exigir_autoriza_cargas();
  b jsonb := fue.fn_bomba_transporte();
  o fue.orden_bomba%ROWTYPE;
  v_est numeric;
  v_patente text;
  v_texto text;
  v_avisados integer;
BEGIN
  IF b IS NULL THEN RAISE EXCEPTION 'No está dada de alta la bomba del transporte (estación propia con tanque de base)' USING ERRCODE = 'P0002'; END IF;
  SELECT patente INTO v_patente FROM mae.camion WHERE id = p_camion;
  IF v_patente IS NULL THEN RAISE EXCEPTION 'Elegí el camión' USING ERRCODE = '23502'; END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('carga', 'descarga') THEN RAISE EXCEPTION 'Elegí si es una carga o una descarga' USING ERRCODE = '23514'; END IF;
  IF (p_tipo = 'carga' AND p_modo NOT IN ('llenar', 'litros')) OR (p_tipo = 'descarga' AND p_modo NOT IN ('tanques', 'mochila', 'todo', 'litros')) OR p_modo IS NULL THEN
    RAISE EXCEPTION 'Elegí cuánto: %', CASE WHEN p_tipo = 'carga' THEN 'hasta llenar o litros' ELSE 'tanques, mochila, todo o litros' END USING ERRCODE = '23514';
  END IF;
  IF p_modo = 'litros' AND (p_litros IS NULL OR p_litros <= 0) THEN RAISE EXCEPTION 'Escribí los litros' USING ERRCODE = '23514'; END IF;
  IF p_modo = 'litros' AND p_litros > 3000 THEN RAISE EXCEPTION 'Revisá los litros: % L es demasiado para un camión', tel.fn_num_ar(p_litros) USING ERRCODE = '23514'; END IF;

  IF p_tipo = 'descarga' AND p_modo IN ('mochila', 'todo') AND NOT fue.fn_tiene_mochila(p_camion) THEN
    RAISE EXCEPTION 'El camión % no tiene mochila', v_patente USING ERRCODE = '23514';
  END IF;
  v_est := fue.fn_estimar_orden_bomba(p_camion, p_tipo, p_modo, p_litros);
  IF p_tipo = 'descarga' AND p_modo <> 'litros' AND v_est IS NOT NULL AND v_est <= 0 THEN
    RAISE EXCEPTION 'Según el sistema no hay combustible para descargar ahí: elegí «Litros»' USING ERRCODE = '23514';
  END IF;

  -- La que venció sin hacerse se anula sola; si hay otra vigente, no se pisa
  UPDATE fue.orden_bomba SET estado = 'anulada', anulada_en = now(), motivo_anulacion = 'Venció sin hacerse'
   WHERE camion_id = p_camion AND estado = 'autorizada' AND vence_en < now();
  SELECT * INTO o FROM fue.orden_bomba WHERE camion_id = p_camion AND estado = 'autorizada';
  IF o.id IS NOT NULL THEN
    RAISE EXCEPTION 'El % ya tiene la orden % (%): terminala o anulala antes', v_patente, o.numero, fue.fn_texto_orden_bomba(o) USING ERRCODE = '23505';
  END IF;

  INSERT INTO fue.orden_bomba (tipo, modo, camion_id, chofer_id, estacion_id, deposito_id, litros_pedidos, litros_estimados,
                               observacion, autorizada_por, vence_en)
  VALUES (p_tipo, p_modo, p_camion, p_chofer, (b ->> 'estacion_id')::bigint, (b ->> 'deposito_id')::bigint,
          CASE WHEN p_modo = 'litros' THEN p_litros END, v_est, nullif(btrim(p_observacion), ''), v_usuario,
          now() + make_interval(hours => ref.fn_parametro_num('fue.orden_bomba_horas', 24)::int))
  RETURNING * INTO o;

  v_texto := fue.fn_texto_orden_bomba(o);
  SELECT count(*) INTO v_avisados FROM seg.usuario u WHERE u.chofer_id = o.chofer_id AND u.activo;
  IF o.chofer_id IS NOT NULL THEN
    PERFORM ops.fn_avisar(
      ARRAY(SELECT u.id FROM seg.usuario u WHERE u.chofer_id = o.chofer_id AND u.activo),
      'orden_bomba:' || o.id, 'Bomba del transporte · ' || v_patente,
      'Estás autorizado a ' || v_texto || ' en la bomba del transporte. No hay QR ni ticket: lo registra el encargado de la base.',
      '/mi-viaje', true);
  END IF;
  PERFORM ops.fn_avisar(
    fue.fn_usuarios_bomba(), 'orden_bomba:' || o.id || ':base',
    'Bomba · ' || o.numero || ' · ' || v_patente,
    initcap(left(v_texto, 1)) || substr(v_texto, 2) || '. Al terminar, registrala con la foto de la bomba.',
    '/combustible/base', true);

  RETURN jsonb_build_object('id', o.id, 'numero', o.numero, 'texto', v_texto, 'litros_estimados', o.litros_estimados,
                            'vence_en', o.vence_en, 'chofer_avisado', v_avisados > 0);
END $$;

CREATE OR REPLACE FUNCTION fue.fn_anular_orden_bomba(p_id bigint, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  o fue.orden_bomba%ROWTYPE;
BEGIN
  IF NOT (fue.fn_puedo_autorizar_cargas() OR fue.fn_puedo_operar_bomba()) THEN
    RAISE EXCEPTION 'No podés anular órdenes de la bomba' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'Escribí por qué se anula' USING ERRCODE = '23502'; END IF;
  SELECT * INTO o FROM fue.orden_bomba WHERE id = p_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'La orden % no existe', p_id USING ERRCODE = 'P0002'; END IF;
  IF o.estado <> 'autorizada' THEN RAISE EXCEPTION 'La orden % ya está %', o.numero, o.estado USING ERRCODE = '55000'; END IF;
  UPDATE fue.orden_bomba SET estado = 'anulada', anulada_por = aud.fn_usuario_actual(), anulada_en = now(), motivo_anulacion = btrim(p_motivo)
   WHERE id = p_id RETURNING * INTO o;
  DELETE FROM ops.push_saliente WHERE clave IN ('orden_bomba:' || o.id, 'orden_bomba:' || o.id || ':base') AND enviado_en IS NULL;
  RETURN jsonb_build_object('numero', o.numero);
END $$;

-- El encargado de la base la termina: litros, hora y foto de la bomba. Carga y descarga se registran solas.
CREATE OR REPLACE FUNCTION fue.fn_terminar_orden_bomba(p_id bigint, p_litros numeric, p_fecha_hora timestamptz, p_foto text, p_hash text,
                                                       p_lleno boolean DEFAULT NULL, p_odometro numeric DEFAULT NULL, p_observacion text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  o fue.orden_bomba%ROWTYPE;
  b jsonb := fue.fn_bomba_transporte();
  v_carga bigint;
  v_op uuid;
  v_moneda text;
  v_patente text;
  v_lleno boolean;
BEGIN
  IF NOT fue.fn_puedo_operar_bomba() THEN
    RAISE EXCEPTION 'La orden de la bomba la termina el encargado de la base' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM fue.orden_bomba WHERE id = p_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'La orden % no existe', p_id USING ERRCODE = 'P0002'; END IF;
  IF o.estado <> 'autorizada' THEN RAISE EXCEPTION 'La orden % ya está %', o.numero, o.estado USING ERRCODE = '55000'; END IF;
  IF p_litros IS NULL OR p_litros <= 0 THEN RAISE EXCEPTION 'Escribí los litros que marcó la bomba' USING ERRCODE = '23514'; END IF;
  IF p_litros > 3000 THEN RAISE EXCEPTION 'Revisá los litros: % L es demasiado para un camión', tel.fn_num_ar(p_litros) USING ERRCODE = '23514'; END IF;
  IF p_fecha_hora IS NULL THEN RAISE EXCEPTION 'Indicá la hora' USING ERRCODE = '23502'; END IF;
  IF p_fecha_hora > now() + interval '10 minutes' THEN RAISE EXCEPTION 'La hora no puede ser futura' USING ERRCODE = '23514'; END IF;
  IF p_fecha_hora < o.autorizada_en - interval '30 minutes' THEN
    RAISE EXCEPTION 'La hora es anterior a la orden (autorizada el %)', to_char(o.autorizada_en AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI') USING ERRCODE = '23514';
  END IF;
  IF p_fecha_hora > o.vence_en THEN
    RAISE EXCEPTION 'La orden % venció a las %: pedí una nueva', o.numero, to_char(o.vence_en AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI') USING ERRCODE = '55000';
  END IF;
  IF nullif(btrim(p_foto), '') IS NULL OR p_foto !~ ('^bomba/' || o.id || '/') THEN
    RAISE EXCEPTION 'Sacale una foto a la bomba (que se vean los litros)' USING ERRCODE = '23502';
  END IF;
  IF p_hash IS NOT NULL AND lower(p_hash) !~ '^[0-9a-f]{32,128}$' THEN RAISE EXCEPTION 'No se pudo leer la foto' USING ERRCODE = '23514'; END IF;
  SELECT patente INTO v_patente FROM mae.camion WHERE id = o.camion_id;

  IF o.tipo = 'carga' THEN
    v_lleno := coalesce(p_lleno, o.modo = 'llenar');
    -- La moneda de las cargas en la bomba: la de la base. Precio (tg_29), importe (tg_33) e importe base (tg_35) los pone la base
    v_moneda := coalesce((SELECT c.moneda FROM fue.carga_combustible c WHERE c.estacion_id = o.estacion_id AND c.eliminado_en IS NULL ORDER BY c.id DESC LIMIT 1), 'CLP');
    INSERT INTO fue.carga_combustible (camion_id, chofer_id, estacion_id, fecha_hora, tipo_combustible_id, litros, precio_unitario,
                                       moneda, importe_original, importe_moneda_base, medio_pago, origen_dato, tanque_lleno, odometro_km)
    VALUES (o.camion_id, o.chofer_id, o.estacion_id, p_fecha_hora, (b ->> 'tipo_combustible_id')::bigint, p_litros, 0,
            v_moneda, 0, NULL, 'surtidor_propio', 'manual', v_lleno, p_odometro)
    RETURNING id INTO v_carga;
    INSERT INTO fue.documento_carga (carga_id, tipo, numero_documento, emisor_id, fecha_documento, archivo_uri, hash_archivo)
    VALUES (v_carga, 'foto_bomba', 'Bomba · carga ' || v_carga || ' · 1', NULL,
            (p_fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date, btrim(p_foto), lower(nullif(btrim(p_hash), '')));
  ELSE
    v_op := fue.fn_descargar_combustible(o.camion_id, p_litros, p_fecha_hora, o.deposito_id, NULL, o.chofer_id,
                                         'Orden ' || o.numero || ': ' || fue.fn_texto_orden_bomba(o));
  END IF;

  UPDATE fue.orden_bomba
     SET estado = 'hecha', hecha_por = aud.fn_usuario_actual(), hecha_en = now(), fecha_hora = p_fecha_hora,
         litros_hechos = p_litros, tanque_lleno = v_lleno, odometro_km = p_odometro,
         foto_uri = btrim(p_foto), foto_hash = lower(nullif(btrim(p_hash), '')),
         observacion_base = nullif(btrim(p_observacion), ''), carga_id = v_carga, operacion = v_op
   WHERE id = o.id RETURNING * INTO o;

  IF o.autorizada_por IS NOT NULL THEN
    PERFORM ops.fn_avisar(ARRAY[o.autorizada_por], 'orden_bomba:' || o.id || ':hecha',
      'Bomba · ' || o.numero || ' · ' || v_patente,
      CASE WHEN o.tipo = 'carga' THEN 'Cargó ' ELSE 'Descargó ' END || tel.fn_num_ar(p_litros) || ' L'
        || CASE WHEN o.litros_estimados IS NOT NULL AND o.modo <> 'litros' THEN ' (el sistema calculaba ≈ ' || tel.fn_num_ar(o.litros_estimados) || ' L)' ELSE '' END,
      CASE WHEN v_carga IS NOT NULL THEN '/combustible/cargas/' || v_carga ELSE '/combustible/base' END, false);
  END IF;

  RETURN jsonb_build_object('numero', o.numero, 'carga_id', v_carga, 'operacion', v_op, 'litros', p_litros);
END $$;

-- Lista para la oficina y para la base
CREATE OR REPLACE FUNCTION fue.fn_ordenes_bomba(p_dias integer DEFAULT 7)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_aut boolean := fue.fn_puedo_autorizar_cargas();
  v_base boolean := fue.fn_puedo_operar_bomba();
BEGIN
  IF NOT (v_aut OR v_base OR seg.fn_rol_bd(aud.fn_usuario_actual()) IN ('tc_admin', 'tc_auditor')) THEN
    RAISE EXCEPTION 'No podés ver las órdenes de la bomba' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'puedo_autorizar', v_aut,
    'puedo_terminar', v_base,
    'ordenes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', o.id, 'numero', o.numero, 'tipo', o.tipo, 'modo', o.modo,
               'camion_id', o.camion_id, 'patente', k.patente,
               'chofer_id', o.chofer_id, 'chofer', ch.nombre_completo,
               'litros_pedidos', o.litros_pedidos, 'litros_estimados', o.litros_estimados,
               'texto', fue.fn_texto_orden_bomba(o),
               'estado', CASE WHEN o.estado = 'autorizada' AND o.vence_en < now() THEN 'vencida' ELSE o.estado END,
               'observacion', o.observacion,
               'autorizada_por', ua.nombre, 'autorizada_en', o.autorizada_en, 'vence_en', o.vence_en,
               'hecha_por', uh.nombre, 'hecha_en', o.hecha_en, 'fecha_hora', o.fecha_hora,
               'litros_hechos', o.litros_hechos, 'tanque_lleno', o.tanque_lleno, 'foto', o.foto_uri,
               'carga_id', o.carga_id, 'observacion_base', o.observacion_base,
               'motivo_anulacion', o.motivo_anulacion)
             ORDER BY (o.estado = 'autorizada') DESC, o.autorizada_en DESC)
        FROM fue.orden_bomba o
        JOIN mae.camion k ON k.id = o.camion_id
        LEFT JOIN LATERAL (SELECT concat_ws(' ', c.nombre, c.apellido) AS nombre_completo FROM mae.chofer c WHERE c.id = o.chofer_id) ch ON true
        LEFT JOIN seg.usuario ua ON ua.id = o.autorizada_por
        LEFT JOIN seg.usuario uh ON uh.id = o.hecha_por
       WHERE o.estado = 'autorizada' OR o.autorizada_en >= now() - make_interval(days => greatest(coalesce(p_dias, 7), 1))), '[]'::jsonb));
END $$;

-- El chofer: «Estás autorizado a cargar / descargar en la bomba»
CREATE OR REPLACE FUNCTION ops.fn_mis_ordenes_bomba()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'numero', o.numero, 'tipo', o.tipo, 'modo', o.modo, 'patente', k.patente,
           'texto', fue.fn_texto_orden_bomba(o), 'litros_estimados', o.litros_estimados, 'vence_en', o.vence_en)
         ORDER BY o.autorizada_en DESC), '[]'::jsonb)
    FROM fue.orden_bomba o
    JOIN mae.camion k ON k.id = o.camion_id
   WHERE o.estado = 'autorizada' AND o.vence_en > now()
     AND o.chofer_id = (SELECT u.chofer_id FROM seg.usuario u WHERE u.id = aud.fn_usuario_actual() AND u.activo)
$$;

-- ---------------------------------------------------------------- 4) la orden común no va a la bomba propia
DO $do$
DECLARE
  v_def text := pg_get_functiondef('fue.fn_crear_orden_carga(bigint,bigint,text,numeric,numeric,text,bigint,text,jsonb)'::regprocedure);
  v_nuevo text;
BEGIN
  IF v_def LIKE '%Migración 496%' THEN RETURN; END IF;
  v_nuevo := regexp_replace(v_def, 'BEGIN(\s+)r := fue\.fn_crear_orden_carga_base\(',
    E'BEGIN\\1-- Migración 496: la bomba del transporte va por su propia orden (sin QR)\\1IF EXISTS (SELECT 1 FROM mae.estacion_servicio e WHERE e.id = p_estacion AND e.es_tanque_propio) THEN\\1  RAISE EXCEPTION ''Para la bomba del transporte usá «Bomba del transporte» (sin QR)'' USING ERRCODE = ''23514'';\\1END IF;\\1r := fue.fn_crear_orden_carga_base(');
  IF v_nuevo = v_def THEN RAISE EXCEPTION 'Migración 496: no encontré dónde cambiar fn_crear_orden_carga'; END IF;
  EXECUTE v_nuevo;
END $do$;

-- ---------------------------------------------------------------- permisos
REVOKE ALL ON fue.orden_bomba FROM PUBLIC;
DO $do$
DECLARE
  g record;
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['fue.fn_es_carga_de_bomba(bigint)', 'fue.fn_bomba_transporte()', 'fue.fn_puedo_operar_bomba()',
                           'fue.fn_estimar_orden_bomba(bigint,text,text,numeric)', 'fue.fn_preparar_orden_bomba(bigint)',
                           'fue.fn_usuarios_bomba()', 'fue.fn_tiene_mochila(bigint)', 'fue.fn_crear_orden_bomba(bigint,text,text,numeric,bigint,text)',
                           'fue.fn_anular_orden_bomba(bigint,text)',
                           'fue.fn_terminar_orden_bomba(bigint,numeric,timestamptz,text,text,boolean,numeric,text)',
                           'fue.fn_ordenes_bomba(integer)', 'fue.fn_texto_orden_bomba(fue.orden_bomba)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOR g IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'fue.fn_crear_orden_carga(bigint,bigint,text,numeric,numeric,text,bigint,text,jsonb)'::regprocedure
                AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, g.rol);
    END LOOP;
  END LOOP;
  -- la tabla se lee igual que las órdenes de carga
  FOR g IN SELECT DISTINCT grantee FROM information_schema.role_table_grants
            WHERE table_schema = 'fue' AND table_name = 'orden_carga' AND privilege_type = 'SELECT' AND grantee NOT IN ('PUBLIC', 'postgres')
  LOOP
    EXECUTE format('GRANT SELECT ON fue.orden_bomba TO %I', g.grantee);
  END LOOP;
  -- el chofer: como sus órdenes de carga
  REVOKE ALL ON FUNCTION ops.fn_mis_ordenes_bomba() FROM PUBLIC;
  FOR g IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
            WHERE p.oid = 'ops.fn_mis_ordenes_carga()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_mis_ordenes_bomba() TO %s', g.rol);
  END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 496 aplicada' AS que, fue.fn_bomba_transporte() AS bomba,
       (SELECT count(*) FROM fue.carga_combustible c WHERE fue.fn_es_carga_de_bomba(c.id) AND NOT c.tiene_documento
           AND c.estado_validacion IN ('pendiente', 'observada') AND c.eliminado_en IS NULL) AS cargas_de_bomba_sin_foto;
