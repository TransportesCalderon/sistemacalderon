-- Migración 490: Modo guía del chofer, etapa 2: indicaciones («en 500 metros, doblá a la derecha»).
--
-- Las maniobras salen del mismo servicio de rutas que ya traza el camino (OSRM, con «steps=true»): dónde
-- hay que doblar, hacia qué lado, la rotonda y su salida, y la calle o ruta. Así una ruta de montaña con
-- curvas pero sin cruces no da indicaciones de más: el servicio sabe dónde hay un cruce de verdad.
--
-- * tel.ruta_camino.pasos (jsonb): las maniobras de la ruta, en orden.
-- * tel.fn_osrm_pasos(respuesta): saca las maniobras de la respuesta del servicio (sin salida ni llegada:
--   las paradas las anuncia la app con su nombre; sin «seguí derecho»).
-- * tel.fn_osrm_ruta(puntos): como tel.fn_osrm_camino, pero también trae las maniobras.
--   tel.fn_osrm_camino queda igual (la usan los km a la estación, el viento, las zonas de velocidad…).
-- * tel.fn_traer_caminos: usa tel.fn_osrm_ruta y vuelve a traer las rutas en curso que no tienen
--   maniobras (5 cada 5 minutos, como siempre).
-- * ops.fn_mi_camino: también manda las maniobras.
-- Se puede correr más de una vez.

SET LOCAL lock_timeout = '10s';

ALTER TABLE tel.ruta_camino ADD COLUMN IF NOT EXISTS pasos jsonb;
COMMENT ON COLUMN tel.ruta_camino.pasos IS 'Migración 490: maniobras del servicio de rutas [{lat, lng, tipo, giro, salida, calle, ref, tramo}] para las indicaciones del modo guía.';

CREATE OR REPLACE FUNCTION tel.fn_osrm_pasos(p_respuesta jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'lat', round((st.s #>> '{maneuver,location,1}')::numeric, 6),
           'lng', round((st.s #>> '{maneuver,location,0}')::numeric, 6),
           'tipo', st.s #>> '{maneuver,type}',
           'giro', st.s #>> '{maneuver,modifier}',
           'salida', CASE WHEN (st.s #>> '{maneuver,exit}') ~ '^\d+$' THEN (st.s #>> '{maneuver,exit}')::int END,
           'calle', nullif(btrim(st.s ->> 'name'), ''),
           'ref', nullif(btrim(st.s ->> 'ref'), ''),
           'tramo', lg.n - 1))
         ORDER BY lg.n, st.m), '[]'::jsonb)
    FROM jsonb_array_elements(coalesce(p_respuesta #> '{routes,0,legs}', '[]'::jsonb)) WITH ORDINALITY AS lg(l, n)
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(lg.l -> 'steps', '[]'::jsonb)) WITH ORDINALITY AS st(s, m)
   WHERE st.s #>> '{maneuver,type}' NOT IN ('depart', 'arrive', 'new name', 'notification', 'exit roundabout', 'exit rotary')
     AND NOT (st.s #>> '{maneuver,type}' IN ('continue', 'turn') AND coalesce(st.s #>> '{maneuver,modifier}', 'straight') = 'straight')
     AND (st.s #>> '{maneuver,location,0}') IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION tel.fn_osrm_ruta(p_puntos jsonb, OUT camino extensions.geography, OUT km numeric, OUT pasos jsonb, OUT error text)
RETURNS record
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
DECLARE
  v_base text := ref.fn_parametro_texto('tel.osrm_url', 'https://router.project-osrm.org');
  v_coords text;
  v_status integer;
  v_body text;
  j jsonb;
BEGIN
  SELECT string_agg(round((e ->> 'lng')::numeric, 6) || ',' || round((e ->> 'lat')::numeric, 6), ';' ORDER BY o)
    INTO v_coords
    FROM jsonb_array_elements(p_puntos) WITH ORDINALITY AS x(e, o)
   WHERE (e ->> 'lat') IS NOT NULL AND (e ->> 'lng') IS NOT NULL;
  IF v_coords IS NULL OR position(';' IN v_coords) = 0 THEN
    error := 'La ruta tiene menos de 2 puntos';
    RETURN;
  END IF;
  IF nullif(btrim(v_base), '') IS NULL THEN
    error := 'Falta el parámetro tel.osrm_url';
    RETURN;
  END IF;
  BEGIN
    BEGIN
      EXECUTE $q$SELECT http_set_curlopt('CURLOPT_TIMEOUT', '20')$q$;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    EXECUTE $q$SELECT r.status, r.content FROM http_get($1) r$q$ INTO v_status, v_body
      USING rtrim(v_base, '/') || '/route/v1/driving/' || v_coords || '?overview=full&geometries=geojson&steps=true';
  EXCEPTION WHEN OTHERS THEN
    error := 'No se pudo consultar el servicio de mapas: ' || SQLERRM;
    RETURN;
  END;
  IF v_status IS DISTINCT FROM 200 THEN
    error := 'El servicio de mapas respondió ' || coalesce(v_status::text, 'nada');
    RETURN;
  END IF;
  BEGIN
    j := v_body::jsonb;
    IF j ->> 'code' IS DISTINCT FROM 'Ok' THEN
      error := 'El servicio de mapas no encontró camino (' || coalesce(j ->> 'code', '?') || ')';
      RETURN;
    END IF;
    camino := extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON((j #> '{routes,0,geometry}')::text), 4326)::extensions.geography;
    km := round(((j #>> '{routes,0,distance}')::numeric) / 1000, 1);
    pasos := tel.fn_osrm_pasos(j);
  EXCEPTION WHEN OTHERS THEN
    camino := NULL;
    pasos := NULL;
    error := 'Respuesta del servicio de mapas que no se entiende: ' || SQLERRM;
  END;
END
$$;

REVOKE ALL ON FUNCTION tel.fn_osrm_pasos(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION tel.fn_osrm_ruta(jsonb) FROM PUBLIC;

-- Las rutas en curso: el camino y ahora también las maniobras (las que ya tenían camino sin maniobras se vuelven a traer)
CREATE OR REPLACE FUNCTION tel.fn_traer_caminos()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
DECLARE
  r record;
  o record;
  n integer := 0;
BEGIN
  FOR r IN
    SELECT ru.id, ru.puntos, md5(ru.puntos::text) AS huella
      FROM mae.chofer ch
      CROSS JOIN LATERAL ops.fn_ruta_actual_chofer(ch.id) ru
     WHERE ch.eliminado_en IS NULL AND ch.estado = 'activo' AND ru.id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM tel.ruta_camino k
                        WHERE k.ruta_id = ru.id AND k.huella = md5(ru.puntos::text)
                          AND ((k.camino IS NOT NULL AND k.pasos IS NOT NULL) OR k.intento_en > now() - interval '30 minutes'))
     LIMIT 5
  LOOP
    SELECT * INTO o FROM tel.fn_osrm_ruta(r.puntos);
    INSERT INTO tel.ruta_camino (ruta_id, huella, camino, km, pasos, intento_en, error)
    VALUES (r.id, r.huella, o.camino, o.km, o.pasos, now(), o.error)
    ON CONFLICT (ruta_id) DO UPDATE
       SET huella = EXCLUDED.huella,
           -- Si esta vez falló pero ya había camino para estos mismos puntos, se conserva
           camino = coalesce(EXCLUDED.camino, CASE WHEN tel.ruta_camino.huella = EXCLUDED.huella THEN tel.ruta_camino.camino END),
           km = coalesce(EXCLUDED.km, CASE WHEN tel.ruta_camino.huella = EXCLUDED.huella THEN tel.ruta_camino.km END),
           pasos = EXCLUDED.pasos,
           intento_en = EXCLUDED.intento_en,
           error = EXCLUDED.error;
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;

-- El chofer: el camino y las maniobras de su ruta en curso
CREATE OR REPLACE FUNCTION ops.fn_mi_camino()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
DECLARE
  v_chofer bigint := ops.fn_exigir_mi_chofer();
  r ops.operacion_ruta%ROWTYPE;
  k record;
BEGIN
  r := ops.fn_ruta_actual_chofer(v_chofer);
  IF r.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT c.camino, c.km, c.pasos, c.huella = md5(r.puntos::text) AS vigente
    INTO k
    FROM tel.ruta_camino c
   WHERE c.ruta_id = r.id;

  RETURN jsonb_build_object(
    'ruta_id', r.id,
    'km', CASE WHEN k.vigente THEN k.km END,
    'camino', CASE WHEN k.vigente AND k.camino IS NOT NULL THEN (
      SELECT jsonb_agg(jsonb_build_array(round((c ->> 1)::numeric, 5), round((c ->> 0)::numeric, 5)) ORDER BY i)
        FROM jsonb_array_elements(
               extensions.ST_AsGeoJSON(extensions.ST_Simplify(k.camino::extensions.geometry, 0.0001))::jsonb -> 'coordinates'
             ) WITH ORDINALITY q(c, i)
    ) END,
    'pasos', CASE WHEN k.vigente AND k.camino IS NOT NULL THEN k.pasos END);
END
$$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 490 aplicada' AS que,
       (SELECT count(*) FROM tel.ruta_camino WHERE camino IS NOT NULL AND pasos IS NULL) AS rutas_por_completar,
       'las rutas en curso traen sus maniobras en los próximos minutos (5 cada 5 minutos)' AS nota;
