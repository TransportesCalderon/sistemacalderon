-- =====================================================================================
-- Migración 427 · Tablero de operaciones: la meta en plata (03/12/2026)
-- Pedido: «hay que poner una meta real, teniendo en cuenta la rentabilidad de cada operación, gastos fijos, gastos
--          variables, y ahí encontrar el punto de equilibrio, teniendo en cuenta las operaciones como un conjunto, no
--          solo como un número de operación».
-- Hasta hoy la meta era una CANTIDAD de operaciones (lo hecho en 4 semanas + 10 %, con el equilibrio de piso), y el
-- equilibrio salía de un promedio: a cubrir ÷ lo que deja una operación promedio. Un mes con pocas operaciones caras
-- quedaba «debajo de la meta» aunque hubiera cubierto todo.
--   · Agrega «plata» al tablero: lo que facturó el CONJUNTO de las operaciones del mes (cada una con su precio real),
--     menos el gasto de hacerlas, contra lo que hay que cubrir (gastos fijos, choferes y cuotas, la cuenta de Iris).
--     Equilibrio = el aporte del conjunto cubre lo que hay que cubrir. Meta = además queda el margen pedido
--     (ops.tablero_meta_margen_pct, 12 %) sobre lo facturado.
--   · La cantidad de operaciones sigue saliendo, como referencia.
--   · Parches con ancla sobre ops.fn_tablero_operaciones() (399 + 424) y vuelve a armar la del mes (425).
-- Límite: el gasto de hacer cada operación es el promedio medido por Iris (combustible, frío, canon y gastos de viaje
-- cargados ÷ operaciones); el sistema no tiene todavía el gasto real de cada operación por separado.
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $plata$
DECLARE v_def text; v_ancla text; i integer;
    v_parches text[][] := ARRAY[
      ['v_n integer; v_n2 integer; v_j jsonb; v_t text;',
       'v_n integer; v_n2 integer; v_j jsonb; v_t text;
    v_plata jsonb; v_ing_mes numeric; v_sp_mes integer; v_ap_mes numeric; v_ing_proy numeric; v_ap_proy numeric;'],
      ['    -- 6) Semana por semana (12 semanas, de lunes a domingo)',
       '    -- 5b) Migración 427 · La meta en plata: el conjunto de las operaciones del mes contra lo que hay que cubrir
    IF v_gasto_op IS NOT NULL AND v_cubrir IS NOT NULL THEN
        SELECT coalesce(sum(coalesce(o.usd, v_ingreso, 0)), 0), (count(*) FILTER (WHERE o.usd IS NULL))::integer
          INTO v_ing_mes, v_sp_mes
          FROM t399_ops o WHERE o.fecha BETWEEN v_mes AND v_hoy;
        v_ap_mes := v_ing_mes - v_hechas * v_gasto_op;
        IF v_hechas > 0 AND v_dia >= 7 THEN
            v_ing_proy := v_ing_mes / v_hechas * v_proy;
            v_ap_proy := v_ap_mes / v_hechas * v_proy;
        ELSE
            v_ing_proy := v_ing_mes + greatest(v_proy - v_hechas, 0) * coalesce(v_ingreso, 0);
            v_ap_proy := v_ap_mes + greatest(v_proy - v_hechas, 0) * coalesce(v_aporte, 0);
        END IF;
        v_plata := jsonb_build_object(
            ''ingreso_usd'', round(v_ing_mes), ''gasto_de_los_viajes_usd'', round(v_hechas * v_gasto_op), ''aporte_usd'', round(v_ap_mes),
            ''a_cubrir_usd'', round(v_cubrir), ''con_cuotas'', v_piso_con_cuotas,
            ''ingreso_proyectado_usd'', round(v_ing_proy), ''aporte_proyectado_usd'', round(v_ap_proy),
            ''resultado_proyectado_usd'', round(v_ap_proy - v_cubrir),
            ''margen_proyectado_pct'', CASE WHEN v_ing_proy > 0 THEN round(100 * (v_ap_proy - v_cubrir) / v_ing_proy, 1) END,
            ''meta_margen_pct'', v_margen,
            ''meta_aporte_usd'', round(v_cubrir + v_margen / 100 * v_ing_proy),
            ''falta_equilibrio_usd'', round(greatest(v_cubrir - v_ap_proy, 0)),
            ''falta_meta_usd'', round(greatest(v_cubrir + v_margen / 100 * v_ing_proy - v_ap_proy, 0)),
            ''aporte_por_operacion_del_mes_usd'', CASE WHEN v_hechas > 0 THEN round(v_ap_mes / v_hechas) END,
            ''sin_precio'', v_sp_mes);
    END IF;

    -- 6) Semana por semana (12 semanas, de lunes a domingo)'],
      ['''semanas'', v_semanas,', '''plata'', v_plata,
        ''semanas'', v_semanas,']
    ];
BEGIN
    IF to_regprocedure('ops.fn_tablero_operaciones()') IS NULL THEN
        RAISE EXCEPTION 'Falta ops.fn_tablero_operaciones() (migración 399): no se aplicó nada';
    END IF;
    v_def := replace(pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure), E'\r', '');
    IF v_def ~* 'UPDATE t399_cam SET (dias_parado|situacion)[^;]*END;' THEN
        RAISE EXCEPTION 'Primero hay que correr la migración 424 (tablero de operaciones, UPDATE con WHERE): no se aplicó nada';
    END IF;
    IF position('v_plata' IN v_def) = 0 THEN
        FOR i IN 1 .. array_length(v_parches, 1) LOOP
            v_ancla := v_parches[i][1];
            IF (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 THEN
                RAISE EXCEPTION 'La función del tablero cambió: no encontré una sola vez «%». No se aplicó nada', v_ancla;
            END IF;
            v_def := replace(v_def, v_ancla, v_parches[i][2]);
        END LOOP;
        EXECUTE v_def;
    END IF;
END $plata$;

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

-- Resultado esperado: el mes pasado y este mes, con la cuenta en plata (USD)
SELECT 'mes pasado' AS que, t ->> 'mes' AS mes, t #>> '{meta,hechas}' AS operaciones, t #>> '{plata,ingreso_usd}' AS facturaron,
       t #>> '{plata,gasto_de_los_viajes_usd}' AS gasto_de_hacerlas, t #>> '{plata,aporte_usd}' AS dejaron,
       t #>> '{plata,a_cubrir_usd}' AS habia_que_cubrir, t #>> '{plata,resultado_proyectado_usd}' AS resultado,
       t #>> '{plata,falta_meta_usd}' AS falta_para_la_meta, t #>> '{plata,sin_precio}' AS sin_precio
  FROM (SELECT ops.fn_tablero_operaciones_mes((date_trunc('month', mae.fn_hoy()) - interval '1 month')::date) AS t) x
UNION ALL
SELECT 'este mes', t ->> 'mes', t #>> '{meta,hechas}', t #>> '{plata,ingreso_usd}', t #>> '{plata,gasto_de_los_viajes_usd}', t #>> '{plata,aporte_usd}',
       t #>> '{plata,a_cubrir_usd}', t #>> '{plata,resultado_proyectado_usd}', t #>> '{plata,falta_meta_usd}', t #>> '{plata,sin_precio}'
  FROM (SELECT ops.fn_tablero_operaciones_mes(NULL) AS t) x;
