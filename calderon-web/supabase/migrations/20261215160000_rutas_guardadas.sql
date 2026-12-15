-- =====================================================================================
-- Migración 473 · Rutas guardadas para transporte pesado (PRUEBA PILOTO)
-- =====================================================================================
-- Pedido (15/12/2026): hoy las rutas de punto A a punto B están guardadas en un grupo de WhatsApp. Para cada chofer hay que
-- buscar el link, copiarlo y pegarlo en Viajes › Rutas para choferes. Se pide que esas rutas queden guardadas adentro del
-- sistema y se elijan de una lista (por ejemplo «a Golden Fruit» y después «de Golden Fruit a Horlex»).
-- Es una prueba piloto: no cambia nada de lo que ya funciona (la fila de rutas del chofer, el aviso de desvío, el mapa).
--
-- Qué agrega:
--   · ops.ruta_guardada: nombre, puntos en orden (partida, paradas y destino), aviso para el chofer y el link original.
--     No se repiten ni el nombre ni el recorrido entre las activas.
--   · ops.fn_rutas_guardadas(): la lista (la leen los mismos que ven Rutas para choferes).
--   · ops.fn_guardar_ruta_guardada(id, datos): alta o cambio. ops.fn_baja_ruta_guardada(id): deja de ofrecerse.
--     Las editan los mismos que cargan las rutas hoy: Operaciones, Telemetría (Analista de control) y TI.
--   · Copia a la lista las rutas que ya se le cargaron a los choferes (una por recorrido distinto), con el nombre
--     «partida → destino». El aviso para el chofer no se copia: era de ese viaje.
-- Elegir una ruta guardada solo completa el formulario: la ruta del chofer se guarda como siempre (misma validación).
-- No cambia web.version_base (la web se da cuenta sola de si la lista existe). Se puede correr más de una vez.
--
-- Para sacar la prueba piloto (no borra ninguna ruta de chofer):
--   DROP FUNCTION ops.fn_rutas_guardadas(), ops.fn_guardar_ruta_guardada(bigint, jsonb), ops.fn_baja_ruta_guardada(bigint);
--   DROP TABLE ops.ruta_guardada; DROP FUNCTION ops.fn_huella_ruta(jsonb); NOTIFY pgrst, 'reload schema';
-- =====================================================================================
BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('mae.fn_validar_puntos_ruta(jsonb)') IS NULL OR to_regprocedure('mae.fn_exigir_editor_rutas()') IS NULL
       OR to_regprocedure('ops.fn_rutas_choferes()') IS NULL OR to_regclass('ops.operacion_ruta') IS NULL THEN
        RAISE EXCEPTION 'Migración 473: faltan las rutas para choferes (migraciones 135, 136 y 161). No se aplicó nada.';
    END IF;
END $do$;

-- ------------------------------------------------------------------ el recorrido, para no guardar dos veces la misma ruta
CREATE OR REPLACE FUNCTION ops.fn_huella_ruta(p jsonb)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v text;
BEGIN
    -- Los puntos en orden, redondeados a unos 10 metros
    SELECT md5(string_agg(round((e ->> 'lat')::numeric, 4)::text || ',' || round((e ->> 'lng')::numeric, 4)::text, ';' ORDER BY n))
      INTO v
      FROM jsonb_array_elements(p) WITH ORDINALITY t(e, n);
    RETURN coalesce(v, md5(coalesce(p::text, '')));
EXCEPTION WHEN OTHERS THEN
    RETURN md5(coalesce(p::text, ''));
END $f$;
REVOKE ALL ON FUNCTION ops.fn_huella_ruta(jsonb) FROM PUBLIC;

CREATE TABLE IF NOT EXISTS ops.ruta_guardada (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre          text        NOT NULL CHECK (length(btrim(nombre)) BETWEEN 3 AND 80),
    puntos          jsonb       NOT NULL CHECK (jsonb_typeof(puntos) = 'array' AND jsonb_array_length(puntos) BETWEEN 2 AND 25),
    notas           text        CHECK (notas IS NULL OR length(notas) <= 500),
    link_original   text        CHECK (link_original IS NULL OR length(link_original) <= 4000),
    huella          text        NOT NULL,
    activa          boolean     NOT NULL DEFAULT true,
    baja_en         timestamptz,
    baja_por        bigint,
    creado_en       timestamptz NOT NULL DEFAULT now(),
    creado_por      bigint,
    actualizado_en  timestamptz NOT NULL DEFAULT now(),
    actualizado_por bigint
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ruta_guardada_nombre ON ops.ruta_guardada (lower(btrim(nombre))) WHERE activa;
CREATE UNIQUE INDEX IF NOT EXISTS ux_ruta_guardada_huella ON ops.ruta_guardada (huella) WHERE activa;
COMMENT ON TABLE ops.ruta_guardada IS
    'Migración 473 (prueba piloto): rutas de punto A a punto B para transporte pesado, para elegirlas al cargarle la ruta a un chofer.';
REVOKE ALL ON ops.ruta_guardada FROM PUBLIC;
DO $do$
DECLARE g text;
BEGIN
    FOREACH g IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = g);
        EXECUTE format('REVOKE ALL ON ops.ruta_guardada FROM %I', g);
    END LOOP;
END $do$;

-- ------------------------------------------------------------------ la lista
CREATE OR REPLACE FUNCTION ops.fn_rutas_guardadas()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', r.id, 'nombre', r.nombre, 'notas', r.notas, 'puntos', r.puntos, 'link_original', r.link_original,
               'actualizado_en', r.actualizado_en)
             ORDER BY lower(r.nombre)), '[]'::jsonb)
      FROM ops.ruta_guardada r
     WHERE r.activa
$f$;

-- ------------------------------------------------------------------ alta o cambio (devuelve el id)
CREATE OR REPLACE FUNCTION ops.fn_guardar_ruta_guardada(p_id bigint, p_datos jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    v_usr    bigint;
    v_nombre text := regexp_replace(btrim(coalesce(p_datos ->> 'nombre', '')), '\s+', ' ', 'g');
    v_notas  text := nullif(btrim(coalesce(p_datos ->> 'notas', '')), '');
    v_link   text := nullif(btrim(coalesce(p_datos ->> 'link_original', '')), '');
    v_puntos jsonb;
    v_huella text;
    v_otra   text;
    v_id     bigint;
BEGIN
    v_usr := mae.fn_exigir_editor_rutas();
    IF length(v_nombre) < 3 THEN RAISE EXCEPTION 'Poné un nombre a la ruta (por ejemplo «Mendoza → Golden Fruit»)' USING ERRCODE = '22023'; END IF;
    IF length(v_nombre) > 80 THEN RAISE EXCEPTION 'El nombre puede tener hasta 80 letras' USING ERRCODE = '22023'; END IF;
    IF length(coalesce(v_notas, '')) > 500 THEN RAISE EXCEPTION 'El aviso para el chofer puede tener hasta 500 letras' USING ERRCODE = '22023'; END IF;
    IF length(coalesce(v_link, '')) > 4000 THEN v_link := NULL; END IF;
    v_puntos := mae.fn_validar_puntos_ruta(p_datos -> 'puntos');
    v_huella := ops.fn_huella_ruta(v_puntos);

    SELECT r.nombre INTO v_otra FROM ops.ruta_guardada r
     WHERE r.activa AND r.id IS DISTINCT FROM p_id AND lower(btrim(r.nombre)) = lower(v_nombre);
    IF FOUND THEN RAISE EXCEPTION 'Ya hay una ruta guardada con el nombre «%»: elegí otro nombre', v_otra USING ERRCODE = '23505'; END IF;
    SELECT r.nombre INTO v_otra FROM ops.ruta_guardada r
     WHERE r.activa AND r.id IS DISTINCT FROM p_id AND r.huella = v_huella;
    IF FOUND THEN RAISE EXCEPTION 'Ese recorrido ya está guardado como «%»', v_otra USING ERRCODE = '23505'; END IF;

    IF p_id IS NULL THEN
        INSERT INTO ops.ruta_guardada (nombre, puntos, notas, link_original, huella, creado_por, actualizado_por)
        VALUES (v_nombre, v_puntos, v_notas, v_link, v_huella, v_usr, v_usr)
        RETURNING id INTO v_id;
    ELSE
        UPDATE ops.ruta_guardada
           SET nombre = v_nombre, puntos = v_puntos, notas = v_notas, link_original = coalesce(v_link, link_original), huella = v_huella,
               actualizado_en = now(), actualizado_por = v_usr
         WHERE id = p_id AND activa
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'La ruta guardada no existe o se dio de baja' USING ERRCODE = 'P0002'; END IF;
    END IF;
    RETURN v_id;
END $f$;

-- ------------------------------------------------------------------ baja: deja de ofrecerse (las rutas ya cargadas a choferes no cambian)
CREATE OR REPLACE FUNCTION ops.fn_baja_ruta_guardada(p_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_usr bigint;
BEGIN
    v_usr := mae.fn_exigir_editor_rutas();
    UPDATE ops.ruta_guardada SET activa = false, baja_en = now(), baja_por = v_usr, actualizado_en = now(), actualizado_por = v_usr
     WHERE id = p_id AND activa;
    IF NOT FOUND THEN RAISE EXCEPTION 'La ruta guardada no existe o ya se dio de baja' USING ERRCODE = 'P0002'; END IF;
END $f$;

COMMENT ON FUNCTION ops.fn_rutas_guardadas() IS 'Migración 473 (piloto): las rutas guardadas activas, por nombre.';
COMMENT ON FUNCTION ops.fn_guardar_ruta_guardada(bigint, jsonb) IS 'Migración 473 (piloto): alta o cambio de una ruta guardada (nombre, puntos, notas, link_original).';
COMMENT ON FUNCTION ops.fn_baja_ruta_guardada(bigint) IS 'Migración 473 (piloto): la ruta guardada deja de ofrecerse.';

-- Permisos: los mismos que la pantalla Rutas para choferes (quién edita lo controla cada función)
DO $g$
DECLARE r record; f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['ops.fn_rutas_guardadas()', 'ops.fn_guardar_ruta_guardada(bigint,jsonb)', 'ops.fn_baja_ruta_guardada(bigint)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
        FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
                  WHERE p.oid = 'ops.fn_rutas_choferes()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f::regprocedure, pg_get_userbyid(r.grantee));
        END LOOP;
    END LOOP;
END $g$;

-- ------------------------------------------------------------------ las rutas que ya se cargaron a los choferes pasan a la lista
WITH base AS (
    SELECT DISTINCT ON (ops.fn_huella_ruta(o.puntos))
           o.puntos, o.link_original, ops.fn_huella_ruta(o.puntos) AS huella,
           left(coalesce(nullif(btrim(o.puntos -> 0 ->> 'nombre'), ''), 'Partida') || ' → '
                || coalesce(nullif(btrim(o.puntos -> -1 ->> 'nombre'), ''), 'Destino'), 72) AS nombre
      FROM ops.operacion_ruta o
     WHERE o.eliminado_en IS NULL AND jsonb_typeof(o.puntos) = 'array' AND jsonb_array_length(o.puntos) BETWEEN 2 AND 25
     ORDER BY ops.fn_huella_ruta(o.puntos), (o.link_original IS NULL), o.id DESC
), numeradas AS (
    SELECT b.*, row_number() OVER (PARTITION BY lower(b.nombre) ORDER BY b.huella) AS k
      FROM base b
     WHERE NOT EXISTS (SELECT 1 FROM ops.ruta_guardada g WHERE g.huella = b.huella)      -- tampoco las que se dieron de baja
), con_nombre AS (
    SELECT n.puntos, n.link_original, n.huella, CASE WHEN n.k = 1 THEN n.nombre ELSE n.nombre || ' (' || n.k || ')' END AS nombre
      FROM numeradas n
)
INSERT INTO ops.ruta_guardada (nombre, puntos, link_original, huella)
SELECT c.nombre, c.puntos, CASE WHEN length(c.link_original) <= 4000 THEN c.link_original END, c.huella
  FROM con_nombre c
 WHERE NOT EXISTS (SELECT 1 FROM ops.ruta_guardada g WHERE g.activa AND lower(btrim(g.nombre)) = lower(btrim(c.nombre)));

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Resultado esperado: «migración 473 aplicada» y cuántas rutas quedaron guardadas (las que ya se habían cargado a choferes).
SELECT 'migración 473 aplicada' AS resultado, count(*) FILTER (WHERE activa) AS rutas_guardadas FROM ops.ruta_guardada;
