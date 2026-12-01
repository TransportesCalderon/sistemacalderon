-- =====================================================================================
-- Migración 397 · Paradas seguras (1.ª parte): el listado, editable
-- =====================================================================================
-- Pedido (01/12/2026): cargar el listado de paradas seguras donde el chofer puede pasar la noche, para que el sistema le
-- recomiende la que le queda en el camino cuando se termina el horario de manejo. Tiene que poder editarse: agregar o sacar
-- una parada si deja de ser segura.
--
-- Decisiones del usuario (01/12): recomendar la parada a la que llega entre las 22 y las 23 (si no hay, la última antes de
-- las 22); a las 19 Telemetría la ve y la confirma o elige otra, y a las 20 le llega al chofer con o sin confirmación.
-- Eso es la 2.ª parte (necesita ver cómo están guardadas las rutas y la posición): esta migración solo carga el listado.
--
-- Qué agrega:
--   · tel.parada_segura: nombre, país, link de Google Maps, latitud y longitud, activa (con motivo y fecha de baja).
--   · tel.fn_coordenadas_link(link): abre el link corto de Google Maps y saca las coordenadas del lugar (extensión http).
--   · tel.fn_guardar_parada_segura(id, nombre, país, link, lat, lng, notas): alta o cambio. Si no vienen las
--     coordenadas, las saca del link.
--   · tel.fn_baja_parada_segura(id, motivo) y tel.fn_reactivar_parada_segura(id).
--   · tel.fn_paradas_seguras(): el listado.
--   Las editan Gerencia, Operaciones, Telemetría y TI (permisos y control de rol como el horario de manejo).
--   · Carga las 46 paradas del listado (38 en Argentina y 8 en Chile) y busca las coordenadas de cada link. Las que no se
--     pueden leer quedan sin coordenadas y se listan al final para cargarlas a mano.
-- No cambia web.version_base. Se puede correr más de una vez (no duplica: el link es único).
-- =====================================================================================
BEGIN;
SET LOCAL statement_timeout = '5min';

CREATE TABLE IF NOT EXISTS tel.parada_segura (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre        text        NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 120),
    pais          char(2)     NOT NULL CHECK (pais IN ('AR', 'CL', 'UY')),
    link          text        CHECK (link IS NULL OR length(link) <= 500),
    latitud       numeric(9,6) CHECK (latitud IS NULL OR latitud BETWEEN -56 AND -17),
    longitud      numeric(9,6) CHECK (longitud IS NULL OR longitud BETWEEN -76 AND -53),
    notas         text        CHECK (notas IS NULL OR length(notas) <= 500),
    activa        boolean     NOT NULL DEFAULT true,
    baja_motivo   text,
    baja_en       timestamptz,
    baja_por      bigint,
    creado_en     timestamptz NOT NULL DEFAULT now(),
    creado_por    bigint,
    actualizado_en timestamptz NOT NULL DEFAULT now(),
    actualizado_por bigint,
    CONSTRAINT ck_parada_coordenadas CHECK ((latitud IS NULL) = (longitud IS NULL)),
    CONSTRAINT ck_parada_baja CHECK (activa OR nullif(btrim(baja_motivo), '') IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_parada_segura_link ON tel.parada_segura (link) WHERE link IS NOT NULL;
COMMENT ON TABLE tel.parada_segura IS
    'Migración 397: lugares donde el chofer puede pasar la noche de forma segura. Se usan para recomendarle dónde parar cuando termina el horario de manejo.';
REVOKE ALL ON tel.parada_segura FROM PUBLIC;

-- ------------------------------------------------------------------ las coordenadas de un link de Google Maps
CREATE OR REPLACE FUNCTION tel.fn_coordenadas_link(p_link text, OUT latitud numeric, OUT longitud numeric)
RETURNS record
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_url text := btrim(coalesce(p_link, '')); v_txt text; v_m text[]; i int;
BEGIN
    IF v_url = '' THEN RETURN; END IF;
    -- Hasta 3 saltos: el link corto devuelve la dirección larga, que trae las coordenadas
    FOR i IN 1..3 LOOP
        v_m := regexp_match(v_url, '!3d(-?[0-9]+\.[0-9]+)!4d(-?[0-9]+\.[0-9]+)');
        IF v_m IS NULL THEN v_m := regexp_match(v_url, '@(-?[0-9]+\.[0-9]+),(-?[0-9]+\.[0-9]+)'); END IF;
        IF v_m IS NULL THEN v_m := regexp_match(v_url, '[?&](?:q|query|ll)=(-?[0-9]+\.[0-9]+)(?:,|%2C)(-?[0-9]+\.[0-9]+)'); END IF;
        EXIT WHEN v_m IS NOT NULL OR v_url !~* '^https?://';
        SELECT (SELECT h.value FROM unnest(r.headers) h WHERE lower(h.field) = 'location' LIMIT 1), left(r.content, 400000)
          INTO v_url, v_txt
          FROM http_get(v_url) r;
        IF v_url IS NULL THEN
            -- Sin redirección: buscar las coordenadas en la página
            v_m := regexp_match(coalesce(v_txt, ''), '!3d(-?[0-9]+\.[0-9]+)!4d(-?[0-9]+\.[0-9]+)');
            IF v_m IS NULL THEN v_m := regexp_match(coalesce(v_txt, ''), '@(-?[0-9]+\.[0-9]+),(-?[0-9]+\.[0-9]+),[0-9.]+z'); END IF;
            EXIT;
        END IF;
    END LOOP;
    IF v_m IS NOT NULL AND v_m[1]::numeric BETWEEN -56 AND -17 AND v_m[2]::numeric BETWEEN -76 AND -53 THEN
        latitud := round(v_m[1]::numeric, 6); longitud := round(v_m[2]::numeric, 6);
    END IF;
END $f$;
COMMENT ON FUNCTION tel.fn_coordenadas_link(text) IS 'Migración 397: latitud y longitud de un link de Google Maps (sigue el link corto).';
REVOKE ALL ON FUNCTION tel.fn_coordenadas_link(text) FROM PUBLIC;

-- ------------------------------------------------------------------ quién edita: como el horario de manejo
CREATE OR REPLACE FUNCTION tel.fn_exigir_paradas()
RETURNS void
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
BEGIN
    IF aud.fn_usuario_actual() IS NULL AND session_user IN ('postgres', 'supabase_admin') THEN RETURN; END IF;   -- SQL Editor
    IF NOT ops.fn_rol_acta(ARRAY['gerencia', 'operaciones', 'analista_control', 'ti']) THEN
        RAISE EXCEPTION 'Las paradas seguras las editan Gerencia, Operaciones, Telemetría o TI' USING ERRCODE = '42501';
    END IF;
END $f$;
REVOKE ALL ON FUNCTION tel.fn_exigir_paradas() FROM PUBLIC;

CREATE OR REPLACE FUNCTION tel.fn_guardar_parada_segura(p_id bigint, p_nombre text, p_pais text, p_link text,
                                                        p_latitud numeric DEFAULT NULL, p_longitud numeric DEFAULT NULL, p_notas text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_id bigint; v_lat numeric := p_latitud; v_lng numeric := p_longitud; v_link text := nullif(btrim(p_link), '');
BEGIN
    PERFORM tel.fn_exigir_paradas();
    IF length(btrim(coalesce(p_nombre, ''))) < 2 THEN RAISE EXCEPTION 'Escribí el nombre de la parada' USING ERRCODE = '22023'; END IF;
    IF upper(btrim(coalesce(p_pais, ''))) NOT IN ('AR', 'CL', 'UY') THEN RAISE EXCEPTION 'Elegí el país' USING ERRCODE = '22023'; END IF;
    IF (v_lat IS NULL) <> (v_lng IS NULL) THEN RAISE EXCEPTION 'Escribí la latitud y la longitud' USING ERRCODE = '22023'; END IF;
    IF v_lat IS NULL AND v_link IS NOT NULL THEN
        BEGIN
            SELECT x.latitud, x.longitud INTO v_lat, v_lng FROM tel.fn_coordenadas_link(v_link) x;
        EXCEPTION WHEN OTHERS THEN
            v_lat := NULL; v_lng := NULL;
        END;
    END IF;
    IF v_lat IS NULL THEN
        RAISE EXCEPTION 'No se pudieron sacar las coordenadas del link: pegá el link de Google Maps del lugar o escribí la latitud y la longitud'
            USING ERRCODE = '22023';
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO tel.parada_segura (nombre, pais, link, latitud, longitud, notas, creado_por, actualizado_por)
        VALUES (btrim(p_nombre), upper(btrim(p_pais)), v_link, v_lat, v_lng, nullif(btrim(p_notas), ''), aud.fn_usuario_actual(), aud.fn_usuario_actual())
        RETURNING id INTO v_id;
    ELSE
        UPDATE tel.parada_segura SET nombre = btrim(p_nombre), pais = upper(btrim(p_pais)), link = v_link, latitud = v_lat, longitud = v_lng,
               notas = nullif(btrim(p_notas), ''), actualizado_en = now(), actualizado_por = aud.fn_usuario_actual()
         WHERE id = p_id RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'La parada no existe' USING ERRCODE = 'P0002'; END IF;
    END IF;
    RETURN jsonb_build_object('id', v_id, 'latitud', v_lat, 'longitud', v_lng);
EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Ese link ya está cargado en otra parada' USING ERRCODE = '23505';
END $f$;

CREATE OR REPLACE FUNCTION tel.fn_baja_parada_segura(p_id bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
BEGIN
    PERFORM tel.fn_exigir_paradas();
    IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'Escribí por qué deja de ser segura' USING ERRCODE = '22023'; END IF;
    UPDATE tel.parada_segura SET activa = false, baja_motivo = left(btrim(p_motivo), 300), baja_en = now(), baja_por = aud.fn_usuario_actual(),
           actualizado_en = now(), actualizado_por = aud.fn_usuario_actual()
     WHERE id = p_id AND activa;
    IF NOT FOUND THEN RAISE EXCEPTION 'La parada no existe o ya está dada de baja' USING ERRCODE = 'P0002'; END IF;
END $f$;

CREATE OR REPLACE FUNCTION tel.fn_reactivar_parada_segura(p_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
BEGIN
    PERFORM tel.fn_exigir_paradas();
    UPDATE tel.parada_segura SET activa = true, baja_motivo = NULL, baja_en = NULL, baja_por = NULL,
           actualizado_en = now(), actualizado_por = aud.fn_usuario_actual()
     WHERE id = p_id AND NOT activa;
    IF NOT FOUND THEN RAISE EXCEPTION 'La parada no existe o ya está activa' USING ERRCODE = 'P0002'; END IF;
END $f$;

CREATE OR REPLACE FUNCTION tel.fn_paradas_seguras()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'nombre', p.nombre, 'pais', p.pais, 'link', p.link, 'latitud', p.latitud, 'longitud', p.longitud,
               'notas', p.notas, 'activa', p.activa, 'baja_motivo', p.baja_motivo, 'baja_en', p.baja_en)
             ORDER BY p.activa DESC, p.pais, p.nombre), '[]'::jsonb)
      FROM tel.parada_segura p
$f$;

COMMENT ON FUNCTION tel.fn_guardar_parada_segura(bigint, text, text, text, numeric, numeric, text) IS 'Migración 397: alta o cambio de una parada segura (coordenadas desde el link si no vienen).';
COMMENT ON FUNCTION tel.fn_baja_parada_segura(bigint, text) IS 'Migración 397: la parada deja de ser segura (con motivo). Se puede reactivar.';
COMMENT ON FUNCTION tel.fn_paradas_seguras() IS 'Migración 397: el listado de paradas seguras.';

-- Permisos: los mismos que la pantalla del horario de manejo (Gerencia, Operaciones, Telemetría y TI)
DO $g$
DECLARE r record; f text;
BEGIN
    IF to_regprocedure('tel.fn_fuera_horario()') IS NULL THEN
        RAISE EXCEPTION 'No está tel.fn_fuera_horario (migración 286): no se aplicó nada';
    END IF;
    FOREACH f IN ARRAY ARRAY['tel.fn_guardar_parada_segura(bigint,text,text,text,numeric,numeric,text)', 'tel.fn_baja_parada_segura(bigint,text)',
                             'tel.fn_reactivar_parada_segura(bigint)', 'tel.fn_paradas_seguras()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
        FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
                  WHERE p.oid = 'tel.fn_fuera_horario()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f::regprocedure, pg_get_userbyid(r.grantee));
        END LOOP;
    END LOOP;
END $g$;

-- ------------------------------------------------------------------ el listado (01/12/2026)
CREATE TEMP TABLE _l397 (pais char(2), nombre text, link text, latitud numeric, longitud numeric) ON COMMIT DROP;
INSERT INTO _l397 VALUES
    ('AR', 'YPF Desaguadero', 'https://maps.app.goo.gl/zGZxCcQShQZ72SrZA', -33.4125369, -67.1181074),
    ('AR', 'Shell Vicuña Mackenna', 'https://maps.app.goo.gl/VjLVFqy4fkHuAyoc7', -33.9290689, -64.4456302),
    ('AR', 'Shell Laboulaye', 'https://maps.app.goo.gl/uSnxwXjSiwnq7H4q8', NULL, NULL),
    ('AR', 'Shell Rufino', 'https://maps.app.goo.gl/XNhDrWxHk8pqu8A1A', NULL, NULL),
    ('AR', 'Shell La Carlota', 'https://maps.app.goo.gl/c1WtctUYZ51FhAXX6', -33.393756, -63.307628),
    ('AR', 'Puma Venado Tuerto', 'https://maps.app.goo.gl/LVoW8kJiR55dtNvK8', NULL, NULL),
    ('AR', 'Shell La Plata', 'https://maps.app.goo.gl/ZQiC7ajQKRtGYgQCA', NULL, NULL),
    ('AR', 'Ñacuñán', 'https://maps.app.goo.gl/2i85tcTUDdQKp2Lh6', NULL, NULL),
    ('AR', 'YPF General Alvear', 'https://maps.app.goo.gl/Q5Ug6t9udThruoMo8', NULL, NULL),
    ('AR', 'YPF Unión', 'https://maps.app.goo.gl/f6MQefDPErd6SP8a7', NULL, NULL),
    ('AR', 'Shell Realicó', 'https://maps.app.goo.gl/fSogqJ2aySGTD4oUA', NULL, NULL),
    ('AR', 'YPF General Villegas', 'https://maps.app.goo.gl/SUp3AUCiRmPrb5Zt8', NULL, NULL),
    ('AR', 'Puma Tandil', 'https://maps.app.goo.gl/WygBcgXk2DwJanhB9', -37.3124573, -59.1141563),
    ('AR', 'Sampacho', 'https://maps.app.goo.gl/4ZhPWmGqM1hvAAL69', NULL, NULL),
    ('AR', 'YPF Villa María', 'https://maps.app.goo.gl/RcYop6Q66nLSWxxe8', -32.4278246, -63.313821),
    ('AR', 'Marcos Juárez', 'https://maps.app.goo.gl/LGBaWUFJTAp4UuZj6', NULL, NULL),
    ('AR', 'Axion Zárate', 'https://maps.app.goo.gl/6XqkEAQHDeSeVmkq6', NULL, NULL),
    ('AR', 'YPF Chivilcoy', 'https://maps.app.goo.gl/h1aAkLeDpPcqyhAy6', NULL, NULL),
    ('AR', 'Shell Bragado', 'https://maps.app.goo.gl/dQhoKBhy4HqB8eqa8', NULL, NULL),
    ('AR', 'Axion Pehuajó', 'https://maps.app.goo.gl/Q9PBFGHvretyAj5D6', NULL, NULL),
    ('AR', 'YPF Trenque Lauquen', 'https://maps.app.goo.gl/vnkoiDefEHjB43CA8', NULL, NULL),
    ('AR', 'YPF Santa Rosa', 'https://maps.app.goo.gl/wYY88dd6EVBjksJV6', NULL, NULL),
    ('AR', 'YPF 25 de Mayo', 'https://maps.app.goo.gl/aRu7RqoeC2bkRiTA8', NULL, NULL),
    ('AR', 'Axion General Acha', 'https://maps.app.goo.gl/t5Y7BF7bUZmPF18z5', NULL, NULL),
    ('AR', 'Shell Centenario', 'https://maps.app.goo.gl/McTwkRztSnc31Y3y7', NULL, NULL),
    ('AR', 'YPF Cutral Có', 'https://maps.app.goo.gl/PhBVenJvPYumXNeT8', NULL, NULL),
    ('AR', 'YPF Las Lajas', 'https://maps.app.goo.gl/Zr6WKAoP1Yp6Kqst9', NULL, NULL),
    ('AR', 'Shell Ruta 14', 'https://maps.app.goo.gl/FB31Ue9vX25dGW1P9', NULL, NULL),
    ('AR', 'Shell Gualeguaychú', 'https://maps.app.goo.gl/APj77fu8qup7LVsAA', NULL, NULL),
    ('AR', 'Shell Santa Fe', 'https://maps.app.goo.gl/9CiVarWHWists8Eh8', NULL, NULL),
    ('AR', 'Shell Clucellas', 'https://maps.app.goo.gl/1o5T5Hf2viN8JHmA8', NULL, NULL),
    ('AR', 'Parador Manofe', 'https://maps.app.goo.gl/6jcY37LdLKwopfdx5', NULL, NULL),
    ('AR', 'Nexo Las Varas', 'https://maps.app.goo.gl/U2izY31Xwvb6MaxN6', NULL, NULL),
    ('AR', 'Las Varillas', 'https://maps.app.goo.gl/a5QAqkgSEECKm1o77', NULL, NULL),
    ('AR', 'YPF San Pedro', 'https://maps.app.goo.gl/FtgWg2CjW6Fgtqez5', NULL, NULL),
    ('AR', 'Peaje Carcarañá', 'https://maps.app.goo.gl/K9t17EoQCFXp4K6t6', NULL, NULL),
    ('AR', 'Voy Junín', 'https://maps.app.goo.gl/bxW2LPoLd3xoep6c6', NULL, NULL),
    ('AR', 'Shell Carmen de Areco', 'https://maps.app.goo.gl/BWDRqzFeg9HLMAz68', NULL, NULL),
    ('CL', 'P. Silva', 'https://maps.app.goo.gl/RjjQ253QYkgwLnAH7', NULL, NULL),
    ('CL', 'Shell La Futura', 'https://maps.app.goo.gl/V7F5edKojvSMUqNT8', NULL, NULL),
    ('CL', 'P. Lo Pinto', 'https://maps.app.goo.gl/MdSPywpeL6bJWnTFA', NULL, NULL),
    ('CL', 'La Naranja', 'https://maps.app.goo.gl/EwkmbSDGdkY3fNaW9', NULL, NULL),
    ('CL', 'Shell Ruta 68', 'https://maps.app.goo.gl/3QtLN1QRArxprzgo7', NULL, NULL),
    ('CL', 'Área de descanso', 'https://maps.app.goo.gl/X5sNvjAWmGCbE2Bj7', NULL, NULL),
    ('CL', 'Shell Victoria', 'https://maps.app.goo.gl/eu8VeJRtoBcjb2yJ6', NULL, NULL),
    ('CL', 'Copec Cabrero', 'https://maps.app.goo.gl/9udr8sFRpxjHSF8n6', NULL, NULL);

DO $c$
DECLARE r record; v_lat numeric; v_lng numeric; n_nuevas int := 0; n_link int := 0;
BEGIN
    FOR r IN SELECT * FROM _l397 x WHERE NOT EXISTS (SELECT 1 FROM tel.parada_segura p WHERE p.link = x.link) LOOP
        v_lat := r.latitud; v_lng := r.longitud;
        IF v_lat IS NULL THEN
            BEGIN
                SELECT x.latitud, x.longitud INTO v_lat, v_lng FROM tel.fn_coordenadas_link(r.link) x;
                IF v_lat IS NOT NULL THEN n_link := n_link + 1; END IF;
            EXCEPTION WHEN OTHERS THEN
                RAISE NOTICE 'No se pudo leer el link de %: %', r.nombre, SQLERRM;
            END;
        END IF;
        INSERT INTO tel.parada_segura (nombre, pais, link, latitud, longitud, notas)
        VALUES (r.nombre, r.pais, r.link, v_lat, v_lng, 'Listado inicial (01/12/2026)');
        n_nuevas := n_nuevas + 1;
    END LOOP;
    -- Si se vuelve a correr, prueba de nuevo con las que quedaron sin coordenadas
    FOR r IN SELECT p.id, p.link FROM tel.parada_segura p WHERE p.latitud IS NULL AND p.link IS NOT NULL LOOP
        BEGIN
            SELECT x.latitud, x.longitud INTO v_lat, v_lng FROM tel.fn_coordenadas_link(r.link) x;
            IF v_lat IS NOT NULL THEN
                UPDATE tel.parada_segura SET latitud = v_lat, longitud = v_lng, actualizado_en = now() WHERE id = r.id;
                n_link := n_link + 1;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END LOOP;
    RAISE NOTICE 'Paradas nuevas: % (coordenadas leídas del link: %)', n_nuevas, n_link;
END $c$;

COMMIT;

SELECT CASE WHEN latitud IS NULL THEN '⚠ SIN COORDENADAS: cargalas a mano' ELSE 'ok' END AS estado,
       pais, nombre, latitud, longitud, link
  FROM tel.parada_segura
 ORDER BY latitud IS NOT NULL, pais, nombre;
