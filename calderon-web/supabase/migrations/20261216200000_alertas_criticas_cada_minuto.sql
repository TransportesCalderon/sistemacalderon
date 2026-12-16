-- =====================================================================================
-- Migración 478 · Alertas críticas: el aviso se repite cada minuto hasta que alguien toca «Me encargo»
-- =====================================================================================
-- Pedido (16/12/2026): si un chofer se pierde (desvío de la ruta asignada), la alerta es crítica y el aviso se repite
-- cada minuto hasta que el encargado abra la app y toque que se está encargando.
--
-- Decisiones del usuario:
--   · Críticas: desvío de la ruta asignada (DESVIO_RUTA), baja de combustible con el camión detenido
--     (DETENIDO_CON_DESCENSO), exceso de velocidad grave en zona de montaña (EXCESO_VELOCIDAD_ZONA con gravedad alta:
--     20 km/h o más sobre el máximo) y circular después de las 23 sin permiso (regla nueva FUERA_HORARIO).
--   · Le llega a toda Telemetría (rol analista_control). El primero que toca «Me encargo» corta la repetición para todos.
--   · Si a los 10 minutos nadie la tomó, sigue repitiéndose y le llega también a Gerencia.
--   · Las 24 horas.
--
-- Qué hace:
--   · ana.alerta_critica: una fila por alerta crítica (cuántos avisos, desde cuándo avisa a Gerencia, quién la tomó).
--   · tg_60_critica (AFTER INSERT en ana.alerta): si la alerta es crítica, la anota y avisa en el momento.
--   · ana.fn_avisar_criticas(): tarea «alertas_criticas» cada minuto. Repite el aviso urgente a Telemetría (y a Gerencia
--     después de 10 minutos). Deja de avisar cuando alguien tocó «Me encargo», cuando la alerta ya no está «nueva»
--     (alguien la tomó desde Alertas con «La reviso yo» o la cerró) o a las 12 horas sin respuesta.
--   · ana.fn_me_encargo(alerta): «Me encargo» desde el teléfono o la web. Pueden Telemetría, Gerencia, Adm. de
--     combustible y TI. Si la persona puede revisar alertas, además la toma (queda «en revisión» a su nombre).
--   · ana.fn_criticas_pendientes(): las críticas sin tomar que le tocan a quien entra (para la ventana de la web).
--   · Regla nueva FUERA_HORARIO (copia de la ficha de DESVIO_RUTA): cuando tel.fn_marcar_infracciones_horario marca
--     una infracción (después de las 23 o antes de las 5:30 sin permiso), se crea una alerta crítica.
--   · Parámetros: ana.criticas_activo (true), ana.criticas_minutos_gerencia (10), ana.criticas_horas_max (12),
--     ana.criticas_reglas (qué reglas son críticas y con qué gravedad mínima).
-- Para apagar todo: UPDATE ref.parametro SET valor = 'false' WHERE codigo = 'ana.criticas_activo';
--
-- Va en dos partes para no trabarse con la app (como la 475): 1) tablas, funciones y disparadores, con lock_timeout;
-- 2) tarea programada y resumen. Si da «lock timeout» o «deadlock», se vuelve a correr: se puede correr más de una vez.
-- =====================================================================================

-- ===================================== PARTE 1 =====================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1) Parámetros -----------------------------------------------------------------------
INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor, x.descripcion
  FROM (VALUES
    ('ana.criticas_activo', 'true'::jsonb, 'Migración 478: alertas críticas con aviso cada minuto hasta que alguien toca «Me encargo»'),
    ('ana.criticas_minutos_gerencia', '10'::jsonb, 'Migración 478: minutos sin que nadie la tome para avisar también a Gerencia'),
    ('ana.criticas_horas_max', '12'::jsonb, 'Migración 478: horas máximas repitiendo el aviso de una alerta crítica'),
    ('ana.criticas_reglas', '{"DESVIO_RUTA": "baja", "DETENIDO_CON_DESCENSO": "baja", "EXCESO_VELOCIDAD_ZONA": "alta", "FUERA_HORARIO": "baja"}'::jsonb,
     'Migración 478: reglas críticas y la gravedad mínima de la alerta para que lo sea')
  ) AS x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

CREATE OR REPLACE FUNCTION ana.fn_criticas_param(p_codigo text, p_defecto jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((SELECT p.valor FROM ref.parametro p WHERE p.codigo = p_codigo AND p.eliminado_en IS NULL LIMIT 1), p_defecto);
$function$;

-- ¿La alerta de esta regla y gravedad es crítica?
CREATE OR REPLACE FUNCTION ana.fn_es_critica(p_regla text, p_severidad text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((ana.fn_criticas_param('ana.criticas_activo', 'true') #>> '{}')::boolean, true)
       AND (ana.fn_criticas_param('ana.criticas_reglas', '{}') ? p_regla)
       AND (CASE coalesce(p_severidad, 'baja') WHEN 'alta' THEN 3 WHEN 'media' THEN 2 ELSE 1 END)
           >= (CASE coalesce(ana.fn_criticas_param('ana.criticas_reglas', '{}') ->> p_regla, 'baja') WHEN 'alta' THEN 3 WHEN 'media' THEN 2 ELSE 1 END);
$function$;

-- 2) Tabla ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ana.alerta_critica (
    alerta_id       bigint PRIMARY KEY REFERENCES ana.alerta(id),
    regla_codigo    text NOT NULL,
    desde           timestamptz NOT NULL DEFAULT now(),
    avisos          integer NOT NULL DEFAULT 0,
    ultimo_aviso_en timestamptz,
    gerencia_desde  timestamptz,
    tomada_por      bigint,
    tomada_en       timestamptz,
    terminada_en    timestamptz,
    fin_motivo      text
);
CREATE INDEX IF NOT EXISTS ix_alerta_critica_abierta ON ana.alerta_critica (desde) WHERE terminada_en IS NULL;
COMMENT ON TABLE ana.alerta_critica IS
    'Migración 478: alertas críticas. Mientras terminada_en es NULL, el aviso urgente se repite cada minuto.';

-- 3) Avisar una alerta crítica (una vez) ------------------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_avisar_critica(p_alerta bigint)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE k ana.alerta_critica%ROWTYPE; a record; v_dest bigint[]; v_ger boolean; v_tit text; v_txt text; v_min int;
BEGIN
    SELECT * INTO k FROM ana.alerta_critica WHERE alerta_id = p_alerta FOR UPDATE;
    IF k.alerta_id IS NULL OR k.terminada_en IS NOT NULL THEN RETURN 0; END IF;

    SELECT al.id, al.estado, al.camion_id, al.chofer_id, al.valor_observado, al.unidad, al.evidencia, al.ocurrio_desde,
           r.nombre, m.patente
      INTO a
      FROM ana.alerta al JOIN ana.regla_anomalia r ON r.id = al.regla_id LEFT JOIN mae.camion m ON m.id = al.camion_id
     WHERE al.id = p_alerta;

    -- ¿Sigue haciendo falta avisar?
    IF a.id IS NULL OR a.estado <> 'nueva' THEN
        UPDATE ana.alerta_critica SET terminada_en = now(),
               fin_motivo = CASE WHEN a.estado = 'en_revision' THEN 'la tomaron desde Alertas' ELSE 'se cerró' END
         WHERE alerta_id = p_alerta;
        RETURN 0;
    END IF;
    IF k.desde < now() - make_interval(hours => coalesce((ana.fn_criticas_param('ana.criticas_horas_max', '12') #>> '{}')::int, 12)) THEN
        UPDATE ana.alerta_critica SET terminada_en = now(), fin_motivo = 'nadie la tomó: se dejó de repetir' WHERE alerta_id = p_alerta;
        RETURN 0;
    END IF;

    v_min := floor(extract(epoch FROM now() - k.desde) / 60);
    v_ger := k.gerencia_desde IS NOT NULL
          OR v_min >= coalesce((ana.fn_criticas_param('ana.criticas_minutos_gerencia', '10') #>> '{}')::int, 10);

    SELECT array_agg(DISTINCT r.usuario_id) INTO v_dest
      FROM seg.usuario_rol r JOIN seg.usuario u ON u.id = r.usuario_id
     WHERE u.activo AND (r.rol_codigo = 'analista_control' OR (v_ger AND r.rol_codigo = 'gerencia'));

    v_tit := 'ALERTA CRÍTICA · ' || coalesce(a.nombre, k.regla_codigo) || coalesce(' · ' || a.patente, '');
    v_txt := concat_ws(' · ',
        nullif(ops.fn_nombre_chofer(a.chofer_id), ''),
        CASE k.regla_codigo
            WHEN 'DESVIO_RUTA' THEN format('a %s km de la ruta', replace(round(coalesce(a.valor_observado, 0), 1)::text, '.', ','))
                                    || coalesce(' (Op. ' || (a.evidencia ->> 'numero_operacion') || ')', '')
            WHEN 'DETENIDO_CON_DESCENSO' THEN format('bajaron %s L con el camión detenido', round(coalesce(a.valor_observado, 0)))
            WHEN 'EXCESO_VELOCIDAD_ZONA' THEN format('%s km/h en zona de montaña', round(coalesce(a.valor_observado, 0)))
            WHEN 'FUERA_HORARIO' THEN 'circulando fuera de horario sin permiso'
            ELSE NULL END,
        CASE WHEN v_min >= 1 THEN format('hace %s min', v_min) END)
        || E'\nTocá «Me encargo» para que deje de sonar.'
        || CASE WHEN v_ger AND k.gerencia_desde IS NULL THEN E'\nNadie la tomó todavía: avisa también a Gerencia.' ELSE '' END;

    IF v_dest IS NOT NULL THEN
        PERFORM ops.fn_avisar(v_dest, format('critica:%s:%s', p_alerta, k.avisos + 1), v_tit, v_txt,
                              format('/anomalias/alertas?critica=%s', p_alerta), true);
    END IF;
    UPDATE ana.alerta_critica
       SET avisos = avisos + 1, ultimo_aviso_en = now(),
           gerencia_desde = CASE WHEN v_ger THEN coalesce(gerencia_desde, now()) END
     WHERE alerta_id = p_alerta;
    RETURN coalesce(array_length(v_dest, 1), 0);
END $function$;
REVOKE ALL ON FUNCTION ana.fn_avisar_critica(bigint) FROM PUBLIC;

-- 4) Cada minuto: repetir las que nadie tomó ---------------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_avisar_criticas()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE k record; n_alertas int := 0; n_dest int := 0; v int;
BEGIN
    IF NOT coalesce((ana.fn_criticas_param('ana.criticas_activo', 'true') #>> '{}')::boolean, true) THEN
        RETURN jsonb_build_object('activo', false);
    END IF;
    FOR k IN SELECT alerta_id FROM ana.alerta_critica
              WHERE terminada_en IS NULL AND (ultimo_aviso_en IS NULL OR ultimo_aviso_en <= now() - interval '50 seconds')
              ORDER BY desde LOOP
        BEGIN
            v := ana.fn_avisar_critica(k.alerta_id);
            IF v > 0 THEN n_alertas := n_alertas + 1; n_dest := n_dest + v; END IF;
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'Alerta crítica %: no se pudo avisar: %', k.alerta_id, SQLERRM;
        END;
    END LOOP;
    RETURN jsonb_build_object('activo', true, 'alertas_avisadas', n_alertas, 'avisos', n_dest);
END $function$;
REVOKE ALL ON FUNCTION ana.fn_avisar_criticas() FROM PUBLIC;

-- 5) Al crearse una alerta: si es crítica, se anota y se avisa en el momento ----------------
CREATE OR REPLACE FUNCTION ana.fn_tg_alerta_critica()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_codigo text;
BEGIN
    BEGIN
        SELECT r.codigo INTO v_codigo FROM ana.regla_anomalia r WHERE r.id = NEW.regla_id;
        IF NEW.estado = 'nueva' AND ana.fn_es_critica(v_codigo, NEW.severidad) THEN
            INSERT INTO ana.alerta_critica (alerta_id, regla_codigo) VALUES (NEW.id, v_codigo) ON CONFLICT DO NOTHING;
            PERFORM ana.fn_avisar_critica(NEW.id);
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Alerta crítica %: %', NEW.id, SQLERRM;
    END;
    RETURN NULL;
END $function$;

CREATE OR REPLACE TRIGGER tg_60_critica AFTER INSERT ON ana.alerta
    FOR EACH ROW EXECUTE FUNCTION ana.fn_tg_alerta_critica();

-- 6) «Me encargo» ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_me_encargo(p_alerta bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := coalesce(aud.fn_usuario_actual(), nullif(current_setting('app.usuario_id', true), '')::bigint);
    k ana.alerta_critica%ROWTYPE; v_tomo boolean := false; v_nombre text;
BEGIN
    IF v_usr IS NULL THEN RAISE EXCEPTION 'Sin usuario' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM seg.usuario_rol r WHERE r.usuario_id = v_usr
                      AND r.rol_codigo IN ('analista_control', 'gerencia', 'adm_combustible', 'ti')) THEN
        RAISE EXCEPTION 'Solo Telemetría, Gerencia, Adm. de combustible o TI pueden encargarse de una alerta crítica' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO k FROM ana.alerta_critica WHERE alerta_id = p_alerta FOR UPDATE;
    IF k.alerta_id IS NULL THEN RAISE EXCEPTION 'No es una alerta crítica' USING ERRCODE = 'P0002'; END IF;

    IF k.tomada_por IS NOT NULL THEN
        SELECT coalesce(nullif(btrim(coalesce(j ->> 'nombre_completo', concat_ws(' ', j ->> 'nombre', j ->> 'apellido'))), ''), 'otra persona')
          INTO v_nombre FROM (SELECT to_jsonb(u) AS j FROM seg.usuario u WHERE u.id = k.tomada_por) x;
        RETURN jsonb_build_object('ok', true, 'ya_tomada', true, 'por', v_nombre, 'tomada_en', k.tomada_en);
    END IF;

    UPDATE ana.alerta_critica
       SET tomada_por = v_usr, tomada_en = now(), terminada_en = coalesce(terminada_en, now()),
           fin_motivo = coalesce(fin_motivo, 'se encargó desde el aviso')
     WHERE alerta_id = p_alerta;

    -- Si puede revisar alertas, queda «en revisión» a su nombre (la misma acción que «La reviso yo»)
    IF EXISTS (SELECT 1 FROM ana.alerta WHERE id = p_alerta AND estado = 'nueva') THEN
        BEGIN
            PERFORM ana.fn_tomar_alerta(p_alerta);
            v_tomo := true;
        EXCEPTION WHEN OTHERS THEN
            v_tomo := false;
        END;
    END IF;

    -- Los avisos repetidos de esta alerta quedan vistos para todos (baja el número del ícono)
    UPDATE ops.push_saliente SET visto_en = now()
     WHERE clave LIKE format('critica:%s:%%', p_alerta) AND visto_en IS NULL;

    RETURN jsonb_build_object('ok', true, 'ya_tomada', false, 'en_revision', v_tomo);
END $function$;
REVOKE ALL ON FUNCTION ana.fn_me_encargo(bigint) FROM PUBLIC;

-- 7) Las críticas sin tomar que le tocan a quien entra ------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_criticas_pendientes()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH u AS (
        SELECT coalesce(aud.fn_usuario_actual(), nullif(current_setting('app.usuario_id', true), '')::bigint) AS id
    ), roles AS (
        SELECT coalesce(array_agg(r.rol_codigo), '{}') AS r FROM seg.usuario_rol r, u WHERE r.usuario_id = u.id
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'alerta_id', k.alerta_id, 'regla', k.regla_codigo, 'tipo', rg.nombre, 'patente', m.patente,
               'chofer', ops.fn_nombre_chofer(a.chofer_id), 'ocurrio', a.ocurrio_desde, 'desde', k.desde,
               'minutos', floor(extract(epoch FROM now() - k.desde) / 60), 'avisos', k.avisos,
               'gerencia', k.gerencia_desde IS NOT NULL,
               'valor', a.valor_observado, 'unidad', a.unidad,
               'operacion', a.evidencia ->> 'numero_operacion',
               'latitud', (a.evidencia ->> 'latitud')::numeric, 'longitud', (a.evidencia ->> 'longitud')::numeric)
               ORDER BY k.desde), '[]'::jsonb)
      FROM ana.alerta_critica k
      JOIN ana.alerta a ON a.id = k.alerta_id
      JOIN ana.regla_anomalia rg ON rg.id = a.regla_id
      LEFT JOIN mae.camion m ON m.id = a.camion_id
      CROSS JOIN roles
     WHERE k.terminada_en IS NULL AND a.estado = 'nueva'
       AND (roles.r && ARRAY['analista_control', 'ti']
            OR ('gerencia' = ANY (roles.r) AND k.gerencia_desde IS NOT NULL));
$function$;
REVOKE ALL ON FUNCTION ana.fn_criticas_pendientes() FROM PUBLIC;

-- Permisos de las dos que usa la web: los mismos que la bandeja de alertas
DO $do$
DECLARE g record;
BEGIN
    FOR g IN SELECT DISTINCT r.rolname FROM pg_proc p, aclexplode(p.proacl) a JOIN pg_roles r ON r.oid = a.grantee
              WHERE p.pronamespace = 'ana'::regnamespace AND p.proname = 'fn_bandeja_alertas' AND a.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION ana.fn_me_encargo(bigint) TO %I', g.rolname);
        EXECUTE format('GRANT EXECUTE ON FUNCTION ana.fn_criticas_pendientes() TO %I', g.rolname);
    END LOOP;
END $do$;

-- 8) Regla FUERA_HORARIO: circular después de las 23 sin permiso ---------------------------
INSERT INTO ana.regla_anomalia (tipo_alerta_id, codigo, version, nombre, descripcion, categoria, severidad_defecto,
                                parametros, alcance, modo, activa, vigente_desde)
SELECT r.tipo_alerta_id, 'FUERA_HORARIO', 1, 'Circula fuera de horario sin permiso',
       'El camión circula después del tope de las 23 o antes de las 5:30 sin permiso para esa noche (infracción del horario de manejo).',
       'telemetria', 'alta', '{}'::jsonb, r.alcance, 'productivo', true, current_date
  FROM ana.regla_anomalia r
 WHERE r.codigo = 'DESVIO_RUTA'
   AND NOT EXISTS (SELECT 1 FROM ana.regla_anomalia x WHERE x.codigo = 'FUERA_HORARIO')
 ORDER BY r.version DESC LIMIT 1;

INSERT INTO ana.responsable_alerta (regla_codigo, rol_codigo, actualizado_en)
SELECT 'FUERA_HORARIO', 'analista_control', now()
 WHERE NOT EXISTS (SELECT 1 FROM ana.responsable_alerta WHERE regla_codigo = 'FUERA_HORARIO');

CREATE OR REPLACE FUNCTION ana.fn_tg_fuera_horario_alerta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE j jsonb := to_jsonb(NEW); v_regla bigint; v_cam bigint; v_ch bigint;
BEGIN
    IF (j ->> 'infraccion_desde') IS NULL THEN RETURN NULL; END IF;
    IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) ->> 'infraccion_desde') IS NOT NULL THEN RETURN NULL; END IF;
    IF (j ->> 'infraccion_desde')::timestamptz < now() - interval '3 hours' THEN RETURN NULL; END IF;   -- viejas: no
    BEGIN
        SELECT r.id INTO v_regla FROM ana.regla_anomalia r WHERE r.codigo = 'FUERA_HORARIO' AND r.activa ORDER BY r.version DESC LIMIT 1;
        IF v_regla IS NULL THEN RETURN NULL; END IF;
        v_cam := nullif(j ->> 'camion_id', '')::bigint;
        v_ch := nullif(j ->> 'chofer_id', '')::bigint;
        IF v_cam IS NULL AND v_ch IS NULL THEN RETURN NULL; END IF;
        INSERT INTO ana.alerta (regla_id, camion_id, chofer_id, ocurrio_desde, ocurrio_hasta, severidad,
                                valor_observado, unidad, evidencia, huella)
        VALUES (v_regla, v_cam, v_ch, (j ->> 'infraccion_desde')::timestamptz,
                greatest((j ->> 'infraccion_desde')::timestamptz, coalesce((j ->> 'infraccion_hasta')::timestamptz, (j ->> 'infraccion_desde')::timestamptz)),
                'alta', nullif(j ->> 'infraccion_vmax', '')::numeric, 'km_h',
                jsonb_build_object('fuera_horario_id', j -> 'id', 'lecturas', j -> 'infraccion_lecturas'),
                'FUERA_HORARIO|' || coalesce(j ->> 'id', '') || '|' || (j ->> 'infraccion_desde'))
        ON CONFLICT DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Fuera de horario %: no se creó la alerta: %', j ->> 'id', SQLERRM;
    END;
    RETURN NULL;
END $function$;

CREATE OR REPLACE TRIGGER tg_70_alerta_critica AFTER INSERT OR UPDATE OF infraccion_desde ON tel.fuera_horario
    FOR EACH ROW EXECUTE FUNCTION ana.fn_tg_fuera_horario_alerta();

NOTIFY pgrst, 'reload schema';
COMMIT;

-- ===================================== PARTE 2 =====================================
-- Tarea programada cada minuto
DO $do$
BEGIN
    IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule('alertas_criticas', '* * * * *', 'SELECT ana.fn_avisar_criticas()');
    END IF;
END $do$;

SELECT 'migración 478 aplicada' AS que,
       (SELECT string_agg(r.codigo || ' (' || coalesce(ana.fn_criticas_param('ana.criticas_reglas', '{}') ->> r.codigo, '') || ' o más)', ', ')
          FROM (SELECT DISTINCT codigo FROM ana.regla_anomalia WHERE ana.fn_criticas_param('ana.criticas_reglas', '{}') ? codigo) r) AS reglas_criticas,
       (SELECT count(DISTINCT r.usuario_id) FROM seg.usuario_rol r JOIN seg.usuario u ON u.id = r.usuario_id
         WHERE u.activo AND r.rol_codigo = 'analista_control') AS telemetria_usuarios,
       (SELECT count(DISTINCT s.usuario_id) FROM ops.push_suscripcion s JOIN seg.usuario_rol r ON r.usuario_id = s.usuario_id
         WHERE s.activa AND r.rol_codigo = 'analista_control') AS telemetria_con_notificaciones,
       (SELECT count(DISTINCT s.usuario_id) FROM ops.push_suscripcion s JOIN seg.usuario_rol r ON r.usuario_id = s.usuario_id
         WHERE s.activa AND r.rol_codigo = 'gerencia') AS gerencia_con_notificaciones,
       (SELECT count(*) FROM cron.job WHERE jobname = 'alertas_criticas') AS tarea_cada_minuto;
