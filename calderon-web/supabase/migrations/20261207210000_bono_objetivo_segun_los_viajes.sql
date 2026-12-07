-- Migración 442 · Bono por desempeño: el objetivo de consumo según los viajes que hizo cada chofer
-- No cambia web.version_base. Necesita la 342 (bono por desempeño) y, si está, ajusta también la 387 («Cómo voy manejando»).
--
-- Pedido (07/12/2026): los 34 L/100 km del bono son para la vuelta completa (San Antonio → Mendoza → Buenos Aires → Mendoza →
-- San Antonio). Quien solo cruza la cordillera (Mendoza ↔ Chile) consume más: ahí el objetivo es 39. El objetivo de cada chofer
-- tiene que salir del promedio de los viajes que hizo.
--
-- Cómo queda:
--   · Cada línea tiene su objetivo para el bono:
--       - solo cordillera (un extremo en Chile y el otro en Mendoza) ........ 39   (fin.bono_desempeno_consumo_cordillera)
--       - vuelta o media vuelta completa (Chile ↔ más allá de Mendoza) ...... 34   (fin.bono_desempeno_consumo_max, el de siempre)
--       - solo llano (sin tocar Chile) ...................................... 32,1 (se calcula solo: es lo que hace que
--         cordillera + llano, en la proporción de la vuelta completa, dé 34)
--     Se puede fijar a mano el de una línea en mae.linea.bono_consumo_l_100km.
--   · El objetivo del chofer en el período es el promedio de esos objetivos, pesado por los km de cada tramo de sus cierres
--     aprobados. Los km que no son de ninguna línea cuentan a 34. Nunca queda por debajo de 34 ni por encima de 39.
--   · El consumo que se compara no cambia (litros y km de los cierres aprobados del período).
--   · La liquidación y la app del chofer muestran el objetivo que le corresponde a cada uno.
-- No toca datos. Se puede correr más de una vez.
-- Resultado esperado: la lista de líneas activas con su clase y su objetivo para el bono (para revisar que estén bien clasificadas).

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_bono_propuesta(bigint)') IS NULL OR to_regclass('fue.cierre_viaje') IS NULL OR to_regclass('ops.viaje_chofer_item') IS NULL THEN
        RAISE EXCEPTION 'Falta el bono por desempeño (migración 342): avisar antes de seguir';
    END IF;
END $do$;

-- 1) Parámetros y el objetivo a mano por línea ----------------------------------------------
INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('fin.bono_desempeno_consumo_cordillera', '39', 'Migración 442 · Bono por desempeño: consumo máximo (L/100 km) en los tramos que son solo cordillera (Chile ↔ Mendoza).'),
    ('fin.bono_desempeno_cordillera_pct_vuelta', '28', 'Migración 442 · Bono por desempeño: qué % de los km de la vuelta completa es cordillera (San Antonio ↔ Mendoza sobre San Antonio ↔ Buenos Aires). Con esto se calcula el objetivo del llano.'),
    ('fin.bono_desempeno_longitud_mendoza', '-67.5', 'Migración 442 · Bono por desempeño: un lugar de Argentina al oeste de esta longitud se toma como Mendoza (pie de la cordillera).')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

ALTER TABLE mae.linea ADD COLUMN IF NOT EXISTS bono_consumo_l_100km numeric(5,2)
    CHECK (bono_consumo_l_100km IS NULL OR bono_consumo_l_100km BETWEEN 15 AND 60);
COMMENT ON COLUMN mae.linea.bono_consumo_l_100km IS 'Migración 442 · Objetivo de consumo de esta línea para el bono por desempeño, fijado a mano. Vacío = se calcula según por dónde pasa (cordillera, llano o vuelta completa).';

-- 2) Qué es cada línea para el bono ----------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_bono_clase_linea(p_linea bigint)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE
        WHEN (r.pais = 'CL') = (e.pais = 'CL') THEN CASE WHEN r.pais = 'CL' THEN 'completa' ELSE 'llano' END   -- no cruza a Chile
        -- Un extremo en Chile: si el otro es Mendoza, es solo cordillera; si está más allá, trae cordillera y llano
        WHEN (CASE WHEN r.pais = 'CL' THEN e.pais ELSE r.pais END) = 'AR'
             AND (coalesce(CASE WHEN r.pais = 'CL' THEN e.region ELSE r.region END, '') ILIKE '%mendoza%'
                  OR coalesce(CASE WHEN r.pais = 'CL' THEN e.nombre ELSE r.nombre END, '') ILIKE '%mendoza%'
                  OR (CASE WHEN r.pais = 'CL' THEN e.longitud ELSE r.longitud END) <= ref.fn_parametro_num('fin.bono_desempeno_longitud_mendoza', -67.5))
             THEN 'cordillera'
        ELSE 'completa' END
      FROM mae.linea l JOIN mae.ubicacion r ON r.id = l.lugar_retiro_id JOIN mae.ubicacion e ON e.id = l.lugar_entrega_id
     WHERE l.id = p_linea
$function$;

CREATE OR REPLACE FUNCTION fin.fn_bono_objetivo_linea(p_linea bigint)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH p AS (
        SELECT ref.fn_parametro_num('fin.bono_desempeno_consumo_max', 34) AS base,
               ref.fn_parametro_num('fin.bono_desempeno_consumo_cordillera', 39) AS cord,
               least(greatest(ref.fn_parametro_num('fin.bono_desempeno_cordillera_pct_vuelta', 28), 5), 60) / 100.0 AS s)
    SELECT coalesce(
        (SELECT l.bono_consumo_l_100km FROM mae.linea l WHERE l.id = p_linea),
        CASE fin.fn_bono_clase_linea(p_linea)
            WHEN 'cordillera' THEN greatest(p.cord, p.base)
            WHEN 'llano' THEN round(least((p.base - greatest(p.cord, p.base) * p.s) / (1 - p.s), p.base), 2)   -- cordillera × s + llano × (1 − s) = base
            ELSE p.base END)
      FROM p
$function$;

-- 3) El objetivo de un chofer en un período: promedio por km de los tramos de sus cierres aprobados
CREATE OR REPLACE FUNCTION fin.fn_bono_objetivo(p_chofer bigint, p_desde date, p_hasta date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_base numeric := ref.fn_parametro_num('fin.bono_desempeno_consumo_max', 34);
    v_cord numeric := greatest(ref.fn_parametro_num('fin.bono_desempeno_consumo_cordillera', 39), ref.fn_parametro_num('fin.bono_desempeno_consumo_max', 34));
    cv record; t record; v_km numeric; v_lin numeric; v_f numeric;
    v_suma numeric := 0; v_total numeric := 0; v_kc numeric := 0; v_kl numeric := 0; v_kv numeric := 0; v_ks numeric := 0;
    v_obj numeric; v_txt text; v_tr jsonb;
    fmt constant text := 'FM999G999G990';
BEGIN
    FOR cv IN SELECT c.id, c.camion_id, c.carga_salida_id, c.salida_ts, c.llegada_ts, coalesce(c.km_manual, c.km_recorridos) AS km
                FROM fue.cierre_viaje c
               WHERE c.chofer_responsable_id = p_chofer AND c.eliminado_en IS NULL AND c.estado = 'aprobado'
                 AND (c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date BETWEEN p_desde AND p_hasta LOOP
        v_km := coalesce(cv.km, 0);
        CONTINUE WHEN v_km <= 0;
        -- Los tramos del viaje (los mismos que usa el objetivo del cierre): los del viaje del chofer; si no hay, las operaciones del camión
        v_tr := NULL;
        SELECT jsonb_agg(jsonb_build_object('linea', i.linea_id, 'km', coalesce(i.km, l.distancia_km))) INTO v_tr
          FROM ops.viaje_chofer v JOIN ops.viaje_chofer_item i ON i.viaje_id = v.id AND i.eliminado_en IS NULL
          JOIN mae.linea l ON l.id = i.linea_id
         WHERE v.carga_salida_id = cv.carga_salida_id AND v.estado <> 'anulado' AND v.eliminado_en IS NULL;
        IF v_tr IS NULL THEN
            SELECT jsonb_agg(jsonb_build_object('linea', q.linea_id, 'km', q.distancia_km)) INTO v_tr
              FROM (SELECT DISTINCT s.id, s.linea_id, l.distancia_km
                      FROM ops.tramo_operativo o
                      JOIN ops.servicio_tramo st ON st.tramo_id = o.id AND st.eliminado_en IS NULL
                      JOIN ops.servicio_comercial s ON s.id = st.servicio_id AND s.eliminado_en IS NULL
                           AND s.estado NOT IN ('cancelado', 'sin_confirmar') AND s.transportista_id IS NULL AND s.linea_id IS NOT NULL
                      JOIN mae.linea l ON l.id = s.linea_id
                     WHERE o.camion_id = cv.camion_id AND o.con_carga AND o.estado <> 'anulado' AND o.eliminado_en IS NULL
                       AND coalesce(o.inicio_real, s.fecha_real_inicio, o.inicio_planificado) >= cv.salida_ts - interval '1 day'
                       AND coalesce(o.inicio_real, s.fecha_real_inicio, o.inicio_planificado) < cv.llegada_ts) q;
        END IF;
        v_tr := coalesce(v_tr, '[]'::jsonb);
        SELECT coalesce(sum((b ->> 'km')::numeric), 0) INTO v_lin FROM jsonb_array_elements(v_tr) b WHERE (b ->> 'km')::numeric > 0;
        -- Si las líneas suman más km que el cierre, se achican en proporción; lo que falta para llegar al cierre va a 34
        v_f := CASE WHEN v_lin > v_km THEN v_km / v_lin ELSE 1 END;
        FOR t IN SELECT fin.fn_bono_clase_linea((b ->> 'linea')::bigint) AS clase, fin.fn_bono_objetivo_linea((b ->> 'linea')::bigint) AS obj,
                        sum((b ->> 'km')::numeric) * v_f AS km
                   FROM jsonb_array_elements(v_tr) b WHERE (b ->> 'km')::numeric > 0 GROUP BY 1, 2 LOOP
            v_suma := v_suma + t.km * coalesce(t.obj, v_base);
            IF t.clase = 'cordillera' THEN v_kc := v_kc + t.km; ELSIF t.clase = 'llano' THEN v_kl := v_kl + t.km; ELSE v_kv := v_kv + t.km; END IF;
        END LOOP;
        v_suma := v_suma + greatest(v_km - v_lin, 0) * v_base;
        v_ks := v_ks + greatest(v_km - v_lin, 0);
        v_total := v_total + v_km;
    END LOOP;

    v_obj := CASE WHEN v_total >= 100 THEN round(least(greatest(v_suma / v_total, v_base), v_cord), 1) ELSE v_base END;
    v_txt := CASE
        WHEN v_total < 100 THEN format('Objetivo %s L/100 km (la vuelta completa). Sube hasta %s si los viajes son solo cruces de cordillera.',
                                       replace(v_base::text, '.', ','), replace(v_cord::text, '.', ','))
        WHEN v_kc <= 0 THEN format('Objetivo %s L/100 km: en el período no hubo tramos de solo cordillera.', replace(v_obj::text, '.', ','))
        ELSE format('Objetivo %s L/100 km: de %s km, %s fueron solo cordillera (objetivo %s). La vuelta completa es %s.',
                    replace(v_obj::text, '.', ','), replace(to_char(round(v_total), fmt), ',', '.'), replace(to_char(round(v_kc), fmt), ',', '.'),
                    replace(v_cord::text, '.', ','), replace(v_base::text, '.', ',')) END;
    RETURN jsonb_build_object('l_100km', v_obj, 'base', v_base, 'cordillera', v_cord, 'km', round(v_total),
                              'km_cordillera', round(v_kc), 'km_llano', round(v_kl), 'km_completa', round(v_kv), 'km_sin_linea', round(v_ks),
                              'texto', v_txt);
END $function$;

-- 4) La liquidación y la app del chofer usan ese objetivo (arreglo con ancla sobre las funciones vivas)
DO $do$
DECLARE v text;
    a1 constant text := $a$    v_cons := CASE WHEN c.km >= 100 THEN round(100 * c.litros / c.km, 1) END;$a$;
    n1 constant text := $n$    v_max := coalesce((fin.fn_bono_objetivo(l.chofer_id, l.desde, l.hasta) ->> 'l_100km')::numeric, v_max);   -- 442: según los viajes
    v_cons := CASE WHEN c.km >= 100 THEN round(100 * c.litros / c.km, 1) END;$n$;
    a2 constant text := $a$        'consumo_max', v_max,$a$;
    n2 constant text := $n$        'consumo_max', v_max, 'objetivo', fin.fn_bono_objetivo(l.chofer_id, l.desde, l.hasta),$n$;
    b1 constant text := $a$    v_cons_c := CASE WHEN c.km >= 100 THEN round(100 * c.litros / c.km, 1) END;$a$;
    m1 constant text := $n$    v_cons_c := CASE WHEN c.km >= 100 THEN round(100 * c.litros / c.km, 1) END;
    v_max := coalesce((fin.fn_bono_objetivo(p_chofer, r.desde, r.hasta) ->> 'l_100km')::numeric, v_max);   -- 442: según los viajes$n$;
    b2 constant text := $a$'importe', v_importe, 'consumo_max', v_max,$a$;
    m2 constant text := $n$'importe', v_importe, 'consumo_max', v_max, 'objetivo_texto', fin.fn_bono_objetivo(p_chofer, r.desde, r.hasta) ->> 'texto',$n$;
BEGIN
    v := replace(pg_get_functiondef('fin.fn_bono_propuesta(bigint)'::regprocedure), E'\r', '');
    IF position('fin.fn_bono_objetivo(' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a1, ''))) / length(a1) <> 1 OR (length(v) - length(replace(v, a2, ''))) / length(a2) <> 1 THEN
            RAISE EXCEPTION 'Migración 442: fin.fn_bono_propuesta no es la que esperaba: avisar antes de seguir';
        END IF;
        EXECUTE replace(replace(v, a1, n1), a2, n2);
    END IF;

    IF to_regprocedure('tel.fn_manejo_chofer(bigint)') IS NOT NULL THEN
        v := replace(pg_get_functiondef('tel.fn_manejo_chofer(bigint)'::regprocedure), E'\r', '');
        IF position('fin.fn_bono_objetivo(' IN v) = 0 THEN
            IF (length(v) - length(replace(v, b1, ''))) / length(b1) <> 1 OR (length(v) - length(replace(v, b2, ''))) / length(b2) <> 1 THEN
                RAISE EXCEPTION 'Migración 442: tel.fn_manejo_chofer no es la que esperaba: avisar antes de seguir';
            END IF;
            EXECUTE replace(replace(v, b1, m1), b2, m2);
        END IF;
    END IF;
END $do$;

-- 5) Permisos: como la función del bono
DO $g$
DECLARE f text; r record;
BEGIN
    FOREACH f IN ARRAY ARRAY['fin.fn_bono_clase_linea(bigint)', 'fin.fn_bono_objetivo_linea(bigint)', 'fin.fn_bono_objetivo(bigint,date,date)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = 'fin.fn_bono_propuesta(bigint)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, r.rol);
        END LOOP;
    END LOOP;
END $g$;

-- 6) Control: la vuelta completa tiene que dar el objetivo de siempre
DO $t$
DECLARE v_base numeric := ref.fn_parametro_num('fin.bono_desempeno_consumo_max', 34);
        v_cord numeric := ref.fn_parametro_num('fin.bono_desempeno_consumo_cordillera', 39);
        s numeric := ref.fn_parametro_num('fin.bono_desempeno_cordillera_pct_vuelta', 28) / 100.0; v_llano numeric;
BEGIN
    v_llano := (v_base - v_cord * s) / (1 - s);
    IF abs(v_cord * s + v_llano * (1 - s) - v_base) > 0.01 THEN RAISE EXCEPTION 'Migración 442: la vuelta completa no da %', v_base; END IF;
    IF (fin.fn_bono_objetivo(-1, DATE '2000-01-01', DATE '2000-01-31') ->> 'l_100km')::numeric <> v_base THEN
        RAISE EXCEPTION 'Migración 442: sin viajes el objetivo tiene que ser el de siempre';
    END IF;
END $t$;

NOTIFY pgrst, 'reload schema';

-- Resultado: cómo quedó clasificada cada línea activa (revisar que las de solo cordillera digan «cordillera»)
SELECT l.codigo AS linea, r.nombre AS desde, e.nombre AS hasta, l.distancia_km AS km,
       fin.fn_bono_clase_linea(l.id) AS clase, fin.fn_bono_objetivo_linea(l.id) AS objetivo_bono_l_100km
  FROM mae.linea l JOIN mae.ubicacion r ON r.id = l.lugar_retiro_id JOIN mae.ubicacion e ON e.id = l.lugar_entrega_id
 WHERE l.eliminado_en IS NULL AND l.activa
 ORDER BY 5, 1;

COMMIT;
