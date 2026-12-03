-- =====================================================================================
-- Migración 425 · Tablero de operaciones por mes (03/12/2026)
-- Pedido: «necesito que se pueda revisar los dashboard por mes, e ir a revisar ejercicios mensuales anteriores».
--   · ops.fn_tablero_operaciones_mes(mes): el mismo tablero, parado en el último día de ese mes.
--     Se arma a partir de ops.fn_tablero_operaciones() (399 + 424) con parches con ancla: así las dos hacen la misma cuenta.
--     Si después se cambia la función del tablero, hay que volver a correr esta migración.
--   · En un mes cerrado: «hechas» es todo el mes; la meta se calcula con las 4 semanas anteriores al mes; eficiencia,
--     clientes y camiones son los del mes, comparados con el mes anterior.
--   · Lo que la base no guarda como era ese día (camiones disponibles, equilibrio, lo que deja cada operación, pendientes)
--     sale con los datos de hoy: la web lo dice y no muestra la flota ni los pendientes en un mes cerrado.
--   · Con el mes en curso (o sin mes) devuelve lo mismo que ops.fn_tablero_operaciones().
-- No cambia datos ni ops.fn_tablero_operaciones(). Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $parche$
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
END $parche$;

COMMENT ON FUNCTION ops.fn_tablero_operaciones_mes(date) IS
    'Migración 425: el tablero de Operaciones parado en el último día de un mes anterior (copia con parches de ops.fn_tablero_operaciones).';

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: una fila del mes pasado (cerrado = true) y una de este mes, con sus operaciones y su meta
SELECT 'mes pasado' AS que, t ->> 'mes' AS mes, t ->> 'cerrado' AS cerrado, t #>> '{meta,hechas}' AS hechas, t #>> '{meta,meta}' AS meta,
       t #>> '{meta,mes_pasado}' AS mes_anterior, t ->> 'primer_mes' AS primer_mes
  FROM (SELECT ops.fn_tablero_operaciones_mes((date_trunc('month', mae.fn_hoy()) - interval '1 month')::date) AS t) x
UNION ALL
SELECT 'este mes', t ->> 'mes', t ->> 'cerrado', t #>> '{meta,hechas}', t #>> '{meta,meta}', t #>> '{meta,mes_pasado}', t ->> 'primer_mes'
  FROM (SELECT ops.fn_tablero_operaciones_mes(NULL) AS t) x;
