-- Bono por desempeño: el objetivo de consumo se mide con el GPS y pide la misma mejora a todos.
-- No cambia web.version_base. No toca datos (solo agrega parámetros). Se puede correr más de una vez.
--
-- Pedido (28/12/2026): el ajuste del objetivo según por dónde anduvo el chofer no hacía justicia. La cuenta anterior (442)
-- clasificaba los tramos cargados por línea: los km vacíos o sin tramo iban todos a 34 y casi no movían el objetivo.
--
-- Cómo queda:
--   · Por cada cierre aprobado del período se mide con el GPS (tel.lectura) cuántos km fueron entre Mendoza y Chile,
--     cargado o vacío y en cualquier sentido. Zona: longitud -68,6 o más al oeste, entre las latitudes -34,3 y -32,3.
--   · «Lo normal» para ese recorrido = consumo de referencia de la flota en cada zona, pesado por los km:
--         Mendoza ↔ Chile ... 46,4 L/100 km (fin.bono_desempeno_ref_cordillera)
--         resto ............. 34,2 L/100 km (fin.bono_desempeno_ref_llano)
--     (medidos con los cierres aprobados del 27/11 al 26/12/2026).
--   · Objetivo del chofer = lo normal para su recorrido menos fin.bono_desempeno_mejora_pct (10 %). Sin piso ni tope:
--     a todos se les pide la misma mejora. Con 10 %: solo Mendoza ↔ Chile 41,8; vuelta completa (28 % de cordillera) 33,9.
--   · Si el GPS cubre menos del 85 % de los km de un cierre, ese cierre cuenta como vuelta completa.
--   · El texto dice cuántos viajes hizo hacia Chile (cada entrada a Chile; la ida y la vuelta son un solo viaje)
--     y cuántos hacia el este (cada vez que pasó de Mendoza hacia el este).
--   · El consumo que se compara no cambia (litros y km de los cierres aprobados del período).
-- Resultado esperado: una fila por chofer con cierres en el período 27/11 al 26/12, con su objetivo y el texto.

BEGIN;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('fin.bono_desempeno_ref_cordillera', '46.4', 'Bono por desempeño: consumo normal de la flota (L/100 km) en los km entre Mendoza y Chile. Medido con los cierres del 27/11 al 26/12/2026.'),
    ('fin.bono_desempeno_ref_llano', '34.2', 'Bono por desempeño: consumo normal de la flota (L/100 km) en los km que no son entre Mendoza y Chile. Medido con los cierres del 27/11 al 26/12/2026.'),
    ('fin.bono_desempeno_mejora_pct', '10', 'Bono por desempeño: cuánto mejor que lo normal para su recorrido tiene que andar el chofer para ganar el bono (%). Lo fija Gerencia.'),
    ('fin.bono_desempeno_zona_longitud', '-68.6', 'Bono por desempeño: de esta longitud hacia el oeste (entre las latitudes -34,3 y -32,3) los km cuentan como Mendoza ↔ Chile.')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

-- 1) Lo que dice el GPS de un camión entre dos momentos -------------------------------------
CREATE OR REPLACE FUNCTION tel.fn_recorrido_bono(p_camion bigint, p_desde timestamptz, p_hasta timestamptz)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH par AS (
        SELECT ref.fn_parametro_num('fin.bono_desempeno_zona_longitud', -68.6) AS zona,
               ref.fn_parametro_num('fin.bono_desempeno_longitud_mendoza', -67.5) AS este
    ), l AS (
        SELECT x.ts, x.latitud, x.longitud, x.odometro_km,
               -- La frontera, a grandes rasgos: más al oeste cuanto más al sur (Cristo Redentor, Pehuenche, Pino Hachado)
               CASE WHEN x.latitud >= -34.5 THEN -70.05 WHEN x.latitud >= -36.5 THEN -70.4 ELSE -71.1 END AS frontera
          FROM tel.lectura x
         WHERE x.camion_id = p_camion AND x.ts > p_desde AND x.ts <= p_hasta AND x.latitud IS NOT NULL AND x.longitud IS NOT NULL
    ), km AS (
        SELECT q.d_km, q.en_zona
          FROM (SELECT l.odometro_km - lag(l.odometro_km) OVER (ORDER BY l.ts) AS d_km,
                       (l.longitud <= par.zona AND l.latitud BETWEEN -34.3 AND -32.3) AS en_zona
                  FROM l, par WHERE l.odometro_km IS NOT NULL) q
         WHERE q.d_km > 0 AND q.d_km < 80
    ), pais AS (   -- con un margen a cada lado para que una lectura sobre la línea no cuente dos veces
        SELECT q.pais, lag(q.pais) OVER (ORDER BY q.ts) AS antes
          FROM (SELECT l.ts, CASE WHEN l.longitud <= l.frontera - 0.1 THEN 'CL' WHEN l.longitud >= l.frontera + 0.1 THEN 'AR' END AS pais FROM l) q
         WHERE q.pais IS NOT NULL
    ), lado AS (
        SELECT q.lado, lag(q.lado) OVER (ORDER BY q.ts) AS antes
          FROM (SELECT l.ts, CASE WHEN l.longitud >= par.este + 0.1 THEN 'E' WHEN l.longitud <= par.este - 0.1 THEN 'O' END AS lado FROM l, par) q
         WHERE q.lado IS NOT NULL
    )
    SELECT jsonb_build_object(
        'km_gps', coalesce((SELECT sum(d_km) FROM km), 0),
        'km_cordillera', coalesce((SELECT sum(d_km) FROM km WHERE en_zona), 0),
        'viajes_chile', (SELECT count(*) FROM pais WHERE pais = 'CL' AND antes = 'AR'),
        'viajes_este', (SELECT count(*) FROM lado WHERE lado = 'E' AND antes = 'O'))
$function$;

-- 2) El objetivo de un chofer en un período --------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_bono_objetivo(p_chofer bigint, p_desde date, p_hasta date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_base numeric := ref.fn_parametro_num('fin.bono_desempeno_consumo_max', 34);
    v_ref_c numeric := ref.fn_parametro_num('fin.bono_desempeno_ref_cordillera', 46.4);
    v_ref_l numeric := ref.fn_parametro_num('fin.bono_desempeno_ref_llano', 34.2);
    v_mejora numeric := least(greatest(ref.fn_parametro_num('fin.bono_desempeno_mejora_pct', 10), 0), 50);
    v_s_vuelta numeric := least(greatest(ref.fn_parametro_num('fin.bono_desempeno_cordillera_pct_vuelta', 28), 5), 60) / 100.0;
    cv record; g jsonb; v_km numeric; v_gps numeric;
    v_total numeric := 0; v_kc numeric := 0; v_ks numeric := 0; v_chile integer := 0; v_este integer := 0;
    v_s numeric; v_normal numeric; v_obj numeric; v_txt text;
    fmt constant text := 'FM999G999G990';
BEGIN
    FOR cv IN SELECT c.id, c.camion_id, c.salida_ts, c.llegada_ts, coalesce(c.km_manual, c.km_recorridos) AS km
                FROM fue.cierre_viaje c
               WHERE c.chofer_responsable_id = p_chofer AND c.eliminado_en IS NULL AND c.estado = 'aprobado'
                 AND (c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date BETWEEN p_desde AND p_hasta LOOP
        v_km := coalesce(cv.km, 0);
        CONTINUE WHEN v_km <= 0;
        g := tel.fn_recorrido_bono(cv.camion_id, cv.salida_ts, cv.llegada_ts);
        v_gps := (g ->> 'km_gps')::numeric;
        IF v_gps >= v_km * 0.85 THEN
            v_kc := v_kc + least((g ->> 'km_cordillera')::numeric / v_gps, 1) * v_km;
        ELSE   -- sin GPS suficiente: ese cierre cuenta como vuelta completa
            v_kc := v_kc + v_km * v_s_vuelta;
            v_ks := v_ks + v_km;
        END IF;
        v_chile := v_chile + (g ->> 'viajes_chile')::integer;
        v_este := v_este + (g ->> 'viajes_este')::integer;
        v_total := v_total + v_km;
    END LOOP;

    v_s := CASE WHEN v_total >= 100 THEN v_kc / v_total ELSE v_s_vuelta END;
    v_normal := round(v_ref_c * v_s + v_ref_l * (1 - v_s), 1);
    v_obj := round((v_ref_c * v_s + v_ref_l * (1 - v_s)) * (1 - v_mejora / 100), 1);
    v_txt := CASE
        WHEN v_total < 100 THEN format('Objetivo %s L/100 km (la vuelta completa). Cambia según cuánto del recorrido sea entre Mendoza y Chile.',
                                       replace(v_obj::text, '.', ','))
        ELSE format('Objetivo %s L/100 km. Hizo %s hacia Chile y %s hacia el este: de %s km, %s (%s %%) fueron entre Mendoza y Chile. Lo normal para ese recorrido es %s; el objetivo es %s %% menos.',
                    replace(v_obj::text, '.', ','),
                    v_chile || CASE WHEN v_chile = 1 THEN ' viaje' ELSE ' viajes' END,
                    v_este || CASE WHEN v_este = 1 THEN ' viaje' ELSE ' viajes' END,
                    replace(to_char(round(v_total), fmt), ',', '.'), replace(to_char(round(v_kc), fmt), ',', '.'), round(v_s * 100),
                    replace(v_normal::text, '.', ','), replace(v_mejora::text, '.', ','))
             || CASE WHEN v_ks > 0 THEN format(' En %s km no hubo GPS: se contaron como vuelta completa.', replace(to_char(round(v_ks), fmt), ',', '.')) ELSE '' END
        END;
    -- Las claves de antes se conservan para la web; km_sin_linea ahora son los km sin GPS
    RETURN jsonb_build_object('l_100km', v_obj, 'base', v_base, 'cordillera', round(v_ref_c * (1 - v_mejora / 100), 1), 'km', round(v_total),
                              'km_cordillera', round(v_kc), 'km_llano', round(v_total - v_kc), 'km_completa', 0, 'km_sin_linea', round(v_ks),
                              'viajes_chile', v_chile, 'viajes_este', v_este, 'pct_cordillera', round(v_s * 100),
                              'normal_l_100km', v_normal, 'mejora_pct', v_mejora, 'texto', v_txt);
END $function$;

-- Permisos de la función nueva: los mismos que fin.fn_bono_objetivo
DO $permisos$
DECLARE a record;
BEGIN
    REVOKE ALL ON FUNCTION tel.fn_recorrido_bono(bigint, timestamptz, timestamptz) FROM PUBLIC;
    FOR a IN
        SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) x
         WHERE p.oid = 'fin.fn_bono_objetivo(bigint,date,date)'::regprocedure AND x.privilege_type = 'EXECUTE'
    LOOP
        EXECUTE 'GRANT EXECUTE ON FUNCTION tel.fn_recorrido_bono(bigint, timestamptz, timestamptz) TO ' || a.rol;
    END LOOP;
END $permisos$;

COMMIT;

SELECT ops.fn_nombre_chofer(q.chofer_id) AS chofer, (q.o ->> 'l_100km')::numeric AS objetivo, q.o ->> 'texto' AS detalle
  FROM (SELECT k.chofer_id, fin.fn_bono_objetivo(k.chofer_id, r.desde, r.hasta) AS o
          FROM (SELECT DISTINCT c.chofer_responsable_id AS chofer_id
                  FROM fue.cierre_viaje c, fin.fn_rango_periodo(date '2026-12-01') r
                 WHERE c.eliminado_en IS NULL AND c.estado = 'aprobado' AND c.chofer_responsable_id IS NOT NULL
                   AND (c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date BETWEEN r.desde AND r.hasta) k,
               fin.fn_rango_periodo(date '2026-12-01') r) q
 ORDER BY 1;
