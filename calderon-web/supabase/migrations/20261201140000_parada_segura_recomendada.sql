-- =====================================================================================
-- Migración 398 · Paradas seguras (2.ª parte): la parada recomendada para pasar la noche
-- =====================================================================================
-- Pedido (01/12/2026): que el sistema mire la ruta del chofer y, si pasa por una parada segura a la que llega entre las 22 y
-- las 23, se la recomiende. Telemetría la confirma; sin confirmación igual le llega al chofer.
--
-- Decisiones del usuario:
--   · la parada a la que llega entre las 22 y las 23 (si no hay, la última antes de las 22);
--   · a las 19 Telemetría ve la sugerida de cada camión en viaje y la confirma o elige otra; a las 20 le llega al chofer,
--     con o sin confirmación; se recalcula si se atrasa.
--
-- Cómo se calcula (tel.fn_candidatas_parada):
--   · la ruta: la actual del chofer (ops.fn_rutas_de_chofer: la en curso o la primera pendiente) con su camino por las rutas (tel.ruta_camino, OSRM);
--   · dónde está: la última posición del GPS (tel.lectura, de la última hora);
--   · qué paradas: las activas a menos de tel.parada_distancia_km (3 km) del camino y más adelante que el camión;
--   · a qué hora llega: los km que faltan por el camino ÷ la velocidad media de las últimas 3 horas (entre 45 y 80 km/h;
--     sin datos, tel.parada_kmh = 60).
-- La tarea paradas_noche corre cada 15 minutos de 19 a 23 (hora de Mendoza):
--   · arma o actualiza la recomendación de cada camión que circula (no la de los habilitados a circular esa noche);
--   · la primera vez de la noche avisa a Telemetría;
--   · desde las 20 le manda la parada al chofer, y otra vez si cambia.
-- Lo que decide Telemetría (confirmar o elegir otra) no lo pisa el recálculo.
-- No cambia web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regclass('tel.parada_segura') IS NULL THEN RAISE EXCEPTION 'Falta la migración 397 (paradas seguras): no se aplicó nada'; END IF;
    IF to_regprocedure('ops.fn_rutas_de_chofer(bigint)') IS NULL OR to_regclass('tel.ruta_camino') IS NULL THEN
        RAISE EXCEPTION 'Faltan las rutas de los choferes (ops.fn_rutas_de_chofer o tel.ruta_camino): no se aplicó nada';
    END IF;
    IF to_regprocedure('tel.fn_fuera_horario()') IS NULL OR to_regprocedure('tel.fn_hora_parametro(text,time)') IS NULL THEN
        RAISE EXCEPTION 'Falta el horario de manejo (tel.fn_fuera_horario o tel.fn_hora_parametro): no se aplicó nada';
    END IF;
    IF (SELECT count(DISTINCT n.nspname || '.' || p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE (n.nspname, p.proname) IN (('tel', 'fn_chofer_en'), ('tel', 'fn_km_gps'), ('ops', 'fn_avisar'), ('ops', 'fn_rol_acta'))) < 4 THEN
        RAISE EXCEPTION 'Faltan tel.fn_chofer_en, tel.fn_km_gps, ops.fn_avisar u ops.fn_rol_acta: no se aplicó nada';
    END IF;
END $v$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.c, x.v::jsonb, x.d FROM (VALUES
    ('tel.paradas_activo', 'true', 'Migración 398: recomendar la parada segura para pasar la noche (true/false).'),
    ('tel.parada_distancia_km', '3', 'Migración 398: a cuántos km del camino de la ruta puede estar una parada segura para recomendarla.'),
    ('tel.parada_kmh', '60', 'Migración 398: velocidad media para estimar la llegada cuando no hay datos del GPS de las últimas horas.'),
    ('tel.parada_desde', '"19:00"', 'Migración 398: desde esta hora (Mendoza) se sugiere la parada y la ve Telemetría.'),
    ('tel.parada_chofer_desde', '"20:00"', 'Migración 398: desde esta hora (Mendoza) la parada le llega al chofer, confirmada o no.')
) x(c, v, d)
WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.c);

CREATE TABLE IF NOT EXISTS tel.parada_noche (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    camion_id        bigint NOT NULL,
    chofer_id        bigint,
    noche            date   NOT NULL,
    ruta_id          bigint,
    sugerida_id      bigint REFERENCES tel.parada_segura (id),
    parada_id        bigint REFERENCES tel.parada_segura (id),
    eta              timestamptz,
    km_hasta         numeric(8,1),
    estado           text   NOT NULL DEFAULT 'sugerida' CHECK (estado IN ('sugerida', 'confirmada', 'cambiada', 'sin_parada')),
    decidido_por     bigint,
    decidido_en      timestamptz,
    motivo           text,
    enviada_parada_id bigint,
    enviada_en       timestamptz,
    calculado_en     timestamptz NOT NULL DEFAULT now(),
    detalle          jsonb,
    UNIQUE (camion_id, noche)
);
COMMENT ON TABLE tel.parada_noche IS
    'Migración 398: la parada segura recomendada a cada camión para pasar la noche (sugerida por el sistema, confirmada o cambiada por Telemetría, y lo que se le mandó al chofer).';
REVOKE ALL ON tel.parada_noche FROM PUBLIC;

-- ------------------------------------------------------------------ las paradas que le quedan en el camino, con la hora de llegada
CREATE OR REPLACE FUNCTION tel.fn_candidatas_parada(p_camion bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    v_chofer bigint; ru record; k tel.ruta_camino%ROWTYPE; l record; g extensions.geometry; v_pos extensions.geometry;
    v_f0 float8; v_total numeric; v_lejos numeric; v_kmh numeric; v_km3 numeric; v_cand jsonb;
    v_dist numeric := ref.fn_parametro_num('tel.parada_distancia_km', 3);
BEGIN
    v_chofer := tel.fn_chofer_en(p_camion, now());
    IF v_chofer IS NULL THEN RETURN jsonb_build_object('motivo', 'El camión no tiene chofer'); END IF;
    -- La ruta actual: la que está en curso; si no hay, la primera que no está hecha (mismo orden que el mapa, 385)
    SELECT o.* INTO ru
      FROM jsonb_array_elements(ops.fn_rutas_de_chofer(v_chofer)) WITH ORDINALITY t(x, n)
      JOIN ops.operacion_ruta o ON o.id = (t.x ->> 'id')::bigint
     WHERE t.x ->> 'estado' <> 'hecha'
     ORDER BY (t.x ->> 'estado' = 'en_curso') DESC, t.n
     LIMIT 1;
    IF ru.id IS NULL THEN RETURN jsonb_build_object('chofer_id', v_chofer, 'motivo', 'El chofer no tiene una ruta asignada'); END IF;
    SELECT * INTO k FROM tel.ruta_camino WHERE ruta_id = ru.id AND camino IS NOT NULL AND huella = md5(ru.puntos::text);
    IF k.ruta_id IS NULL THEN RETURN jsonb_build_object('chofer_id', v_chofer, 'ruta_id', ru.id, 'motivo', 'La ruta todavía no tiene el camino calculado'); END IF;
    SELECT x.ts, x.latitud, x.longitud INTO l FROM tel.lectura x
     WHERE x.camion_id = p_camion AND x.ts > now() - interval '1 hour' AND x.ts <= now() + interval '5 minutes'
       AND x.latitud IS NOT NULL AND x.longitud IS NOT NULL AND coalesce(x.calidad, 1) > 0
     ORDER BY x.ts DESC LIMIT 1;
    IF l.ts IS NULL THEN RETURN jsonb_build_object('chofer_id', v_chofer, 'ruta_id', ru.id, 'motivo', 'Sin posición del GPS en la última hora'); END IF;

    g := k.camino::extensions.geometry;
    v_pos := extensions.ST_SetSRID(extensions.ST_MakePoint(l.longitud, l.latitud), 4326);
    v_f0 := extensions.ST_LineLocatePoint(g, v_pos);
    v_total := coalesce(k.km, extensions.ST_Length(k.camino) / 1000);
    v_lejos := round((extensions.ST_Distance(k.camino, v_pos::extensions.geography) / 1000)::numeric, 1);
    -- Velocidad media de las últimas 3 horas (incluye paradas cortas), entre 45 y 80 km/h
    v_km3 := tel.fn_km_gps(p_camion, now() - interval '3 hours', now());
    v_kmh := CASE WHEN v_km3 IS NULL OR v_km3 / 3 < 20 THEN ref.fn_parametro_num('tel.parada_kmh', 60)
                  ELSE least(greatest(round(v_km3 / 3), 45), 80) END;

    SELECT coalesce(jsonb_agg(jsonb_build_object('parada_id', c.id, 'nombre', c.nombre, 'link', c.link,
                                                 'km', c.km, 'a_ruta_km', c.a_ruta, 'eta', l.ts + make_interval(secs => c.km / v_kmh * 3600))
                              ORDER BY c.km), '[]'::jsonb)
      INTO v_cand
      FROM (SELECT p.id, p.nombre, p.link,
                   round(((extensions.ST_LineLocatePoint(g, extensions.ST_SetSRID(extensions.ST_MakePoint(p.longitud, p.latitud), 4326)) - v_f0) * v_total)::numeric, 1) AS km,
                   round((extensions.ST_Distance(k.camino, extensions.ST_SetSRID(extensions.ST_MakePoint(p.longitud, p.latitud), 4326)::extensions.geography) / 1000)::numeric, 1) AS a_ruta
              FROM tel.parada_segura p
             WHERE p.activa AND p.latitud IS NOT NULL
               AND extensions.ST_DWithin(k.camino, extensions.ST_SetSRID(extensions.ST_MakePoint(p.longitud, p.latitud), 4326)::extensions.geography, v_dist * 1000)) c
     WHERE c.km > 1;

    RETURN jsonb_build_object('chofer_id', v_chofer, 'ruta_id', ru.id, 'posicion_ts', l.ts, 'kmh', v_kmh, 'lejos_ruta_km', v_lejos,
                              'km_ruta', round(v_total, 1), 'avance_pct', round((v_f0 * 100)::numeric, 1), 'candidatas', v_cand,
                              'motivo', CASE WHEN v_lejos > 20 THEN 'El camión está a ' || v_lejos || ' km de la ruta asignada' END);
END $f$;
COMMENT ON FUNCTION tel.fn_candidatas_parada(bigint) IS 'Migración 398: paradas seguras activas sobre el camino que le falta al camión, con los km y la hora estimada de llegada.';
REVOKE ALL ON FUNCTION tel.fn_candidatas_parada(bigint) FROM PUBLIC;

-- La mejor: la última a la que llega entre el fin del horario (22) y el tope (23); si no hay, la última antes de las 22
CREATE OR REPLACE FUNCTION tel.fn_elegir_parada(p_candidatas jsonb, p_noche date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    WITH c AS (SELECT x, (x ->> 'eta')::timestamptz AS eta FROM jsonb_array_elements(coalesce(p_candidatas, '[]'::jsonb)) x),
    w AS (SELECT (p_noche + tel.fn_hora_parametro('tel.horario_manejo_hasta', '22:00')) AT TIME ZONE 'America/Argentina/Mendoza' AS fin,
                 (p_noche + tel.fn_hora_parametro('tel.horario_tope', '23:00')) AT TIME ZONE 'America/Argentina/Mendoza' AS tope)
    SELECT coalesce(
        (SELECT c.x FROM c, w WHERE c.eta >= w.fin AND c.eta <= w.tope ORDER BY c.eta DESC LIMIT 1),
        (SELECT c.x FROM c, w WHERE c.eta < w.fin AND c.eta >= now() ORDER BY c.eta DESC LIMIT 1))
$f$;
REVOKE ALL ON FUNCTION tel.fn_elegir_parada(jsonb, date) FROM PUBLIC;

-- ------------------------------------------------------------------ mandarle la parada al chofer
CREATE OR REPLACE FUNCTION tel.fn_enviar_parada_noche(p_id bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE n tel.parada_noche%ROWTYPE; p tel.parada_segura%ROWTYPE; v_desde text;
BEGIN
    SELECT * INTO n FROM tel.parada_noche WHERE id = p_id FOR UPDATE;
    IF n.parada_id IS NULL OR n.chofer_id IS NULL OR n.enviada_parada_id IS NOT DISTINCT FROM n.parada_id THEN RETURN false; END IF;
    SELECT * INTO p FROM tel.parada_segura WHERE id = n.parada_id;
    v_desde := to_char(tel.fn_hora_parametro('tel.horario_manejo_desde', '05:30'), 'FMHH24:MI');
    PERFORM ops.fn_avisar(
        ARRAY(SELECT u.id FROM seg.usuario u WHERE u.chofer_id = n.chofer_id AND u.activo),
        'parada_noche:' || n.id || ':' || n.parada_id,
        'Parada segura para esta noche: ' || p.nombre,
        p.nombre || coalesce(' (a unos ' || round(n.km_hasta) || ' km' || coalesce(', llegás cerca de las ' || to_char(n.eta AT TIME ZONE 'America/Argentina/Mendoza', 'HH24:MI'), '') || ')', '')
            || ' es una parada segura donde podés pasar la noche. Te recomiendo que estaciones allí; mañana a las ' || v_desde || ' podés volver a conducir.',
        coalesce(p.link, '/mi-viaje'), false);
    UPDATE tel.parada_noche SET enviada_parada_id = n.parada_id, enviada_en = now() WHERE id = n.id;
    RETURN true;
END $f$;
REVOKE ALL ON FUNCTION tel.fn_enviar_parada_noche(bigint) FROM PUBLIC;

-- ------------------------------------------------------------------ la tarea de cada 15 minutos
CREATE OR REPLACE FUNCTION tel.fn_paradas_noche_ciclo()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    v_local timestamp := now() AT TIME ZONE 'America/Argentina/Mendoza';
    v_noche date := (now() AT TIME ZONE 'America/Argentina/Mendoza')::date;
    v_desde time := tel.fn_hora_parametro('tel.parada_desde', '19:00');
    v_chofer_desde time := tel.fn_hora_parametro('tel.parada_chofer_desde', '20:00');
    v_tope time := tel.fn_hora_parametro('tel.horario_tope', '23:00');
    r record; c jsonb; b jsonb; n tel.parada_noche%ROWTYPE; v_cant int := 0; v_nuevas int := 0; v_cam jsonb;
BEGIN
    IF ref.fn_parametro_texto('tel.paradas_activo', 'true') <> 'true' THEN RETURN 0; END IF;
    IF v_local::time < v_desde OR v_local::time >= v_tope THEN RETURN 0; END IF;

    -- Los camiones que circularon en la última hora y no están habilitados a circular esta noche
    FOR r IN SELECT DISTINCT l.camion_id FROM tel.lectura l JOIN mae.camion m ON m.id = l.camion_id AND m.eliminado_en IS NULL
              WHERE l.ts > now() - interval '1 hour' AND l.velocidad_kmh > 10
                AND NOT EXISTS (SELECT 1 FROM tel.habilitacion_horario h WHERE h.camion_id = l.camion_id AND h.noche = v_noche AND h.anulada_en IS NULL) LOOP
        BEGIN
            c := tel.fn_candidatas_parada(r.camion_id);
            IF c ->> 'ruta_id' IS NULL AND NOT EXISTS (SELECT 1 FROM tel.parada_noche WHERE camion_id = r.camion_id AND noche = v_noche) THEN
                CONTINUE;   -- sin chofer o sin ruta: no hay nada que recomendar
            END IF;
            b := CASE WHEN c ->> 'motivo' IS NULL THEN tel.fn_elegir_parada(c -> 'candidatas', v_noche) END;
            SELECT * INTO n FROM tel.parada_noche WHERE camion_id = r.camion_id AND noche = v_noche FOR UPDATE;
            IF n.id IS NULL THEN
                INSERT INTO tel.parada_noche (camion_id, chofer_id, noche, ruta_id, sugerida_id, parada_id, eta, km_hasta, estado, detalle)
                VALUES (r.camion_id, (c ->> 'chofer_id')::bigint, v_noche, (c ->> 'ruta_id')::bigint, (b ->> 'parada_id')::bigint, (b ->> 'parada_id')::bigint,
                        (b ->> 'eta')::timestamptz, (b ->> 'km')::numeric, CASE WHEN b IS NULL THEN 'sin_parada' ELSE 'sugerida' END, c)
                RETURNING * INTO n;
                v_nuevas := v_nuevas + 1;
            ELSIF n.estado IN ('confirmada', 'cambiada') THEN
                -- Lo decidido por Telemetría queda; solo se actualiza la distancia y la hora de llegada a esa parada
                SELECT x INTO b FROM jsonb_array_elements(c -> 'candidatas') x WHERE (x ->> 'parada_id')::bigint = n.parada_id;
                UPDATE tel.parada_noche SET eta = coalesce((b ->> 'eta')::timestamptz, eta), km_hasta = coalesce((b ->> 'km')::numeric, km_hasta),
                       chofer_id = coalesce((c ->> 'chofer_id')::bigint, chofer_id), calculado_en = now(), detalle = c
                 WHERE id = n.id RETURNING * INTO n;
            ELSE
                UPDATE tel.parada_noche
                   SET chofer_id = coalesce((c ->> 'chofer_id')::bigint, chofer_id), ruta_id = coalesce((c ->> 'ruta_id')::bigint, ruta_id),
                       sugerida_id = (b ->> 'parada_id')::bigint, parada_id = (b ->> 'parada_id')::bigint,
                       eta = (b ->> 'eta')::timestamptz, km_hasta = (b ->> 'km')::numeric,
                       estado = CASE WHEN b IS NULL THEN 'sin_parada' ELSE 'sugerida' END, calculado_en = now(), detalle = c
                 WHERE id = n.id RETURNING * INTO n;
            END IF;
            -- Desde las 20: al chofer (y otra vez si cambió la parada)
            IF v_local::time >= v_chofer_desde AND tel.fn_enviar_parada_noche(n.id) THEN v_cant := v_cant + 1; END IF;
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'Parada de la noche del camión %: %', r.camion_id, SQLERRM;
        END;
        n := NULL;
    END LOOP;

    -- La primera vez de la noche: aviso a Telemetría
    IF v_nuevas > 0 THEN
        PERFORM ops.fn_avisar(
            ARRAY(SELECT DISTINCT ur.usuario_id FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id AND u.activo WHERE ur.rol_codigo = 'analista_control'),
            'paradas_noche:' || v_noche, 'Paradas seguras para esta noche',
            (SELECT count(*) FROM tel.parada_noche WHERE noche = v_noche AND parada_id IS NOT NULL) || ' camión(es) con parada sugerida. Confirmalas o cambialas antes de las '
                || to_char(v_chofer_desde, 'FMHH24:MI') || ' en Seguimiento de viajes: a esa hora le llegan al chofer.',
            '/telemetria/seguimiento', false);
    END IF;
    RETURN v_cant;
END $f$;
COMMENT ON FUNCTION tel.fn_paradas_noche_ciclo() IS 'Migración 398: cada 15 minutos de 19 a 23 (Mendoza) recomienda la parada segura de cada camión que circula, avisa a Telemetría y desde las 20 al chofer.';
REVOKE ALL ON FUNCTION tel.fn_paradas_noche_ciclo() FROM PUBLIC;

-- ------------------------------------------------------------------ lo que ve Telemetría y lo que decide
CREATE OR REPLACE FUNCTION tel.fn_paradas_noche()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    WITH v AS (SELECT (now() AT TIME ZONE 'America/Argentina/Mendoza')::date AS noche)
    SELECT jsonb_build_object(
        'noche', v.noche,
        'desde', to_char(tel.fn_hora_parametro('tel.parada_desde', '19:00'), 'FMHH24:MI'),
        'chofer_desde', to_char(tel.fn_hora_parametro('tel.parada_chofer_desde', '20:00'), 'FMHH24:MI'),
        'puede_decidir', ops.fn_rol_acta(ARRAY['gerencia', 'operaciones', 'analista_control', 'ti']),
        'filas', coalesce((SELECT jsonb_agg(jsonb_build_object(
                     'id', n.id, 'camion_id', n.camion_id, 'patente', m.patente, 'chofer', ops.fn_nombre_chofer(n.chofer_id),
                     'estado', n.estado, 'eta', n.eta, 'km', n.km_hasta,
                     'parada', CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('id', p.id, 'nombre', p.nombre, 'link', p.link) END,
                     'sugerida', s.nombre, 'motivo', n.motivo, 'decidido_en', n.decidido_en,
                     'enviada', n.enviada_parada_id IS NOT NULL AND n.enviada_parada_id = n.parada_id, 'enviada_en', n.enviada_en,
                     'aviso', n.detalle ->> 'motivo', 'kmh', n.detalle -> 'kmh', 'candidatas', coalesce(n.detalle -> 'candidatas', '[]'::jsonb))
                   ORDER BY m.patente)
                   FROM tel.parada_noche n JOIN mae.camion m ON m.id = n.camion_id
                   LEFT JOIN tel.parada_segura p ON p.id = n.parada_id
                   LEFT JOIN tel.parada_segura s ON s.id = n.sugerida_id
                  WHERE n.noche = v.noche), '[]'::jsonb))
      FROM v
$f$;

CREATE OR REPLACE FUNCTION tel.fn_decidir_parada_noche(p_id bigint, p_parada bigint DEFAULT NULL, p_motivo text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE n tel.parada_noche%ROWTYPE; b jsonb; v_enviada boolean := false;
BEGIN
    IF NOT ops.fn_rol_acta(ARRAY['gerencia', 'operaciones', 'analista_control', 'ti']) THEN
        RAISE EXCEPTION 'La parada de la noche la confirman Telemetría, Operaciones, Gerencia o TI' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO n FROM tel.parada_noche WHERE id = p_id FOR UPDATE;
    IF n.id IS NULL THEN RAISE EXCEPTION 'No existe esa recomendación' USING ERRCODE = 'P0002'; END IF;
    IF n.noche < (now() AT TIME ZONE 'America/Argentina/Mendoza')::date THEN RAISE EXCEPTION 'Es de una noche que ya pasó' USING ERRCODE = '55000'; END IF;
    IF p_parada IS NULL OR p_parada = n.sugerida_id THEN
        IF n.sugerida_id IS NULL THEN RAISE EXCEPTION 'No hay una parada sugerida: elegí una' USING ERRCODE = '22023'; END IF;
        UPDATE tel.parada_noche SET parada_id = sugerida_id, estado = 'confirmada', decidido_por = aud.fn_usuario_actual(), decidido_en = now(),
               motivo = nullif(btrim(p_motivo), '')
         WHERE id = n.id;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM tel.parada_segura WHERE id = p_parada AND activa AND latitud IS NOT NULL) THEN
            RAISE EXCEPTION 'Esa parada no existe o no está activa' USING ERRCODE = '22023';
        END IF;
        SELECT x INTO b FROM jsonb_array_elements(coalesce(n.detalle -> 'candidatas', '[]'::jsonb)) x WHERE (x ->> 'parada_id')::bigint = p_parada;
        UPDATE tel.parada_noche SET parada_id = p_parada, estado = 'cambiada', decidido_por = aud.fn_usuario_actual(), decidido_en = now(),
               motivo = nullif(btrim(p_motivo), ''), eta = (b ->> 'eta')::timestamptz, km_hasta = (b ->> 'km')::numeric
         WHERE id = n.id;
    END IF;
    -- Si ya es la hora del chofer, le llega ahora
    IF (now() AT TIME ZONE 'America/Argentina/Mendoza')::time >= tel.fn_hora_parametro('tel.parada_chofer_desde', '20:00') THEN
        v_enviada := tel.fn_enviar_parada_noche(n.id);
    END IF;
    RETURN jsonb_build_object('id', n.id, 'enviada', v_enviada);
END $f$;

COMMENT ON FUNCTION tel.fn_paradas_noche() IS 'Migración 398: las paradas recomendadas de esta noche, para Telemetría.';
COMMENT ON FUNCTION tel.fn_decidir_parada_noche(bigint, bigint, text) IS 'Migración 398: Telemetría confirma la sugerida (sin parada) o elige otra.';

DO $g$
DECLARE r record; f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['tel.fn_paradas_noche()', 'tel.fn_decidir_parada_noche(bigint,bigint,text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
        FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
                  WHERE p.oid = 'tel.fn_fuera_horario()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f::regprocedure, pg_get_userbyid(r.grantee));
        END LOOP;
    END LOOP;
END $g$;

-- La tarea: cada 15 minutos (la función mira la hora de Mendoza y solo trabaja de 19 a 23)
DO $c$
BEGIN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'paradas_noche';
    PERFORM cron.schedule('paradas_noche', '*/15 * * * *', 'SELECT tel.fn_paradas_noche_ciclo()');
END $c$;

COMMIT;

-- Cómo daría hoy, camión por camión (solo lee: no guarda ni manda nada)
SELECT m.patente,
       coalesce(c ->> 'motivo', CASE WHEN jsonb_array_length(c -> 'candidatas') = 0 THEN 'Sin paradas seguras sobre lo que le falta de la ruta' END) AS aviso,
       c ->> 'kmh' AS kmh, c ->> 'km_ruta' AS km_ruta, c ->> 'avance_pct' AS avance_pct,
       (SELECT string_agg(format('%s (%s km, %s)', x ->> 'nombre', x ->> 'km', to_char((x ->> 'eta')::timestamptz AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI')), ' · ')
          FROM jsonb_array_elements(c -> 'candidatas') x) AS paradas_en_el_camino
  FROM (SELECT DISTINCT l.camion_id FROM tel.lectura l WHERE l.ts > now() - interval '1 hour') q
  JOIN mae.camion m ON m.id = q.camion_id
  CROSS JOIN LATERAL tel.fn_candidatas_parada(q.camion_id) c
 ORDER BY m.patente;
