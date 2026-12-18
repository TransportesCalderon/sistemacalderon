-- Migración 489: Modo guía del chofer (etapa 1): el camino de su ruta, para dibujarlo en su teléfono.
--
-- Pedido (18/12/2026): en lugar de mandar al chofer a Google Maps, mostrarle en la app la ruta que armó
-- Telemetría como una línea azul, con el camión en tiempo real (como el GPS de los buses de WARA).
--
-- * ops.fn_mi_camino(): el camino por las rutas de la ruta EN CURSO del chofer que llama, el mismo que
--   ya calcula tel.fn_traer_caminos (OSRM, cada 5 minutos con los desvíos) y que se ve en el mapa de flota.
--   Solo si se calculó para los puntos de hoy (huella). Más detallado que el del mapa (~10 m) para guiar.
--   Sin camino calculado devuelve camino = null y la app une los puntos en recta.
-- * Solo lee. Permisos copiados de ops.fn_mi_ruta (la app del chofer).

SET LOCAL lock_timeout = '10s';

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

  SELECT c.camino, c.km, c.huella = md5(r.puntos::text) AS vigente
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
    ) END);
END
$$;

DO $$
DECLARE
  g record;
BEGIN
  REVOKE ALL ON FUNCTION ops.fn_mi_camino() FROM PUBLIC;
  FOR g IN
    SELECT DISTINCT a.grantee::regrole::text AS rol
      FROM pg_proc p, aclexplode(p.proacl) a
     WHERE p.oid = 'ops.fn_mi_ruta()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_mi_camino() TO %s', g.rol);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 489 aplicada' AS que,
       (SELECT count(*) FROM tel.ruta_camino WHERE camino IS NOT NULL) AS rutas_con_camino;
