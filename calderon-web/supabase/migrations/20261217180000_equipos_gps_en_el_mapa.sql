-- Migración 485: Equipos GPS: prender y apagar cada equipo en el mapa.
--
-- Pedido: «eso no debe decir TrackerWay, y desde ahí debo poder configurar todos los equipos,
-- para prenderlos y apagarlos del mapa cuando yo quiera, eso incluye a Renault, Volvo,
-- Trackerway y IronTrack».
--
-- * tel.vehiculo_api.en_mapa (por equipo, sale prendido). Apagar NO corta la importación:
--   los datos se siguen guardando (consumo, alertas, liquidaciones); solo deja de verse en el mapa.
-- * Un camión se ve en el mapa si ninguno de sus equipos está apagado (tel.fn_en_mapa).
--   Al apagar o prender un equipo se cambian todos los equipos del mismo camión,
--   para que la lista no muestre un camión «a medias».
-- * tel.fn_mapa_flota_sin_sensor deja afuera los camiones apagados (se parchea solo el WHERE).
-- * tel.fn_equipos_gps(): todos los equipos (Renault, Volvo, Trackerway, IronTrack Telematics)
--   y el estado de cada conexión. tel.fn_equipo_en_mapa(vin, prendido): lo configura TI.
-- Los equipos de IronTrack Telematics aparecen solos cuando corre la migración 484
-- y la importación trae su lista de camiones.

SET LOCAL lock_timeout = '10s';

ALTER TABLE tel.vehiculo_api ADD COLUMN IF NOT EXISTS en_mapa boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN tel.vehiculo_api.en_mapa IS 'Migración 485: false = el camión no se muestra en el mapa (los datos se siguen importando).';

CREATE OR REPLACE FUNCTION tel.fn_en_mapa(p_camion bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM tel.vehiculo_api v WHERE v.camion_id = p_camion AND NOT v.en_mapa)
$$;

-- El mapa deja afuera los camiones apagados.
DO $$
DECLARE
  v_def text := pg_get_functiondef('tel.fn_mapa_flota_sin_sensor(integer)'::regprocedure);
  v_n int;
BEGIN
  IF position('tel.fn_en_mapa' IN v_def) > 0 THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_n FROM regexp_matches(v_def, 'WHERE\s+c\.eliminado_en\s+IS\s+NULL\s+AND\s+EXISTS', 'g');
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'No se encontró el filtro de camiones en tel.fn_mapa_flota_sin_sensor (% coincidencias)', v_n;
  END IF;
  EXECUTE regexp_replace(v_def, 'WHERE\s+c\.eliminado_en\s+IS\s+NULL\s+AND\s+EXISTS',
                         'WHERE c.eliminado_en IS NULL AND tel.fn_en_mapa(c.id) AND EXISTS');
END $$;

CREATE OR REPLACE FUNCTION tel.fn_equipos_gps()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
DECLARE
  v_tareas text[] := '{}';
BEGIN
  BEGIN
    EXECUTE $q$SELECT coalesce(array_agg(jobname), '{}') FROM cron.job WHERE jobname LIKE 'telemetria\_%' AND active$q$ INTO v_tareas;
  EXCEPTION WHEN OTHERS THEN
    v_tareas := '{}';
  END;

  RETURN jsonb_build_object(
    'conexiones', (
      SELECT jsonb_agg(jsonb_build_object(
               'marca', m.marca,
               'tarea', ('telemetria_' || m.marca) = ANY (v_tareas),
               'equipos', (SELECT count(*) FROM tel.vehiculo_api v WHERE v.marca = m.marca),
               'ultima', (SELECT jsonb_build_object('en', r.ejecutado_en, 'ok', r.ok, 'detalle', r.detalle)
                            FROM tel.registro_api r WHERE r.marca = m.marca ORDER BY r.id DESC LIMIT 1))
             ORDER BY m.n)
        FROM unnest(ARRAY['renault', 'volvo', 'trackerway', 'irontrack']) WITH ORDINALITY AS m(marca, n)),
    'equipos', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'marca', va.marca,
               'id', va.vin,
               'nombre', va.nombre,
               'modelo', va.modelo,
               'camion_id', va.camion_id,
               'patente', c.patente,
               'codigo_interno', c.codigo_interno,
               'en_mapa', va.en_mapa,
               'trae_datos', CASE WHEN va.marca = 'trackerway' THEN tel.fn_trackerway_importa(va.camion_id)
                                  ELSE va.camion_id IS NOT NULL END,
               'ultimo_dato', u.ts)
             ORDER BY va.en_mapa, c.patente NULLS LAST, va.marca, va.nombre)
        FROM tel.vehiculo_api va
        LEFT JOIN mae.camion c ON c.id = va.camion_id
        LEFT JOIN LATERAL (SELECT l.ts FROM tel.lectura l
                            WHERE l.camion_id = va.camion_id AND l.ts > now() - interval '30 days'
                            ORDER BY l.ts DESC LIMIT 1) u ON va.camion_id IS NOT NULL), '[]'::jsonb));
END
$$;

CREATE OR REPLACE FUNCTION tel.fn_equipo_en_mapa(p_vin text, p_en_mapa boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
DECLARE
  v_cam bigint;
BEGIN
  PERFORM tel.fn_trackerway_exigir_ti();
  IF p_en_mapa IS NULL THEN
    RAISE EXCEPTION 'Falta indicar si se prende o se apaga' USING ERRCODE = '23502';
  END IF;
  SELECT va.camion_id INTO v_cam FROM tel.vehiculo_api va WHERE va.vin = p_vin;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe el equipo %', p_vin USING ERRCODE = 'P0002';
  END IF;
  IF v_cam IS NULL THEN
    RAISE EXCEPTION 'Primero enlazá el equipo con un camión' USING ERRCODE = '23514';
  END IF;
  UPDATE tel.vehiculo_api SET en_mapa = p_en_mapa, actualizado_en = now()
   WHERE camion_id = v_cam AND en_mapa IS DISTINCT FROM p_en_mapa;
END
$$;

-- Permisos: los mismos que la pantalla de Trackerway.
DO $$
DECLARE
  f text;
  r record;
BEGIN
  FOREACH f IN ARRAY ARRAY['tel.fn_en_mapa(bigint)', 'tel.fn_equipos_gps()', 'tel.fn_equipo_en_mapa(text, boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOR r IN
      SELECT DISTINCT a.grantee::regrole::text AS g
        FROM pg_proc p, aclexplode(p.proacl) a
       WHERE p.oid = 'tel.fn_trackerway_panel()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, r.g);
    END LOOP;
  END LOOP;
END $$;
