-- =====================================================================================
-- Migración 390 · Llave para que Telemetría pueda dejar una infracción de horario «sin sanción»
-- =====================================================================================
-- Pedido (28/11/2026): dar por un tiempo a Telemetría (rol analista_control) el permiso de «Sin sanción» en las noches
-- con infracción de horario, y después quitárselo.
--   · Parámetro nuevo tel.sin_sancion_telemetria: false (como hasta hoy) o true (Telemetría también puede).
--   · tel.fn_puede_sin_sancion(): Gerencia, jefe de Operaciones y TI siempre; Telemetría solo con la llave en true.
--   · La usan tel.fn_sin_sancion_fuera_horario (la que guarda) y tel.fn_fuera_horario (muestra o no el enlace).
--   · Solo «Sin sanción»: anular actas, poner montos y agregar tipos siguen siendo de Gerencia, Operaciones y TI.
-- Se prende y se apaga con un UPDATE del parámetro (sin tocar la web). No cambia web.version_base. Se puede correr más
-- de una vez y no cambia el valor de la llave si ya existe.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('tel.fn_sin_sancion_fuera_horario(bigint, text)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 389 (20261128100000_horario_tope_23_y_tipos_de_acta.sql): correrla antes que esta';
    END IF;
END $v$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'tel.sin_sancion_telemetria', 'false'::jsonb,
       'Migración 390: true = Telemetría (analista_control) también puede dejar una infracción de horario «sin sanción». false = solo Gerencia, jefe de Operaciones y TI.'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'tel.sin_sancion_telemetria' AND eliminado_en IS NULL);

CREATE OR REPLACE FUNCTION tel.fn_puede_sin_sancion()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT ops.fn_rol_acta(ops.fn_roles_acta('monto'))
        OR (coalesce((SELECT valor::text FROM ref.parametro WHERE codigo = 'tel.sin_sancion_telemetria' AND eliminado_en IS NULL), 'false') = 'true'
            AND ops.fn_rol_acta(ARRAY['analista_control']))
$f$;
COMMENT ON FUNCTION tel.fn_puede_sin_sancion() IS 'Migración 390: quién puede dejar una infracción de horario sin sanción (Telemetría, solo con tel.sin_sancion_telemetria = true).';

CREATE OR REPLACE FUNCTION tel.fn_sin_sancion_fuera_horario(p_id bigint, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE f tel.fuera_horario%ROWTYPE;
BEGIN
    IF NOT tel.fn_puede_sin_sancion() THEN
        RAISE EXCEPTION 'Dejar una infracción sin sanción lo deciden Gerencia, el jefe de Operaciones o TI' USING ERRCODE = '42501';
    END IF;
    IF length(btrim(coalesce(p_motivo, ''))) < 5 THEN RAISE EXCEPTION 'Escribí por qué no corresponde sanción' USING ERRCODE = '22023'; END IF;
    SELECT * INTO f FROM tel.fuera_horario WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'No encuentro esa noche fuera de horario' USING ERRCODE = 'P0002'; END IF;
    IF f.infraccion_desde IS NULL THEN RAISE EXCEPTION 'Esa noche no hay infracción' USING ERRCODE = '55000'; END IF;
    IF EXISTS (SELECT 1 FROM ops.acta_infraccion WHERE id = f.acta_id AND estado <> 'anulada' AND eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'Esa noche ya tiene acta: si no corresponde, anulala en Actas' USING ERRCODE = '55000';
    END IF;
    UPDATE tel.fuera_horario SET sin_sancion_motivo = left(btrim(p_motivo), 300), sin_sancion_por = aud.fn_usuario_actual(), sin_sancion_en = now()
     WHERE id = p_id;
END $f$;

-- La pantalla muestra el enlace «Sin sanción» con la misma regla
DO $do$
DECLARE v_def text := pg_get_functiondef('tel.fn_fuera_horario()'::regprocedure);
        v_a constant text := $a$'puede_sin_sancion', ops.fn_rol_acta(ops.fn_roles_acta('monto')),$a$;
BEGIN
    IF v_def LIKE '%tel.fn_puede_sin_sancion()%' THEN RETURN; END IF;
    IF position(v_a IN v_def) = 0 THEN RAISE EXCEPTION 'tel.fn_fuera_horario no es la que esperaba esta migración: avisar antes de seguir'; END IF;
    EXECUTE replace(v_def, v_a, $b$'puede_sin_sancion', tel.fn_puede_sin_sancion(),$b$);
END $do$;

-- Permisos: como la vecina tel.fn_sin_sancion_fuera_horario
DO $p$
DECLARE g text;
BEGIN
    REVOKE ALL ON FUNCTION tel.fn_puede_sin_sancion() FROM PUBLIC;
    FOR g IN SELECT r.rolname FROM pg_roles r WHERE r.rolname LIKE 'tc\_%' OR r.rolname IN ('authenticated', 'anon') LOOP
        IF has_function_privilege(g, 'tel.fn_sin_sancion_fuera_horario(bigint, text)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION tel.fn_puede_sin_sancion() TO %I', g);
        ELSE
            EXECUTE format('REVOKE ALL ON FUNCTION tel.fn_puede_sin_sancion() FROM %I', g);
        END IF;
    END LOOP;
END $p$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 390 aplicada' AS que,
       (SELECT valor FROM ref.parametro WHERE codigo = 'tel.sin_sancion_telemetria' AND eliminado_en IS NULL) AS telemetria_puede_sin_sancion,
       (SELECT string_agg(DISTINCT u.nombre, ', ') FROM seg.usuario u JOIN seg.usuario_rol ur ON ur.usuario_id = u.id
         WHERE u.activo AND ur.rol_codigo = 'analista_control') AS usuarios_de_telemetria;
