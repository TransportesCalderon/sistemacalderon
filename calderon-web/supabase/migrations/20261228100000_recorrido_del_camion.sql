-- =====================================================================================
-- Migración 513 · Recorrido del camión (como el de OptiFleet): el camino entre dos fechas y el resumen del combustible
-- 28/12/2026
--   tel.fn_recorrido(camión, desde, hasta) → jsonb:
--     · puntos: posiciones del período (hasta ~3.000, se saltean parejo si hay más): ts, lat, lng, velocidad, motor, ralentí.
--     · resumen (de los contadores del camión, tramo por tramo con tel.fn_tramos_lectura: no suma saltos ni vueltas a cero):
--       km, litros gastados, litros en ralentí y su %, horas de motor, horas en movimiento, horas en ralentí, L/100 km,
--       velocidad máxima y media, y de dónde sale el ralentí (contador del camión o resumen diario).
--     · paradas: detenido 10 minutos o más (con el motor prendido o apagado y cuántos minutos en ralentí).
--     · cargas de combustible registradas en el período.
--   Hasta 7 días por consulta. Solo lee. La ven los mismos que el mapa de flota.
-- No toca datos ni activa RLS. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION tel.fn_recorrido(p_camion bigint, p_desde timestamptz, p_hasta timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_hasta timestamptz := least(p_hasta, now());
  v_n integer;
  v_paso integer;
  v_puntos jsonb;
  r record;
  v_ral jsonb;
  v_paradas jsonb;
  v_cargas jsonb;
  v_patente text;
  v_litros numeric;
  v_litros_fuente text;
BEGIN
  IF p_camion IS NULL OR p_desde IS NULL OR p_hasta IS NULL THEN RAISE EXCEPTION 'Elegí el camión y las fechas' USING ERRCODE = '22023'; END IF;
  IF p_hasta <= p_desde THEN RAISE EXCEPTION 'La fecha «hasta» tiene que ser después de «desde»' USING ERRCODE = '22023'; END IF;
  IF p_hasta - p_desde > interval '7 days 1 hour' THEN RAISE EXCEPTION 'Elegí hasta 7 días' USING ERRCODE = '22023'; END IF;
  SELECT patente INTO v_patente FROM mae.camion WHERE id = p_camion;
  IF v_patente IS NULL THEN RAISE EXCEPTION 'El camión % no existe', p_camion USING ERRCODE = 'P0002'; END IF;

  -- Puntos del camino (parejos hasta ~3.000)
  SELECT count(*) INTO v_n FROM tel.lectura l
   WHERE l.camion_id = p_camion AND l.ts BETWEEN p_desde AND v_hasta AND l.calidad > 0 AND l.latitud IS NOT NULL AND l.longitud IS NOT NULL;
  v_paso := greatest(1, ceil(v_n / 3000.0)::integer);
  SELECT coalesce(jsonb_agg(jsonb_build_array(extract(epoch FROM x.ts)::bigint, round(x.latitud, 5), round(x.longitud, 5),
                                              round(coalesce(x.velocidad_kmh, 0)), x.motor_encendido, x.ralenti) ORDER BY x.ts), '[]'::jsonb)
    INTO v_puntos
    FROM (SELECT l.*, row_number() OVER (ORDER BY l.ts) AS i
            FROM tel.lectura l
           WHERE l.camion_id = p_camion AND l.ts BETWEEN p_desde AND v_hasta AND l.calidad > 0 AND l.latitud IS NOT NULL AND l.longitud IS NOT NULL) x
   WHERE (x.i - 1) % v_paso = 0 OR x.i = v_n;

  -- Resumen con los contadores del camión
  SELECT round(sum(t.d_km), 1) AS km, round(sum(t.d_l), 1) AS litros, round(sum(t.d_h), 2) AS horas_motor,
         round(sum(t.d_mov) / 3600, 2) AS mov_h, round(sum(t.d_ral) / 3600, 2) AS ral_h, round(sum(t.d_ral_ml) / 1000, 1) AS ral_l,
         count(t.d_ral_ml) AS con_ral_ml, max(t.velocidad) AS vmax
    INTO r
    FROM tel.fn_tramos_lectura(p_desde, v_hasta, p_camion) t;
  IF r.con_ral_ml = 0 OR r.ral_l IS NULL THEN
    v_ral := tel.fn_ralenti_entre(p_camion, p_desde, v_hasta);   -- contador en las puntas o resumen diario
  ELSE
    v_ral := jsonb_build_object('litros', r.ral_l, 'horas', r.ral_h, 'fuente', 'telemetria');
  END IF;

  -- Litros: el contador del camión; si no tiene (TrackerWay), el resumen diario (días completos)
  v_litros := r.litros;
  v_litros_fuente := CASE WHEN r.litros IS NOT NULL THEN 'telemetria' END;
  IF v_litros IS NULL THEN
    SELECT round(sum(c.litros), 1) INTO v_litros FROM tel.conduccion_diaria c
     WHERE c.camion_id = p_camion
       AND c.fecha BETWEEN (p_desde AT TIME ZONE 'America/Argentina/Mendoza')::date AND (v_hasta AT TIME ZONE 'America/Argentina/Mendoza')::date;
    IF v_litros IS NOT NULL THEN v_litros_fuente := 'resumen_diario'; END IF;
  END IF;

  -- Paradas: detenido (< 3 km/h) 10 minutos o más
  WITH l AS (
    SELECT x.ts, x.latitud, x.longitud, coalesce(x.velocidad_kmh, 0) < 3 AS quieto, x.motor_encendido, x.ralenti,
           lead(x.ts) OVER (ORDER BY x.ts) AS sig
      FROM tel.lectura x
     WHERE x.camion_id = p_camion AND x.ts BETWEEN p_desde AND v_hasta AND x.calidad > 0 AND x.latitud IS NOT NULL),
  g AS (SELECT l.*, sum(CASE WHEN l.quieto THEN 0 ELSE 1 END) OVER (ORDER BY l.ts) AS grupo FROM l),
  p AS (
    SELECT min(g.ts) AS desde, max(coalesce(g.sig, g.ts)) AS hasta,
           avg(g.latitud) AS lat, avg(g.longitud) AS lng,
           bool_or(coalesce(g.motor_encendido, false)) AS motor,
           sum(CASE WHEN coalesce(g.ralenti, g.motor_encendido, false) THEN extract(epoch FROM least(coalesce(g.sig, g.ts), g.ts + interval '30 minutes') - g.ts) ELSE 0 END) / 60 AS ral_min
      FROM g WHERE g.quieto GROUP BY g.grupo)
  SELECT coalesce(jsonb_agg(jsonb_build_object('desde', p.desde, 'hasta', p.hasta, 'minutos', round(extract(epoch FROM p.hasta - p.desde) / 60),
                                               'lat', round(p.lat, 5), 'lng', round(p.lng, 5), 'motor', p.motor, 'ralenti_min', round(p.ral_min))
                            ORDER BY p.desde), '[]'::jsonb)
    INTO v_paradas
    FROM p WHERE p.hasta - p.desde >= interval '10 minutes';

  -- Cargas de combustible del período
  -- (el lugar: la posición del camión más cercana a la hora de la carga)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'fecha_hora', c.fecha_hora, 'litros', c.litros,
                                               'estacion', e.nombre, 'lat', round(pos.latitud, 5), 'lng', round(pos.longitud, 5)) ORDER BY c.fecha_hora), '[]'::jsonb)
    INTO v_cargas
    FROM fue.carga_combustible c
    LEFT JOIN mae.estacion_servicio e ON e.id = c.estacion_id
    LEFT JOIN LATERAL (SELECT l.latitud, l.longitud FROM tel.lectura l
                        WHERE l.camion_id = p_camion AND l.calidad > 0 AND l.latitud IS NOT NULL
                          AND l.ts BETWEEN c.fecha_hora - interval '2 hours' AND c.fecha_hora + interval '2 hours'
                        ORDER BY abs(extract(epoch FROM l.ts - c.fecha_hora)) LIMIT 1) pos ON true
   WHERE c.camion_id = p_camion AND c.fecha_hora BETWEEN p_desde AND v_hasta AND c.eliminado_en IS NULL;

  RETURN jsonb_build_object(
    'camion_id', p_camion, 'patente', v_patente, 'desde', p_desde, 'hasta', v_hasta,
    'lecturas', v_n, 'puntos', v_puntos,
    'resumen', jsonb_build_object(
      'km', r.km, 'litros', v_litros, 'litros_fuente', v_litros_fuente,
      'ralenti_l', (v_ral ->> 'litros')::numeric, 'ralenti_h', coalesce((v_ral ->> 'horas')::numeric, r.ral_h), 'ralenti_fuente', v_ral ->> 'fuente',
      'ralenti_pct', CASE WHEN v_litros > 0 AND (v_ral ->> 'litros') IS NOT NULL THEN round(100 * (v_ral ->> 'litros')::numeric / v_litros, 1) END,
      'l_100km', CASE WHEN r.km > 5 AND v_litros > 0 AND v_litros_fuente = 'telemetria' THEN round(100 * v_litros / r.km, 1) END,
      'horas_motor', r.horas_motor, 'movimiento_h', r.mov_h,
      'velocidad_max', r.vmax,
      'velocidad_media', CASE WHEN r.mov_h > 0 AND r.km > 0 THEN round(r.km / r.mov_h) END),
    'paradas', v_paradas, 'cargas', v_cargas);
END $$;

-- Permisos: los del mapa de flota
DO $g$
DECLARE g record;
BEGIN
  REVOKE ALL ON FUNCTION tel.fn_recorrido(bigint, timestamptz, timestamptz) FROM PUBLIC;
  FOR g IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
            WHERE p.oid = 'tel.fn_mapa_flota(integer)'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION tel.fn_recorrido(bigint, timestamptz, timestamptz) TO %s', g.rol);
  END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 513 aplicada' AS que,
       to_regprocedure('tel.fn_recorrido(bigint,timestamptz,timestamptz)') IS NOT NULL AS recorrido_listo;
