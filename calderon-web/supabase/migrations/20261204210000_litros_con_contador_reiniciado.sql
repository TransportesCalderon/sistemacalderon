-- 439 · Seguimiento de viajes: litros aunque el contador de combustible se reinicie
-- Antes: litros = contador final − contador inicial; si el contador bajaba (reinicio), no daba litros.
-- Ahora: suma lo que sube el contador entre lecturas seguidas y saltea los saltos para atrás.
-- También saltea subidas imposibles (más de 200 L o de 1 L por km entre dos lecturas), por si llega un dato malo.

DO $$
DECLARE v_def text;
BEGIN
    IF to_regprocedure('tel.fn_tramo_telemetria(bigint,timestamptz,timestamptz)') IS NULL THEN
        RAISE EXCEPTION 'No existe tel.fn_tramo_telemetria(bigint, timestamptz, timestamptz)';
    END IF;
    v_def := pg_get_functiondef('tel.fn_tramo_telemetria(bigint,timestamptz,timestamptz)'::regprocedure);
    IF position('se reinició o tiene un corte' IN v_def) = 0 AND position('reinicios_contador' IN v_def) = 0 THEN
        RAISE EXCEPTION 'tel.fn_tramo_telemetria no es la que esperaba: avisá antes de seguir';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION tel.fn_tramo_telemetria(p_camion bigint, p_desde timestamptz, p_hasta timestamptz)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE a record; b record; o1 record; o2 record; v_km numeric; v_l numeric; v_motivo text;
        v_reinicios int := 0;
BEGIN
    SELECT NULL::timestamptz AS ts, NULL::numeric AS o, NULL::numeric AS c INTO a;
    b := a; o1 := a; o2 := a;
    -- Lectura con odómetro y combustible más cercana al inicio (±6 h) y la última del tramo
    SELECT l.ts, l.odometro_km AS o, l.consumo_acumulado_l AS c INTO a FROM tel.lectura l
     WHERE l.camion_id = p_camion AND l.calidad > 0 AND l.odometro_km IS NOT NULL AND l.consumo_acumulado_l IS NOT NULL
       AND l.ts BETWEEN p_desde - interval '6 hours' AND least(p_desde + interval '6 hours', p_hasta)
     ORDER BY abs(extract(epoch FROM l.ts - p_desde)) LIMIT 1;
    IF a.ts IS NOT NULL THEN
        SELECT l.ts, l.odometro_km AS o, l.consumo_acumulado_l AS c INTO b FROM tel.lectura l
         WHERE l.camion_id = p_camion AND l.calidad > 0 AND l.odometro_km IS NOT NULL AND l.consumo_acumulado_l IS NOT NULL
           AND l.ts > a.ts AND l.ts <= p_hasta
         ORDER BY l.ts DESC LIMIT 1;
    END IF;
    -- Solo odómetro (para los km y para ver si el contador quedó viejo)
    SELECT l.ts, l.odometro_km AS o INTO o1 FROM tel.lectura l
     WHERE l.camion_id = p_camion AND l.calidad > 0 AND l.odometro_km IS NOT NULL
       AND l.ts BETWEEN p_desde - interval '6 hours' AND least(p_desde + interval '6 hours', p_hasta)
     ORDER BY abs(extract(epoch FROM l.ts - p_desde)) LIMIT 1;
    IF o1.ts IS NOT NULL THEN
        SELECT l.ts, l.odometro_km AS o INTO o2 FROM tel.lectura l
         WHERE l.camion_id = p_camion AND l.calidad > 0 AND l.odometro_km IS NOT NULL AND l.ts > o1.ts AND l.ts <= p_hasta
         ORDER BY l.ts DESC LIMIT 1;
    END IF;

    IF b.ts IS NOT NULL AND b.o >= a.o AND (o2.ts IS NULL OR b.ts >= o2.ts - interval '3 hours') THEN
        -- Litros por partes: solo lo que sube el contador entre lecturas seguidas
        SELECT coalesce(sum(d.dl) FILTER (WHERE d.dl > 0 AND d.dl <= greatest(200, coalesce(d.dk, 0))), 0),
               count(*) FILTER (WHERE d.dl < 0)
          INTO v_l, v_reinicios
          FROM (SELECT l.consumo_acumulado_l - lag(l.consumo_acumulado_l) OVER w AS dl,
                       l.odometro_km - lag(l.odometro_km) OVER w AS dk
                  FROM tel.lectura l
                 WHERE l.camion_id = p_camion AND l.calidad > 0
                   AND l.odometro_km IS NOT NULL AND l.consumo_acumulado_l IS NOT NULL
                   AND l.ts BETWEEN a.ts AND b.ts
                WINDOW w AS (ORDER BY l.ts)) d;
        v_km := round(b.o - a.o, 1);
        v_l := round(v_l, 1);
        RETURN jsonb_build_object('km', v_km, 'litros', v_l, 'l_100km', CASE WHEN v_km > 0 THEN round(100 * v_l / v_km, 1) END,
                                  'desde_ts', a.ts, 'hasta_ts', b.ts, 'motivo_sin_litros', NULL,
                                  'reinicios_contador', v_reinicios);
    END IF;

    v_km := CASE WHEN o2.o >= o1.o THEN round(o2.o - o1.o, 1) END;
    v_motivo := CASE
        WHEN o1.ts IS NULL THEN 'No hay lecturas de telemetría cerca del inicio del tramo: cargá los números de la plataforma de la marca.'
        WHEN NOT EXISTS (SELECT 1 FROM tel.lectura l WHERE l.camion_id = p_camion AND l.calidad > 0 AND l.consumo_acumulado_l IS NOT NULL
                            AND l.ts BETWEEN p_desde - interval '6 hours' AND p_hasta)
            THEN 'La telemetría de este camión no está mandando el contador de combustible: cargá los litros de la plataforma de la marca.'
        WHEN a.ts IS NULL THEN 'No hay una lectura con el contador de combustible cerca del inicio del tramo: probá con otro «desde» o cargá los litros a mano.'
        WHEN b.ts IS NULL OR b.ts < o2.ts - interval '3 hours'
            THEN 'El contador de combustible dejó de llegar en este tramo: cargá los litros de la plataforma de la marca.'
        ELSE 'El odómetro bajó en este tramo: cargá los km y litros de la plataforma de la marca.' END;
    RETURN jsonb_build_object('km', v_km, 'litros', NULL, 'l_100km', NULL, 'desde_ts', o1.ts, 'hasta_ts', o2.ts, 'motivo_sin_litros', v_motivo);
END $function$;

DO $$ BEGIN RAISE NOTICE '439 OK: el seguimiento suma los litros aunque el contador de combustible se reinicie'; END $$;
