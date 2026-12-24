-- =====================================================================================
-- Migración 510 · Los equipos de la base se cargan en la bomba: desde un camión es una excepción con motivo
-- 24/12/2026
--   fue.fn_cargar_equipo_desde_camion exige el motivo (por qué no se cargó en la bomba). Lo normal sigue siendo la
--   orden de la bomba (fue.fn_crear_orden_bomba_equipo).
-- No toca datos. Se puede correr más de una vez. Va después de la 507.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $do$
DECLARE
  v text := pg_get_functiondef('fue.fn_cargar_equipo_desde_camion(bigint,bigint,numeric,timestamptz,numeric,bigint,text,jsonb)'::regprocedure);
  a text := 'IF aud.fn_usuario_actual() IS NULL THEN RAISE EXCEPTION ''Sin usuario'' USING ERRCODE = ''42501''; END IF;';
BEGIN
  IF position('Migración 510' IN v) > 0 THEN RETURN; END IF;
  IF position(a IN v) = 0 THEN RAISE EXCEPTION 'Migración 510: no encontré dónde cambiar fue.fn_cargar_equipo_desde_camion. No se cambió nada.'; END IF;
  EXECUTE replace(v, a, a || E'\n  -- Migración 510: lo normal es la bomba; desde un camión es una excepción y se dice por qué\n'
    || '  IF length(btrim(coalesce(p_motivo, ''''))) < 5 THEN'
    || ' RAISE EXCEPTION ''Los equipos se cargan en la bomba: si se cargó desde un camión, escribí por qué'' USING ERRCODE = ''23502''; END IF;');
END $do$;

COMMIT;

SELECT 'migración 510 aplicada' AS que,
       position('Migración 510' IN pg_get_functiondef('fue.fn_cargar_equipo_desde_camion(bigint,bigint,numeric,timestamptz,numeric,bigint,text,jsonb)'::regprocedure)) > 0 AS pide_motivo;
