-- Prueba de ralentí: el ajuste se calcula sobre los LITROS de ralentí que informa la telemetría, no sobre las horas.
-- No cambia web.version_base ni datos. Los cierres ya aprobados no se tocan. Se puede correr más de una vez.
--
-- Pedido (30/12/2026): «que no calcule por la hora de ralentí, sino cuántos litros dice que consumió en ralentí, a eso
-- aplicar la diferencia y calcular cuál podría ser el consumo real». Gerencia está al tanto de que en el ralentí del mes
-- esto sube los litros cuando el camión consumió por encima de lo que consumía en la prueba.
--
-- Antes: ajuste = horas de ralentí × (medido − telemetría) por hora de la prueba.
-- Ahora: ajuste = litros de ralentí que informó la telemetría × (medido ÷ telemetría de la prueba − 1).
--        Ejemplo: prueba 3,7 medido contra 2,2 de telemetría (× 1,68). La telemetría dice 32 L → real 53,8 L → ajuste 21,8 L.
-- Cuando no hay litros de telemetría (o no son creíbles frente a las horas: menos de 0,3 o más de 6 L por hora) se usa la
-- cuenta de antes, por horas.
--
--   · Ralentí del mes (fue.fn_ralenti_mes): usa los litros del día de tel.conduccion_diaria.
--   · Cierre de viaje (fue.fn_resultado_viaje): usa los litros de ralentí entre la salida y la llegada (tel.fn_ralenti_entre).
-- Resultado esperado: «hecho» en los dos, la proporción de cada prueba y, por camión, el ajuste de este mes antes y ahora.

CREATE TEMP TABLE IF NOT EXISTS zz_res_ral (o serial, t text);
DELETE FROM zz_res_ral WHERE true;

-- 1 · El ajuste por litros (con la cuenta por horas de respaldo)
CREATE OR REPLACE FUNCTION fue.fn_ajuste_ralenti_litros(p_camion bigint, p_fecha date, p_litros_tel numeric, p_horas numeric)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((
        SELECT CASE WHEN p_litros_tel IS NOT NULL AND p_litros_tel >= 0 AND x.telemetria_l_h > 0
                         AND (coalesce(p_horas, 0) <= 0 OR p_litros_tel / p_horas BETWEEN 0.3 AND 6)
                    THEN round(p_litros_tel * (x.medido_l_h / x.telemetria_l_h - 1), 2)
                    ELSE round(greatest(coalesce(p_horas, 0), 0) * x.diferencia_l_h, 2) END
          FROM fue.fn_prueba_ralenti_de(p_camion, p_fecha) x), 0)
$function$;
COMMENT ON FUNCTION fue.fn_ajuste_ralenti_litros(bigint, date, numeric, numeric) IS '30/12/2026: litros de ralentí que la telemetría no contó = litros informados × (medido ÷ telemetría de la prueba − 1); sin litros creíbles, por horas.';

-- 2 · El del cierre de viaje: busca los litros de ralentí del viaje en la telemetría
CREATE OR REPLACE FUNCTION fue.fn_ajuste_ralenti_viaje_l(p_camion bigint, p_salida timestamptz, p_llegada timestamptz, p_horas numeric)
RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_l numeric;
BEGIN
    IF p_salida IS NOT NULL AND p_llegada IS NOT NULL AND p_llegada > p_salida THEN
        BEGIN
            v_l := (tel.fn_ralenti_entre(p_camion, p_salida, p_llegada) ->> 'litros')::numeric;
        EXCEPTION WHEN OTHERS THEN v_l := NULL;
        END;
    END IF;
    RETURN fue.fn_ajuste_ralenti_litros(p_camion, (p_llegada AT TIME ZONE 'America/Argentina/Mendoza')::date, v_l, p_horas);
END $function$;
COMMENT ON FUNCTION fue.fn_ajuste_ralenti_viaje_l(bigint, timestamptz, timestamptz, numeric) IS '30/12/2026: ajuste de ralentí del cierre de viaje, sobre los litros de ralentí de la telemetría entre la salida y la llegada.';

-- Permisos: los de fue.fn_ajuste_ralenti_l
DO $permisos$
DECLARE f text; a record; v_acl aclitem[];
BEGIN
    SELECT p.proacl INTO v_acl FROM pg_proc p WHERE p.oid = 'fue.fn_ajuste_ralenti_l(bigint,date,numeric)'::regprocedure;
    FOREACH f IN ARRAY ARRAY['fue.fn_ajuste_ralenti_litros(bigint, date, numeric, numeric)', 'fue.fn_ajuste_ralenti_viaje_l(bigint, timestamptz, timestamptz, numeric)'] LOOP
        EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC';
        IF v_acl IS NULL THEN
            EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO PUBLIC';
        ELSE
            FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
                       FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' LOOP
                EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO ' || a.rol;
            END LOOP;
        END IF;
    END LOOP;
END $permisos$;

-- 3 · Ralentí del mes
DO $mes$
DECLARE v text;
        a constant text := 'fue.fn_ajuste_ralenti_l(c.camion_id, c.fecha, c.ralenti_h)';
        n constant text := 'fue.fn_ajuste_ralenti_litros(c.camion_id, c.fecha, c.ralenti_l, c.ralenti_h)';
BEGIN
    v := replace(pg_get_functiondef('fue.fn_ralenti_mes(date)'::regprocedure), E'\r', '');
    IF position(n IN v) > 0 THEN INSERT INTO zz_res_ral (t) VALUES ('Ralentí del mes por litros: ya estaba'); RETURN; END IF;
    IF (length(v) - length(replace(v, a, ''))) / length(a) <> 1 THEN
        INSERT INTO zz_res_ral (t) VALUES ('Ralentí del mes por litros: NO CAMBIADO (no encontré el cálculo esperado). Avisar.');
        RETURN;
    END IF;
    EXECUTE replace(v, a, n);
    INSERT INTO zz_res_ral (t) VALUES ('Ralentí del mes por litros: hecho');
END $mes$;

-- 4 · Cierre de viaje
DO $cierre$
DECLARE v text; v_claves text;
        a constant text := $a$v_aj := fue.fn_ajuste_ralenti_l(p_camion, ((h ->> 'llegada_ts')::timestamptz AT TIME ZONE 'America/Argentina/Mendoza')::date, v_hr);$a$;
        n constant text := $n$v_aj := fue.fn_ajuste_ralenti_viaje_l(p_camion, (h ->> 'salida_ts')::timestamptz, (h ->> 'llegada_ts')::timestamptz, v_hr);$n$;
        ta constant text := '%s h de ralentí × la diferencia probada en este camión = %s L que el camión gastó y la telemetría no contó.';
        tn constant text := '%s h de ralentí; a los litros de ralentí que informó la telemetría se les aplicó la proporción medida en la prueba de este camión = %s L que el camión gastó y la telemetría no contó.';
BEGIN
    IF to_regprocedure('fue.fn_resultado_viaje(bigint,bigint,jsonb,jsonb,jsonb)') IS NULL THEN
        INSERT INTO zz_res_ral (t) VALUES ('Cierre de viaje por litros: NO CAMBIADO (no existe fue.fn_resultado_viaje con esa forma). Avisar.'); RETURN;
    END IF;
    v := replace(pg_get_functiondef('fue.fn_resultado_viaje(bigint,bigint,jsonb,jsonb,jsonb)'::regprocedure), E'\r', '');
    IF position('fue.fn_ajuste_ralenti_viaje_l(' IN v) > 0 THEN INSERT INTO zz_res_ral (t) VALUES ('Cierre de viaje por litros: ya estaba'); RETURN; END IF;
    IF to_regprocedure('tel.fn_ralenti_entre(bigint,timestamptz,timestamptz)') IS NULL THEN
        INSERT INTO zz_res_ral (t) VALUES ('Cierre de viaje por litros: NO CAMBIADO. tel.fn_ralenti_entre tiene otra forma: '
            || coalesce((SELECT string_agg(pg_get_function_identity_arguments(p.oid), ' | ') FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
                          WHERE s.nspname = 'tel' AND p.proname = 'fn_ralenti_entre'), 'no existe') || '. Avisar.');
        RETURN;
    END IF;
    IF position($k$h ->> 'salida_ts'$k$ IN v) = 0 THEN
        SELECT string_agg(DISTINCT m[1], ', ') INTO v_claves FROM regexp_matches(v, $r$\mh ->> '([a-z_]+)'$r$, 'g') m;
        INSERT INTO zz_res_ral (t) VALUES ('Cierre de viaje por litros: NO CAMBIADO. No encontré la hora de salida del viaje; datos disponibles: ' || coalesce(v_claves, '—') || '. Avisar.');
        RETURN;
    END IF;
    IF (length(v) - length(replace(v, a, ''))) / length(a) <> 1 THEN
        INSERT INTO zz_res_ral (t) VALUES ('Cierre de viaje por litros: NO CAMBIADO (no encontré el cálculo esperado). Avisar.'); RETURN;
    END IF;
    v := replace(v, a, n);
    IF position(ta IN v) > 0 THEN v := replace(v, ta, tn); END IF;
    EXECUTE v;
    INSERT INTO zz_res_ral (t) VALUES ('Cierre de viaje por litros: hecho');
END $cierre$;

-- 5 · Para mirar: la proporción de cada prueba y el ajuste de este mes, antes y ahora
INSERT INTO zz_res_ral (t)
SELECT 'Prueba · ' || m.patente || ' · medido ' || x.medido_l_h || ' L/h · telemetría ' || x.telemetria_l_h || ' L/h · el consumo real es '
       || CASE WHEN x.telemetria_l_h > 0 THEN round(x.medido_l_h / x.telemetria_l_h, 2)::text || ' veces lo que dice la telemetría' ELSE 'sin proporción (telemetría 0): sigue por horas' END
  FROM mae.camion m CROSS JOIN LATERAL fue.fn_prueba_ralenti_de(m.id, current_date) x
 ORDER BY m.patente;
INSERT INTO zz_res_ral (t)
SELECT 'Este mes · ' || m.patente || ' · ' || round(sum(c.ralenti_h), 1) || ' h · telemetría ' || round(coalesce(sum(c.ralenti_l), 0), 1) || ' L'
       || ' · ajuste antes ' || round(sum(fue.fn_ajuste_ralenti_l(c.camion_id, c.fecha, c.ralenti_h)), 1)
       || ' L · ajuste ahora ' || round(sum(fue.fn_ajuste_ralenti_litros(c.camion_id, c.fecha, c.ralenti_l, c.ralenti_h)), 1) || ' L'
  FROM tel.conduccion_diaria c JOIN mae.camion m ON m.id = c.camion_id
 WHERE c.fecha >= date_trunc('month', current_date)::date AND (c.ralenti_l > 0 OR c.ralenti_h > 0)
   AND EXISTS (SELECT 1 FROM fue.fn_prueba_ralenti_de(c.camion_id, c.fecha))
 GROUP BY m.patente ORDER BY m.patente;

NOTIFY pgrst, 'reload schema';

SELECT string_agg(t, E'\n' ORDER BY o) AS resultado FROM zz_res_ral;
