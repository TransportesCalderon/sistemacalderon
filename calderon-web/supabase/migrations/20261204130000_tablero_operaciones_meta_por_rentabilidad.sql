-- =====================================================================================
-- Migración 430 · Tablero de operaciones: la meta sale de la rentabilidad, pero se dice en operaciones (03/12/2026)
-- Corrige la 427. Pedido: «este tablero es para operaciones, a ellos no les deberíamos hablar de dinero, solo cantidad de
-- operaciones; lo que te decía que tenía que tener en cuenta es para calcular la meta».
--   · La cuenta en plata queda adentro de la función: mira las operaciones del mes como conjunto (cada una con su precio
--     real; las que faltan hacer, al precio promedio), el gasto de hacerlas y lo que hay que cubrir (fijos, choferes, cuotas).
--   · De ahí salen dos CANTIDADES:
--       equilibrio = a cubrir ÷ lo que deja cada operación del conjunto
--       meta       = a cubrir ÷ (lo que deja cada una − el margen pedido sobre su precio)   (ops.tablero_meta_margen_pct, 12 %)
--     Si las operaciones del mes dejan más, hacen falta menos; si dejan menos, hacen falta más. Tope: lo máximo posible.
--     Así, un mes que cubrió todo y dejó el margen nunca figura «debajo de la meta».
--   · Si Iris no puede medir el gasto por operación, la meta sigue como antes (4 semanas + 10 %). «meta_segun» dice cuál se usó.
--   · El tablero ya no devuelve «plata» (lo había agregado la 427).
--   · Sirve se haya corrido o no la 427. Vuelve a armar el tablero de un mes anterior (425).
-- Límite: el gasto de hacer cada operación es el promedio medido por Iris; lo que hay que cubrir es el de hoy.
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $meta$
DECLARE v_def text; v_nuevo text;
    v_bloque constant text := '    -- 5b) Migración 430 · La meta sale de la rentabilidad del conjunto de operaciones del mes, dicha en cantidad
    v_meta_segun := ''ritmo'';
    IF v_gasto_op IS NOT NULL AND v_cubrir IS NOT NULL AND v_proy > 0 THEN
        SELECT coalesce(sum(coalesce(o.usd, v_ingreso, 0)), 0) INTO v_ing_mes
          FROM t399_ops o WHERE o.fecha BETWEEN v_mes AND v_hoy;
        -- El conjunto del mes: lo hecho con su precio real; lo que falta hacer, como lo hecho (o al precio promedio si recién empieza)
        v_ing_proy := CASE WHEN v_hechas > 0 AND v_dia >= 7 THEN v_ing_mes / v_hechas * v_proy
                           ELSE v_ing_mes + greatest(v_proy - v_hechas, 0) * coalesce(v_ingreso, 0) END;
        v_i_set := v_ing_proy / v_proy;
        v_a_set := v_i_set - v_gasto_op;
        IF v_a_set > 0 THEN
            v_piso := ceil(v_cubrir / v_a_set)::integer;
            v_meta_bruta := CASE WHEN v_a_set - v_margen / 100 * v_i_set > 0 THEN ceil(v_cubrir / (v_a_set - v_margen / 100 * v_i_set))::integer ELSE v_piso END;
            v_meta := least(v_meta_bruta, greatest(v_cap, v_piso));
            v_ref := NULL;
            v_faltan := greatest(v_meta - v_hechas, 0);
            v_meta_segun := ''rentabilidad'';
        END IF;
    END IF;

';
    v_seis constant text := '    -- 6) Semana por semana (12 semanas, de lunes a domingo)';
    v_vars constant text := 'v_n integer; v_n2 integer; v_j jsonb; v_t text;';
BEGIN
    IF to_regprocedure('ops.fn_tablero_operaciones()') IS NULL THEN
        RAISE EXCEPTION 'Falta ops.fn_tablero_operaciones() (migración 399): no se aplicó nada';
    END IF;
    v_def := replace(pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure), E'\r', '');
    IF v_def ~* 'UPDATE t399_cam SET (dias_parado|situacion)[^;]*END;' THEN
        RAISE EXCEPTION 'Primero hay que correr la migración 424 (tablero de operaciones, UPDATE con WHERE): no se aplicó nada';
    END IF;
    IF position('-- 5b) Migración 430' IN v_def) = 0 THEN
        IF position(v_seis IN v_def) = 0 OR position(v_vars IN v_def) = 0 OR position('''meta'', v_meta, ' IN v_def) = 0 THEN
            RAISE EXCEPTION 'La función del tablero cambió: no encontré dónde poner la meta. No se aplicó nada';
        END IF;
        -- Si estaba la 427: saca su bloque y su salida en plata
        IF position('-- 5b) Migración 427' IN v_def) > 0 THEN
            v_def := substr(v_def, 1, position('    -- 5b) Migración 427' IN v_def) - 1) || substr(v_def, position(v_seis IN v_def));
            v_def := regexp_replace(v_def, '''plata'', v_plata,\s*', '');
        END IF;
        -- Variables (las de la 427 se reusan si ya están)
        v_def := replace(v_def, v_vars, v_vars || E'\n    v_meta_segun text := ''ritmo''; v_i_set numeric; v_a_set numeric;'
                 || CASE WHEN position('v_ing_proy numeric' IN v_def) = 0 THEN ' v_ing_mes numeric; v_ing_proy numeric;' ELSE '' END);
        v_def := replace(v_def, v_seis, v_bloque || v_seis);
        v_def := replace(v_def, '''meta'', v_meta, ', '''meta'', v_meta, ''meta_segun'', v_meta_segun, ');
        EXECUTE v_def;
    END IF;
END $meta$;

-- El tablero de un mes anterior (425) se vuelve a armar desde la función ya cambiada
DO $por_mes$
DECLARE v_def text; v_ancla text; v_nuevo text; r record;
    v_parches text[][] := ARRAY[
      -- firma
      ['FUNCTION ops.fn_tablero_operaciones()', 'FUNCTION ops.fn_tablero_operaciones_mes(p_mes date)'],
      ['v_hoy date := mae.fn_hoy();', 'v_hoy date := mae.fn_hoy(); v_cerrado boolean := false;'],
      -- parado en el último día del mes pedido
      ['v_mes := date_trunc(''month'', v_hoy)::date;',
       'IF p_mes IS NOT NULL AND date_trunc(''month'', p_mes)::date < date_trunc(''month'', v_hoy)::date THEN
        v_cerrado := true;
        v_hoy := (date_trunc(''month'', p_mes) + interval ''1 month'' - interval ''1 day'')::date;
    END IF;
    v_mes := date_trunc(''month'', v_hoy)::date;'],
      -- en un mes cerrado, «los últimos 30 días» son el mes y «los 30 anteriores», el mes anterior
      ['v_desde60 := v_hoy - 59;',
       'v_desde60 := v_hoy - 59;
    IF v_cerrado THEN v_desde30 := v_mes; v_desde60 := (v_mes - interval ''1 month'')::date; END IF;'],
      -- la meta de un mes cerrado: las 4 semanas anteriores al mes
      ['FILTER (WHERE fecha BETWEEN v_lunes - 28 AND v_lunes - 1)',
       'FILTER (WHERE fecha BETWEEN CASE WHEN v_cerrado THEN v_mes - 28 ELSE v_lunes - 28 END AND CASE WHEN v_cerrado THEN v_mes - 1 ELSE v_lunes - 1 END)'],
      ['''en_curso'', w.d = v_lunes)', '''en_curso'', w.d = v_lunes AND NOT v_cerrado)'],
      -- nada posterior al día en que está parado
      ['AND t.inicio_real >= v_desde60;', 'AND t.inicio_real >= v_desde60 AND t.inicio_real < v_hoy + 1;'],
      ['WHERE k.valido AND k.fin >= v_desde60 AND', 'WHERE k.valido AND k.fin >= v_desde60 AND k.fin < v_hoy + 1 AND'],
      ['AND s.fecha_real_fin >= v_desde60;', 'AND s.fecha_real_fin >= v_desde60 AND s.fecha_real_fin < v_hoy + 1;'],
      ['AND t.inicio_real >= v_desde30) AS kmv', 'AND t.inicio_real >= v_desde30 AND t.inicio_real < v_hoy + 1) AS kmv'],
      -- el mes anterior al pedido y los datos para elegir mes
      ['''mes_pasado'', v_mes_pasado,',
       '''mes_pasado'', CASE WHEN v_cerrado THEN (SELECT count(*)::integer FROM t399_ops WHERE fecha >= (v_mes - interval ''1 month'')::date AND fecha < v_mes) ELSE v_mes_pasado END,'],
      ['''hoy'', v_hoy, ''mes'', v_mes,',
       '''hoy'', v_hoy, ''cerrado'', v_cerrado,
        ''primer_mes'', (SELECT date_trunc(''month'', min(s.fecha_operacion))::date FROM ops.servicio_comercial s WHERE s.eliminado_en IS NULL AND s.estado <> ''cancelado''),
        ''mes'', v_mes,']
    ];
    i integer;
BEGIN
    IF to_regprocedure('ops.fn_tablero_operaciones()') IS NULL THEN
        RAISE EXCEPTION 'Falta ops.fn_tablero_operaciones() (migración 399): no se aplicó nada';
    END IF;
    v_def := replace(pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure), E'\r', '');
    IF v_def ~* 'UPDATE t399_cam SET (dias_parado|situacion)[^;]*END;' THEN
        RAISE EXCEPTION 'Primero hay que correr la migración 424 (tablero de operaciones, UPDATE con WHERE): no se aplicó nada';
    END IF;
    FOR i IN 1 .. array_length(v_parches, 1) LOOP
        v_ancla := v_parches[i][1];
        IF (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 THEN
            RAISE EXCEPTION 'La función del tablero cambió: no encontré una sola vez «%». No se aplicó nada', v_ancla;
        END IF;
        v_def := replace(v_def, v_ancla, v_parches[i][2]);
    END LOOP;
    EXECUTE v_def;

    -- Permisos: los mismos que el tablero
    REVOKE ALL ON FUNCTION ops.fn_tablero_operaciones_mes(date) FROM PUBLIC;
    FOR r IN SELECT DISTINCT a.grantee::regrole::text AS rol FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'ops.fn_tablero_operaciones()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_tablero_operaciones_mes(date) TO %I', r.rol);
    END LOOP;
END $por_mes$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: el mes pasado y este mes, solo en operaciones. «sale de» = rentabilidad (o ritmo, si Iris no pudo medir el gasto).
SELECT 'mes pasado' AS que, t ->> 'mes' AS mes, t #>> '{meta,hechas}' AS hechas, t #>> '{meta,piso}' AS equilibrio, t #>> '{meta,meta}' AS meta,
       t #>> '{meta,faltan}' AS faltan, t #>> '{meta,capacidad}' AS lo_maximo_posible, t #>> '{meta,meta_segun}' AS sale_de, (t ? 'plata')::text AS muestra_plata
  FROM (SELECT ops.fn_tablero_operaciones_mes((date_trunc('month', mae.fn_hoy()) - interval '1 month')::date) AS t) x
UNION ALL
SELECT 'este mes', t ->> 'mes', t #>> '{meta,hechas}', t #>> '{meta,piso}', t #>> '{meta,meta}', t #>> '{meta,faltan}', t #>> '{meta,capacidad}',
       t #>> '{meta,meta_segun}', (t ? 'plata')::text
  FROM (SELECT ops.fn_tablero_operaciones_mes(NULL) AS t) x;
