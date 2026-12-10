-- Migración 455 · Prueba de ralentí por camión: lo que consume de verdad en ralentí contra lo que dice la telemetría
-- No cambia web.version_base.
--
-- Pedido (10/12/2026): se midió con probeta certificada cuánto consume el SDKZ64 en una hora de ralentí: 1,84 L. La
-- telemetría del camión dice 1,1 L. Son 0,74 L por hora que el camión gasta y la telemetría no cuenta: en un viaje con
-- 20 horas de ralentí son casi 15 L que hoy aparecen como «diferencia» y se le descuentan al chofer. Hay que dejarlo
-- registrado, que sea por camión (se va a probar el resto de la flota) y que el sistema lo use.
-- Decisiones del usuario: se usa en el cierre de viaje Y en el ralentí del mes; los camiones sin prueba no se ajustan,
-- se muestra el promedio de los probados para que decida quien cierra; los cierres ya aprobados no se tocan, se lista
-- cuánto cambiarían.
--
-- Cómo queda:
--   · fue.prueba_ralenti: cada prueba (camión, fecha, minutos, litros medidos, litros de la telemetría, instrumento) y
--     desde qué fecha se aplica. Vale la última prueba vigente del camión. La carga Administración de combustible,
--     Gerencia o TI; se anula con motivo. Queda quién y cuándo.
--   · fue.fn_ajuste_ralenti_l(camión, fecha, horas): los litros que la telemetría no contó = horas × (medido − telemetría).
--   · Cierre de viaje (fue.fn_resultado_viaje): a la diferencia se le restan esos litros, a la vista («ajuste por
--     ralentí medido»). Solo viajes que llegan desde la fecha «se aplica desde» de la prueba. Camión sin prueba: aviso
--     con el promedio de los probados y cuánto sería en ese viaje; no se ajusta solo.
--   · Ralentí del mes (fue.fn_ralenti_mes): los litros de ralentí de cada día se llevan al consumo medido del camión
--     (OJO: sube los litros de ralentí del chofer en los camiones con prueba).
--   · fue.fn_pruebas_ralenti(): lo que muestra la web, con los cierres ya aprobados y cuánto cambiarían (no los toca).
-- Si el cálculo del cierre o del ralentí de la base real no es el esperado, esa parte NO se toca y el resultado lo dice
-- (queda todo registrado igual). No carga datos (la prueba del SDKZ64 se carga desde la pantalla). No activa RLS.
-- Se puede correr más de una vez.
-- Resultado esperado: «migración 455 aplicada | cierre_de_viaje_ajusta = true | ralenti_del_mes_ajusta = true | la_web_la_puede_usar = true».

BEGIN;

DO $do$
BEGIN
    IF to_regclass('fue.cierre_viaje') IS NULL OR to_regclass('mae.camion') IS NULL OR to_regprocedure('fue.fn_ralenti_mes(date)') IS NULL THEN
        RAISE EXCEPTION 'Faltan los cierres de combustible y el ralentí del mes: avisar antes de seguir';
    END IF;
END $do$;

CREATE TABLE IF NOT EXISTS fue.prueba_ralenti (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    camion_id         bigint NOT NULL REFERENCES mae.camion (id),
    fecha             date NOT NULL,
    minutos           numeric(7,1) NOT NULL CHECK (minutos >= 10),
    litros_medidos    numeric(8,3) NOT NULL CHECK (litros_medidos > 0),
    litros_telemetria numeric(8,3) NOT NULL CHECK (litros_telemetria >= 0),
    aplica_desde      date NOT NULL,
    instrumento       text,
    observacion       text,
    estado            text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'anulada')),
    motivo_anulacion  text,
    anulada_por       bigint,
    anulada_en        timestamptz,
    creado_por        bigint,
    creado_en         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_prueba_ralenti_camion ON fue.prueba_ralenti (camion_id, aplica_desde DESC) WHERE estado = 'vigente';
COMMENT ON TABLE fue.prueba_ralenti IS 'Migración 455 · Prueba de consumo en ralentí de un camión: litros medidos (probeta) contra los que informa la telemetría en el mismo tiempo. La diferencia por hora corrige el cierre de viaje y el ralentí del mes.';

-- La prueba que vale para un camión en una fecha: la última vigente que ya se aplica
CREATE OR REPLACE FUNCTION fue.fn_prueba_ralenti_de(p_camion bigint, p_fecha date)
RETURNS TABLE (id bigint, medido_l_h numeric, telemetria_l_h numeric, diferencia_l_h numeric, fecha date, aplica_desde date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT p.id, round(p.litros_medidos * 60 / p.minutos, 3), round(p.litros_telemetria * 60 / p.minutos, 3),
           round((p.litros_medidos - p.litros_telemetria) * 60 / p.minutos, 3), p.fecha, p.aplica_desde
      FROM fue.prueba_ralenti p
     WHERE p.camion_id = p_camion AND p.estado = 'vigente' AND p.aplica_desde <= coalesce(p_fecha, current_date)
     ORDER BY p.aplica_desde DESC, p.fecha DESC, p.id DESC LIMIT 1
$function$;

-- Litros que la telemetría no contó en esas horas de ralentí (0 si el camión no tiene prueba)
CREATE OR REPLACE FUNCTION fue.fn_ajuste_ralenti_l(p_camion bigint, p_fecha date, p_horas numeric)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((SELECT round(greatest(coalesce(p_horas, 0), 0) * x.diferencia_l_h, 2) FROM fue.fn_prueba_ralenti_de(p_camion, p_fecha) x), 0)
$function$;

-- El promedio de los camiones probados (la última prueba vigente de cada uno)
CREATE OR REPLACE FUNCTION fue.fn_ralenti_promedio_probados()
RETURNS TABLE (camiones integer, medido_l_h numeric, telemetria_l_h numeric, diferencia_l_h numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT count(*)::integer, round(avg(x.medido_l_h), 2), round(avg(x.telemetria_l_h), 2), round(avg(x.diferencia_l_h), 2)
      FROM (SELECT DISTINCT p.camion_id FROM fue.prueba_ralenti p WHERE p.estado = 'vigente') c
      CROSS JOIN LATERAL fue.fn_prueba_ralenti_de(c.camion_id, current_date + 3650) x
$function$;

CREATE OR REPLACE FUNCTION fue.fn_exigir_prueba_ralenti()
RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual();
BEGIN
    IF v_usr IS NULL OR NOT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr AND rol_codigo IN ('adm_combustible', 'gerencia', 'ti')) THEN
        RAISE EXCEPTION 'Las pruebas de ralentí las carga Administración de combustible, Gerencia o TI' USING ERRCODE = '42501';
    END IF;
    RETURN v_usr;
END $function$;

CREATE OR REPLACE FUNCTION fue.fn_guardar_prueba_ralenti(p jsonb)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fue.fn_exigir_prueba_ralenti(); v_id bigint;
    v_camion bigint := (p ->> 'camion_id')::bigint; v_fecha date := (p ->> 'fecha')::date; v_min numeric := (p ->> 'minutos')::numeric;
    v_med numeric := (p ->> 'litros_medidos')::numeric; v_tel numeric := (p ->> 'litros_telemetria')::numeric;
    v_desde date := coalesce((p ->> 'aplica_desde')::date, (now() AT TIME ZONE 'America/Argentina/Mendoza')::date);
BEGIN
    IF v_camion IS NULL OR NOT EXISTS (SELECT 1 FROM mae.camion WHERE id = v_camion AND eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'Elegí el camión' USING ERRCODE = '22023';
    END IF;
    IF v_fecha IS NULL THEN RAISE EXCEPTION 'Poné la fecha de la prueba' USING ERRCODE = '22023'; END IF;
    IF v_fecha > (now() AT TIME ZONE 'America/Argentina/Mendoza')::date THEN RAISE EXCEPTION 'La fecha de la prueba no puede ser futura' USING ERRCODE = '22023'; END IF;
    IF v_min IS NULL OR v_min < 10 THEN RAISE EXCEPTION 'La prueba tiene que durar al menos 10 minutos (lo normal es una hora)' USING ERRCODE = '22023'; END IF;
    IF v_med IS NULL OR v_med <= 0 THEN RAISE EXCEPTION 'Escribí los litros medidos con la probeta' USING ERRCODE = '22023'; END IF;
    IF v_tel IS NULL OR v_tel < 0 THEN RAISE EXCEPTION 'Escribí los litros que marcó la telemetría en ese mismo tiempo' USING ERRCODE = '22023'; END IF;
    IF v_med * 60 / v_min > 10 OR v_tel * 60 / v_min > 10 THEN
        RAISE EXCEPTION 'Da más de 10 litros por hora de ralentí: revisá los litros y los minutos' USING ERRCODE = '22023';
    END IF;
    INSERT INTO fue.prueba_ralenti (camion_id, fecha, minutos, litros_medidos, litros_telemetria, aplica_desde, instrumento, observacion, creado_por)
    VALUES (v_camion, v_fecha, v_min, v_med, v_tel, v_desde, left(nullif(btrim(p ->> 'instrumento'), ''), 200), left(nullif(btrim(p ->> 'observacion'), ''), 500), v_usr)
    RETURNING id INTO v_id;
    RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION fue.fn_anular_prueba_ralenti(p_id bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fue.fn_exigir_prueba_ralenti();
BEGIN
    IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'Escribí por qué se anula la prueba' USING ERRCODE = '22023'; END IF;
    UPDATE fue.prueba_ralenti SET estado = 'anulada', motivo_anulacion = left(btrim(p_motivo), 300), anulada_por = v_usr, anulada_en = now()
     WHERE id = p_id AND estado = 'vigente';
    IF NOT FOUND THEN RAISE EXCEPTION 'La prueba no existe o ya estaba anulada' USING ERRCODE = 'P0002'; END IF;
END $function$;

-- Lo que muestra la web
CREATE OR REPLACE FUNCTION fue.fn_pruebas_ralenti()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual(); pr record;
BEGIN
    IF v_usr IS NULL THEN RAISE EXCEPTION 'Iniciá sesión' USING ERRCODE = '42501'; END IF;
    SELECT * INTO pr FROM fue.fn_ralenti_promedio_probados();
    RETURN jsonb_build_object(
        'puede_cargar', EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr AND rol_codigo IN ('adm_combustible', 'gerencia', 'ti')),
        'promedio', CASE WHEN coalesce(pr.camiones, 0) > 0 THEN jsonb_build_object('camiones', pr.camiones, 'medido_l_h', pr.medido_l_h,
                                                                                'telemetria_l_h', pr.telemetria_l_h, 'diferencia_l_h', pr.diferencia_l_h) END,
        'camiones', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'camion_id', m.id, 'patente', m.patente,
                       'prueba', (SELECT jsonb_build_object('id', x.id, 'medido_l_h', x.medido_l_h, 'telemetria_l_h', x.telemetria_l_h,
                                                            'diferencia_l_h', x.diferencia_l_h, 'fecha', x.fecha, 'aplica_desde', x.aplica_desde)
                                    FROM fue.fn_prueba_ralenti_de(m.id, current_date + 3650) x)) ORDER BY m.patente)
              FROM mae.camion m WHERE m.eliminado_en IS NULL AND m.fecha_baja IS NULL), '[]'::jsonb),
        'pruebas', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'id', p.id, 'camion_id', p.camion_id, 'patente', m.patente, 'fecha', p.fecha, 'minutos', p.minutos,
                       'litros_medidos', p.litros_medidos, 'litros_telemetria', p.litros_telemetria,
                       'medido_l_h', round(p.litros_medidos * 60 / p.minutos, 2), 'telemetria_l_h', round(p.litros_telemetria * 60 / p.minutos, 2),
                       'diferencia_l_h', round((p.litros_medidos - p.litros_telemetria) * 60 / p.minutos, 2),
                       'aplica_desde', p.aplica_desde, 'instrumento', p.instrumento, 'observacion', p.observacion, 'estado', p.estado,
                       'motivo_anulacion', p.motivo_anulacion, 'cargada_por', (SELECT u.nombre FROM seg.usuario u WHERE u.id = p.creado_por),
                       'cargada_en', p.creado_en) ORDER BY p.creado_en DESC)
              FROM fue.prueba_ralenti p JOIN mae.camion m ON m.id = p.camion_id), '[]'::jsonb),
        -- Cierres ya aprobados de los camiones con prueba: cuánto cambiarían (no se tocan)
        'cierres_aprobados', coalesce((
            SELECT jsonb_agg(z ORDER BY z ->> 'llegada' DESC)
              FROM (SELECT jsonb_build_object(
                               'cierre_id', c.id, 'numero', c.numero, 'patente', m.patente,
                               'chofer', CASE WHEN c.chofer_responsable_id IS NULL THEN NULL ELSE ops.fn_nombre_chofer(c.chofer_responsable_id) END,
                               'llegada', (c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date,
                               'horas_ralenti', c.horas_ralenti, 'descontado_l', c.imputable_total_l,
                               'ajuste_l', round(c.horas_ralenti * x.diferencia_l_h, 1),
                               'descontaria_l', round(greatest(c.imputable_total_l - c.horas_ralenti * x.diferencia_l_h, 0), 1),
                               'de_menos_l', round(least(c.imputable_total_l, greatest(c.horas_ralenti * x.diferencia_l_h, 0)), 1)) AS z
                      FROM fue.cierre_viaje c
                      JOIN mae.camion m ON m.id = c.camion_id
                      CROSS JOIN LATERAL fue.fn_prueba_ralenti_de(c.camion_id, current_date + 3650) x
                     WHERE c.estado = 'aprobado' AND c.eliminado_en IS NULL AND coalesce(c.imputable_total_l, 0) > 0 AND coalesce(c.horas_ralenti, 0) > 0
                       AND x.diferencia_l_h > 0 AND (c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date < x.aplica_desde
                       AND c.llegada_ts > now() - interval '120 days') q), '[]'::jsonb));
END $function$;

-- El cierre de viaje usa la prueba (parche con anclas de una línea; si no es el esperado, no se toca)
DO $do$
DECLARE v text; k integer; par text[]; ok boolean := true;
    cambios constant text[] := ARRAY[
        $a$    v_chofer bigint; v_propuesto bigint;$a$,
        $n$    v_chofer bigint; v_propuesto bigint; v_aj numeric; v_hr numeric; v_pr record;$n$,
        $a$    v_dif := (cm ->> 'diferencia_l')::numeric;$a$,
        $n$    v_dif := (cm ->> 'diferencia_l')::numeric; v_hr := (cm ->> 'horas_ralenti')::numeric; v_aj := fue.fn_ajuste_ralenti_l(p_camion, ((h ->> 'llegada_ts')::timestamptz AT TIME ZONE 'America/Argentina/Mendoza')::date, v_hr); IF v_dif IS NOT NULL AND v_aj <> 0 THEN cm := cm || jsonb_build_object('diferencia_sin_ajuste_l', v_dif, 'ajuste_ralenti_l', v_aj, 'diferencia_l', round(v_dif - v_aj, 2)); v_avisos := v_avisos || to_jsonb(format('Ajuste por ralentí medido (migración 455): %s h de ralentí × la diferencia probada en este camión = %s L que el camión gastó y la telemetría no contó. La diferencia pasa de %s a %s L.', translate(v_hr::text, '.', ','), translate(v_aj::text, '.', ','), translate(v_dif::text, '.', ','), translate(round(v_dif - v_aj, 2)::text, '.', ','))); v_dif := round(v_dif - v_aj, 2); ELSIF v_dif IS NOT NULL AND coalesce(v_hr, 0) > 0 AND NOT EXISTS (SELECT 1 FROM fue.prueba_ralenti q WHERE q.camion_id = p_camion AND q.estado = 'vigente') THEN SELECT * INTO v_pr FROM fue.fn_ralenti_promedio_probados(); IF coalesce(v_pr.camiones, 0) > 0 AND v_pr.diferencia_l_h > 0 THEN v_avisos := v_avisos || to_jsonb(format('Este camión no tiene prueba de ralentí. En los camiones ya probados (%s) la telemetría cuenta %s L menos por hora: en este viaje (%s h de ralentí) serían unos %s L. No se ajustó: decidilo vos.', v_pr.camiones, translate(v_pr.diferencia_l_h::text, '.', ','), translate(v_hr::text, '.', ','), translate(round(v_hr * v_pr.diferencia_l_h, 1)::text, '.', ','))); END IF; END IF;$n$];
BEGIN
    IF to_regprocedure('fue.fn_resultado_viaje(bigint,bigint,jsonb,jsonb,jsonb)') IS NULL THEN RETURN; END IF;
    v := replace(pg_get_functiondef('fue.fn_resultado_viaje(bigint,bigint,jsonb,jsonb,jsonb)'::regprocedure), E'\r', '');
    IF position('fue.fn_ajuste_ralenti_l(' IN v) > 0 THEN RETURN; END IF;
    FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
        par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
        IF (length(v) - length(replace(v, par[1], ''))) / length(par[1]) <> 1 THEN ok := false; EXIT; END IF;
        v := replace(v, par[1], par[2]);
    END LOOP;
    IF ok THEN EXECUTE v; END IF;
END $do$;

-- El ralentí del mes usa la prueba (ídem)
DO $do$
DECLARE v text;
    a constant text := $a$SELECT c.chofer_id, round(coalesce(sum(c.ralenti_l), 0), 2) AS l, round(sum(c.ralenti_h), 2) AS h,$a$;
    n constant text := $n$SELECT c.chofer_id, round(coalesce(sum(c.ralenti_l + fue.fn_ajuste_ralenti_l(c.camion_id, c.fecha, c.ralenti_h)), 0), 2) AS l, round(sum(c.ralenti_h), 2) AS h,$n$;
BEGIN
    v := replace(pg_get_functiondef('fue.fn_ralenti_mes(date)'::regprocedure), E'\r', '');
    IF position('fue.fn_ajuste_ralenti_l(' IN v) > 0 THEN RETURN; END IF;
    IF (length(v) - length(replace(v, a, ''))) / length(a) = 1 THEN EXECUTE replace(v, a, n); END IF;
END $do$;

-- Permisos
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fue.fn_prueba_ralenti_de(bigint,date)', 'fue.fn_ralenti_mes(date)'],
        ['fue.fn_ajuste_ralenti_l(bigint,date,numeric)', 'fue.fn_ralenti_mes(date)'],
        ['fue.fn_ralenti_promedio_probados()', 'fue.fn_ralenti_mes(date)'],
        ['fue.fn_pruebas_ralenti()', 'fue.fn_ralenti_mes(date)'],
        ['fue.fn_exigir_prueba_ralenti()', 'fue.fn_cerrar_ralenti(bigint,date,numeric,text,numeric,text)'],
        ['fue.fn_guardar_prueba_ralenti(jsonb)', 'fue.fn_cerrar_ralenti(bigint,date,numeric,text,numeric,text)'],
        ['fue.fn_anular_prueba_ralenti(bigint,text)', 'fue.fn_cerrar_ralenti(bigint,date,numeric,text,numeric,text)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x WHERE c.oid = 'fue.cierre_ralenti'::regclass LOOP
        EXECUTE format('GRANT %s ON fue.prueba_ralenti TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 455 aplicada' AS resultado,
       coalesce(position('fue.fn_ajuste_ralenti_l(' IN pg_get_functiondef(to_regprocedure('fue.fn_resultado_viaje(bigint,bigint,jsonb,jsonb,jsonb)'))) > 0, false) AS cierre_de_viaje_ajusta,
       position('fue.fn_ajuste_ralenti_l(' IN pg_get_functiondef('fue.fn_ralenti_mes(date)'::regprocedure)) > 0 AS ralenti_del_mes_ajusta,
       has_function_privilege('tc_app', 'fue.fn_pruebas_ralenti()', 'EXECUTE') AND has_function_privilege('tc_app', 'fue.fn_guardar_prueba_ralenti(jsonb)', 'EXECUTE') AS la_web_la_puede_usar;

COMMIT;
