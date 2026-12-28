-- =====================================================================================
-- Migración 499 · IronNav (el GPS del chofer): el camino por las rutas se calcula al momento
-- 21/12/2026
--   Problema: una ruta nueva recién tenía camino cuando pasaba la tarea de cada 5 minutos (desvios_ruta);
--   mientras tanto IronNav dibujaba los puntos en recta y avisaba «Te saliste de la ruta».
--   · tel.fn_calcular_camino(ruta): trae el camino del servicio de mapas para una ruta (si ya lo tiene, no hace nada;
--     si falló hace menos de 1 minuto, no vuelve a probar).
--   · ops.fn_calcular_mi_camino(): el chofer, al abrir IronNav sin camino, lo pide en el momento y recibe lo mismo
--     que ops.fn_mi_camino().
--   · tel.fn_traer_caminos: si falló, vuelve a probar a los 5 minutos (antes 30).
-- Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION tel.fn_calcular_camino(p_ruta bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  r record;
  o record;
BEGIN
  SELECT ru.id, ru.puntos, md5(ru.puntos::text) AS huella INTO r FROM ops.operacion_ruta ru WHERE ru.id = p_ruta AND ru.eliminado_en IS NULL;
  IF r.id IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM tel.ruta_camino k WHERE k.ruta_id = r.id AND k.huella = r.huella AND k.camino IS NOT NULL AND k.pasos IS NOT NULL) THEN
    RETURN true;
  END IF;
  IF EXISTS (SELECT 1 FROM tel.ruta_camino k WHERE k.ruta_id = r.id AND k.huella = r.huella AND k.intento_en > now() - interval '1 minute') THEN
    RETURN false;
  END IF;
  SELECT * INTO o FROM tel.fn_osrm_ruta(r.puntos);
  INSERT INTO tel.ruta_camino (ruta_id, huella, camino, km, pasos, intento_en, error)
  VALUES (r.id, r.huella, o.camino, o.km, o.pasos, now(), o.error)
  ON CONFLICT (ruta_id) DO UPDATE
     SET huella = EXCLUDED.huella,
         camino = coalesce(EXCLUDED.camino, CASE WHEN tel.ruta_camino.huella = EXCLUDED.huella THEN tel.ruta_camino.camino END),
         km = coalesce(EXCLUDED.km, CASE WHEN tel.ruta_camino.huella = EXCLUDED.huella THEN tel.ruta_camino.km END),
         pasos = coalesce(EXCLUDED.pasos, CASE WHEN tel.ruta_camino.huella = EXCLUDED.huella THEN tel.ruta_camino.pasos END),
         intento_en = EXCLUDED.intento_en,
         error = EXCLUDED.error;
  RETURN o.camino IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION tel.fn_calcular_camino(bigint) FROM PUBLIC;

CREATE OR REPLACE FUNCTION ops.fn_calcular_mi_camino()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_chofer bigint := ops.fn_exigir_mi_chofer();
  r ops.operacion_ruta%ROWTYPE;
BEGIN
  r := ops.fn_ruta_actual_chofer(v_chofer);
  IF r.id IS NULL THEN RETURN NULL; END IF;
  BEGIN
    PERFORM tel.fn_calcular_camino(r.id);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- sin servicio de mapas: IronNav sigue con la línea en recta y lo vuelve a pedir
  END;
  RETURN ops.fn_mi_camino();
END $$;

-- Reintento de la tarea de cada 5 minutos: 30 → 5 minutos
DO $do$
DECLARE
  v_def text := pg_get_functiondef('tel.fn_traer_caminos()'::regprocedure);
BEGIN
  IF position('interval ''30 minutes''' IN v_def) > 0 THEN
    EXECUTE replace(v_def, 'interval ''30 minutes''', 'interval ''5 minutes''');
  END IF;
END $do$;

-- Permisos: como ops.fn_mi_camino
DO $do$
DECLARE
  g record;
BEGIN
  REVOKE ALL ON FUNCTION ops.fn_calcular_mi_camino() FROM PUBLIC;
  FOR g IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
            WHERE p.oid = 'ops.fn_mi_camino()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_calcular_mi_camino() TO %s', g.rol);
  END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 499 aplicada' AS que,
       (SELECT count(*) FROM tel.ruta_camino WHERE camino IS NOT NULL) AS rutas_con_camino;
