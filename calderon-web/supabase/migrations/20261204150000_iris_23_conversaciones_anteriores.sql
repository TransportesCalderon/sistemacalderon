-- =====================================================================================
-- Iris 23 · Las conversaciones anteriores se pueden volver a abrir
-- =====================================================================================
-- Pedido (03/12/2026): «se cerró el chat de iris y perdí la conversación interesante que estaba teniendo, no debería
-- cerrarse porque sí, y mucho menos perder el chat, o por lo menos, poder recuperarlo».
-- Las conversaciones ya se guardaban (ia.asistente_conversacion e ia.asistente_turno), pero la web no tenía cómo
-- listarlas. Esta migración agrega la lista:
--   · ia.fn_conversaciones(limite) y ops.fn_ia_conversaciones(limite): las conversaciones de quien pregunta (solo las
--     suyas), de la más reciente a la más vieja, con la fecha, cuántas preguntas tiene, la primera y la última pregunta.
--   · Para abrir una ya estaba ops.fn_ia_conversacion(id) (solo las propias) y para seguirla, ops.fn_ia_preguntar(…, id).
-- Solo lee. No toca web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regclass('ia.asistente_conversacion') IS NULL OR to_regprocedure('ops.fn_ia_conversacion(bigint)') IS NULL
       OR to_regprocedure('ia.fn_conversacion(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta el asistente (IA-2, migración 126): avisar antes de seguir';
    END IF;
END $v$;

CREATE OR REPLACE FUNCTION ia.fn_conversaciones(p_limite integer DEFAULT 30)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'creada', x.creado_en, 'ultima', x.ultima, 'preguntas', x.preguntas,
               'primera', x.primera, 'ultima_pregunta', x.ultima_pregunta, 'pensando', x.pensando)
             ORDER BY x.ultima DESC, x.id DESC), '[]'::jsonb)
      FROM (SELECT c.id, c.creado_en, max(t.creado_en) AS ultima, count(t.id) AS preguntas,
                   left(regexp_replace((array_agg(t.pregunta ORDER BY t.id))[1], '\s+', ' ', 'g'), 160) AS primera,
                   left(regexp_replace((array_agg(t.pregunta ORDER BY t.id DESC))[1], '\s+', ' ', 'g'), 160) AS ultima_pregunta,
                   bool_or(t.estado IN ('preparando', 'esperando', 'herramientas')) AS pensando
              FROM ia.asistente_conversacion c JOIN ia.asistente_turno t ON t.conversacion_id = c.id
             WHERE c.usuario_id = aud.fn_usuario_actual()
             GROUP BY c.id, c.creado_en
             ORDER BY max(t.creado_en) DESC, c.id DESC
             LIMIT least(greatest(coalesce(p_limite, 30), 1), 200)) x
$function$;
COMMENT ON FUNCTION ia.fn_conversaciones(integer) IS 'Iris 23: las conversaciones de quien pregunta, de la más reciente a la más vieja (para volver a abrirlas).';

CREATE OR REPLACE FUNCTION ops.fn_ia_conversaciones(p_limite integer DEFAULT 30)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT ia.fn_conversaciones(p_limite) $function$;
COMMENT ON FUNCTION ops.fn_ia_conversaciones(integer) IS 'Iris 23: lista de conversaciones anteriores de quien pregunta.';

-- Permisos: los mismos que abrir una conversación
REVOKE ALL ON FUNCTION ia.fn_conversaciones(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops.fn_ia_conversaciones(integer) FROM PUBLIC;
DO $p$
DECLARE r record;
BEGIN
    FOR r IN SELECT rolname FROM pg_roles WHERE NOT rolsuper LOOP
        IF has_function_privilege(r.rolname, 'ia.fn_conversacion(bigint)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION ia.fn_conversaciones(integer) TO %I', r.rolname);
        END IF;
        IF has_function_privilege(r.rolname, 'ops.fn_ia_conversacion(bigint)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_ia_conversaciones(integer) TO %I', r.rolname);
        END IF;
    END LOOP;
END $p$;

-- Prueba (solo lee): con el usuario de la conversación más reciente, la lista la trae primera
DO $t$
DECLARE v_usr bigint; v_conv bigint; j jsonb;
BEGIN
    SELECT c.usuario_id, c.id INTO v_usr, v_conv FROM ia.asistente_conversacion c
     WHERE EXISTS (SELECT 1 FROM ia.asistente_turno t WHERE t.conversacion_id = c.id)
     ORDER BY (SELECT max(t.creado_en) FROM ia.asistente_turno t WHERE t.conversacion_id = c.id) DESC, c.id DESC LIMIT 1;
    IF v_usr IS NULL THEN RETURN; END IF;
    PERFORM set_config('app.usuario_id', v_usr::text, true);
    j := ia.fn_conversaciones(5);
    IF aud.fn_usuario_actual() = v_usr AND (j -> 0 ->> 'id')::bigint IS DISTINCT FROM v_conv THEN
        RAISE EXCEPTION 'Prueba: la conversación más reciente no salió primera';
    END IF;
    PERFORM set_config('app.usuario_id', '', true);
END $t$;

COMMIT;
NOTIFY pgrst, 'reload schema';

SELECT 'iris 23 aplicada' AS que,
       (SELECT count(*) FROM ia.asistente_conversacion) AS conversaciones_guardadas,
       has_function_privilege('authenticated', 'ops.fn_ia_conversaciones(integer)', 'EXECUTE') AS la_web_la_puede_usar;
