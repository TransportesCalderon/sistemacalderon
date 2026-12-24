-- =====================================================================================
-- Migración 502 · Bomba del transporte: más de una foto al registrar la carga o la descarga
-- =====================================================================================
-- Pedido (22/12/2026): al registrar una carga en la bomba del transporte solo se podía subir UNA foto.
-- Hace falta poder elegir varias (por ejemplo la bomba, el tablero y el tanque).
--
-- Qué agrega (la 496 no cambia: la primera foto sigue siendo «la foto de la bomba», obligatoria):
--   · fue.orden_bomba.fotos_extra: las fotos de más de la orden (hasta 9), cada una {uri, hash}.
--   · fue.fn_agregar_fotos_orden_bomba(orden, fotos): las suma a una orden ya registrada. Si la orden era una carga,
--     quedan también como documentos «foto de la bomba» de esa carga (se ven en la ficha de la carga).
--     La usa quien puede registrar en la bomba (los mismos que terminan la orden).
--   · fue.fn_ordenes_bomba: devuelve también «fotos_extra» (cambio de una línea; si no está como se esperaba, frena).
-- No toca datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $do$
BEGIN
  IF to_regclass('fue.orden_bomba') IS NULL OR to_regprocedure('fue.fn_puedo_operar_bomba()') IS NULL
     OR to_regprocedure('fue.fn_terminar_orden_bomba(bigint,numeric,timestamptz,text,text,boolean,numeric,text)') IS NULL
     OR to_regprocedure('fue.fn_ordenes_bomba(integer)') IS NULL THEN
    RAISE EXCEPTION 'Migración 502: falta la bomba del transporte (migración 496). No se cambió nada.';
  END IF;
END $do$;

ALTER TABLE fue.orden_bomba ADD COLUMN IF NOT EXISTS fotos_extra jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE fue.orden_bomba DROP CONSTRAINT IF EXISTS ck_ob_fotos_extra;
ALTER TABLE fue.orden_bomba ADD CONSTRAINT ck_ob_fotos_extra CHECK (jsonb_typeof(fotos_extra) = 'array' AND jsonb_array_length(fotos_extra) <= 9);
COMMENT ON COLUMN fue.orden_bomba.fotos_extra IS 'Migración 502: fotos de más de la orden (además de foto_uri): [{uri, hash}].';

CREATE OR REPLACE FUNCTION fue.fn_agregar_fotos_orden_bomba(p_id bigint, p_fotos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  o fue.orden_bomba%ROWTYPE;
  e jsonb;
  v_uri text;
  v_hash text;
  v_extra jsonb;
  v_n integer;
  v_sumadas integer := 0;
BEGIN
  IF NOT fue.fn_puedo_operar_bomba() THEN
    RAISE EXCEPTION 'Las fotos de la bomba las sube el encargado de la base' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM fue.orden_bomba WHERE id = p_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'La orden % no existe', p_id USING ERRCODE = 'P0002'; END IF;
  IF o.estado <> 'hecha' THEN
    RAISE EXCEPTION 'Primero registrá la orden % con la foto de la bomba; después se suman las demás fotos', o.numero USING ERRCODE = '55000';
  END IF;
  IF p_fotos IS NULL OR jsonb_typeof(p_fotos) <> 'array' OR jsonb_array_length(p_fotos) = 0 THEN
    RAISE EXCEPTION 'Elegí al menos una foto' USING ERRCODE = '23502';
  END IF;
  v_extra := coalesce(o.fotos_extra, '[]'::jsonb);

  FOR e IN SELECT x FROM jsonb_array_elements(p_fotos) x LOOP
    v_uri := btrim(coalesce(e ->> 'uri', ''));
    v_hash := lower(nullif(btrim(coalesce(e ->> 'hash', '')), ''));
    IF v_uri = '' OR v_uri !~ ('^bomba/' || o.id || '/') THEN RAISE EXCEPTION 'No se pudo leer una de las fotos' USING ERRCODE = '23514'; END IF;
    IF v_hash IS NOT NULL AND v_hash !~ '^[0-9a-f]{32,128}$' THEN RAISE EXCEPTION 'No se pudo leer una de las fotos' USING ERRCODE = '23514'; END IF;
    -- La misma foto dos veces (por archivo o por contenido) se saltea
    CONTINUE WHEN v_uri = o.foto_uri OR (v_hash IS NOT NULL AND v_hash = o.foto_hash)
               OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_extra) y WHERE y ->> 'uri' = v_uri OR (v_hash IS NOT NULL AND y ->> 'hash' = v_hash));
    IF jsonb_array_length(v_extra) >= 9 THEN
      RAISE EXCEPTION 'La orden % puede tener hasta 10 fotos', o.numero USING ERRCODE = '23514';
    END IF;
    v_extra := v_extra || jsonb_build_object('uri', v_uri, 'hash', v_hash);
    v_sumadas := v_sumadas + 1;
    IF o.carga_id IS NOT NULL THEN
      SELECT count(*) INTO v_n FROM fue.documento_carga d WHERE d.carga_id = o.carga_id AND d.tipo = 'foto_bomba';
      INSERT INTO fue.documento_carga (carga_id, tipo, numero_documento, emisor_id, fecha_documento, archivo_uri, hash_archivo)
      VALUES (o.carga_id, 'foto_bomba', 'Bomba · carga ' || o.carga_id || ' · ' || (v_n + 1), NULL,
              (coalesce(o.fecha_hora, now()) AT TIME ZONE 'America/Argentina/Mendoza')::date, v_uri, v_hash);
    END IF;
  END LOOP;

  UPDATE fue.orden_bomba SET fotos_extra = v_extra WHERE id = o.id;
  RETURN jsonb_build_object('numero', o.numero, 'sumadas', v_sumadas, 'fotos', 1 + jsonb_array_length(v_extra));
END $$;
COMMENT ON FUNCTION fue.fn_agregar_fotos_orden_bomba(bigint, jsonb) IS 'Migración 502: suma fotos a una orden de la bomba ya registrada (y a su carga, si la tiene).';

-- La lista devuelve también las fotos de más
DO $do$
DECLARE
  vieja constant text := $a$'foto', o.foto_uri,$a$;
  nueva constant text := $n$'foto', o.foto_uri, 'fotos_extra', o.fotos_extra,$n$;
  v text := replace(pg_get_functiondef('fue.fn_ordenes_bomba(integer)'::regprocedure), E'\r', '');
  n integer;
BEGIN
  IF position('o.fotos_extra' IN v) = 0 THEN
    n := (length(v) - length(replace(v, vieja, ''))) / length(vieja);
    IF n <> 1 THEN
      RAISE EXCEPTION 'Migración 502: fue.fn_ordenes_bomba no es la que esperaba (la foto aparece % veces). No se cambió nada: avisar.', n;
    END IF;
    EXECUTE replace(v, vieja, nueva);
  END IF;
END $do$;

-- Permisos: los mismos que registrar la orden
DO $g$
DECLARE r record;
BEGIN
  REVOKE ALL ON FUNCTION fue.fn_agregar_fotos_orden_bomba(bigint, jsonb) FROM PUBLIC;
  FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
            WHERE p.oid = 'fue.fn_terminar_orden_bomba(bigint,numeric,timestamptz,text,text,boolean,numeric,text)'::regprocedure
              AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_agregar_fotos_orden_bomba(bigint, jsonb) TO %I', pg_get_userbyid(r.grantee));
  END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Resultado esperado: «migración 502 aplicada | true | true».
SELECT 'migración 502 aplicada' AS resultado,
       to_regprocedure('fue.fn_agregar_fotos_orden_bomba(bigint,jsonb)') IS NOT NULL AS funcion_lista,
       position('o.fotos_extra' IN pg_get_functiondef('fue.fn_ordenes_bomba(integer)'::regprocedure)) > 0 AS lista_con_las_fotos;
