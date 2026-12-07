-- Iris 26 · Iris le abre un chat a una persona (etapa 2 de «Iris como parte del equipo»)
-- (numeración propia de Iris: NO cambia web.version_base). Necesita Iris 23 (conversaciones guardadas).
--
-- Qué hace:
--   · Iris puede escribirle primero a una persona: se crea una conversación de esa persona que empieza con el mensaje de Iris.
--     En la web aparece como un cartel flotante («Iris te escribió») y, al responder, se sigue en el chat de siempre:
--     Iris contesta con los datos del sistema y todo queda guardado en «Anteriores».
--   · Un mismo tema (clave) no se le abre dos veces a la misma persona.
--   · Abrir un chat solo lo puede hacer la base (tareas de Iris o TI desde el editor de SQL): la web no puede.
--   · Iris sigue sin cambiar nada en el sistema.
-- No carga datos de ejemplo, no activa RLS. Se puede correr más de una vez.
-- Resultado esperado: «iris 26 aplicada | la_web_la_puede_usar = true | la_web_no_puede_abrir_chats = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('ops.fn_ia_conversacion(bigint)') IS NULL OR to_regprocedure('ia.fn_conversacion(bigint)') IS NULL
       OR to_regclass('ia.asistente_turno') IS NULL THEN
        RAISE EXCEPTION 'Falta la base de Iris (conversaciones): avisar antes de seguir';
    END IF;
END $do$;

-- 1) Los chats que abrió Iris ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia.chat_abierto (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    usuario_id      bigint NOT NULL REFERENCES seg.usuario (id),
    conversacion_id bigint NOT NULL REFERENCES ia.asistente_conversacion (id),
    turno_id        bigint NOT NULL REFERENCES ia.asistente_turno (id),
    area            text,
    clave           text NOT NULL,          -- el tema: no se abre dos veces a la misma persona
    tema            text NOT NULL,
    creado_en       timestamptz NOT NULL DEFAULT now(),
    visto_en        timestamptz,
    UNIQUE (usuario_id, clave)
);
CREATE INDEX IF NOT EXISTS ix_chat_abierto_pendiente ON ia.chat_abierto (usuario_id) WHERE visto_en IS NULL;
COMMENT ON TABLE ia.chat_abierto IS 'Iris 26 · Chats que Iris le abrió a una persona (la conversación empieza con un mensaje de Iris).';

-- 2) Abrir un chat (solo desde la base) ------------------------------------------------------
CREATE OR REPLACE FUNCTION ia.fn_chat_abrir(p_usuario bigint, p_area text, p_clave text, p_tema text, p_mensaje text)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_id bigint; v_conv bigint; v_turno bigint; v_tema text := left(btrim(coalesce(p_tema, '')), 150); v_msg text := btrim(coalesce(p_mensaje, ''));
BEGIN
    IF length(v_tema) < 2 OR length(v_msg) < 2 OR nullif(btrim(p_clave), '') IS NULL THEN
        RAISE EXCEPTION 'Para abrir un chat hacen falta el tema, la clave y el mensaje' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM seg.usuario WHERE id = p_usuario AND activo) THEN RETURN NULL; END IF;
    SELECT id INTO v_id FROM ia.chat_abierto WHERE usuario_id = p_usuario AND clave = btrim(p_clave);
    IF FOUND THEN RETURN v_id; END IF;   -- ese tema ya se le preguntó
    INSERT INTO ia.asistente_conversacion (usuario_id) VALUES (p_usuario) RETURNING id INTO v_conv;
    INSERT INTO ia.asistente_turno (conversacion_id, usuario_id, pregunta, estado, respuesta, respondido_en, paso_en)
    VALUES (v_conv, p_usuario, '[Iris abrió este chat] ' || v_tema, 'lista', left(v_msg, 4000), now(), now())
    RETURNING id INTO v_turno;
    INSERT INTO ia.chat_abierto (usuario_id, conversacion_id, turno_id, area, clave, tema)
    VALUES (p_usuario, v_conv, v_turno, nullif(btrim(p_area), ''), btrim(p_clave), v_tema)
    RETURNING id INTO v_id;
    IF to_regprocedure('ops.fn_avisar(bigint[],text,text,text,text,boolean)') IS NOT NULL THEN
        BEGIN
            PERFORM ops.fn_avisar(ARRAY[p_usuario], 'iris-chat:' || v_id, 'Iris te escribió: ' || v_tema, left(v_msg, 280), '/hoy', false);
        EXCEPTION WHEN OTHERS THEN NULL;   -- el aviso al teléfono nunca frena el chat
        END;
    END IF;
    RETURN v_id;
END $function$;

-- A todas las personas de un rol que pueden hablar con Iris. Devuelve a cuántas les abrió (o ya tenían) el chat.
CREATE OR REPLACE FUNCTION ia.fn_chat_abrir_a_rol(p_rol text, p_area text, p_clave text, p_tema text, p_mensaje text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE u record; n integer := 0;
BEGIN
    FOR u IN SELECT DISTINCT us.id FROM seg.usuario us JOIN seg.usuario_rol r ON r.usuario_id = us.id AND r.rol_codigo = p_rol
              WHERE us.activo AND ia.fn_puede_asistente(us.id) ORDER BY us.id LOOP
        IF ia.fn_chat_abrir(u.id, p_area, p_clave, p_tema, p_mensaje) IS NOT NULL THEN n := n + 1; END IF;
    END LOOP;
    RETURN n;
END $function$;

-- 3) Para la web: los chats que Iris me abrió y todavía no vi -----------------------------------
CREATE OR REPLACE FUNCTION ia.fn_chats_pendientes()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'conversacion_id', c.conversacion_id, 'area', c.area, 'tema', c.tema,
                                                 'mensaje', t.respuesta, 'creado_en', c.creado_en) ORDER BY c.id), '[]'::jsonb)
      FROM ia.chat_abierto c JOIN ia.asistente_turno t ON t.id = c.turno_id
     WHERE c.usuario_id = aud.fn_usuario_actual() AND c.visto_en IS NULL AND c.creado_en > now() - interval '30 days'
$function$;

CREATE OR REPLACE FUNCTION ia.fn_chat_visto(p_id bigint)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    UPDATE ia.chat_abierto SET visto_en = now() WHERE id = p_id AND usuario_id = aud.fn_usuario_actual() AND visto_en IS NULL
$function$;

CREATE OR REPLACE FUNCTION ops.fn_ia_chats_pendientes()
RETURNS jsonb LANGUAGE sql STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT ia.fn_chats_pendientes() $function$;

CREATE OR REPLACE FUNCTION ops.fn_ia_chat_visto(p_id bigint)
RETURNS void LANGUAGE sql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT ia.fn_chat_visto(p_id) $function$;

-- 4) Cómo sigue Iris un chat que abrió ella (regla al final de las instrucciones) ----------------
DO $do$
DECLARE
    v_def text := replace(pg_get_functiondef('ia.fn_instrucciones_asistente()'::regprocedure), E'\r', '');
    v_fin constant text := '''\s*\$function\$\s*$';
    v_nuevo constant text := $t$'
        || ' CHAT QUE ABRISTE VOS. Si la conversación empieza con «[Iris abrió este chat]», vos le escribiste primero a esa persona para preguntarle algo, y lo que sigue es su respuesta. '
        || 'Cuando conteste: repetí en una frase lo que entendiste (fecha, monto, decisión), decí qué significa con los datos del sistema si ayuda (leé lo que haga falta) '
        || 'y, si falta un dato para cerrar el tema, hacé UNA sola repregunta concreta. No vuelvas a explicar por qué preguntaste. '
        || 'Todavía no podés cambiar nada en el sistema: si hay que registrar algo, decí en qué pantalla se hace. Si te dicen que el tema ya está resuelto, agradecé y cerralo en una frase.'
$function$
$t$;
BEGIN
    IF v_def LIKE '%«[Iris abrió este chat]»%' THEN RETURN; END IF;
    IF v_def !~ v_fin THEN
        RAISE EXCEPTION 'ia.fn_instrucciones_asistente no termina como esperaba esta migración: avisar antes de seguir';
    END IF;
    EXECUTE regexp_replace(v_def, v_fin, replace(v_nuevo, '\', '\\'));
END $do$;

-- 5) Permisos: la web lee y marca como visto (copiados de las conversaciones); abrir chats, solo la base
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['ia.fn_chats_pendientes()', 'ia.fn_conversacion(bigint)'],
        ['ia.fn_chat_visto(bigint)', 'ia.fn_conversacion(bigint)'],
        ['ops.fn_ia_chats_pendientes()', 'ops.fn_ia_conversacion(bigint)'],
        ['ops.fn_ia_chat_visto(bigint)', 'ops.fn_ia_conversacion(bigint)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    REVOKE ALL ON FUNCTION ia.fn_chat_abrir(bigint, text, text, text, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION ia.fn_chat_abrir_a_rol(text, text, text, text, text) FROM PUBLIC;
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'tc_app', 'tc_admin', 'tc_lectura', 'tc_chofer', 'tc_cliente', 'tc_auditor') LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION ia.fn_chat_abrir(bigint, text, text, text, text) FROM %I', r.rolname);
        EXECUTE format('REVOKE ALL ON FUNCTION ia.fn_chat_abrir_a_rol(text, text, text, text, text) FROM %I', r.rolname);
    END LOOP;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
              WHERE c.oid = 'ia.asistente_conversacion'::regclass LOOP
        EXECUTE format('GRANT %s ON ia.chat_abierto TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- 6) Prueba con datos ZZ que termina en error a propósito (no guarda nada) -----------------------
DO $t$
DECLARE v_usr bigint; v_id bigint; v_otra bigint; v jsonb;
BEGIN
    SELECT us.id INTO v_usr FROM seg.usuario us JOIN seg.usuario_rol r ON r.usuario_id = us.id AND r.rol_codigo = 'gerencia' WHERE us.activo ORDER BY us.id LIMIT 1;
    IF v_usr IS NULL THEN RETURN; END IF;
    BEGIN
        v_id := ia.fn_chat_abrir(v_usr, 'finanzas', 'ZZ-prueba-iris-26', 'ZZ prueba', 'ZZ ¿esto es una prueba?');
        v_otra := ia.fn_chat_abrir(v_usr, 'finanzas', 'ZZ-prueba-iris-26', 'ZZ prueba', 'ZZ de nuevo');
        IF v_id IS NULL OR v_otra IS DISTINCT FROM v_id THEN RAISE EXCEPTION 'Iris 26: el mismo tema se abrió dos veces'; END IF;
        PERFORM set_config('app.usuario_id', v_usr::text, true);
        v := ia.fn_chats_pendientes();
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v) x WHERE (x ->> 'id')::bigint = v_id AND x ->> 'mensaje' = 'ZZ ¿esto es una prueba?') THEN
            RAISE EXCEPTION 'Iris 26: el chat abierto no le aparece a la persona';
        END IF;
        IF jsonb_array_length(ia.fn_conversacion((v -> 0 ->> 'conversacion_id')::bigint)) < 1 THEN RAISE EXCEPTION 'Iris 26: la conversación no se puede abrir'; END IF;
        PERFORM ia.fn_chat_visto(v_id);
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(ia.fn_chats_pendientes()) x WHERE (x ->> 'id')::bigint = v_id) THEN
            RAISE EXCEPTION 'Iris 26: el chat visto sigue apareciendo';
        END IF;
        RAISE EXCEPTION 'ZZ-fin-de-prueba' USING ERRCODE = 'ZZ026';
    EXCEPTION WHEN SQLSTATE 'ZZ026' THEN NULL;   -- todo lo de la prueba se deshace
    END;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'iris 26 aplicada' AS resultado,
       has_function_privilege('tc_app', 'ops.fn_ia_chats_pendientes()', 'EXECUTE') AND has_function_privilege('tc_app', 'ia.fn_chat_visto(bigint)', 'EXECUTE') AS la_web_la_puede_usar,
       NOT has_function_privilege('tc_app', 'ia.fn_chat_abrir(bigint,text,text,text,text)', 'EXECUTE') AS la_web_no_puede_abrir_chats;

COMMIT;
