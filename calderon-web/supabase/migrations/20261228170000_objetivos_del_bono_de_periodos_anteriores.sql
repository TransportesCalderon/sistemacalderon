-- Objetivos del bono: ver también los períodos anteriores (28/12/2026)
--
-- Pedido: en Telemetría › Ranking de choferes › «Objetivos del bono» solo se ve el período en curso. El 27 cambia de
-- período y el que se está liquidando (27/11 al 26/12) ya no se puede revisar ahí.
--
-- Cómo: la cuenta de cada chofer (tel.fn_manejo_chofer, la de «Cómo voy manejando») toma siempre «hoy». Se arma una
-- copia exacta que acepta la fecha a la que se mira (tel.fn_manejo_chofer_al) y una lista por período
-- (tel.fn_objetivos_bono_periodo). Para un período cerrado se mira como si hoy fuera su último día:
-- cierres aprobados del período, objetivo según sus viajes, motor del período, ralentí del mes hasta ese día.
--
-- No se toca nada de lo que ya existe: tel.fn_manejo_chofer, tel.fn_mi_manejo (la app del chofer) y
-- tel.fn_objetivos_bono (el período en curso) quedan igual. Solo lee. Se puede correr más de una vez.
-- Si algún día cambia tel.fn_manejo_chofer, volver a correr esta migración para que la copia quede al día.

DO $mig$
DECLARE
    v_def text; v_n int; a record;
    c_cab constant text := 'CREATE OR REPLACE FUNCTION tel.fn_manejo_chofer(p_chofer bigint)';
    c_hoy constant text := 'v_hoy date := mae.fn_hoy();';
BEGIN
    IF to_regprocedure('tel.fn_manejo_chofer(bigint)') IS NULL OR to_regprocedure('tel.fn_objetivos_bono()') IS NULL THEN
        RAISE EXCEPTION 'Falta tel.fn_manejo_chofer(bigint) o tel.fn_objetivos_bono() (migración 483). No se cambió nada.';
    END IF;
    v_def := replace(pg_get_functiondef('tel.fn_manejo_chofer(bigint)'::regprocedure), E'\r', '');
    v_n := (length(v_def) - length(replace(v_def, c_cab, ''))) / length(c_cab);
    IF v_n <> 1 THEN RAISE EXCEPTION 'El encabezado esperado de tel.fn_manejo_chofer aparece % veces (tenía que ser 1). No se cambió nada.', v_n; END IF;
    v_n := (length(v_def) - length(replace(v_def, c_hoy, ''))) / length(c_hoy);
    IF v_n <> 1 THEN RAISE EXCEPTION 'El renglón «%» de tel.fn_manejo_chofer aparece % veces (tenía que ser 1). No se cambió nada.', c_hoy, v_n; END IF;
    IF (length(v_def) - length(replace(v_def, 'mae.fn_hoy()', ''))) / length('mae.fn_hoy()') <> 1 THEN
        RAISE EXCEPTION 'tel.fn_manejo_chofer usa «hoy» en más de un lugar: la copia por fecha no sería exacta. No se cambió nada.';
    END IF;
    v_def := replace(v_def, c_cab, 'CREATE OR REPLACE FUNCTION tel.fn_manejo_chofer_al(p_chofer bigint, p_al date)');
    v_def := replace(v_def, c_hoy, 'v_hoy date := coalesce(p_al, mae.fn_hoy());   -- copia de tel.fn_manejo_chofer mirando a una fecha');
    EXECUTE v_def;
    -- Interna: la llama la lista de abajo
    REVOKE ALL ON FUNCTION tel.fn_manejo_chofer_al(bigint, date) FROM PUBLIC;
    FOR a IN SELECT DISTINCT x.grantee::regrole::text AS rol FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) x
              WHERE p.oid = 'tel.fn_manejo_chofer_al(bigint,date)'::regprocedure AND x.grantee <> p.proowner AND x.grantee <> 0 LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION tel.fn_manejo_chofer_al(bigint, date) FROM %s', a.rol);
    END LOOP;
END $mig$;

-- La lista de un período: 0 = el que corre hoy, 1 = el anterior, 2 = el de antes…
CREATE OR REPLACE FUNCTION tel.fn_objetivos_bono_periodo(p_atras integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_hoy date := mae.fn_hoy();
    v_atras integer := coalesce(p_atras, 0);
    v_per date; r record; v_al date; c record; j jsonb; f jsonb := '[]'::jsonb;
BEGIN
    IF v_atras < 0 OR v_atras > 24 THEN
        RAISE EXCEPTION 'Elegí el período en curso o uno anterior (hasta 24 meses atrás)' USING ERRCODE = '22023';
    END IF;
    -- El período que corre hoy, con la misma cuenta que tel.fn_manejo_chofer
    v_per := date_trunc('month', v_hoy)::date;
    SELECT * INTO r FROM fin.fn_rango_periodo(v_per);
    IF v_hoy > r.hasta THEN v_per := (v_per + interval '1 month')::date; END IF;
    IF v_hoy < r.desde THEN v_per := (v_per - interval '1 month')::date; END IF;
    v_per := (v_per - make_interval(months => v_atras))::date;
    SELECT * INTO r FROM fin.fn_rango_periodo(v_per);
    -- Un período cerrado se mira como si hoy fuera su último día; el que corre, a hoy
    v_al := CASE WHEN v_atras = 0 THEN NULL ELSE least(r.hasta, v_hoy) END;

    FOR c IN SELECT ch.id FROM mae.chofer ch
              WHERE ch.eliminado_en IS NULL
                AND (ch.estado = 'activo'
                     -- los que ya no están pero tienen liquidación de ese período
                     OR (v_atras > 0 AND EXISTS (SELECT 1 FROM fin.liquidacion_mensual l
                                                  WHERE l.chofer_id = ch.id AND l.periodo = v_per AND l.eliminado_en IS NULL)))
              ORDER BY ops.fn_nombre_chofer(ch.id) LOOP
        BEGIN
            j := CASE WHEN v_al IS NULL THEN tel.fn_manejo_chofer(c.id) ELSE tel.fn_manejo_chofer_al(c.id, v_al) END;
        EXCEPTION WHEN OTHERS THEN
            j := NULL;
        END;
        f := f || jsonb_build_array(jsonb_build_object(
            'chofer_id', c.id,
            'chofer', ops.fn_nombre_chofer(c.id),
            'tractor', (SELECT m.patente FROM mae.camion m WHERE m.id = ops.fn_tractor_de_chofer(c.id)),
            'manejo', j));
    END LOOP;
    RETURN jsonb_build_object('atras', v_atras, 'periodo', v_per, 'desde', r.desde, 'hasta', r.hasta,
                              'cerrado', v_atras > 0, 'filas', f);
END $function$;

-- Permisos: los mismos que la lista del período en curso
DO $mig$
DECLARE a record;
BEGIN
    REVOKE ALL ON FUNCTION tel.fn_objetivos_bono_periodo(integer) FROM PUBLIC;
    FOR a IN SELECT DISTINCT x.grantee::regrole::text AS rol FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) x
              WHERE p.oid = 'tel.fn_objetivos_bono()'::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION tel.fn_objetivos_bono_periodo(integer) TO %s', a.rol);
    END LOOP;
END $mig$;

NOTIFY pgrst, 'reload schema';

-- Resultado esperado: «aplicada | la_web_la_puede_usar = true», el período anterior con sus fechas y cuántos choferes trae.
SELECT 'objetivos del bono por período: aplicada' AS resultado,
       has_function_privilege('tc_app', 'tel.fn_objetivos_bono_periodo(integer)', 'EXECUTE') AS la_web_la_puede_usar,
       (x ->> 'desde') || ' al ' || (x ->> 'hasta') AS periodo_anterior,
       jsonb_array_length(x -> 'filas') AS choferes,
       (SELECT count(*) FROM jsonb_array_elements(x -> 'filas') e WHERE e -> 'manejo' IS NULL OR jsonb_typeof(e -> 'manejo') = 'null') AS sin_calculo
  FROM (SELECT tel.fn_objetivos_bono_periodo(1) AS x) q;
