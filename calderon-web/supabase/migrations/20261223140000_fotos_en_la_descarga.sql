-- =====================================================================================
-- Migración 506 · Fotos en la descarga de combustible (Movimientos del camión)
-- =====================================================================================
-- Pedido (23/12/2026): poder poner fotos también en la descarga. La descarga que se registra desde una orden de la
-- bomba ya las tenía (496 y 502); faltaba en la que se carga a mano en Combustible › Movimientos › Registrar movimiento
-- («Descarga a base» y «Descarga a otro camión»).
--
-- Qué agrega:
--   · fue.movimiento_foto: las fotos de una descarga (por la operación de la descarga). Hasta 10. No se borran.
--   · fue.fn_agregar_fotos_descarga(operación, fotos): las guarda. La puede usar quien puede registrar descargas.
--     Solo descargas (a base o a otro camión). Saltea las repetidas.
--   · fue.fn_fotos_descarga(operaciones): las devuelve, para la lista de movimientos. La puede usar quien ve la lista.
-- Las fotos son opcionales: no cambia cómo se registra la descarga ni ninguna cuenta. No activa RLS.
-- Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $do$
BEGIN
    IF to_regclass('fue.movimiento_camion') IS NULL OR to_regclass('fue.v_movimiento_camion') IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'fue' AND p.proname = 'fn_descargar_combustible') THEN
        RAISE EXCEPTION 'Migración 506: faltan los movimientos del camión (fue.movimiento_camion, su vista o fue.fn_descargar_combustible). No se cambió nada.';
    END IF;
END $do$;

CREATE TABLE IF NOT EXISTS fue.movimiento_foto (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    operacion  text NOT NULL CHECK (length(operacion) BETWEEN 1 AND 80),
    uri        text NOT NULL UNIQUE CHECK (uri ~ '^bomba/descarga/[A-Za-z0-9._-]{6,120}$'),
    hash       text CHECK (hash IS NULL OR hash ~ '^[0-9a-f]{32,128}$'),
    subido_por text,
    creado_en  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_movimiento_foto_operacion ON fue.movimiento_foto (operacion);
COMMENT ON TABLE fue.movimiento_foto IS 'Migración 506 · Fotos de una descarga de combustible cargada a mano (Movimientos del camión). Se leen y escriben solo por sus funciones.';
REVOKE ALL ON TABLE fue.movimiento_foto FROM PUBLIC;
DO $r$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname LIKE 'tc\_%' OR rolname IN ('authenticated', 'anon') LOOP
        EXECUTE format('REVOKE ALL ON TABLE fue.movimiento_foto FROM %I', r.rolname);
    END LOOP;
END $r$;

CREATE OR REPLACE FUNCTION fue.fn_agregar_fotos_descarga(p_operacion text, p_fotos jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    v_op text := btrim(coalesce(p_operacion, '')); e jsonb; v_uri text; v_hash text; v_hay integer; v_sumadas integer := 0;
    v_quien text := nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''), '');
BEGIN
    IF v_op = '' OR NOT EXISTS (SELECT 1 FROM fue.movimiento_camion m WHERE m.operacion::text = v_op AND m.tipo::text IN ('descarga_base', 'descarga_camion')) THEN
        RAISE EXCEPTION 'No se encontró la descarga para guardarle las fotos' USING ERRCODE = 'P0002';
    END IF;
    IF p_fotos IS NULL OR jsonb_typeof(p_fotos) <> 'array' OR jsonb_array_length(p_fotos) = 0 THEN
        RAISE EXCEPTION 'Elegí al menos una foto' USING ERRCODE = '23502';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('fue.movimiento_foto:' || v_op));
    SELECT count(*) INTO v_hay FROM fue.movimiento_foto WHERE operacion = v_op;

    FOR e IN SELECT x FROM jsonb_array_elements(p_fotos) x LOOP
        v_uri := btrim(coalesce(e ->> 'uri', ''));
        v_hash := lower(nullif(btrim(coalesce(e ->> 'hash', '')), ''));
        IF v_uri !~ '^bomba/descarga/[A-Za-z0-9._-]{6,120}$' OR (v_hash IS NOT NULL AND v_hash !~ '^[0-9a-f]{32,128}$') THEN
            RAISE EXCEPTION 'No se pudo leer una de las fotos' USING ERRCODE = '23514';
        END IF;
        -- La misma foto dos veces (por archivo o por contenido) se saltea
        CONTINUE WHEN EXISTS (SELECT 1 FROM fue.movimiento_foto f WHERE f.uri = v_uri OR (f.operacion = v_op AND v_hash IS NOT NULL AND f.hash = v_hash));
        IF v_hay + v_sumadas >= 10 THEN RAISE EXCEPTION 'Una descarga puede tener hasta 10 fotos' USING ERRCODE = '23514'; END IF;
        INSERT INTO fue.movimiento_foto (operacion, uri, hash, subido_por) VALUES (v_op, v_uri, v_hash, v_quien);
        v_sumadas := v_sumadas + 1;
    END LOOP;
    RETURN v_sumadas;
END $f$;
COMMENT ON FUNCTION fue.fn_agregar_fotos_descarga(text, jsonb) IS 'Migración 506: guarda las fotos de una descarga de combustible (por su operación).';

CREATE OR REPLACE FUNCTION fue.fn_fotos_descarga(p_operaciones text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT coalesce(jsonb_object_agg(q.operacion, q.fotos), '{}'::jsonb)
      FROM (SELECT f.operacion, jsonb_agg(f.uri ORDER BY f.id) AS fotos
              FROM fue.movimiento_foto f
             WHERE f.operacion = ANY (coalesce(p_operaciones, '{}'::text[]))
             GROUP BY f.operacion) q
$f$;
COMMENT ON FUNCTION fue.fn_fotos_descarga(text[]) IS 'Migración 506: las fotos de cada descarga pedida: { operación: [rutas] }.';

-- Permisos: guardar, los mismos que registrar la descarga; ver, los mismos que la lista de movimientos
DO $g$
DECLARE r record;
BEGIN
    REVOKE ALL ON FUNCTION fue.fn_agregar_fotos_descarga(text, jsonb) FROM PUBLIC;
    REVOKE ALL ON FUNCTION fue.fn_fotos_descarga(text[]) FROM PUBLIC;
    FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, aclexplode(p.proacl) a
              WHERE n.nspname = 'fue' AND p.proname = 'fn_descargar_combustible' AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_agregar_fotos_descarga(text, jsonb) TO %I', pg_get_userbyid(r.grantee));
    END LOOP;
    FOR r IN SELECT DISTINCT a.grantee FROM pg_class c, aclexplode(c.relacl) a
              WHERE c.oid = 'fue.v_movimiento_camion'::regclass AND a.privilege_type = 'SELECT' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_fotos_descarga(text[]) TO %I', pg_get_userbyid(r.grantee));
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Resultado esperado: «migración 506 aplicada | n | m» con n y m mayores que 0 (cuántos roles pueden guardar y ver fotos).
SELECT 'migración 506 aplicada' AS resultado,
       (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = 'fue.fn_agregar_fotos_descarga(text,jsonb)'::regprocedure AND a.grantee <> p.proowner) AS roles_que_guardan_fotos,
       (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = 'fue.fn_fotos_descarga(text[])'::regprocedure AND a.grantee <> p.proowner) AS roles_que_las_ven;
