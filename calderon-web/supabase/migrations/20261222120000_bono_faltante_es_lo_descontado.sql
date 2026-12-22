-- =====================================================================================
-- Migración 501 · Bono por desempeño: «faltante» es lo que se le descontó al chofer, no lo que faltó para llenar el tanque
-- =====================================================================================
-- Qué pasaba (22/12/2026): a un chofer le figuraba «Este mes tuviste 440 L de faltante de combustible: con faltantes no
-- se cobra el bono». No era cierto. La cuenta del bono sumaba dos campos del cierre de viaje, «faltante de salida» y
-- «faltante de llegada», que guardan los litros que FALTARON PARA DEJAR EL TANQUE LLENO en una carga (una carga parcial,
-- o llegar sin cargar: por eso aparecen 220, 720 o 1.290 L, que son tanques enteros). No es combustible perdido.
-- El error estaba en los dos lugares que usan esa cuenta:
--   · tel.fn_manejo_chofer: «Cómo voy manejando» (teléfono del chofer) y «Objetivos del bono» (Telemetría);
--   · fin.fn_bono_propuesta: lo que la liquidación le propone a RRHH para el bono.
--
-- Qué cambia: el faltante del bono pasa a ser los litros a cargo del chofer en los cierres aprobados del período en
-- los que se decidió DESCONTAR (fue.cierre_viaje.imputable_total_l con decision_diferencia = 'descontar').
-- Las diferencias justificadas y lo que faltó para llenar no cuentan.
--
-- Cómo: cambia una sola línea de cada función, tal como están hoy en la base (con sus arreglos posteriores). Si la línea
-- no está como se esperaba, frena sin cambiar nada. No toca datos. Se puede correr más de una vez.
-- Las liquidaciones que ya tienen el bono confirmado por RRHH no cambian solas: hay que volver a prepararlas.
-- =====================================================================================
BEGIN;

DO $do$
DECLARE
    vieja constant text := $a$coalesce(sum(coalesce(cv.faltante_salida_l, 0) + coalesce(cv.faltante_llegada_l, 0)) FILTER (WHERE cv.estado = 'aprobado'), 0) AS faltante$a$;
    nueva constant text := $n$coalesce(sum(greatest(coalesce(cv.imputable_total_l, 0), 0)) FILTER (WHERE cv.estado = 'aprobado' AND cv.decision_diferencia = 'descontar'), 0) AS faltante$n$;
    f text; v text; n integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'fue.cierre_viaje'::regclass AND attname = 'imputable_total_l' AND NOT attisdropped)
       OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'fue.cierre_viaje'::regclass AND attname = 'decision_diferencia' AND NOT attisdropped) THEN
        RAISE EXCEPTION 'Migración 501: el cierre de viaje no tiene los campos esperados (imputable_total_l, decision_diferencia). No se cambió nada.';
    END IF;
    FOREACH f IN ARRAY ARRAY['fin.fn_bono_propuesta(bigint)', 'tel.fn_manejo_chofer(bigint)'] LOOP
        IF to_regprocedure(f) IS NULL THEN
            RAISE EXCEPTION 'Migración 501: no existe %. No se cambió nada.', f;
        END IF;
        v := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
        CONTINUE WHEN position(nueva IN v) > 0;                 -- ya está arreglada
        n := (length(v) - length(replace(v, vieja, ''))) / length(vieja);
        IF n <> 1 THEN
            RAISE EXCEPTION 'Migración 501: % no tiene la cuenta del faltante como se esperaba (aparece % veces). No se cambió nada: avisar.', f, n;
        END IF;
        EXECUTE replace(v, vieja, nueva);
    END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Resultado esperado: «migración 501 aplicada» y, para el período que corre, cuántos choferes quedaban marcados
-- con faltante con la cuenta vieja y cuántos quedan ahora (los que tienen litros descontados de verdad).
WITH p AS (
    SELECT r.desde, r.hasta FROM fin.fn_rango_periodo(date_trunc('month', (now() AT TIME ZONE 'America/Argentina/Mendoza'))::date) r
), c AS (
    SELECT cv.chofer_responsable_id AS chofer,
           sum(coalesce(cv.faltante_salida_l, 0) + coalesce(cv.faltante_llegada_l, 0)) AS antes,
           sum(greatest(coalesce(cv.imputable_total_l, 0), 0)) FILTER (WHERE cv.decision_diferencia = 'descontar') AS ahora
      FROM fue.cierre_viaje cv, p
     WHERE cv.eliminado_en IS NULL AND cv.estado = 'aprobado' AND cv.chofer_responsable_id IS NOT NULL
       AND (cv.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date BETWEEN p.desde AND p.hasta
     GROUP BY 1
)
SELECT 'migración 501 aplicada' AS resultado,
       (SELECT desde FROM p) AS periodo_desde, (SELECT hasta FROM p) AS periodo_hasta,
       count(*) FILTER (WHERE antes > 0) AS choferes_con_faltante_antes,
       count(*) FILTER (WHERE coalesce(ahora, 0) > 0) AS choferes_con_faltante_ahora,
       round(coalesce(sum(ahora), 0), 1) AS litros_descontados_en_el_periodo
  FROM c;
