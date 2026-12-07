-- =====================================================================================
-- Migración 440 · Cargado vs. motor: resumen simple, semana a semana y mes a mes, con el análisis de Iris (07/12/2026)
-- Pedido: «sería lo cargado vs el motor, pero en informes más sencillos de entender, con dashboard incluidos de diferencia
--          entre semana y semana, mes y mes, ver cómo viene bajando en el consumo, o subiendo, con Iris comentando en forma
--          de pop-up lo que ella ve y analiza de la situación, en general de la flota y en particular».
--   · fue.fn_cargado_vs_motor_resumen(): con los cierres de viaje aprobados (por la fecha de llegada):
--       semanas (12), meses (6), la flota en las últimas 4 semanas contra las 4 anteriores, cada camión y cada chofer,
--       y «iris»: lo que se ve en general y en particular, en frases. Las frases las arma la base con reglas fijas
--       (no se le pregunta nada a un modelo: es instantáneo y siempre dice lo mismo con los mismos datos).
--   · «Cargado» = lo que se le cargó al camión para el viaje (el libro del cierre). «Motor» = lo que midió la telemetría.
--     Diferencia = cargado − motor. L/100 km = litros ÷ km × 100.
--   · Parámetros: fue.cvm_dif_pct_atencion (5) y fue.cvm_dif_pct_alerta (8): desde qué % de diferencia Iris lo marca.
-- Solo lee. No cambia datos ni web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $guard$
BEGIN
    IF to_regclass('fue.cierre_viaje') IS NULL OR to_regprocedure('fue.fn_conciliacion_viajes(date,date,bigint)') IS NULL THEN
        RAISE EXCEPTION 'Faltan los cierres de viaje o «Cargado vs. motor»: no se aplicó nada';
    END IF;
END $guard$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('fue.cvm_dif_pct_atencion', '5', 'Migración 440 · Cargado vs. motor: desde este % de diferencia (cargado sobre motor) Iris lo marca para mirar.'),
    ('fue.cvm_dif_pct_alerta', '8', 'Migración 440 · Cargado vs. motor: desde este % de diferencia Iris lo marca como alto.')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

CREATE OR REPLACE FUNCTION fue.fn_cargado_vs_motor_resumen()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_zona constant text := 'America/Argentina/Mendoza';
    v_hoy date := mae.fn_hoy();
    v_lunes date := date_trunc('week', mae.fn_hoy()::timestamp)::date;
    v_mes date := date_trunc('month', mae.fn_hoy()::timestamp)::date;
    v_d28 date := mae.fn_hoy() - 27;          -- últimas 4 semanas
    v_d56 date := mae.fn_hoy() - 55;          -- las 4 anteriores
    v_at numeric := coalesce(ref.fn_parametro_num('fue.cvm_dif_pct_atencion', 5), 5);
    v_al numeric := coalesce(ref.fn_parametro_num('fue.cvm_dif_pct_alerta', 8), 8);
    v_base jsonb; v_sem jsonb; v_meses jsonb; v_cam jsonb; v_cho jsonb; f jsonb; fa jsonb;
    v_gen text[] := '{}'; v_par text[] := '{}'; v_falta text[] := '{}';
    v_estado text := 'gris'; v_titulo text; v_pct numeric; v_pct_a numeric; v_dir text;
    r record; v_n integer; v_baja integer := 0; v_sube integer := 0; v_prev numeric; x jsonb; v_flota_l100 numeric;
    n1 constant text := 'FM999G999G990D0'; n0 constant text := 'FM999G999G990';
BEGIN
    -- Los cierres aprobados de los últimos 6 meses y medio, con lo cargado, lo del motor y los km
    SELECT coalesce(jsonb_agg(jsonb_build_object('dia', q.dia, 'camion_id', q.camion_id, 'chofer_id', q.chofer_id, 'km', q.km, 'cargado', q.cargado, 'motor', q.motor)), '[]')
      INTO v_base
      FROM (SELECT (c.llegada_ts AT TIME ZONE v_zona)::date AS dia, c.camion_id, c.chofer_responsable_id AS chofer_id, c.km_recorridos AS km,
                   coalesce(c.libro_l, c.consumo_llenado_l, c.tractor_diferencia_l + c.consumo_plataforma_l) AS cargado, c.consumo_plataforma_l AS motor
              FROM fue.cierre_viaje c
             WHERE c.eliminado_en IS NULL AND c.estado = 'aprobado' AND c.km_recorridos > 0 AND c.consumo_plataforma_l > 0
               AND (c.llegada_ts AT TIME ZONE v_zona)::date >= (v_mes - interval '6 months')::date
               AND (c.llegada_ts AT TIME ZONE v_zona)::date <= v_hoy) q
     WHERE q.cargado > 0;

    -- Semana a semana (12, de lunes a domingo) y mes a mes (6)
    SELECT jsonb_agg(fue.fn_cvm_fila(w.d, w.d + 6, w.d = v_lunes, v_base) ORDER BY w.d) INTO v_sem
      FROM generate_series(v_lunes - 77, v_lunes, interval '7 days') g(t) CROSS JOIN LATERAL (SELECT g.t::date AS d) w;
    SELECT jsonb_agg(fue.fn_cvm_fila(m.d, (m.d + interval '1 month' - interval '1 day')::date, m.d = v_mes, v_base) ORDER BY m.d) INTO v_meses
      FROM generate_series(v_mes - interval '5 months', v_mes, interval '1 month') g(t) CROSS JOIN LATERAL (SELECT g.t::date AS d) m;

    -- La flota: últimas 4 semanas y las 4 anteriores
    f := fue.fn_cvm_fila(v_d28, v_hoy, false, v_base);
    fa := fue.fn_cvm_fila(v_d56, v_d28 - 1, false, v_base);
    v_pct := (f ->> 'dif_pct')::numeric; v_pct_a := (fa ->> 'dif_pct')::numeric;
    v_flota_l100 := (f ->> 'dif_l100')::numeric;

    -- Cada camión y cada chofer (últimas 4 semanas, con las 4 anteriores al lado)
    SELECT coalesce(jsonb_agg(z.fila ORDER BY (z.fila ->> 'dif_l')::numeric DESC NULLS LAST), '[]') INTO v_cam
      FROM (SELECT fue.fn_cvm_fila(v_d28, v_hoy, false, (SELECT coalesce(jsonb_agg(b), '[]') FROM jsonb_array_elements(v_base) b WHERE (b ->> 'camion_id')::bigint = k.id))
                   || jsonb_build_object('id', k.id, 'nombre', (SELECT m.patente FROM mae.camion m WHERE m.id = k.id),
                        'antes', fue.fn_cvm_fila(v_d56, v_d28 - 1, false, (SELECT coalesce(jsonb_agg(b), '[]') FROM jsonb_array_elements(v_base) b WHERE (b ->> 'camion_id')::bigint = k.id))) AS fila
              FROM (SELECT DISTINCT (b ->> 'camion_id')::bigint AS id FROM jsonb_array_elements(v_base) b WHERE (b ->> 'dia')::date >= v_d28) k) z;
    SELECT coalesce(jsonb_agg(z.fila ORDER BY (z.fila ->> 'dif_l')::numeric DESC NULLS LAST), '[]') INTO v_cho
      FROM (SELECT fue.fn_cvm_fila(v_d28, v_hoy, false, (SELECT coalesce(jsonb_agg(b), '[]') FROM jsonb_array_elements(v_base) b WHERE (b ->> 'chofer_id')::bigint = k.id))
                   || jsonb_build_object('id', k.id, 'nombre', ops.fn_nombre_chofer(k.id),
                        'antes', fue.fn_cvm_fila(v_d56, v_d28 - 1, false, (SELECT coalesce(jsonb_agg(b), '[]') FROM jsonb_array_elements(v_base) b WHERE (b ->> 'chofer_id')::bigint = k.id))) AS fila
              FROM (SELECT DISTINCT (b ->> 'chofer_id')::bigint AS id FROM jsonb_array_elements(v_base) b
                     WHERE (b ->> 'dia')::date >= v_d28 AND b ->> 'chofer_id' IS NOT NULL) k) z;

    -- ── Lo que ve Iris ───────────────────────────────────────────────────────────
    IF coalesce((f ->> 'viajes')::integer, 0) = 0 THEN
        v_titulo := 'Todavía no hay cierres de viaje aprobados en las últimas 4 semanas para comparar lo cargado con el motor.';
        v_falta := v_falta || 'Sin cierres aprobados no hay números: aprobá los cierres pendientes en Combustible › Viajes.'::text;
    ELSE
        -- En general
        v_estado := CASE WHEN v_pct >= v_al THEN 'rojo' WHEN v_pct >= v_at THEN 'ambar' ELSE 'verde' END;
        v_dir := CASE WHEN v_pct_a IS NULL THEN NULL WHEN v_pct < v_pct_a - 0.5 THEN 'baja' WHEN v_pct > v_pct_a + 0.5 THEN 'sube' ELSE 'igual' END;
        v_titulo := format('La flota carga %s %% %s de lo que mide el motor%s.',
            translate(to_char(abs(v_pct), n1), ',.', '.,'), CASE WHEN v_pct >= 0 THEN 'más' ELSE 'menos' END,
            CASE v_dir WHEN 'baja' THEN ', y viene bajando' WHEN 'sube' THEN ', y viene subiendo' WHEN 'igual' THEN ', igual que antes' ELSE '' END);
        v_gen := v_gen || format('En las últimas 4 semanas (%s viajes, %s km) se cargaron %s L cada 100 km y el motor midió %s: la diferencia es de %s L cada 100 km, %s litros en total.',
            f ->> 'viajes', translate(to_char((f ->> 'km')::numeric, n0), ',', '.'), translate(to_char((f ->> 'l100_cargado')::numeric, n1), ',.', '.,'),
            translate(to_char((f ->> 'l100_motor')::numeric, n1), ',.', '.,'), translate(to_char((f ->> 'dif_l100')::numeric, n1), ',.', '.,'),
            translate(to_char((f ->> 'dif_l')::numeric, n0), ',', '.'));
        IF v_pct_a IS NOT NULL THEN
            v_gen := v_gen || format('Las 4 semanas anteriores la diferencia era de %s L cada 100 km (%s %%): %s.',
                translate(to_char((fa ->> 'dif_l100')::numeric, n1), ',.', '.,'), translate(to_char(v_pct_a, n1), ',.', '.,'),
                CASE v_dir WHEN 'baja' THEN 'mejoró' WHEN 'sube' THEN 'empeoró' ELSE 'está igual' END);
            -- El manejo, aparte de las diferencias
            IF abs((f ->> 'l100_motor')::numeric - (fa ->> 'l100_motor')::numeric) >= 0.3 THEN
                v_gen := v_gen || format('El consumo del motor (el manejo) %s de %s a %s L cada 100 km.',
                    CASE WHEN (f ->> 'l100_motor')::numeric < (fa ->> 'l100_motor')::numeric THEN 'bajó' ELSE 'subió' END,
                    translate(to_char((fa ->> 'l100_motor')::numeric, n1), ',.', '.,'), translate(to_char((f ->> 'l100_motor')::numeric, n1), ',.', '.,'));
            ELSE
                v_gen := v_gen || format('El consumo del motor (el manejo) casi no cambió: %s L cada 100 km.', translate(to_char((f ->> 'l100_motor')::numeric, n1), ',.', '.,'));
            END IF;
        END IF;
        -- Cuántas semanas cerradas seguidas viene bajando o subiendo la diferencia
        v_prev := NULL;
        FOR x IN SELECT s FROM jsonb_array_elements(v_sem) s WHERE NOT (s ->> 'en_curso')::boolean AND (s ->> 'viajes')::integer >= 3 ORDER BY s ->> 'desde' LOOP
            IF v_prev IS NOT NULL THEN
                IF (x ->> 'dif_l100')::numeric < v_prev - 0.05 THEN v_baja := v_baja + 1; v_sube := 0;
                ELSIF (x ->> 'dif_l100')::numeric > v_prev + 0.05 THEN v_sube := v_sube + 1; v_baja := 0;
                ELSE v_baja := 0; v_sube := 0; END IF;
            END IF;
            v_prev := (x ->> 'dif_l100')::numeric;
        END LOOP;
        IF v_baja >= 2 THEN v_gen := v_gen || format('La diferencia lleva %s semanas seguidas bajando.', v_baja);
        ELSIF v_sube >= 2 THEN v_gen := v_gen || format('La diferencia lleva %s semanas seguidas subiendo: conviene mirar ahora qué cambió.', v_sube); END IF;
        v_gen := v_gen || CASE v_estado
            WHEN 'rojo' THEN format('Una diferencia de más de %s %% es alta: revisá primero los camiones y choferes de abajo.', v_al)
            WHEN 'ambar' THEN format('Entre %s %% y %s %% conviene seguirla de cerca.', v_at, v_al)
            ELSE format('Por debajo de %s %% está dentro de lo esperable entre lo que se carga y lo que mide un motor.', v_at) END;

        -- En particular: camiones
        SELECT count(*) INTO v_n FROM jsonb_array_elements(v_cam) c WHERE (c ->> 'viajes')::integer >= 2;
        FOR r IN SELECT c ->> 'nombre' AS nom, (c ->> 'viajes')::integer AS viajes, (c ->> 'dif_l')::numeric AS dif_l, (c ->> 'dif_l100')::numeric AS d100,
                        (c ->> 'dif_pct')::numeric AS pct, (c #>> '{antes,dif_l100}')::numeric AS antes
                   FROM jsonb_array_elements(v_cam) c
                  WHERE (c ->> 'viajes')::integer >= 2 AND (c ->> 'dif_pct')::numeric >= greatest(v_at, v_pct + 2)
                  ORDER BY (c ->> 'dif_l')::numeric DESC LIMIT 3 LOOP
            v_par := v_par || format('Camión %s: carga %s L cada 100 km más que su motor (la flota, %s). Son %s litros en %s viajes%s.',
                r.nom, translate(to_char(r.d100, n1), ',.', '.,'), translate(to_char(v_flota_l100, n1), ',.', '.,'), translate(to_char(r.dif_l, n0), ',', '.'), r.viajes,
                CASE WHEN r.antes IS NULL THEN '' WHEN r.d100 > r.antes + 0.3 THEN format('; antes tenía %s: empeoró', translate(to_char(r.antes, n1), ',.', '.,'))
                     WHEN r.d100 < r.antes - 0.3 THEN format('; antes tenía %s: viene mejorando', translate(to_char(r.antes, n1), ',.', '.,')) ELSE '; igual que antes' END);
        END LOOP;
        FOR r IN SELECT c ->> 'nombre' AS nom, (c ->> 'viajes')::integer AS viajes, (c ->> 'dif_l')::numeric AS dif_l, (c ->> 'dif_pct')::numeric AS pct
                   FROM jsonb_array_elements(v_cam) c
                  WHERE (c ->> 'viajes')::integer >= 2 AND (c ->> 'dif_pct')::numeric <= -v_at
                  ORDER BY (c ->> 'dif_l')::numeric LIMIT 2 LOOP
            v_par := v_par || format('Camión %s: el motor marca %s litros más de lo que se le cargó (%s viajes). Eso no puede ser: conviene revisar la telemetría de ese camión o si le falta alguna carga.',
                r.nom, translate(to_char(abs(r.dif_l), n0), ',', '.'), r.viajes);
        END LOOP;
        -- En particular: choferes
        FOR r IN SELECT c ->> 'nombre' AS nom, (c ->> 'viajes')::integer AS viajes, (c ->> 'dif_l')::numeric AS dif_l, (c ->> 'dif_l100')::numeric AS d100,
                        (c #>> '{antes,dif_l100}')::numeric AS antes
                   FROM jsonb_array_elements(v_cho) c
                  WHERE (c ->> 'viajes')::integer >= 2 AND (c ->> 'dif_pct')::numeric >= greatest(v_at, v_pct + 2)
                  ORDER BY (c ->> 'dif_l')::numeric DESC LIMIT 3 LOOP
            v_par := v_par || format('Chofer %s: en sus viajes se cargaron %s L cada 100 km más de lo que midió el motor (%s litros en %s viajes)%s. Es para mirar con él, no una conclusión.',
                r.nom, translate(to_char(r.d100, n1), ',.', '.,'), translate(to_char(r.dif_l, n0), ',', '.'), r.viajes,
                CASE WHEN r.antes IS NULL THEN '' WHEN r.d100 > r.antes + 0.3 THEN '; viene subiendo' WHEN r.d100 < r.antes - 0.3 THEN '; viene bajando' ELSE '' END);
        END LOOP;
        -- Quién mejoró más
        SELECT c ->> 'nombre' AS nom, (c ->> 'dif_l100')::numeric AS d100, (c #>> '{antes,dif_l100}')::numeric AS antes INTO r
          FROM jsonb_array_elements(v_cam) c
         WHERE (c ->> 'viajes')::integer >= 2 AND (c #>> '{antes,viajes}')::integer >= 2 AND (c ->> 'dif_l100')::numeric < (c #>> '{antes,dif_l100}')::numeric - 0.5
         ORDER BY (c ->> 'dif_l100')::numeric - (c #>> '{antes,dif_l100}')::numeric LIMIT 1;
        IF FOUND THEN
            v_par := v_par || format('El que más mejoró: el camión %s, de %s a %s L cada 100 km de diferencia.', r.nom,
                translate(to_char(r.antes, n1), ',.', '.,'), translate(to_char(r.d100, n1), ',.', '.,'));
        END IF;
        IF array_length(v_par, 1) IS NULL THEN
            v_par := v_par || 'Ningún camión ni chofer se aparta de la flota: la diferencia está repartida parejo.'::text;
        END IF;

        -- Para que los números sean justos
        SELECT count(*) INTO v_n FROM fue.v_viaje vj
         WHERE vj.carga_llegada_id IS NOT NULL AND vj.situacion <> 'aprobado' AND vj.llegada_ts >= v_d28::timestamptz;
        IF v_n > 0 THEN
            v_falta := v_falta || format('Hay %s viaje%s terminado%s en las últimas 4 semanas sin cierre aprobado: no entran en estos números.', v_n,
                CASE WHEN v_n = 1 THEN '' ELSE 's' END, CASE WHEN v_n = 1 THEN '' ELSE 's' END);
        END IF;
        IF coalesce((v_sem -> -1 ->> 'viajes')::integer, 0) < 3 THEN
            v_falta := v_falta || 'La semana en curso tiene pocos cierres todavía: su número puede cambiar.'::text;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'hoy', v_hoy, 'desde', v_d28, 'antes_desde', v_d56,
        'flota', f, 'flota_antes', fa,
        'semanas', coalesce(v_sem, '[]'), 'meses', coalesce(v_meses, '[]'),
        'camiones', v_cam, 'choferes', v_cho,
        'umbrales', jsonb_build_object('atencion_pct', v_at, 'alerta_pct', v_al),
        'iris', jsonb_build_object('estado', v_estado, 'titulo', v_titulo, 'general', to_jsonb(v_gen), 'particular', to_jsonb(v_par), 'datos_que_faltan', to_jsonb(v_falta)));
END $function$;

-- Una fila del resumen: los cierres de `p_base` entre dos fechas
CREATE OR REPLACE FUNCTION fue.fn_cvm_fila(p_desde date, p_hasta date, p_en_curso boolean, p_base jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT jsonb_build_object(
               'desde', p_desde, 'hasta', p_hasta, 'en_curso', p_en_curso,
               'viajes', count(*)::integer, 'km', round(coalesce(sum(q.km), 0)),
               'cargado_l', round(coalesce(sum(q.cargado), 0)), 'motor_l', round(coalesce(sum(q.motor), 0)),
               'dif_l', round(coalesce(sum(q.cargado - q.motor), 0)),
               'l100_cargado', round(100 * sum(q.cargado) / nullif(sum(q.km), 0), 1),
               'l100_motor', round(100 * sum(q.motor) / nullif(sum(q.km), 0), 1),
               'dif_l100', round(100 * sum(q.cargado - q.motor) / nullif(sum(q.km), 0), 1),
               'dif_pct', round(100 * sum(q.cargado - q.motor) / nullif(sum(q.motor), 0), 1))
      FROM (SELECT (b ->> 'km')::numeric AS km, (b ->> 'cargado')::numeric AS cargado, (b ->> 'motor')::numeric AS motor
              FROM jsonb_array_elements(p_base) b
             WHERE (b ->> 'dia')::date BETWEEN p_desde AND p_hasta) q
$function$;

-- Permisos: los de «Cargado vs. motor» por viaje
DO $g$
DECLARE r record; f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['fue.fn_cargado_vs_motor_resumen()', 'fue.fn_cvm_fila(date,date,boolean,jsonb)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        FOR r IN SELECT DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(a.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  WHERE p.oid = 'fue.fn_conciliacion_viajes(date,date,bigint)'::regprocedure AND a.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, r.rol);
        END LOOP;
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: lo que dice Iris con los datos de hoy
SELECT 'título' AS que, t #>> '{iris,titulo}' AS texto FROM (SELECT fue.fn_cargado_vs_motor_resumen() AS t) x
UNION ALL SELECT 'en general', g FROM (SELECT fue.fn_cargado_vs_motor_resumen() AS t) x, jsonb_array_elements_text(t #> '{iris,general}') g
UNION ALL SELECT 'en particular', g FROM (SELECT fue.fn_cargado_vs_motor_resumen() AS t) x, jsonb_array_elements_text(t #> '{iris,particular}') g
UNION ALL SELECT 'para tener en cuenta', g FROM (SELECT fue.fn_cargado_vs_motor_resumen() AS t) x, jsonb_array_elements_text(t #> '{iris,datos_que_faltan}') g;
