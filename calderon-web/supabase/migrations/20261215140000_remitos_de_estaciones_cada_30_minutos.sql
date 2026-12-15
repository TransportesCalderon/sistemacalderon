-- Migración 472 · Los remitos que mandan las estaciones por mail se leen cada 30 minutos (antes cada 10)
--
-- Por qué (15/12/2026): cada lectura le pide a la web que abra la casilla y baje los PDF (/api/publico/mail/leer).
-- Eran 144 llamadas por día, de día y de noche, y es la segunda ruta que más procesamiento de Vercel gasta
-- (el plan gratuito está en el tope). Con 30 minutos son 48 por día.
--
-- Qué cambia para el usuario: un remito de combustible puede tardar hasta media hora en aparecer en el sistema.
-- No toca datos ni funciones. Se puede correr más de una vez. Para volver atrás: la misma instrucción con '*/10 * * * *'.

DO $mig$
DECLARE
    v_id bigint;
BEGIN
    SELECT j.jobid INTO v_id FROM cron.job j WHERE j.jobname = 'remitos_estaciones';
    IF v_id IS NULL THEN
        RAISE EXCEPTION 'Migración 472: no existe la tarea «remitos_estaciones». No se cambió nada.';
    END IF;
    PERFORM cron.alter_job(v_id, schedule := '*/30 * * * *');
END $mig$;

-- Resultado esperado: «migración 472 aplicada | remitos_estaciones | */30 * * * * | true».
SELECT 'migración 472 aplicada' AS resultado, j.jobname AS tarea, j.schedule AS cada_cuanto, j.active AS activa
  FROM cron.job j WHERE j.jobname = 'remitos_estaciones';
