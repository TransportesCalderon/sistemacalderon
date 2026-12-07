-- =====================================================================================
-- Migración 439 · Tablero de operaciones: el consumo final, con las diferencias de combustible (07/12/2026)
-- Pedido: «deberíamos ver el consumo final de combustible / km, porque actualmente saca los números de telemetría (que está
--          bien) pero también quiero saber el consumo promedio con las diferencias de combustible incluidas».
-- El tablero mostraba solo el consumo que mide la telemetría (fue.consumo_tramo). Ahora suma, al lado, el consumo final:
--   · sale de los cierres de viaje aprobados del período (por la fecha de llegada);
--   · litros = lo que de verdad se le cargó al camión para ese viaje (el «libro» del cierre: telemetría + la diferencia);
--   · consumo final = litros de todos esos cierres ÷ km de todos esos cierres × 100;
--   · para comparar parejo, también da el consumo de telemetría de esos mismos viajes y cuántos litros de diferencia hubo.
-- Parche con ancla sobre ops.fn_tablero_operaciones() y vuelve a armar el tablero de un mes anterior (425).
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $consumo$
DECLARE v_def text;
    v_vars constant text := 'v_n integer; v_n2 integer; v_j jsonb; v_t text;';
    v_efic constant text := '    v_efic := jsonb_build_object(';
    v_sal constant text := '''consumo_l_100km'', v_cons, ''consumo_l_100km_antes'', v_cons_ant,';
    v_bloque constant text := '    -- Migración 439 · Consumo final: lo cargado para cada viaje (telemetría + diferencias), de los cierres aprobados
    BEGIN
        SELECT round(100 * sum(x.litros) FILTER (WHERE x.dia >= v_desde30) / nullif(sum(x.km) FILTER (WHERE x.dia >= v_desde30), 0), 1),
               round(100 * sum(x.litros) FILTER (WHERE x.dia < v_desde30) / nullif(sum(x.km) FILTER (WHERE x.dia < v_desde30), 0), 1),
               round(100 * sum(x.plataforma) FILTER (WHERE x.dia >= v_desde30 AND x.plataforma IS NOT NULL)
                     / nullif(sum(x.km) FILTER (WHERE x.dia >= v_desde30 AND x.plataforma IS NOT NULL), 0), 1),
               round(sum(x.litros - x.plataforma) FILTER (WHERE x.dia >= v_desde30 AND x.plataforma IS NOT NULL)),
               (count(*) FILTER (WHERE x.dia >= v_desde30))::integer
          INTO v439_c, v439_ca, v439_tel, v439_dif, v439_n
          FROM (SELECT (c.llegada_ts AT TIME ZONE v_zona)::date AS dia, c.km_recorridos AS km,
                       coalesce(c.libro_l, c.consumo_llenado_l) AS litros, c.consumo_plataforma_l AS plataforma
                  FROM fue.cierre_viaje c
                 WHERE c.eliminado_en IS NULL AND c.estado = ''aprobado'' AND c.km_recorridos > 0 AND coalesce(c.libro_l, c.consumo_llenado_l) > 0
                   AND (c.llegada_ts AT TIME ZONE v_zona)::date BETWEEN v_desde60 AND v_hoy) x;
    EXCEPTION WHEN OTHERS THEN v439_c := NULL; v439_ca := NULL; v439_tel := NULL; v439_dif := NULL; v439_n := NULL;
    END;
';
BEGIN
    IF to_regprocedure('ops.fn_tablero_operaciones()') IS NULL THEN
        RAISE EXCEPTION 'Falta ops.fn_tablero_operaciones() (migración 399): no se aplicó nada';
    END IF;
    v_def := replace(pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure), E'\r', '');
    IF v_def ~* 'UPDATE t399_cam SET (dias_parado|situacion)[^;]*END;' THEN
        RAISE EXCEPTION 'Primero hay que correr la migración 424 (tablero de operaciones, UPDATE con WHERE): no se aplicó nada';
    END IF;
    IF position('Migración 439' IN v_def) = 0 THEN
        IF (length(v_def) - length(replace(v_def, v_efic, ''))) / length(v_efic) <> 1 OR position(v_vars IN v_def) = 0
           OR (length(v_def) - length(replace(v_def, v_sal, ''))) / length(v_sal) <> 1 THEN
            RAISE EXCEPTION 'La función del tablero cambió: no encontré dónde poner el consumo final. No se aplicó nada';
        END IF;
        v_def := replace(v_def, v_vars, v_vars || E'\n    v439_c numeric; v439_ca numeric; v439_tel numeric; v439_dif numeric; v439_n integer;');
        v_def := replace(v_def, v_efic, v_bloque || v_efic);
        v_def := replace(v_def, v_sal, v_sal || E'\n        ''consumo_final_l_100km'', v439_c, ''consumo_final_l_100km_antes'', v439_ca, ''consumo_final_telemetria_l_100km'', v439_tel,'
                                             || E'\n        ''consumo_final_diferencia_l'', v439_dif, ''consumo_final_cierres'', v439_n,');
        EXECUTE v_def;
    END IF;
END $consumo$;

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

-- Resultado esperado: el consumo de telemetría y el consumo final de los últimos 30 días y del mes pasado
SELECT x.que, t #>> '{eficiencia,consumo_l_100km}' AS telemetria_toda_la_flota, t #>> '{eficiencia,consumo_final_l_100km}' AS consumo_final_con_diferencias,
       t #>> '{eficiencia,consumo_final_telemetria_l_100km}' AS telemetria_de_esos_viajes, t #>> '{eficiencia,consumo_final_diferencia_l}' AS litros_de_diferencia,
       t #>> '{eficiencia,consumo_final_cierres}' AS cierres, t #>> '{eficiencia,consumo_final_l_100km_antes}' AS consumo_final_antes
  FROM (SELECT 'últimos 30 días' AS que, ops.fn_tablero_operaciones_mes(NULL) AS t
        UNION ALL
        SELECT 'mes pasado', ops.fn_tablero_operaciones_mes((date_trunc('month', mae.fn_hoy()) - interval '1 month')::date)) x;
