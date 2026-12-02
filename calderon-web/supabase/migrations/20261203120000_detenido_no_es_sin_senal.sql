-- =====================================================================================
-- Migración 409 · Mapa de flota: un camión detenido que dejó de mandar datos no es «sin señal»
-- =====================================================================================
-- Caso (03/12/2026): RLWB45 salía gris («sin señal») en el mapa. Sus cortes de datos fueron de noche y al mediodía
-- (23:46–01:00, 02:10–03:00, 03:10–09:43, 12:59–13:40): el camión estaba parado y apagado, pero la última lectura antes
-- de apagarlo todavía decía «motor en marcha». El equipo de Renault deja de mandar datos al cortar el contacto, así que a
-- los 30 minutos se veía «sin señal (estaba en marcha)».
-- Ahora, si la última lectura era con el camión detenido (≤ 3 km/h), se muestra «apagado» (rojo) con el texto
-- «detenido, sin datos desde …». Si iba andando (más de 3 km/h) y se cortó, sigue siendo «sin señal» (zona sin cobertura).
-- Cambia solo tel.fn_estado_motor (arreglo con ancla). No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $p$
DECLARE
    v_def text := pg_get_functiondef('tel.fn_estado_motor(bigint)'::regprocedure);
    v_ancla text := $a$    ELSIF v_enc AND v_min > v_vig THEN$a$;
    v_nuevo text := $a$    ELSIF v_enc AND v_min > v_vig AND coalesce(l.velocidad_kmh, 0) <= 3 THEN
        -- Migración 409: estaba detenido y dejó de mandar datos: se apagó (el equipo no manda con el contacto cortado)
        RETURN jsonb_build_object('estado', 'apagado', 'texto',
            'detenido, sin datos desde hace ' || CASE WHEN v_min < 120 THEN round(v_min)::text || ' min' ELSE floor(v_min / 60)::text || ' h' END
            || ' (seguramente apagado)', 'ultima', l.ts);
    ELSIF v_enc AND v_min > v_vig THEN$a$;
BEGIN
    IF position('Migración 409' IN v_def) > 0 THEN RETURN; END IF;
    IF (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 THEN
        RAISE EXCEPTION 'tel.fn_estado_motor no es la que esperaba: avisar antes de seguir';
    END IF;
    EXECUTE replace(v_def, v_ancla, v_nuevo);
END $p$;

COMMIT;

SELECT 'migración 409 aplicada' AS que,
       (SELECT tel.fn_estado_motor(c.id) ->> 'texto' FROM mae.camion c WHERE c.patente = 'RLWB45' AND c.eliminado_en IS NULL LIMIT 1) AS rlwb45_ahora;
