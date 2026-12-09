-- Migración 444 · Vencimientos administrativos: lo que vence y no es de la operación ni de los camiones
-- No cambia web.version_base. Usa ops.fn_avisar (avisos al teléfono) y, si está, el chat de Iris (Iris 26).
--
-- Pedido (09/12/2026): un seguimiento aparte, para la parte administrativa, de vencimientos que no son de un camión ni
-- de una operación: carnets de conducir de gerencia o administración, dominios web, revisión técnica de los rodados
-- particulares de la empresa, y otros que se quieran crear.
--
-- Qué hace:
--   · Tabla mae.vencimiento_admin: categoría (libre, con sugerencias), qué es, de quién o de qué, cuándo vence, con cuántos
--     días de anticipación avisar, quién es el responsable y una nota. Al renovar queda el historial.
--   · Lo ven y lo cargan Gerencia, Finanzas y TI.
--   · Avisos (una tarea por día, a la mañana): al entrar en el plazo de aviso, a los 7 días y el día que vence. Aviso al
--     teléfono del responsable y de Gerencia, y un chat de Iris al responsable (si puede hablar con Iris; si no, a Gerencia).
-- No carga datos de ejemplo, no activa RLS. Se puede correr más de una vez.
-- Resultado esperado: «migración 444 aplicada | tarea_programada = true | la_web_la_puede_usar = true».

BEGIN;

CREATE TABLE IF NOT EXISTS mae.vencimiento_admin (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    categoria          text NOT NULL CHECK (length(btrim(categoria)) BETWEEN 2 AND 60),
    nombre             text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 120),      -- qué es lo que vence
    titular            text CHECK (titular IS NULL OR length(titular) <= 120),            -- de quién o de qué
    vence              date NOT NULL,
    dias_aviso         integer NOT NULL DEFAULT 30 CHECK (dias_aviso BETWEEN 1 AND 365),
    responsable_id     bigint REFERENCES seg.usuario (id),
    observacion        text CHECK (observacion IS NULL OR length(observacion) <= 500),
    avisos_enviados    text[] NOT NULL DEFAULT '{}',
    reemplazado_en     timestamptz,                -- se renovó: sigue en el historial
    reemplazado_por_id bigint REFERENCES mae.vencimiento_admin (id),
    anulado_en         timestamptz,
    anulado_por        bigint,
    motivo_anulacion   text,
    creado_en          timestamptz NOT NULL DEFAULT now(),
    creado_por         bigint,
    actualizado_en     timestamptz NOT NULL DEFAULT now(),
    actualizado_por    bigint
);
CREATE INDEX IF NOT EXISTS ix_vencimiento_admin_vigente ON mae.vencimiento_admin (vence) WHERE reemplazado_en IS NULL AND anulado_en IS NULL;
COMMENT ON TABLE mae.vencimiento_admin IS 'Migración 444 · Vencimientos administrativos (carnets, dominios web, revisión técnica de rodados particulares, seguros…). Aparte de los de camiones y semis.';

CREATE OR REPLACE FUNCTION mae.fn_exigir_venc_admin()
RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual();
BEGIN
    IF v_usr IS NULL OR NOT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr AND rol_codigo IN ('gerencia', 'finanzas', 'ti')) THEN
        RAISE EXCEPTION 'Los vencimientos administrativos son de Gerencia, Finanzas y TI' USING ERRCODE = '42501';
    END IF;
    RETURN v_usr;
END $function$;

-- La lista: lo vigente con su estado, el historial de cada uno, las categorías y quiénes pueden ser responsables
CREATE OR REPLACE FUNCTION mae.fn_vencimientos_admin()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_hoy date := mae.fn_hoy();
BEGIN
    PERFORM mae.fn_exigir_venc_admin();
    RETURN jsonb_build_object(
        'hoy', v_hoy,
        'categorias', (SELECT coalesce(jsonb_agg(c ORDER BY c), '[]') FROM (
                           SELECT unnest(ARRAY['Carnet de conducir', 'Dominio web', 'Revisión técnica (RTO)', 'Seguro', 'Patente', 'Contrato', 'Firma o certificado digital', 'Otro']) AS c
                           UNION SELECT btrim(categoria) FROM mae.vencimiento_admin WHERE anulado_en IS NULL) x),
        'responsables', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', coalesce(nullif(u.nombre, ''), u.login)) ORDER BY u.nombre), '[]')
                           FROM seg.usuario u WHERE u.activo AND EXISTS (SELECT 1 FROM seg.usuario_rol r WHERE r.usuario_id = u.id AND r.rol_codigo IN ('gerencia', 'finanzas', 'ti'))),
        'items', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                             'id', v.id, 'categoria', v.categoria, 'nombre', v.nombre, 'titular', v.titular, 'vence', v.vence, 'dias', v.vence - v_hoy,
                             'dias_aviso', v.dias_aviso,
                             'estado', CASE WHEN v.vence < v_hoy THEN 'vencido' WHEN v.vence <= v_hoy + v.dias_aviso THEN 'por_vencer' ELSE 'al_dia' END,
                             'responsable_id', v.responsable_id, 'responsable', coalesce(nullif(u.nombre, ''), u.login), 'observacion', v.observacion,
                             'historial', (SELECT coalesce(jsonb_agg(jsonb_build_object('vence', h.vence, 'renovado_en', h.reemplazado_en) ORDER BY h.vence DESC), '[]')
                                             FROM mae.vencimiento_admin h WHERE h.reemplazado_por_id IS NOT NULL AND h.anulado_en IS NULL
                                              AND lower(h.categoria) = lower(v.categoria) AND lower(h.nombre) = lower(v.nombre)))
                             ORDER BY v.vence, v.categoria, v.nombre), '[]')
                    FROM mae.vencimiento_admin v LEFT JOIN seg.usuario u ON u.id = v.responsable_id
                   WHERE v.reemplazado_en IS NULL AND v.anulado_en IS NULL));
END $function$;

-- Crear o corregir uno
CREATE OR REPLACE FUNCTION mae.fn_guardar_vencimiento_admin(p_id bigint, p_datos jsonb)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := mae.fn_exigir_venc_admin(); v_hoy date := mae.fn_hoy(); v_id bigint;
    v_cat text := btrim(regexp_replace(coalesce(p_datos ->> 'categoria', ''), '\s+', ' ', 'g'));
    v_nom text := btrim(regexp_replace(coalesce(p_datos ->> 'nombre', ''), '\s+', ' ', 'g'));
    v_tit text := nullif(btrim(regexp_replace(coalesce(p_datos ->> 'titular', ''), '\s+', ' ', 'g')), '');
    v_obs text := nullif(btrim(coalesce(p_datos ->> 'observacion', '')), '');
    v_vence date; v_dias integer; v_resp bigint;
BEGIN
    IF length(v_cat) < 2 THEN RAISE EXCEPTION 'Elegí o escribí qué tipo de vencimiento es (por ejemplo «Carnet de conducir»)' USING ERRCODE = '22023'; END IF;
    IF length(v_cat) > 60 THEN RAISE EXCEPTION 'El tipo puede tener hasta 60 letras' USING ERRCODE = '22023'; END IF;
    IF length(v_nom) < 2 THEN RAISE EXCEPTION 'Escribí qué es lo que vence (por ejemplo el dominio o de quién es el carnet)' USING ERRCODE = '22023'; END IF;
    IF length(v_nom) > 120 OR length(v_tit) > 120 THEN RAISE EXCEPTION 'El nombre y «de quién o de qué» pueden tener hasta 120 letras' USING ERRCODE = '22023'; END IF;
    IF length(v_obs) > 500 THEN RAISE EXCEPTION 'La nota puede tener hasta 500 letras' USING ERRCODE = '22023'; END IF;
    IF coalesce(p_datos ->> 'vence', '') !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Indicá la fecha de vencimiento' USING ERRCODE = '22023'; END IF;
    v_vence := (p_datos ->> 'vence')::date;
    IF v_vence > v_hoy + interval '15 years' OR v_vence < v_hoy - interval '5 years' THEN
        RAISE EXCEPTION 'Revisá la fecha de vencimiento (%)', to_char(v_vence, 'DD/MM/YYYY') USING ERRCODE = '22023';
    END IF;
    v_dias := CASE WHEN coalesce(p_datos ->> 'dias_aviso', '') ~ '^\d{1,3}$' THEN (p_datos ->> 'dias_aviso')::integer ELSE 30 END;
    IF v_dias NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Los días de aviso van de 1 a 365' USING ERRCODE = '22023'; END IF;
    v_resp := CASE WHEN coalesce(p_datos ->> 'responsable_id', '') ~ '^\d+$' THEN (p_datos ->> 'responsable_id')::bigint END;
    IF v_resp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM seg.usuario u WHERE u.id = v_resp AND u.activo
                                             AND EXISTS (SELECT 1 FROM seg.usuario_rol r WHERE r.usuario_id = u.id AND r.rol_codigo IN ('gerencia', 'finanzas', 'ti'))) THEN
        RAISE EXCEPTION 'El responsable tiene que ser alguien de Gerencia, Finanzas o TI' USING ERRCODE = '22023';
    END IF;

    IF p_id IS NULL THEN
        IF EXISTS (SELECT 1 FROM mae.vencimiento_admin WHERE reemplazado_en IS NULL AND anulado_en IS NULL
                      AND lower(categoria) = lower(v_cat) AND lower(nombre) = lower(v_nom)) THEN
            RAISE EXCEPTION 'Ya hay un «%» cargado para «%»: corregilo o renovalo desde la lista', v_cat, v_nom USING ERRCODE = '23505';
        END IF;
        INSERT INTO mae.vencimiento_admin (categoria, nombre, titular, vence, dias_aviso, responsable_id, observacion, creado_por, actualizado_por)
        VALUES (v_cat, v_nom, v_tit, v_vence, v_dias, v_resp, v_obs, v_usr, v_usr) RETURNING id INTO v_id;
    ELSE
        UPDATE mae.vencimiento_admin
           SET categoria = v_cat, nombre = v_nom, titular = v_tit, dias_aviso = v_dias, responsable_id = v_resp, observacion = v_obs,
               -- si cambia la fecha, los avisos empiezan de nuevo
               avisos_enviados = CASE WHEN vence = v_vence THEN avisos_enviados ELSE '{}' END, vence = v_vence,
               actualizado_en = now(), actualizado_por = v_usr
         WHERE id = p_id AND reemplazado_en IS NULL AND anulado_en IS NULL RETURNING id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Ese vencimiento no existe o ya fue renovado o anulado' USING ERRCODE = 'P0002'; END IF;
    END IF;
    RETURN v_id;
END $function$;

-- Renovar: el anterior queda en el historial y nace uno nuevo con la fecha nueva
CREATE OR REPLACE FUNCTION mae.fn_renovar_vencimiento_admin(p_id bigint, p_vence date, p_observacion text DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := mae.fn_exigir_venc_admin(); v mae.vencimiento_admin%ROWTYPE; v_id bigint; v_hoy date := mae.fn_hoy();
BEGIN
    SELECT * INTO v FROM mae.vencimiento_admin WHERE id = p_id AND reemplazado_en IS NULL AND anulado_en IS NULL FOR UPDATE;
    IF v.id IS NULL THEN RAISE EXCEPTION 'Ese vencimiento no existe o ya fue renovado o anulado' USING ERRCODE = 'P0002'; END IF;
    IF p_vence IS NULL THEN RAISE EXCEPTION 'Indicá hasta cuándo quedó renovado' USING ERRCODE = '22023'; END IF;
    IF p_vence <= v.vence THEN RAISE EXCEPTION 'La fecha nueva tiene que ser posterior a la anterior (%)', to_char(v.vence, 'DD/MM/YYYY') USING ERRCODE = '22023'; END IF;
    IF p_vence > v_hoy + interval '15 years' THEN RAISE EXCEPTION 'Revisá la fecha (%)', to_char(p_vence, 'DD/MM/YYYY') USING ERRCODE = '22023'; END IF;
    IF length(p_observacion) > 500 THEN RAISE EXCEPTION 'La nota puede tener hasta 500 letras' USING ERRCODE = '22023'; END IF;
    INSERT INTO mae.vencimiento_admin (categoria, nombre, titular, vence, dias_aviso, responsable_id, observacion, creado_por, actualizado_por)
    VALUES (v.categoria, v.nombre, v.titular, p_vence, v.dias_aviso, v.responsable_id, coalesce(nullif(btrim(p_observacion), ''), v.observacion), v_usr, v_usr)
    RETURNING id INTO v_id;
    UPDATE mae.vencimiento_admin SET reemplazado_en = now(), reemplazado_por_id = v_id, actualizado_en = now(), actualizado_por = v_usr WHERE id = p_id;
    RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION mae.fn_anular_vencimiento_admin(p_id bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := mae.fn_exigir_venc_admin();
BEGIN
    IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'Escribí por qué se quita (por ejemplo «el dominio ya no se usa»)' USING ERRCODE = '22023'; END IF;
    UPDATE mae.vencimiento_admin SET anulado_en = now(), anulado_por = v_usr, motivo_anulacion = left(btrim(p_motivo), 300), actualizado_en = now(), actualizado_por = v_usr
     WHERE id = p_id AND reemplazado_en IS NULL AND anulado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ese vencimiento no existe o ya fue renovado o anulado' USING ERRCODE = 'P0002'; END IF;
END $function$;

-- Los avisos: una vez por día. Tres momentos por vencimiento: al entrar en el plazo, a los 7 días y el día que vence.
CREATE OR REPLACE FUNCTION mae.fn_vencimientos_admin_avisar()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v record; v_hoy date := mae.fn_hoy(); v_momento text; v_dias integer; v_titulo text; v_cuerpo text; v_dest bigint[]; v_gerencia bigint[]; n integer := 0;
        v_url constant text := '/ajustes/gastos-fijos?vista=vencimientos'; v_quien bigint; u bigint;
BEGIN
    SELECT array_agg(DISTINCT r.usuario_id) INTO v_gerencia FROM seg.usuario_rol r JOIN seg.usuario us ON us.id = r.usuario_id AND us.activo WHERE r.rol_codigo = 'gerencia';
    FOR v IN SELECT * FROM mae.vencimiento_admin WHERE reemplazado_en IS NULL AND anulado_en IS NULL AND vence <= v_hoy + dias_aviso ORDER BY vence FOR UPDATE LOOP
        v_dias := v.vence - v_hoy;
        v_momento := CASE WHEN v_dias <= 0 THEN 'vence' WHEN v_dias <= 7 AND v.dias_aviso > 7 THEN 'siete' ELSE 'plazo' END;
        CONTINUE WHEN v_momento = ANY (v.avisos_enviados);
        v_titulo := v.categoria || ': ' || v.nombre || CASE WHEN v_dias < 0 THEN ' venció hace ' || abs(v_dias) || CASE WHEN abs(v_dias) = 1 THEN ' día' ELSE ' días' END
                                                             WHEN v_dias = 0 THEN ' vence hoy'
                                                             ELSE ' vence en ' || v_dias || CASE WHEN v_dias = 1 THEN ' día' ELSE ' días' END END;
        v_cuerpo := 'Vence el ' || to_char(v.vence, 'DD/MM/YYYY') || coalesce(' · ' || v.titular, '') || coalesce(' · ' || v.observacion, '');
        v_dest := (SELECT array_agg(DISTINCT x) FROM unnest(coalesce(v_gerencia, '{}') || CASE WHEN v.responsable_id IS NOT NULL THEN ARRAY[v.responsable_id] ELSE '{}'::bigint[] END) x);
        IF v_dest IS NOT NULL AND to_regprocedure('ops.fn_avisar(bigint[],text,text,text,text,boolean)') IS NOT NULL THEN
            BEGIN
                PERFORM ops.fn_avisar(v_dest, 'venc-admin:' || v.id || ':' || v_momento, v_titulo, v_cuerpo, v_url, v_dias <= 0);
            EXCEPTION WHEN OTHERS THEN NULL;   -- el aviso al teléfono nunca frena la tarea
            END;
        END IF;
        -- El chat de Iris: al responsable si puede hablar con Iris; si no, a Gerencia
        IF to_regprocedure('ia.fn_chat_abrir(bigint,text,text,text,text)') IS NOT NULL AND to_regprocedure('ia.fn_puede_asistente(bigint)') IS NOT NULL THEN
            BEGIN
                v_quien := CASE WHEN v.responsable_id IS NOT NULL AND ia.fn_puede_asistente(v.responsable_id) THEN v.responsable_id END;
                FOREACH u IN ARRAY CASE WHEN v_quien IS NOT NULL THEN ARRAY[v_quien] ELSE coalesce(v_gerencia, '{}') END LOOP
                    PERFORM ia.fn_chat_abrir(u, 'gerencia', 'venc-admin:' || v.id || ':' || v_momento, v_titulo,
                        'Hola, soy Iris. ' || v_titulo || ' (' || to_char(v.vence, 'DD/MM/YYYY') || ')' || coalesce(', de ' || v.titular, '') || '.'
                        || E'\n\n' || CASE WHEN v_dias <= 0 THEN '¿Ya se renovó? Si es así, cargá la fecha nueva con «Renovar» en Administración › Vencimientos y dejo de avisar.'
                                           ELSE '¿Quién se ocupa de renovarlo y para cuándo? Cuando esté, cargá la fecha nueva con «Renovar» en Administración › Vencimientos.' END);
                END LOOP;
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
        UPDATE mae.vencimiento_admin SET avisos_enviados = avisos_enviados || v_momento WHERE id = v.id;
        n := n + 1;
    END LOOP;
    RETURN n;
END $function$;

-- Permisos: la web usa la lista y las cuatro acciones (copiados de los vencimientos de camiones); avisar, solo la base
DO $g$
DECLARE f text; r record;
BEGIN
    FOREACH f IN ARRAY ARRAY['mae.fn_exigir_venc_admin()', 'mae.fn_vencimientos_admin()', 'mae.fn_guardar_vencimiento_admin(bigint,jsonb)',
                             'mae.fn_renovar_vencimiento_admin(bigint,date,text)', 'mae.fn_anular_vencimiento_admin(bigint,text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = to_regprocedure('mae.fn_vencimientos()') AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, r.rol);
        END LOOP;
    END LOOP;
    REVOKE ALL ON FUNCTION mae.fn_vencimientos_admin_avisar() FROM PUBLIC;
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'tc_app', 'tc_admin', 'tc_lectura', 'tc_chofer', 'tc_cliente', 'tc_auditor') LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION mae.fn_vencimientos_admin_avisar() FROM %I', r.rolname);
    END LOOP;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x WHERE c.oid = 'mae.vencimiento'::regclass LOOP
        EXECUTE format('GRANT %s ON mae.vencimiento_admin TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- La tarea de cada mañana (8:05 de Mendoza = 11:05 UTC)
DO $do$
BEGIN
    IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule('vencimientos_admin', '5 11 * * *', 'SELECT mae.fn_vencimientos_admin_avisar()');
    END IF;
END $do$;

-- Prueba con datos ZZ que termina en error a propósito (no guarda nada)
DO $t$
DECLARE v_usr bigint; v_id bigint; v_nuevo bigint; j jsonb;
BEGIN
    SELECT us.id INTO v_usr FROM seg.usuario us JOIN seg.usuario_rol r ON r.usuario_id = us.id AND r.rol_codigo = 'gerencia' WHERE us.activo ORDER BY us.id LIMIT 1;
    IF v_usr IS NULL THEN RETURN; END IF;
    BEGIN
        PERFORM set_config('app.usuario_id', v_usr::text, true);
        v_id := mae.fn_guardar_vencimiento_admin(NULL, jsonb_build_object('categoria', 'ZZ Dominio web', 'nombre', 'zz-prueba.cl', 'vence', (mae.fn_hoy() + 10)::text, 'dias_aviso', '30'));
        j := mae.fn_vencimientos_admin();
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'items') x WHERE (x ->> 'id')::bigint = v_id AND x ->> 'estado' = 'por_vencer' AND (x ->> 'dias')::int = 10) THEN
            RAISE EXCEPTION 'Migración 444: el vencimiento de prueba no aparece por vencer';
        END IF;
        IF mae.fn_vencimientos_admin_avisar() < 1 OR mae.fn_vencimientos_admin_avisar() <> 0 THEN RAISE EXCEPTION 'Migración 444: el aviso tiene que salir una sola vez'; END IF;
        v_nuevo := mae.fn_renovar_vencimiento_admin(v_id, mae.fn_hoy() + 375, NULL);
        j := mae.fn_vencimientos_admin();
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'items') x WHERE (x ->> 'id')::bigint = v_nuevo AND x ->> 'estado' = 'al_dia' AND jsonb_array_length(x -> 'historial') = 1)
           OR EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'items') x WHERE (x ->> 'id')::bigint = v_id) THEN
            RAISE EXCEPTION 'Migración 444: al renovar tiene que quedar el nuevo al día y el anterior en el historial';
        END IF;
        PERFORM mae.fn_anular_vencimiento_admin(v_nuevo, 'ZZ prueba');
        RAISE EXCEPTION 'ZZ-fin-de-prueba' USING ERRCODE = 'ZZ444';
    EXCEPTION WHEN SQLSTATE 'ZZ444' THEN NULL;   -- todo lo de la prueba se deshace
    END;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 444 aplicada' AS resultado,
       coalesce((SELECT true FROM pg_proc WHERE oid = to_regprocedure('cron.schedule(text,text,text)')), false) AS tarea_programada,
       has_function_privilege('tc_app', 'mae.fn_vencimientos_admin()', 'EXECUTE') AND NOT has_function_privilege('tc_app', 'mae.fn_vencimientos_admin_avisar()', 'EXECUTE') AS la_web_la_puede_usar;

COMMIT;
