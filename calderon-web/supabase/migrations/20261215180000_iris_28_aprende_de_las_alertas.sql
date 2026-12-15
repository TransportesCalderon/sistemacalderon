-- =====================================================================================
-- Migración 474 · Iris 28 · Iris aprende de lo que Telemetría contesta en las alertas
-- =====================================================================================
-- Pedido (15/12/2026): «hay alertas que están mal, Iris debería leer las devoluciones que da la gente de Telemetría y
-- aprender de ellas para que no se creen alertas innecesarias». Decisiones del usuario: aprende sola (sin aprobación) y lo
-- que deja de avisar queda anotado aparte, con resumen semanal a Gerencia.
--
-- Cómo aprende (todos los días a las 6:05 de Mendoza):
--   · Mira las alertas cerradas de los últimos 60 días, por regla y camión, con la explicación que dejó quien la cerró
--     (ana.alerta_historial_estado.justificacion).
--   · Aprende «en este camión, esta regla da falsas alarmas» si: al menos 5 cerradas como falsa alarma o justificada,
--     en 3 días distintos o más, el 80 % o más de las cerradas, y ninguna confirmada ni descontada en los últimos 30 días.
--   · No cuenta los cierres masivos (5 o más alertas cerradas por la misma persona con el mismo texto en 10 minutos, como
--     el cierre de octubre), ni las alertas que confirmó o descontó alguien.
--   · Lo aprendido dura 30 días y se renueva solo si sigue habiendo cierres que lo sostienen. Se anula si en ese camión y
--     regla se confirma o descuenta una alerta. Si alguien lo deshace, no lo vuelve a aprender por 30 días.
-- Qué hace con lo aprendido:
--   · El motor sigue detectando igual. Antes de guardar una alerta nueva, si coincide con algo aprendido y NO es más grave
--     que las falsas alarmas que se cerraron (misma gravedad o menor, y puntaje hasta un 20 % más alto), no va a la
--     bandeja ni al teléfono: queda en ana.alerta_filtrada. Si es más grave, avisa como siempre.
--   · Los lunes a las 8:20 de Mendoza, Gerencia recibe el resumen de lo filtrado y lo aprendido.
--   · Lectura de Iris «alertas_aprendidas» y funciones para la pantalla de Alertas (ver y deshacer).
-- Parámetros en ref.parametro (ana.aprender_*). Todo se apaga con ana.aprender_activo = false (las alertas vuelven
-- todas). No cambia ni borra ninguna alerta existente. No toca web.version_base. Se puede correr más de una vez.
-- Para sacarlo del todo: DROP TRIGGER tg_05_filtro_aprendido ON ana.alerta;
-- =====================================================================================
BEGIN;

DO $do$
BEGIN
    IF to_regclass('ana.alerta') IS NULL OR to_regclass('ana.alerta_historial_estado') IS NULL OR to_regclass('ana.regla_anomalia') IS NULL
       OR to_regprocedure('ana.fn_exigir_revisor()') IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'ana' AND p.proname = 'fn_bandeja_alertas')
       OR to_regprocedure('ops.fn_avisar(bigint[],text,text,text,text,boolean)') IS NULL
       OR to_regclass('ia.asistente_herramienta') IS NULL OR to_regprocedure('ia.fn_herramienta(text, jsonb)') IS NULL
       OR to_regprocedure('ia.fn_instrucciones_asistente()') IS NULL THEN
        RAISE EXCEPTION 'Migración 474: falta algo de las alertas o de Iris que esta migración espera. No se aplicó nada: avisar antes de seguir.';
    END IF;
END $do$;

-- 1) Parámetros -----------------------------------------------------------------------------------
INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('ana.aprender_activo', 'true', 'Migración 474: Iris aprende de las alertas cerradas y deja de avisar las falsas alarmas repetidas. false = todas las alertas vuelven a la bandeja.'),
    ('ana.aprender_dias', '60', 'Migración 474: días de alertas cerradas que mira para aprender.'),
    ('ana.aprender_minimo', '5', 'Migración 474: falsas alarmas o justificadas, como mínimo, en el mismo camión y regla.'),
    ('ana.aprender_dias_distintos', '3', 'Migración 474: en cuántos días distintos, como mínimo, tienen que haber pasado.'),
    ('ana.aprender_proporcion', '0.8', 'Migración 474: parte de las cerradas que tiene que ser falsa alarma o justificada (0.8 = 80 %).'),
    ('ana.aprender_vigencia_dias', '30', 'Migración 474: cuántos días dura lo aprendido si no se renueva.'),
    ('ana.aprender_margen_pct', '20', 'Migración 474: cuánto más alto puede ser el puntaje de una alerta nueva (contra las falsas alarmas) para filtrarla.'),
    ('ana.aprender_reglas_excluidas', '[]', 'Migración 474: códigos de reglas de las que Iris nunca aprende, por ejemplo ["DETENIDO_CON_DESCENSO"].')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

CREATE OR REPLACE FUNCTION ana.fn_aprender_param(p_codigo text, p_defecto jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((SELECT p.valor FROM ref.parametro p WHERE p.codigo = p_codigo AND p.eliminado_en IS NULL LIMIT 1), p_defecto);
$function$;
REVOKE ALL ON FUNCTION ana.fn_aprender_param(text, jsonb) FROM PUBLIC;

-- 2) Lo aprendido y lo filtrado -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ana.alerta_aprendida (
    id              bigserial PRIMARY KEY,
    regla_codigo    text NOT NULL,
    camion_id       bigint NOT NULL,
    cerradas        integer NOT NULL,
    falsas          integer NOT NULL,
    dias            integer NOT NULL,
    puntaje_max     numeric,
    severidad_max   text,
    explicaciones   jsonb NOT NULL DEFAULT '[]'::jsonb,   -- las frases de Telemetría que más se repiten
    desde           timestamptz NOT NULL DEFAULT now(),
    vence_en        timestamptz NOT NULL,
    estado          text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'vencida', 'anulada', 'deshecha')),
    motivo_fin      text,
    terminado_en    timestamptz,
    actualizado_en  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_alerta_aprendida_activa ON ana.alerta_aprendida (regla_codigo, camion_id) WHERE estado = 'activa';

CREATE TABLE IF NOT EXISTS ana.alerta_filtrada (
    id              bigserial PRIMARY KEY,
    aprendida_id    bigint NOT NULL REFERENCES ana.alerta_aprendida (id),
    regla_id        bigint,
    camion_id       bigint,
    chofer_id       bigint,
    ocurrio_desde   timestamptz,
    ocurrio_hasta   timestamptz,
    severidad       text,
    puntaje         numeric,
    valor_observado numeric,
    valor_esperado  numeric,
    unidad          text,
    evidencia       jsonb,
    huella          text NOT NULL UNIQUE,
    filtrada_en     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_alerta_filtrada_fecha ON ana.alerta_filtrada (filtrada_en);

-- 3) El filtro, antes de guardar cada alerta nueva ------------------------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_alerta_filtrar_aprendida()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_ap ana.alerta_aprendida%ROWTYPE; v_codigo text; v_margen numeric;
BEGIN
    IF NEW.camion_id IS NULL OR coalesce(current_setting('ana.sin_filtro', true), '') = '1'
       OR NOT coalesce((ana.fn_aprender_param('ana.aprender_activo', 'true') #>> '{}')::boolean, true) THEN
        RETURN NEW;
    END IF;
    SELECT r.codigo INTO v_codigo FROM ana.regla_anomalia r WHERE r.id = NEW.regla_id;
    v_margen := 1 + coalesce((ana.fn_aprender_param('ana.aprender_margen_pct', '20') #>> '{}')::numeric, 20) / 100;
    SELECT a.* INTO v_ap FROM ana.alerta_aprendida a
     WHERE a.estado = 'activa' AND a.vence_en > now() AND a.regla_codigo = v_codigo AND a.camion_id = NEW.camion_id
       -- No más grave que las falsas alarmas que se cerraron
       AND ana.fn_rango_severidad(NEW.severidad) <= ana.fn_rango_severidad(a.severidad_max)
       AND (a.puntaje_max IS NULL OR NEW.puntaje IS NULL OR NEW.puntaje <= a.puntaje_max * v_margen)
     LIMIT 1;
    IF v_ap.id IS NULL THEN RETURN NEW; END IF;
    INSERT INTO ana.alerta_filtrada (aprendida_id, regla_id, camion_id, chofer_id, ocurrio_desde, ocurrio_hasta, severidad, puntaje,
                                     valor_observado, valor_esperado, unidad, evidencia, huella)
    VALUES (v_ap.id, NEW.regla_id, NEW.camion_id, NEW.chofer_id, NEW.ocurrio_desde, NEW.ocurrio_hasta, NEW.severidad, NEW.puntaje,
            NEW.valor_observado, NEW.valor_esperado, NEW.unidad, NEW.evidencia,
            coalesce(NEW.huella, md5(concat_ws('|', NEW.regla_id, NEW.camion_id, NEW.ocurrio_desde, NEW.ocurrio_hasta, NEW.valor_observado))))
    ON CONFLICT (huella) DO NOTHING;
    RETURN NULL;   -- no se guarda en la bandeja ni avisa al teléfono
EXCEPTION WHEN OTHERS THEN
    RETURN NEW;    -- ante cualquier problema, la alerta se guarda como siempre
END $function$;
REVOKE ALL ON FUNCTION ana.fn_alerta_filtrar_aprendida() FROM PUBLIC;

CREATE OR REPLACE FUNCTION ana.fn_rango_severidad(p text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $function$
    SELECT CASE lower(coalesce(p, '')) WHEN 'baja' THEN 1 WHEN 'media' THEN 2 WHEN 'alta' THEN 3 ELSE 2 END;
$function$;

DROP TRIGGER IF EXISTS tg_05_filtro_aprendido ON ana.alerta;
CREATE TRIGGER tg_05_filtro_aprendido BEFORE INSERT ON ana.alerta FOR EACH ROW EXECUTE FUNCTION ana.fn_alerta_filtrar_aprendida();

-- 4) Aprender (todos los días) ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_aprender_alertas()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_dias int := coalesce((ana.fn_aprender_param('ana.aprender_dias', '60') #>> '{}')::int, 60);
    v_min int := coalesce((ana.fn_aprender_param('ana.aprender_minimo', '5') #>> '{}')::int, 5);
    v_dmin int := coalesce((ana.fn_aprender_param('ana.aprender_dias_distintos', '3') #>> '{}')::int, 3);
    v_prop numeric := coalesce((ana.fn_aprender_param('ana.aprender_proporcion', '0.8') #>> '{}')::numeric, 0.8);
    v_vig int := coalesce((ana.fn_aprender_param('ana.aprender_vigencia_dias', '30') #>> '{}')::int, 30);
    v_excl text[] := ARRAY(SELECT jsonb_array_elements_text(coalesce(ana.fn_aprender_param('ana.aprender_reglas_excluidas', '[]'), '[]')));
    v_vencidas int; v_anuladas int; v_nuevas int := 0; v_renovadas int := 0; c record; v_id bigint;
BEGIN
    IF NOT coalesce((ana.fn_aprender_param('ana.aprender_activo', 'true') #>> '{}')::boolean, true) THEN
        RETURN jsonb_build_object('activo', false);
    END IF;

    UPDATE ana.alerta_aprendida SET estado = 'vencida', motivo_fin = 'Pasaron ' || v_vig || ' días sin cierres nuevos que lo sostengan',
           terminado_en = now(), actualizado_en = now()
     WHERE estado = 'activa' AND vence_en <= now();
    GET DIAGNOSTICS v_vencidas = ROW_COUNT;

    -- Si en ese camión y regla alguien confirmó o descontó una alerta después de aprender, se anula
    UPDATE ana.alerta_aprendida ap SET estado = 'anulada', terminado_en = now(), actualizado_en = now(),
           motivo_fin = 'Se confirmó una alerta de esta regla en este camión (#' || x.id || ')'
      FROM (SELECT DISTINCT ON (r.codigo, a.camion_id) r.codigo, a.camion_id, a.id, a.cerrada_en
              FROM ana.alerta a JOIN ana.regla_anomalia r ON r.id = a.regla_id
             WHERE a.resolucion IN ('confirmada', 'a_descontar') AND a.cerrada_en > now() - make_interval(days => v_dias)
             ORDER BY r.codigo, a.camion_id, a.cerrada_en DESC) x
     WHERE ap.estado = 'activa' AND ap.regla_codigo = x.codigo AND ap.camion_id = x.camion_id AND x.cerrada_en > ap.desde;
    GET DIAGNOSTICS v_anuladas = ROW_COUNT;

    FOR c IN
        WITH cierre AS (   -- la explicación con la que se cerró cada alerta (el último cambio a un estado cerrado)
            SELECT DISTINCT ON (h.alerta_id) h.alerta_id, h.usuario_id, h.cambiado_en, btrim(coalesce(h.justificacion, '')) AS texto
              FROM ana.alerta_historial_estado h
             WHERE h.estado_nuevo IN ('explicada', 'descartada', 'confirmada_operativa') AND h.cambiado_en > now() - make_interval(days => v_dias + 30)
             ORDER BY h.alerta_id, h.cambiado_en DESC
        ), masivo AS (     -- 5 o más con el mismo texto, por la misma persona, en 10 minutos: no es una revisión, es una limpieza
            SELECT c1.alerta_id
              FROM cierre c1 JOIN cierre c2 ON c2.usuario_id IS NOT DISTINCT FROM c1.usuario_id AND lower(c2.texto) = lower(c1.texto)
                                         AND abs(extract(epoch FROM c2.cambiado_en - c1.cambiado_en)) <= 600
             GROUP BY c1.alerta_id HAVING count(*) >= 5
        ), base AS (
            SELECT r.codigo, a.camion_id, a.resolucion, a.severidad, a.puntaje, ci.texto,
                   coalesce(a.cerrada_en, ci.cambiado_en, a.detectada_en) AS cerrada,
                   (coalesce(a.ocurrio_desde, a.detectada_en) AT TIME ZONE 'America/Argentina/Mendoza')::date AS dia
              FROM ana.alerta a
              JOIN ana.regla_anomalia r ON r.id = a.regla_id
              LEFT JOIN cierre ci ON ci.alerta_id = a.id
             WHERE a.camion_id IS NOT NULL AND a.resolucion IS NOT NULL
               AND coalesce(a.ocurrio_desde, a.detectada_en) > now() - make_interval(days => v_dias)
               AND NOT EXISTS (SELECT 1 FROM masivo m WHERE m.alerta_id = a.id)
               AND NOT (r.codigo = ANY (v_excl))
        )
        SELECT b.codigo, b.camion_id, count(*) AS cerradas,
               count(*) FILTER (WHERE b.resolucion IN ('descartada', 'justificada')) AS falsas,
               count(DISTINCT b.dia) FILTER (WHERE b.resolucion IN ('descartada', 'justificada')) AS dias,
               max(b.puntaje) FILTER (WHERE b.resolucion IN ('descartada', 'justificada')) AS puntaje_max,
               (array_agg(b.severidad ORDER BY ana.fn_rango_severidad(b.severidad) DESC)
                  FILTER (WHERE b.resolucion IN ('descartada', 'justificada')))[1] AS severidad_max,
               max(b.cerrada) FILTER (WHERE b.resolucion IN ('confirmada', 'a_descontar')) AS ultima_confirmada,
               (SELECT coalesce(jsonb_agg(jsonb_build_object('texto', t.texto, 'veces', t.n) ORDER BY t.n DESC), '[]'::jsonb)
                  FROM (SELECT left(b2.texto, 200) AS texto, count(*) AS n FROM base b2
                         WHERE b2.codigo = b.codigo AND b2.camion_id = b.camion_id AND b2.resolucion IN ('descartada', 'justificada')
                           AND length(b2.texto) >= 10
                         GROUP BY left(b2.texto, 200) ORDER BY count(*) DESC LIMIT 3) t) AS explicaciones
          FROM base b
         GROUP BY b.codigo, b.camion_id
    LOOP
        IF c.falsas < v_min OR c.dias < v_dmin OR c.falsas::numeric / nullif(c.cerradas, 0) < v_prop
           OR (c.ultima_confirmada IS NOT NULL AND c.ultima_confirmada > now() - interval '30 days') THEN
            CONTINUE;
        END IF;
        -- Si alguien lo deshizo hace poco, se respeta
        IF EXISTS (SELECT 1 FROM ana.alerta_aprendida d WHERE d.regla_codigo = c.codigo AND d.camion_id = c.camion_id
                      AND d.estado IN ('deshecha', 'anulada') AND d.terminado_en > now() - make_interval(days => v_vig)) THEN
            CONTINUE;
        END IF;
        UPDATE ana.alerta_aprendida SET cerradas = c.cerradas, falsas = c.falsas, dias = c.dias, puntaje_max = c.puntaje_max,
               severidad_max = c.severidad_max, explicaciones = c.explicaciones, vence_en = now() + make_interval(days => v_vig), actualizado_en = now()
         WHERE estado = 'activa' AND regla_codigo = c.codigo AND camion_id = c.camion_id
        RETURNING id INTO v_id;
        IF v_id IS NOT NULL THEN
            v_renovadas := v_renovadas + 1;
        ELSE
            INSERT INTO ana.alerta_aprendida (regla_codigo, camion_id, cerradas, falsas, dias, puntaje_max, severidad_max, explicaciones, vence_en)
            VALUES (c.codigo, c.camion_id, c.cerradas, c.falsas, c.dias, c.puntaje_max, c.severidad_max, c.explicaciones, now() + make_interval(days => v_vig));
            v_nuevas := v_nuevas + 1;
        END IF;
        v_id := NULL;
    END LOOP;

    RETURN jsonb_build_object('activo', true, 'nuevas', v_nuevas, 'renovadas', v_renovadas, 'vencidas', v_vencidas, 'anuladas', v_anuladas,
                              'activas', (SELECT count(*) FROM ana.alerta_aprendida WHERE estado = 'activa'));
END $function$;
REVOKE ALL ON FUNCTION ana.fn_aprender_alertas() FROM PUBLIC;

-- 5) Para la pantalla de Alertas y para Iris -------------------------------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_alertas_aprendidas()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT jsonb_build_object(
        'activo', coalesce((ana.fn_aprender_param('ana.aprender_activo', 'true') #>> '{}')::boolean, true),
        'filtradas_7_dias', (SELECT count(*) FROM ana.alerta_filtrada f WHERE f.filtrada_en > now() - interval '7 days'),
        'filtradas_30_dias', (SELECT count(*) FROM ana.alerta_filtrada f WHERE f.filtrada_en > now() - interval '30 days'),
        'como_aprende', 'Mira las alertas cerradas de los últimos ' || (ana.fn_aprender_param('ana.aprender_dias', '60') #>> '{}')
            || ' días. Si en un camión una regla se cerró como falsa alarma o justificada ' || (ana.fn_aprender_param('ana.aprender_minimo', '5') #>> '{}')
            || ' veces o más, en ' || (ana.fn_aprender_param('ana.aprender_dias_distintos', '3') #>> '{}') || ' días distintos, y casi nunca se confirmó, '
            || 'deja de avisar las que no son más graves que esas. No cuenta los cierres masivos.',
        'aprendidas', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'id', ap.id, 'regla', ap.regla_codigo,
                       'regla_nombre', (SELECT to_jsonb(r) ->> 'nombre' FROM ana.regla_anomalia r WHERE r.codigo = ap.regla_codigo ORDER BY r.id DESC LIMIT 1),
                       'camion_id', ap.camion_id, 'patente', (SELECT m.patente FROM mae.camion m WHERE m.id = ap.camion_id),
                       'estado', ap.estado, 'cerradas', ap.cerradas, 'falsas', ap.falsas, 'dias', ap.dias,
                       'hasta_gravedad', ap.severidad_max, 'explicaciones', ap.explicaciones,
                       'desde', ap.desde, 'vence_en', ap.vence_en, 'motivo_fin', ap.motivo_fin, 'terminado_en', ap.terminado_en,
                       'filtradas', (SELECT count(*) FROM ana.alerta_filtrada f WHERE f.aprendida_id = ap.id),
                       'ultima_filtrada', (SELECT max(f.filtrada_en) FROM ana.alerta_filtrada f WHERE f.aprendida_id = ap.id))
                   ORDER BY (ap.estado = 'activa') DESC, ap.actualizado_en DESC)
              FROM ana.alerta_aprendida ap
             WHERE ap.estado = 'activa' OR ap.terminado_en > now() - interval '30 days'), '[]'::jsonb));
$function$;
REVOKE ALL ON FUNCTION ana.fn_alertas_aprendidas() FROM PUBLIC;

CREATE OR REPLACE FUNCTION ana.fn_deshacer_aprendida(p_id bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    PERFORM ana.fn_exigir_revisor();
    IF length(btrim(coalesce(p_motivo, ''))) < 5 THEN
        RAISE EXCEPTION 'Contá por qué se deshace (al menos 5 letras)' USING ERRCODE = '22023';
    END IF;
    UPDATE ana.alerta_aprendida SET estado = 'deshecha', motivo_fin = 'Deshecho a mano: ' || btrim(p_motivo), terminado_en = now(), actualizado_en = now()
     WHERE id = p_id AND estado = 'activa';
    IF NOT FOUND THEN RAISE EXCEPTION 'Ya no está activo' USING ERRCODE = '55000'; END IF;
END $function$;
REVOKE ALL ON FUNCTION ana.fn_deshacer_aprendida(bigint, text) FROM PUBLIC;

-- Mismos permisos que la bandeja de alertas
DO $do$
DECLARE g record;
BEGIN
    FOR g IN SELECT DISTINCT r.rolname FROM pg_proc p, aclexplode(p.proacl) a JOIN pg_roles r ON r.oid = a.grantee
              WHERE p.pronamespace = 'ana'::regnamespace AND p.proname = 'fn_bandeja_alertas' AND a.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION ana.fn_alertas_aprendidas() TO %I', g.rolname);
        EXECUTE format('GRANT EXECUTE ON FUNCTION ana.fn_deshacer_aprendida(bigint, text) TO %I', g.rolname);
    END LOOP;
END $do$;

-- 6) Resumen de los lunes a Gerencia ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ana.fn_aprendido_avisar()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_dest bigint[]; v_n int; v_nuevas int; v_txt text; v_hoy date := (now() AT TIME ZONE 'America/Argentina/Mendoza')::date;
BEGIN
    IF NOT coalesce((ana.fn_aprender_param('ana.aprender_activo', 'true') #>> '{}')::boolean, true) THEN RETURN 0; END IF;
    SELECT count(*) INTO v_n FROM ana.alerta_filtrada WHERE filtrada_en > now() - interval '7 days';
    SELECT count(*) INTO v_nuevas FROM ana.alerta_aprendida WHERE desde > now() - interval '7 days';
    IF v_n = 0 AND v_nuevas = 0 THEN RETURN 0; END IF;
    SELECT array_agg(DISTINCT r.usuario_id) INTO v_dest FROM seg.usuario_rol r JOIN seg.usuario u ON u.id = r.usuario_id
     WHERE r.rol_codigo = 'gerencia' AND u.activo;
    IF v_dest IS NULL THEN RETURN 0; END IF;
    SELECT string_agg('• ' || coalesce(m.patente, '?') || ' · ' || x.regla_codigo || ': ' || x.n || ' sin avisar', E'\n' ORDER BY x.n DESC)
      INTO v_txt
      FROM (SELECT ap.regla_codigo, ap.camion_id, count(*) AS n FROM ana.alerta_filtrada f JOIN ana.alerta_aprendida ap ON ap.id = f.aprendida_id
             WHERE f.filtrada_en > now() - interval '7 days' GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 5) x
      LEFT JOIN mae.camion m ON m.id = x.camion_id;
    PERFORM ops.fn_avisar(v_dest, 'iris-aprendido:' || v_hoy,
        'Iris dejó de avisar ' || v_n || ' falsa(s) alarma(s) esta semana',
        coalesce(v_txt, 'Sin alertas filtradas.') || CASE WHEN v_nuevas > 0 THEN E'\n' || 'Aprendió ' || v_nuevas || ' caso(s) nuevo(s).' ELSE '' END
        || E'\n' || 'Se ve y se deshace en Alertas › Lo que Iris aprendió.', '/anomalias/alertas', false);
    RETURN v_n;
END $function$;
REVOKE ALL ON FUNCTION ana.fn_aprendido_avisar() FROM PUBLIC;

DO $do$
BEGIN
    IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule('iris_aprende_alertas', '5 9 * * *', 'SELECT ana.fn_aprender_alertas()');      -- 6:05 de Mendoza
        PERFORM cron.schedule('iris_aprendido_lunes', '20 11 * * 1', 'SELECT ana.fn_aprendido_avisar()');    -- lunes 8:20 de Mendoza
    END IF;
END $do$;

-- 7) Iris: lectura «alertas_aprendidas» -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION ia.fn_lectura_alertas_aprendidas(p_entrada jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    RETURN ana.fn_alertas_aprendidas()
        || jsonb_build_object('nota', 'Lo aprendido sale de las explicaciones que dejó Telemetría al cerrar las alertas. '
           || 'Las filtradas no llegaron a la bandeja ni al teléfono; si una alerta es más grave que las falsas alarmas aprendidas, se avisa igual.');
END $function$;
REVOKE ALL ON FUNCTION ia.fn_lectura_alertas_aprendidas(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ia.fn_lectura_alertas_aprendidas(jsonb) TO tc_app, tc_admin, tc_lectura;

INSERT INTO ia.asistente_herramienta (codigo, orden, descripcion, etiqueta, leyendo, pantalla, entrada, activa)
VALUES ('alertas_aprendidas', 38,
        'Lo que Iris aprendió de las alertas que cerró Telemetría: en qué camión y regla dejó de avisar falsas alarmas, con las explicaciones '
        || 'que se repiten, cuántas filtró y cuándo vence. Usala cuando pregunten «¿qué alertas dejaste de avisar?», «¿qué aprendiste?», '
        || '«¿por qué no llegó una alerta de tal camión?» o «¿qué falsas alarmas hay?».',
        'Lo que aprendí de las alertas', 'Revisando lo que aprendí de las alertas…', '/anomalias/alertas',
        '{"type": "object", "properties": {}}'::jsonb, true)
ON CONFLICT (codigo) DO UPDATE
   SET descripcion = EXCLUDED.descripcion, etiqueta = EXCLUDED.etiqueta, leyendo = EXCLUDED.leyendo, pantalla = EXCLUDED.pantalla,
       entrada = EXCLUDED.entrada, activa = true;

DO $do$
DECLARE v_def text := replace(pg_get_functiondef('ia.fn_herramienta(text, jsonb)'::regprocedure), E'\r', '');
        v_a2 constant text := 'ELSE ia.fn_lectura_tipo_cambio(p_entrada) END);';
BEGIN
    IF v_def LIKE '%''alertas_aprendidas''%' THEN RETURN; END IF;
    IF v_def !~ 'p_codigo IN \(''viento_en_ruta''[^)]*\)' OR position(v_a2 IN v_def) = 0 THEN
        RAISE EXCEPTION 'ia.fn_herramienta no es la que esperaba esta migración: avisar antes de seguir';
    END IF;
    v_def := regexp_replace(v_def, '(p_codigo IN \(''viento_en_ruta''[^)]*)\)', '\1, ''alertas_aprendidas'')');
    v_def := replace(v_def, v_a2, 'WHEN ''alertas_aprendidas'' THEN ia.fn_lectura_alertas_aprendidas(p_entrada)
                    ' || v_a2);
    EXECUTE v_def;
END $do$;

DO $do$
DECLARE
    v_def text := replace(pg_get_functiondef('ia.fn_instrucciones_asistente()'::regprocedure), E'\r', '');
    v_nuevo constant text := $t$
        || ' ALERTAS QUE APRENDISTE. Si preguntan por alertas que no llegaron, falsas alarmas o qué aprendiste, usá «alertas_aprendidas». '
        || 'Contá en qué camión y regla dejaste de avisar, con las palabras de Telemetría («explicaciones»), cuántas filtraste y hasta cuándo. '
        || 'Aclarás siempre que si una alerta es más grave que esas falsas alarmas se avisa igual, y que se puede deshacer en Alertas. '
        || 'No digas que nadie roba: decí que esas alertas se cerraron una y otra vez como falsa alarma.'$t$;
BEGIN
    IF v_def LIKE '%«alertas_aprendidas»%' THEN RETURN; END IF;
    IF v_def !~ '\$function\$\s*$' THEN
        RAISE EXCEPTION 'ia.fn_instrucciones_asistente no es la que esperaba esta migración: avisar antes de seguir';
    END IF;
    EXECUTE regexp_replace(v_def, ';?\s*\$function\$\s*$', v_nuevo || E'\n$function$\n');
END $do$;

-- 8) Primera vuelta con los datos de hoy ------------------------------------------------------------------
SELECT ana.fn_aprender_alertas();

DO $do$
BEGIN
    IF NOT has_function_privilege('tc_app', 'ia.fn_lectura_alertas_aprendidas(jsonb)', 'EXECUTE') THEN
        RAISE EXCEPTION 'La lectura de Iris quedó sin el permiso de la web: avisar antes de seguir';
    END IF;
    IF (ia.fn_herramienta('alertas_aprendidas', '{}'::jsonb)) IS NULL THEN
        RAISE EXCEPTION 'La lectura de Iris no anduvo: avisar antes de seguir';
    END IF;
END $do$;

COMMIT;

SELECT 'migración 474 aplicada' AS que,
       coalesce(m.patente, '?') AS patente, ap.regla_codigo AS regla, ap.falsas || ' de ' || ap.cerradas AS falsas_de_cerradas, ap.dias,
       ap.severidad_max AS hasta_gravedad, ap.explicaciones -> 0 ->> 'texto' AS explicacion_que_mas_se_repite
  FROM ana.alerta_aprendida ap LEFT JOIN mae.camion m ON m.id = ap.camion_id
 WHERE ap.estado = 'activa'
UNION ALL
SELECT 'migración 474 aplicada', NULL, 'Todavía no aprendió nada: ningún camión y regla cumple las condiciones', NULL, NULL, NULL, NULL
 WHERE NOT EXISTS (SELECT 1 FROM ana.alerta_aprendida WHERE estado = 'activa');
