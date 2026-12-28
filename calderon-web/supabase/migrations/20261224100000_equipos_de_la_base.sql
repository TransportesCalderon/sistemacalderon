-- =====================================================================================
-- Migración 507 · Equipos de la base (autoelevador): su combustible con nombre propio
-- 24/12/2026
--   · mae.equipo_base: los equipos que usan gasoil de la base (autoelevador, grupo electrógeno, otro), con capacidad,
--     si tienen horómetro y los litros por hora de referencia (opcional).
--   · Desde la BOMBA: orden de la bomba de tipo «equipo» (la habilita quien autoriza cargas, sin QR); la termina el
--     encargado de la base con litros, hora, foto de la bomba y horómetro → movimiento «salida_equipo» del tanque de base.
--   · Desde un CAMIÓN: fue.fn_cargar_equipo_desde_camion → movimiento del camión «descarga_equipo» (el camión no queda
--     con faltante en el cierre: es una salida registrada), con fotos (fue.movimiento_foto, 506).
--   · Contabilidad: cuenta nueva «Combustible de equipos de la base» (5.1.13 o el próximo código libre) (uso COMBUSTIBLE_EQUIPOS).
--       bomba → equipo: Debe esa cuenta / Haber 1.1.10 al costo promedio de la bomba;
--       camión → equipo: Debe esa cuenta / Haber 5.1.01 (camión) a lo que pagó el camión.
--   · fue.fn_equipos_base(): lista con la última carga, litros de 30 días y litros por hora (con el horómetro);
--     marca «consumo alto» si pasa en más de 30 % la referencia. fue.fn_cargas_equipo(equipo): sus cargas.
-- No activa RLS. Se puede correr más de una vez. Va después de la 496, 502 y 506.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $do$
BEGIN
  IF to_regclass('fue.orden_bomba') IS NULL OR to_regclass('fue.movimiento_foto') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'fue' AND table_name = 'orden_bomba' AND column_name = 'fotos_extra') THEN
    RAISE EXCEPTION 'Migración 507: faltan la 496, la 502 o la 506 (corré antes la 506 «fotos en la descarga»). No se cambió nada.';
  END IF;
END $do$;

-- ---------------------------------------------------------------- 1) Equipos de la base
CREATE TABLE IF NOT EXISTS mae.equipo_base (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo          text NOT NULL UNIQUE CHECK (length(btrim(codigo)) BETWEEN 1 AND 20),
  nombre          text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 80),
  tipo            text NOT NULL DEFAULT 'autoelevador' CHECK (tipo IN ('autoelevador', 'grupo_electrogeno', 'otro')),
  capacidad_l     numeric(8,1) CHECK (capacidad_l IS NULL OR capacidad_l BETWEEN 1 AND 5000),
  con_horometro   boolean NOT NULL DEFAULT false,
  litros_hora_ref numeric(6,2) CHECK (litros_hora_ref IS NULL OR litros_hora_ref > 0),
  activo          boolean NOT NULL DEFAULT true,
  observacion     text,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  creado_por      bigint,
  actualizado_en  timestamptz,
  actualizado_por bigint
);
COMMENT ON TABLE mae.equipo_base IS 'Migración 507: equipos que cargan gasoil en la base (autoelevador…). No son camiones.';

-- ---------------------------------------------------------------- 2) Movimientos con equipo
ALTER TABLE fue.movimiento_combustible ADD COLUMN IF NOT EXISTS equipo_base_id bigint REFERENCES mae.equipo_base (id);
ALTER TABLE fue.movimiento_combustible ADD COLUMN IF NOT EXISTS horometro numeric(10,1) CHECK (horometro IS NULL OR horometro >= 0);
ALTER TABLE fue.movimiento_camion ADD COLUMN IF NOT EXISTS equipo_base_id bigint REFERENCES mae.equipo_base (id);
ALTER TABLE fue.movimiento_camion ADD COLUMN IF NOT EXISTS horometro numeric(10,1) CHECK (horometro IS NULL OR horometro >= 0);

-- Tanque de base: «salida_equipo»
ALTER TABLE fue.movimiento_combustible DROP CONSTRAINT IF EXISTS ck_mov_tipo;
ALTER TABLE fue.movimiento_combustible ADD CONSTRAINT ck_mov_tipo CHECK (tipo = ANY (ARRAY['entrada_carga', 'transferencia_entrada',
  'transferencia_salida', 'salida_tractor', 'salida_carga_propia', 'ajuste', 'entrada_otra', 'salida_otra', 'entrada_camion',
  'entrada_genset', 'salida_genset', 'salida_equipo']));
ALTER TABLE fue.movimiento_combustible DROP CONSTRAINT IF EXISTS ck_mov_refs;
ALTER TABLE fue.movimiento_combustible ADD CONSTRAINT ck_mov_refs CHECK (
     (tipo = ANY (ARRAY['entrada_carga', 'salida_carga_propia']) AND carga_id IS NOT NULL)
  OR (tipo = ANY (ARRAY['transferencia_entrada', 'transferencia_salida']) AND deposito_contraparte_id IS NOT NULL)
  OR (tipo = ANY (ARRAY['salida_tractor', 'entrada_camion']) AND camion_id IS NOT NULL)
  OR (tipo = 'ajuste' AND control_id IS NOT NULL)
  OR (tipo = ANY (ARRAY['entrada_otra', 'salida_otra']) AND nullif(btrim(motivo), '') IS NOT NULL)
  OR (tipo = ANY (ARRAY['entrada_genset', 'salida_genset']) AND genset_registro_id IS NOT NULL)
  OR (tipo = 'salida_equipo' AND (equipo_base_id IS NOT NULL OR anula_id IS NOT NULL)));
ALTER TABLE fue.movimiento_combustible DROP CONSTRAINT IF EXISTS ck_mov_signo;
ALTER TABLE fue.movimiento_combustible ADD CONSTRAINT ck_mov_signo CHECK (
     anula_id IS NOT NULL OR tipo = 'ajuste'
  OR (tipo = ANY (ARRAY['entrada_carga', 'transferencia_entrada', 'entrada_otra', 'entrada_camion', 'entrada_genset']) AND litros > 0)
  OR (tipo = ANY (ARRAY['transferencia_salida', 'salida_tractor', 'salida_carga_propia', 'salida_otra', 'salida_genset', 'salida_equipo']) AND litros < 0));
ALTER TABLE fue.movimiento_combustible DROP CONSTRAINT IF EXISTS ck_mov_equipo;
ALTER TABLE fue.movimiento_combustible ADD CONSTRAINT ck_mov_equipo CHECK (equipo_base_id IS NULL OR tipo = 'salida_equipo');

-- Camión: «descarga_equipo»
ALTER TABLE fue.movimiento_camion DROP CONSTRAINT IF EXISTS ck_mc_tipo;
ALTER TABLE fue.movimiento_camion ADD CONSTRAINT ck_mc_tipo CHECK (tipo = ANY (ARRAY['descarga_base', 'descarga_camion', 'recepcion_camion',
  'salida_motivo', 'entrada_motivo', 'descarga_equipo']));
ALTER TABLE fue.movimiento_camion DROP CONSTRAINT IF EXISTS ck_mc_signo;
ALTER TABLE fue.movimiento_camion ADD CONSTRAINT ck_mc_signo CHECK (
     anula_id IS NOT NULL
  OR (tipo = ANY (ARRAY['recepcion_camion', 'entrada_motivo']) AND litros > 0)
  OR (tipo = ANY (ARRAY['descarga_base', 'descarga_camion', 'salida_motivo', 'descarga_equipo']) AND litros < 0));
ALTER TABLE fue.movimiento_camion DROP CONSTRAINT IF EXISTS ck_mc_equipo;
ALTER TABLE fue.movimiento_camion ADD CONSTRAINT ck_mc_equipo CHECK (
  (equipo_base_id IS NULL OR tipo = 'descarga_equipo') AND (tipo <> 'descarga_equipo' OR anula_id IS NOT NULL OR equipo_base_id IS NOT NULL));

-- Reglas del tanque de base: «salida_equipo» solo por la función, y solo del tanque de base
DO $do$
DECLARE
  v text := pg_get_functiondef('fue.fn_movimiento_reglas()'::regprocedure);
  v2 text;
BEGIN
  IF position('salida_equipo' IN v) > 0 THEN RETURN; END IF;
  v2 := regexp_replace(v, 'WHEN ''ajuste'' THEN(\s+)SELECT \* INTO c',
    E'WHEN ''salida_equipo'' THEN -- Migración 507\\1IF NOT fue.fn_es_propietario() THEN RAISE EXCEPTION ''La carga de un equipo de la base se registra desde la orden de la bomba'' USING ERRCODE = ''42501'';\\1ELSIF d.tipo <> ''tanque_base'' THEN RAISE EXCEPTION ''Un equipo se carga solo desde un tanque de base'' USING ERRCODE = ''23514'';\\1END IF;\\1WHEN ''ajuste'' THEN\\1SELECT * INTO c');
  IF v2 = v THEN RAISE EXCEPTION 'Migración 507: no encontré dónde cambiar fue.fn_movimiento_reglas. No se cambió nada.'; END IF;
  EXECUTE v2;
END $do$;

-- Las fotos de la descarga (506) también para la carga de un equipo desde un camión
DO $do$
DECLARE
  v text := pg_get_functiondef('fue.fn_agregar_fotos_descarga(text,jsonb)'::regprocedure);
BEGIN
  IF position('descarga_equipo' IN v) = 0 AND position('IN (''descarga_base'', ''descarga_camion'')' IN v) > 0 THEN
    EXECUTE replace(v, 'IN (''descarga_base'', ''descarga_camion'')', 'IN (''descarga_base'', ''descarga_camion'', ''descarga_equipo'')');
  END IF;
EXCEPTION WHEN undefined_function THEN NULL;
END $do$;

-- ---------------------------------------------------------------- 3) Registrar la salida
-- Último horómetro del equipo (de las dos puntas)
CREATE OR REPLACE FUNCTION fue.fn_ultimo_horometro(p_equipo bigint, p_antes timestamptz DEFAULT 'infinity')
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT max(h) FROM (
    SELECT m.horometro AS h FROM fue.movimiento_combustible m
     WHERE m.equipo_base_id = p_equipo AND m.anula_id IS NULL AND m.eliminado_en IS NULL AND m.fecha_hora < p_antes
       AND NOT EXISTS (SELECT 1 FROM fue.movimiento_combustible r WHERE r.anula_id = m.id)
    UNION ALL
    SELECT c.horometro FROM fue.movimiento_camion c
     WHERE c.equipo_base_id = p_equipo AND c.anula_id IS NULL AND c.eliminado_en IS NULL AND c.fecha_hora < p_antes
       AND NOT EXISTS (SELECT 1 FROM fue.movimiento_camion r WHERE r.anula_id = c.id)) x
$$;

CREATE OR REPLACE FUNCTION fue.fn_validar_carga_equipo(p_equipo bigint, p_litros numeric, p_fecha_hora timestamptz, p_horometro numeric)
RETURNS mae.equipo_base LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  e mae.equipo_base%ROWTYPE;
  v_ant numeric;
BEGIN
  SELECT * INTO e FROM mae.equipo_base WHERE id = p_equipo;
  IF e.id IS NULL OR NOT e.activo THEN RAISE EXCEPTION 'Elegí un equipo de la base activo' USING ERRCODE = '23514'; END IF;
  IF p_litros IS NULL OR p_litros <= 0 THEN RAISE EXCEPTION 'Escribí los litros' USING ERRCODE = '23514'; END IF;
  IF e.capacidad_l IS NOT NULL AND p_litros > e.capacidad_l * 1.1 THEN
    RAISE EXCEPTION 'Revisá los litros: % L no entran en % (tanque de % L)', tel.fn_num_ar(p_litros), e.nombre, tel.fn_num_ar(e.capacidad_l) USING ERRCODE = '23514';
  END IF;
  IF p_fecha_hora IS NULL OR p_fecha_hora > now() + interval '10 minutes' THEN RAISE EXCEPTION 'Revisá la fecha y la hora' USING ERRCODE = '23514'; END IF;
  IF e.con_horometro AND p_horometro IS NULL THEN RAISE EXCEPTION 'Escribí el horómetro de %', e.nombre USING ERRCODE = '23502'; END IF;
  IF p_horometro IS NOT NULL THEN
    v_ant := fue.fn_ultimo_horometro(p_equipo, p_fecha_hora);
    IF v_ant IS NOT NULL AND p_horometro < v_ant THEN
      RAISE EXCEPTION 'El horómetro (%) es menor que el de la carga anterior (%)', tel.fn_num_ar(p_horometro), tel.fn_num_ar(v_ant) USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN e;
END $$;

-- Bomba → equipo (la usa la orden de la bomba)
CREATE OR REPLACE FUNCTION fue.fn_salida_equipo(p_deposito bigint, p_equipo bigint, p_litros numeric, p_fecha_hora timestamptz,
                                                p_horometro numeric, p_evidencia text, p_motivo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  e mae.equipo_base%ROWTYPE := fue.fn_validar_carga_equipo(p_equipo, p_litros, p_fecha_hora, p_horometro);
  v_op uuid := gen_random_uuid();
BEGIN
  PERFORM fue.fn_bloquear(ARRAY[]::bigint[], ARRAY[p_deposito]);
  INSERT INTO fue.movimiento_combustible (deposito_id, fecha_hora, tipo, litros, operacion, equipo_base_id, horometro, evidencia, motivo)
  VALUES (p_deposito, p_fecha_hora, 'salida_equipo', -p_litros, v_op, p_equipo, p_horometro, nullif(btrim(p_evidencia), ''),
          left(concat_ws(' · ', e.nombre, nullif(btrim(p_motivo), '')), 500));
  SET CONSTRAINTS fue.tg_97_limites IMMEDIATE;
  SET CONSTRAINTS fue.tg_97_limites DEFERRED;
  RETURN v_op;
END $$;
REVOKE ALL ON FUNCTION fue.fn_salida_equipo(bigint, bigint, numeric, timestamptz, numeric, text, text) FROM PUBLIC;

-- Camión → equipo
CREATE OR REPLACE FUNCTION fue.fn_cargar_equipo_desde_camion(p_camion bigint, p_equipo bigint, p_litros numeric, p_fecha_hora timestamptz,
                                                             p_horometro numeric DEFAULT NULL, p_chofer_id bigint DEFAULT NULL,
                                                             p_motivo text DEFAULT NULL, p_fotos jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  e mae.equipo_base%ROWTYPE;
  v_op uuid := gen_random_uuid();
  v_id bigint;
  n integer := 0;
BEGIN
  IF aud.fn_usuario_actual() IS NULL THEN RAISE EXCEPTION 'Sin usuario' USING ERRCODE = '42501'; END IF;
  e := fue.fn_validar_carga_equipo(p_equipo, p_litros, p_fecha_hora, p_horometro);
  IF NOT EXISTS (SELECT 1 FROM mae.camion WHERE id = p_camion AND eliminado_en IS NULL) THEN RAISE EXCEPTION 'Elegí el camión' USING ERRCODE = '23502'; END IF;
  IF jsonb_typeof(coalesce(p_fotos, '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(p_fotos, '[]'::jsonb)) > 10 THEN
    RAISE EXCEPTION 'Hasta 10 fotos' USING ERRCODE = '23514';
  END IF;
  INSERT INTO fue.movimiento_camion (camion_id, fecha_hora, tipo, litros, operacion, equipo_base_id, horometro, chofer_id, motivo)
  VALUES (p_camion, p_fecha_hora, 'descarga_equipo', -p_litros, v_op, p_equipo, p_horometro, p_chofer_id,
          left(concat_ws(' · ', 'Equipo: ' || e.nombre, nullif(btrim(p_motivo), '')), 500))
  RETURNING id INTO v_id;
  IF jsonb_array_length(coalesce(p_fotos, '[]'::jsonb)) > 0 THEN
    n := fue.fn_agregar_fotos_descarga(v_op::text, p_fotos);   -- las mismas fotos de la descarga (506)
  END IF;
  RETURN jsonb_build_object('id', v_id, 'operacion', v_op, 'equipo', e.nombre, 'fotos', n);
END $$;

-- ---------------------------------------------------------------- 4) Orden de la bomba para un equipo
ALTER TABLE fue.orden_bomba ALTER COLUMN camion_id DROP NOT NULL;
ALTER TABLE fue.orden_bomba ADD COLUMN IF NOT EXISTS equipo_base_id bigint REFERENCES mae.equipo_base (id);
ALTER TABLE fue.orden_bomba DROP CONSTRAINT IF EXISTS ck_ob_tipo;
ALTER TABLE fue.orden_bomba ADD CONSTRAINT ck_ob_tipo CHECK (tipo IN ('carga', 'descarga', 'equipo'));
ALTER TABLE fue.orden_bomba DROP CONSTRAINT IF EXISTS ck_ob_modo;
ALTER TABLE fue.orden_bomba ADD CONSTRAINT ck_ob_modo CHECK ((tipo IN ('carga', 'equipo') AND modo IN ('llenar', 'litros'))
                                                          OR (tipo = 'descarga' AND modo IN ('tanques', 'mochila', 'todo', 'litros')));
ALTER TABLE fue.orden_bomba DROP CONSTRAINT IF EXISTS ck_ob_para_quien;
ALTER TABLE fue.orden_bomba ADD CONSTRAINT ck_ob_para_quien CHECK (CASE WHEN tipo = 'equipo' THEN equipo_base_id IS NOT NULL AND camion_id IS NULL
                                                                    ELSE camion_id IS NOT NULL AND equipo_base_id IS NULL END);
ALTER TABLE fue.orden_bomba DROP CONSTRAINT IF EXISTS ck_ob_registro;
ALTER TABLE fue.orden_bomba ADD CONSTRAINT ck_ob_registro CHECK (estado <> 'hecha' OR (tipo = 'carga' AND carga_id IS NOT NULL)
                                                              OR (tipo IN ('descarga', 'equipo') AND operacion IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS ux_ob_equipo_abierta ON fue.orden_bomba (equipo_base_id) WHERE estado = 'autorizada';

CREATE OR REPLACE FUNCTION fue.fn_texto_orden_bomba(o fue.orden_bomba)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
           WHEN o.tipo = 'equipo' THEN 'cargar ' || CASE WHEN o.modo = 'llenar' THEN 'hasta llenar' ELSE tel.fn_num_ar(o.litros_pedidos) || ' L' END
                                       || ' en ' || coalesce((SELECT e.nombre FROM mae.equipo_base e WHERE e.id = o.equipo_base_id), 'el equipo')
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

CREATE OR REPLACE FUNCTION fue.fn_crear_orden_bomba_equipo(p_equipo bigint, p_modo text, p_litros numeric DEFAULT NULL, p_observacion text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_usuario bigint := fue.fn_exigir_autoriza_cargas();
  b jsonb := fue.fn_bomba_transporte();
  e mae.equipo_base%ROWTYPE;
  o fue.orden_bomba%ROWTYPE;
  v_texto text;
BEGIN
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
  SELECT * INTO o FROM fue.orden_bomba WHERE equipo_base_id = p_equipo AND estado = 'autorizada';
  IF o.id IS NOT NULL THEN
    RAISE EXCEPTION '% ya tiene la orden % (%): terminala o anulala antes', e.nombre, o.numero, fue.fn_texto_orden_bomba(o) USING ERRCODE = '23505';
  END IF;
  INSERT INTO fue.orden_bomba (tipo, modo, camion_id, equipo_base_id, estacion_id, deposito_id, litros_pedidos, litros_estimados,
                               observacion, autorizada_por, vence_en)
  VALUES ('equipo', p_modo, NULL, p_equipo, (b ->> 'estacion_id')::bigint, (b ->> 'deposito_id')::bigint,
          CASE WHEN p_modo = 'litros' THEN p_litros END, CASE WHEN p_modo = 'litros' THEN p_litros ELSE e.capacidad_l END,
          nullif(btrim(p_observacion), ''), v_usuario,
          now() + make_interval(hours => ref.fn_parametro_num('fue.orden_bomba_horas', 24)::int))
  RETURNING * INTO o;
  v_texto := fue.fn_texto_orden_bomba(o);
  PERFORM ops.fn_avisar(fue.fn_usuarios_bomba(), 'orden_bomba:' || o.id || ':base', 'Bomba · ' || o.numero || ' · ' || e.nombre,
    initcap(left(v_texto, 1)) || substr(v_texto, 2) || '. Al terminar, registrala con la foto de la bomba'
      || CASE WHEN e.con_horometro THEN ' y el horómetro.' ELSE '.' END,
    '/combustible/base', true);
  RETURN jsonb_build_object('id', o.id, 'numero', o.numero, 'texto', v_texto, 'litros_estimados', o.litros_estimados,
                            'vence_en', o.vence_en, 'chofer_avisado', false);
END $$;

-- La termina el encargado de la base (agrega la rama del equipo)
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
  -- Migración 507: la orden puede ser para un equipo de la base (autoelevador)
  SELECT coalesce((SELECT patente FROM mae.camion WHERE id = o.camion_id), (SELECT nombre FROM mae.equipo_base WHERE id = o.equipo_base_id), '') INTO v_patente;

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
  ELSIF o.tipo = 'equipo' THEN
    -- Migración 507: sale de la bomba al equipo (p_odometro = horómetro del equipo)
    v_op := fue.fn_salida_equipo(o.deposito_id, o.equipo_base_id, p_litros, p_fecha_hora, p_odometro, btrim(p_foto),
                                 'Orden ' || o.numero || ': ' || fue.fn_texto_orden_bomba(o));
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
      CASE WHEN o.tipo IN ('carga', 'equipo') THEN 'Cargó ' ELSE 'Descargó ' END || tel.fn_num_ar(p_litros) || ' L'
        || CASE WHEN o.litros_estimados IS NOT NULL AND o.modo <> 'litros' THEN ' (el sistema calculaba ≈ ' || tel.fn_num_ar(o.litros_estimados) || ' L)' ELSE '' END,
      CASE WHEN v_carga IS NOT NULL THEN '/combustible/cargas/' || v_carga ELSE '/combustible/base' END, false);
  END IF;

  RETURN jsonb_build_object('numero', o.numero, 'carga_id', v_carga, 'operacion', v_op, 'litros', p_litros);
END $$;


-- Lista de órdenes de la bomba (con el equipo y las fotos de más de la 502)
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
               'camion_id', o.camion_id, 'patente', coalesce(k.patente, e.nombre),
               'equipo_base_id', o.equipo_base_id, 'equipo', e.nombre, 'con_horometro', coalesce(e.con_horometro, false),
               'chofer_id', o.chofer_id, 'chofer', ch.nombre_completo,
               'litros_pedidos', o.litros_pedidos, 'litros_estimados', o.litros_estimados,
               'texto', fue.fn_texto_orden_bomba(o),
               'estado', CASE WHEN o.estado = 'autorizada' AND o.vence_en < now() THEN 'vencida' ELSE o.estado END,
               'observacion', o.observacion,
               'autorizada_por', ua.nombre, 'autorizada_en', o.autorizada_en, 'vence_en', o.vence_en,
               'hecha_por', uh.nombre, 'hecha_en', o.hecha_en, 'fecha_hora', o.fecha_hora,
               'litros_hechos', o.litros_hechos, 'tanque_lleno', o.tanque_lleno, 'foto', o.foto_uri, 'fotos_extra', o.fotos_extra,
               'carga_id', o.carga_id, 'observacion_base', o.observacion_base,
               'motivo_anulacion', o.motivo_anulacion)
             ORDER BY (o.estado = 'autorizada') DESC, o.autorizada_en DESC)
        FROM fue.orden_bomba o
        LEFT JOIN mae.camion k ON k.id = o.camion_id
        LEFT JOIN mae.equipo_base e ON e.id = o.equipo_base_id
        LEFT JOIN LATERAL (SELECT concat_ws(' ', c.nombre, c.apellido) AS nombre_completo FROM mae.chofer c WHERE c.id = o.chofer_id) ch ON true
        LEFT JOIN seg.usuario ua ON ua.id = o.autorizada_por
        LEFT JOIN seg.usuario uh ON uh.id = o.hecha_por
       WHERE o.estado = 'autorizada' OR o.autorizada_en >= now() - make_interval(days => greatest(coalesce(p_dias, 7), 1))), '[]'::jsonb));
END $$;


-- ---------------------------------------------------------------- 5) Equipos: lista, alta y cargas
CREATE OR REPLACE FUNCTION fue.fn_puedo_editar_equipos()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT fue.fn_puedo_operar_bomba() OR fue.fn_puedo_autorizar_cargas()
      OR EXISTS (SELECT 1 FROM seg.usuario_rol r WHERE r.usuario_id = aud.fn_usuario_actual() AND r.rol_codigo = 'gerencia')
$$;

-- Todas las cargas de los equipos (de la bomba y de camiones), sin las revertidas
CREATE OR REPLACE FUNCTION fue.fn_cargas_equipo(p_equipo bigint DEFAULT NULL, p_dias integer DEFAULT 365)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.fecha_hora DESC), '[]'::jsonb)
    FROM (
      SELECT m.equipo_base_id, m.fecha_hora, -m.litros AS litros, m.horometro, 'bomba'::text AS desde, NULL::text AS camion,
             m.evidencia AS foto, m.motivo, u.nombre AS registro, m.operacion
        FROM fue.movimiento_combustible m LEFT JOIN seg.usuario u ON u.id = m.creado_por
       WHERE m.tipo = 'salida_equipo' AND m.anula_id IS NULL AND m.eliminado_en IS NULL
         AND NOT EXISTS (SELECT 1 FROM fue.movimiento_combustible r WHERE r.anula_id = m.id)
         AND (p_equipo IS NULL OR m.equipo_base_id = p_equipo) AND m.fecha_hora > now() - make_interval(days => p_dias)
      UNION ALL
      SELECT c.equipo_base_id, c.fecha_hora, -c.litros, c.horometro, 'camion', k.patente,
             (SELECT f.uri FROM fue.movimiento_foto f WHERE f.operacion = c.operacion::text ORDER BY f.id LIMIT 1), c.motivo, u.nombre, c.operacion
        FROM fue.movimiento_camion c JOIN mae.camion k ON k.id = c.camion_id LEFT JOIN seg.usuario u ON u.id = c.creado_por
       WHERE c.tipo = 'descarga_equipo' AND c.anula_id IS NULL AND c.eliminado_en IS NULL
         AND NOT EXISTS (SELECT 1 FROM fue.movimiento_camion r WHERE r.anula_id = c.id)
         AND (p_equipo IS NULL OR c.equipo_base_id = p_equipo) AND c.fecha_hora > now() - make_interval(days => p_dias)) x
$$;

CREATE OR REPLACE FUNCTION fue.fn_equipos_base()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_cargas jsonb := fue.fn_cargas_equipo(NULL, 120);
BEGIN
  RETURN jsonb_build_object(
    'puedo_editar', fue.fn_puedo_editar_equipos(),
    'equipos', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre, 'tipo', e.tipo, 'capacidad_l', e.capacidad_l,
               'con_horometro', e.con_horometro, 'litros_hora_ref', e.litros_hora_ref, 'activo', e.activo, 'observacion', e.observacion,
               'ultima', (SELECT c FROM jsonb_array_elements(v_cargas) c WHERE (c ->> 'equipo_base_id')::bigint = e.id
                           ORDER BY (c ->> 'fecha_hora')::timestamptz DESC LIMIT 1),
               'litros_30d', (SELECT round(sum((c ->> 'litros')::numeric), 1) FROM jsonb_array_elements(v_cargas) c
                               WHERE (c ->> 'equipo_base_id')::bigint = e.id AND (c ->> 'fecha_hora')::timestamptz > now() - interval '30 days'),
               'cargas_30d', (SELECT count(*) FROM jsonb_array_elements(v_cargas) c
                               WHERE (c ->> 'equipo_base_id')::bigint = e.id AND (c ->> 'fecha_hora')::timestamptz > now() - interval '30 days'),
               'litros_hora', lh.litros_hora,
               'consumo_alto', CASE WHEN e.litros_hora_ref IS NOT NULL AND lh.litros_hora IS NOT NULL
                                    THEN lh.litros_hora > e.litros_hora_ref * 1.3 ELSE false END)
             ORDER BY e.activo DESC, e.nombre)
        FROM mae.equipo_base e
        -- Litros por hora en 120 días: lo cargado después de la primera lectura del horómetro, sobre las horas entre la primera y la última
        LEFT JOIN LATERAL (
          SELECT CASE WHEN max(h) > min(h) THEN round(sum(l) FILTER (WHERE t > tmin) / (max(h) - min(h)), 2) END AS litros_hora
            FROM (SELECT (c ->> 'horometro')::numeric AS h, (c ->> 'litros')::numeric AS l, (c ->> 'fecha_hora')::timestamptz AS t,
                         min((c ->> 'fecha_hora')::timestamptz) FILTER (WHERE c ->> 'horometro' IS NOT NULL) OVER () AS tmin
                    FROM jsonb_array_elements(v_cargas) c
                   WHERE (c ->> 'equipo_base_id')::bigint = e.id) q
           WHERE h IS NOT NULL OR t > tmin) lh ON true), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION fue.fn_guardar_equipo_base(p_id bigint, p_datos jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_id bigint;
  v_cod text := upper(btrim(p_datos ->> 'codigo'));
  v_nom text := btrim(p_datos ->> 'nombre');
  v_tipo text := coalesce(nullif(p_datos ->> 'tipo', ''), 'autoelevador');
  v_cap numeric := nullif(p_datos ->> 'capacidad_l', '')::numeric;
  v_ref numeric := nullif(p_datos ->> 'litros_hora_ref', '')::numeric;
BEGIN
  IF NOT fue.fn_puedo_editar_equipos() THEN RAISE EXCEPTION 'Los equipos de la base los cargan la base, quien autoriza cargas o Gerencia' USING ERRCODE = '42501'; END IF;
  IF nullif(v_cod, '') IS NULL THEN RAISE EXCEPTION 'Escribí un código corto (por ejemplo AE-01)' USING ERRCODE = '23502'; END IF;
  IF nullif(v_nom, '') IS NULL THEN RAISE EXCEPTION 'Escribí el nombre del equipo' USING ERRCODE = '23502'; END IF;
  IF EXISTS (SELECT 1 FROM mae.equipo_base WHERE upper(codigo) = v_cod AND id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'Ya hay un equipo con el código %', v_cod USING ERRCODE = '23505';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO mae.equipo_base (codigo, nombre, tipo, capacidad_l, con_horometro, litros_hora_ref, activo, observacion, creado_por)
    VALUES (v_cod, v_nom, v_tipo, v_cap, coalesce((p_datos ->> 'con_horometro')::boolean, false), v_ref,
            coalesce((p_datos ->> 'activo')::boolean, true), nullif(btrim(p_datos ->> 'observacion'), ''), aud.fn_usuario_actual())
    RETURNING id INTO v_id;
  ELSE
    UPDATE mae.equipo_base
       SET codigo = v_cod, nombre = v_nom, tipo = v_tipo, capacidad_l = v_cap,
           con_horometro = coalesce((p_datos ->> 'con_horometro')::boolean, false), litros_hora_ref = v_ref,
           activo = coalesce((p_datos ->> 'activo')::boolean, true), observacion = nullif(btrim(p_datos ->> 'observacion'), ''),
           actualizado_en = now(), actualizado_por = aud.fn_usuario_actual()
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'El equipo % no existe', p_id USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

-- ---------------------------------------------------------------- 6) Contabilidad
DO $do$
DECLARE
  v_padre fin.cuenta_contable%ROWTYPE;
  v_n integer;
BEGIN
  IF EXISTS (SELECT 1 FROM fin.cuenta_contable WHERE uso = 'COMBUSTIBLE_EQUIPOS') THEN RETURN; END IF;
  SELECT p.* INTO v_padre FROM fin.cuenta_contable c JOIN fin.cuenta_contable p ON p.id = c.padre_id WHERE c.uso = 'COMBUSTIBLE';
  IF v_padre.id IS NULL THEN RAISE EXCEPTION 'Migración 507: no encontré la cuenta de combustible (uso COMBUSTIBLE). No se cambió nada.'; END IF;
  SELECT min(n) INTO v_n FROM generate_series(1, 99) n
   WHERE NOT EXISTS (SELECT 1 FROM fin.cuenta_contable x WHERE x.codigo = v_padre.codigo || '.' || lpad(n::text, 2, '0'));
  PERFORM set_config('fin.cont_fn', '1', true);
  INSERT INTO fin.cuenta_contable (codigo, nombre, tipo, padre_id, imputable, uso, activa)
  VALUES (v_padre.codigo || '.' || lpad(v_n::text, 2, '0'), 'Combustible de equipos de la base (autoelevador…)', 'costo', v_padre.id, true, 'COMBUSTIBLE_EQUIPOS', true);
  PERFORM set_config('fin.cont_fn', '', true);
END $do$;

ALTER TABLE fin.asiento DROP CONSTRAINT IF EXISTS ck_as_origen;
ALTER TABLE fin.asiento ADD CONSTRAINT ck_as_origen CHECK (origen = ANY (ARRAY['factura', 'factura_cobro', 'gasto', 'movimiento', 'cargo_chofer',
  'orden_pago', 'apertura', 'carga', 'fondo', 'liquidacion', 'liquidacion_pago', 'servicio', 'insumo', 'rodado', 'depreciacion', 'devengo_gasto',
  'devengo_movimiento', 'descarga_combustible', 'consumo_equipo', 'consumo_equipo_camion']));

-- Bomba → equipo: al costo promedio de la bomba
CREATE OR REPLACE FUNCTION fin.fn_contabilizar_consumo_equipo(p_mov bigint)
RETURNS void LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  m fue.movimiento_combustible%ROWTYPE;
  v_fecha date;
  v_p numeric;
  v_clp numeric;
  v_eq text;
BEGIN
  SELECT * INTO m FROM fue.movimiento_combustible WHERE id = p_mov;
  IF m.id IS NULL OR m.tipo <> 'salida_equipo' OR m.anula_id IS NOT NULL OR m.eliminado_en IS NOT NULL
     OR EXISTS (SELECT 1 FROM fue.movimiento_combustible r WHERE r.anula_id = m.id AND r.eliminado_en IS NULL) THEN
    PERFORM fin.fn_grabar_asiento('consumo_equipo', p_mov, current_date, '', '[]');
    RETURN;
  END IF;
  v_fecha := (m.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date;
  IF v_fecha < fin.fn_contabilidad_desde() THEN PERFORM fin.fn_grabar_asiento('consumo_equipo', p_mov, v_fecha, '', '[]'); RETURN; END IF;
  v_p := (fue.fn_costo_bomba(m.fecha_hora) ->> 'costo_litro')::numeric;
  IF v_p IS NULL OR v_p <= 0 THEN
    PERFORM fin.fn_grabar_asiento('consumo_equipo', p_mov, v_fecha, '', '[]');
    PERFORM fin.fn_anotar_pendiente('consumo_equipo', p_mov, 'Combustible a un equipo de la base sin costo: la bomba todavía no tiene costo promedio');
    RETURN;
  END IF;
  v_clp := round(-m.litros * v_p);
  SELECT nombre INTO v_eq FROM mae.equipo_base WHERE id = m.equipo_base_id;
  PERFORM fin.fn_grabar_asiento('consumo_equipo', p_mov, v_fecha,
    format('Combustible a %s · %s L de la bomba (a %s el litro)', coalesce(v_eq, 'equipo de la base'), to_char(-m.litros, 'FM999990.0'), round(v_p, 2)),
    jsonb_build_array(fin.fn_linea(fin.fn_cuenta_uso('COMBUSTIBLE_EQUIPOS'), v_clp, 0, coalesce(v_eq, 'Equipo de la base')),
                      fin.fn_linea(fin.fn_cuenta_uso('INVENTARIO_COMBUSTIBLE'), 0, v_clp, 'Salió de la bomba')));
END $$;

-- Camión → equipo: a lo que pagó el camión
CREATE OR REPLACE FUNCTION fin.fn_contabilizar_consumo_equipo_camion(p_mov bigint)
RETURNS void LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  m fue.movimiento_camion%ROWTYPE;
  v_fecha date;
  v_p numeric;
  v_clp numeric;
  v_eq text;
  v_pat text;
BEGIN
  SELECT * INTO m FROM fue.movimiento_camion WHERE id = p_mov;
  IF m.id IS NULL OR m.tipo <> 'descarga_equipo' OR m.anula_id IS NOT NULL OR m.eliminado_en IS NOT NULL
     OR EXISTS (SELECT 1 FROM fue.movimiento_camion r WHERE r.anula_id = m.id AND r.eliminado_en IS NULL) THEN
    PERFORM fin.fn_grabar_asiento('consumo_equipo_camion', p_mov, current_date, '', '[]');
    RETURN;
  END IF;
  v_fecha := (m.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date;
  IF v_fecha < fin.fn_contabilidad_desde() THEN PERFORM fin.fn_grabar_asiento('consumo_equipo_camion', p_mov, v_fecha, '', '[]'); RETURN; END IF;
  v_p := fue.fn_precio_carga_camion(m.camion_id, m.fecha_hora);
  IF v_p IS NULL OR v_p <= 0 THEN
    PERFORM fin.fn_grabar_asiento('consumo_equipo_camion', p_mov, v_fecha, '', '[]');
    PERFORM fin.fn_anotar_pendiente('consumo_equipo_camion', p_mov, 'Combustible de un camión a un equipo de la base sin precio: el camión no tiene cargas pagadas');
    RETURN;
  END IF;
  v_clp := round(-m.litros * v_p);
  SELECT nombre INTO v_eq FROM mae.equipo_base WHERE id = m.equipo_base_id;
  SELECT patente INTO v_pat FROM mae.camion WHERE id = m.camion_id;
  PERFORM fin.fn_grabar_asiento('consumo_equipo_camion', p_mov, v_fecha,
    format('Combustible a %s · %s L del camión %s (a %s el litro)', coalesce(v_eq, 'equipo de la base'), to_char(-m.litros, 'FM999990.0'), coalesce(v_pat, ''), round(v_p, 2)),
    jsonb_build_array(fin.fn_linea(fin.fn_cuenta_uso('COMBUSTIBLE_EQUIPOS'), v_clp, 0, coalesce(v_eq, 'Equipo de la base')),
                      fin.fn_linea(fin.fn_cuenta_uso('COMBUSTIBLE'), 0, v_clp, 'Pasó a ' || coalesce(v_eq, 'un equipo de la base'), m.camion_id)));
END $$;

CREATE OR REPLACE FUNCTION fin.tg_contabilizar_consumo_equipo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_id bigint := coalesce(NEW.anula_id, NEW.id);
BEGIN
  IF TG_TABLE_NAME = 'movimiento_combustible' THEN
    IF NEW.tipo <> 'salida_equipo' THEN RETURN NULL; END IF;
    BEGIN
      PERFORM fin.fn_contabilizar_consumo_equipo(v_id);
    EXCEPTION WHEN OTHERS THEN PERFORM fin.fn_anotar_pendiente('consumo_equipo', v_id, SQLERRM);
    END;
  ELSE
    IF NEW.tipo <> 'descarga_equipo' THEN RETURN NULL; END IF;
    BEGIN
      PERFORM fin.fn_contabilizar_consumo_equipo_camion(v_id);
    EXCEPTION WHEN OTHERS THEN PERFORM fin.fn_anotar_pendiente('consumo_equipo_camion', v_id, SQLERRM);
    END;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER tg_70_contabilizar_equipo AFTER INSERT ON fue.movimiento_combustible
  FOR EACH ROW EXECUTE FUNCTION fin.tg_contabilizar_consumo_equipo();
CREATE OR REPLACE TRIGGER tg_70_contabilizar_equipo AFTER INSERT ON fue.movimiento_camion
  FOR EACH ROW EXECUTE FUNCTION fin.tg_contabilizar_consumo_equipo();

-- ---------------------------------------------------------------- 7) Permisos
REVOKE ALL ON mae.equipo_base FROM PUBLIC;
DO $do$
DECLARE
  g record;
  f text;
BEGIN
  -- la tabla se lee igual que los camiones
  FOR g IN SELECT DISTINCT grantee FROM information_schema.role_table_grants
            WHERE table_schema = 'mae' AND table_name = 'camion' AND privilege_type = 'SELECT' AND grantee NOT IN ('PUBLIC', 'postgres')
  LOOP
    EXECUTE format('GRANT SELECT ON mae.equipo_base TO %I', g.grantee);
  END LOOP;
  -- las funciones, como las de la bomba
  FOREACH f IN ARRAY ARRAY['fue.fn_crear_orden_bomba_equipo(bigint,text,numeric,text)', 'fue.fn_equipos_base()',
                           'fue.fn_cargas_equipo(bigint,integer)', 'fue.fn_guardar_equipo_base(bigint,jsonb)', 'fue.fn_puedo_editar_equipos()',
                           'fue.fn_ultimo_horometro(bigint,timestamptz)', 'fue.fn_validar_carga_equipo(bigint,numeric,timestamptz,numeric)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOR g IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'fue.fn_crear_orden_bomba(bigint,text,text,numeric,bigint,text)'::regprocedure
                AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, g.rol);
    END LOOP;
  END LOOP;
  -- camión → equipo: quien puede registrar descargas
  REVOKE ALL ON FUNCTION fue.fn_cargar_equipo_desde_camion(bigint,bigint,numeric,timestamptz,numeric,bigint,text,jsonb) FROM PUBLIC;
  FOR g IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
            WHERE p.oid = 'fue.fn_descargar_combustible(bigint,numeric,timestamptz,bigint,bigint,bigint,text)'::regprocedure
              AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_cargar_equipo_desde_camion(bigint,bigint,numeric,timestamptz,numeric,bigint,text,jsonb) TO %s', g.rol);
  END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 507 aplicada' AS que,
       (SELECT codigo || ' ' || nombre FROM fin.cuenta_contable WHERE uso = 'COMBUSTIBLE_EQUIPOS') AS cuenta,
       (SELECT count(*) FROM mae.equipo_base) AS equipos;
