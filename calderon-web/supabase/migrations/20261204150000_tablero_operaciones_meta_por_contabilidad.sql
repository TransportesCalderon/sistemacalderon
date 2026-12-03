-- =====================================================================================
-- Migración 432 · Tablero de operaciones: la meta sale de la contabilidad, la misma del Tablero financiero (03/12/2026)
-- Pedido: «la meta de las operaciones por mes no es cierta, porque toma un número cuando… el resultado de noviembre fue de
--          100 millones aprox. Entonces se superó la meta».
-- Hasta hoy la meta salía de una cuenta aparte (la proyección de Iris, con promedios), que no coincidía con el resultado
-- de Finanzas. Ahora los dos tableros usan la misma fuente: los asientos del mes.
--   · Mes de referencia: un mes cerrado se mide con sus propios números; el mes en curso, con los del último mes cerrado.
--   · De la contabilidad de ese mes:
--       ingreso  = cuentas 4.1 (fletes; no cuenta la diferencia de cambio)
--       variable = lo que crece con cada operación: cuentas del parámetro ops.tablero_cuentas_variables
--                  (5.1.01 combustible, 5.1.02 peajes, 5.1.03 mantenimiento, 5.1.04 neumáticos, 5.1.07 viáticos, 5.1.12 otros)
--       fijo     = el resto de costos y gastos (leasing, seguros, sueldos, administración…), sin las cuentas de
--                  ops.tablero_cuentas_fuera (6.1.13, ajuste del corte)
--                  + sueldos de choferes del mes que todavía están en borrador (no están en la contabilidad)
--                  + cuotas que se pagan y no son gasto (créditos, compra de vehículos)
--   · Por operación: precio = ingreso ÷ operaciones del mes; deja = precio − variable ÷ operaciones.
--       equilibrio = fijo ÷ lo que deja cada operación
--       meta       = fijo ÷ (lo que deja − margen × precio)       (ops.tablero_meta_margen_pct, 12 %)
--     Tope: lo máximo posible de la flota. Así, un mes que ganó más que el margen siempre queda con la meta superada.
--   · Si el mes de referencia tiene menos de 10 operaciones o no tiene ingresos contabilizados, usa la cuenta de Iris
--     (como la 430) y, si tampoco, el ritmo de 4 semanas. «meta_segun» dice cuál se usó.
--   · El tablero sigue sin mostrar plata. Sirve se hayan corrido o no la 427 y la 430. Vuelve a armar el de un mes anterior (425).
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('ops.tablero_cuentas_variables', '["5.1.01","5.1.02","5.1.03","5.1.04","5.1.07","5.1.12"]',
     'Migración 432 · Cuentas de costo que crecen con cada operación (combustible, peajes, mantenimiento, neumáticos, viáticos, otros). El resto de costos y gastos se toma como fijo para la meta de operaciones.'),
    ('ops.tablero_cuentas_fuera', '["6.1.13"]',
     'Migración 432 · Cuentas que no entran en la cuenta de la meta de operaciones (ajustes que no son gasto del mes).')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

DO $meta$
DECLARE v_def text; i int; j int;
    v_bloque constant text := '    -- 5b) Migración 432 · La meta sale de la contabilidad del mes (la misma del Tablero financiero), dicha en operaciones
    v_meta_segun := ''ritmo'';
    -- Un mes cerrado se mide con sus propios números; el mes en curso, con los del último mes cerrado
    v432_mes := CASE WHEN v_hoy = v_fin AND v_hoy < mae.fn_hoy() THEN v_mes ELSE (v_mes - interval ''1 month'')::date END;
    v432_var := ARRAY(SELECT jsonb_array_elements_text(coalesce((SELECT p.valor FROM ref.parametro p WHERE p.codigo = ''ops.tablero_cuentas_variables'' AND p.eliminado_en IS NULL),
                      ''["5.1.01","5.1.02","5.1.03","5.1.04","5.1.07","5.1.12"]''::jsonb)));
    v432_fuera := ARRAY(SELECT jsonb_array_elements_text(coalesce((SELECT p.valor FROM ref.parametro p WHERE p.codigo = ''ops.tablero_cuentas_fuera'' AND p.eliminado_en IS NULL), ''["6.1.13"]''::jsonb)));
    SELECT count(*)::integer INTO v432_n FROM t399_ops o WHERE o.fecha >= v432_mes AND o.fecha < (v432_mes + interval ''1 month'')::date;
    SELECT coalesce(sum(l.haber - l.debe) FILTER (WHERE c.tipo = ''ingreso'' AND c.codigo LIKE ''4.1%''), 0),
           coalesce(sum(l.debe - l.haber) FILTER (WHERE c.tipo IN (''costo'', ''gasto'') AND c.codigo = ANY (v432_var)), 0),
           coalesce(sum(l.debe - l.haber) FILTER (WHERE c.tipo IN (''costo'', ''gasto'') AND NOT c.codigo = ANY (v432_var) AND NOT c.codigo = ANY (v432_fuera)), 0)
      INTO v432_i, v432_v, v432_f
      FROM fin.asiento a JOIN fin.asiento_linea l ON l.asiento_id = a.id JOIN fin.cuenta_contable c ON c.id = l.cuenta_id
     WHERE a.fecha >= v432_mes AND a.fecha < (v432_mes + interval ''1 month'')::date AND c.tipo IN (''ingreso'', ''costo'', ''gasto'');
    -- Lo que la contabilidad todavía no tiene: sueldos de choferes sin aprobar y las cuotas que no son gasto
    v432_f := v432_f
        + coalesce((SELECT sum(lm.neto * fin.fn_tc_clp(lm.moneda::text, lm.hasta)) FROM fin.liquidacion_mensual lm
                     WHERE lm.periodo = v432_mes AND lm.estado = ''borrador'' AND lm.eliminado_en IS NULL), 0)
        + coalesce((SELECT sum(g.monto * fin.fn_tc_clp(g.moneda::text, (v432_mes + interval ''1 month'' - interval ''1 day'')::date))
                      FROM fin.gasto_fijo g JOIN fin.cuenta_contable c ON c.id = g.cuenta_id
                     WHERE g.activo AND g.eliminado_en IS NULL AND fin.fn_gasto_fijo_corresponde(g.id, v432_mes) AND c.tipo NOT IN (''costo'', ''gasto'')), 0);
    IF v432_n >= 10 AND v432_i > 0 AND v432_f > 0 THEN
        v432_a := (v432_i - v432_v) / v432_n;
        IF v432_a > 0 THEN
            v_piso := ceil(v432_f / v432_a)::integer;
            v_piso_con_cuotas := true;
            v_meta_bruta := CASE WHEN v432_a - v_margen / 100 * v432_i / v432_n > 0
                                 THEN ceil(v432_f / (v432_a - v_margen / 100 * v432_i / v432_n))::integer ELSE v_piso END;
            v_meta_segun := ''contabilidad'';
        END IF;
    END IF;
    -- Sin contabilidad suficiente: la cuenta de Iris con el conjunto de operaciones del mes (como la 430)
    IF v_meta_segun = ''ritmo'' AND v_gasto_op IS NOT NULL AND v_cubrir IS NOT NULL AND v_proy > 0 THEN
        SELECT coalesce(sum(coalesce(o.usd, v_ingreso, 0)), 0) INTO v432_ing FROM t399_ops o WHERE o.fecha BETWEEN v_mes AND v_hoy;
        v432_proy := CASE WHEN v_hechas > 0 AND v_dia >= 7 THEN v432_ing / v_hechas * v_proy
                          ELSE v432_ing + greatest(v_proy - v_hechas, 0) * coalesce(v_ingreso, 0) END;
        v432_a := v432_proy / v_proy - v_gasto_op;
        IF v432_a > 0 THEN
            v_piso := ceil(v_cubrir / v432_a)::integer;
            v_meta_bruta := CASE WHEN v432_a - v_margen / 100 * v432_proy / v_proy > 0
                                 THEN ceil(v_cubrir / (v432_a - v_margen / 100 * v432_proy / v_proy))::integer ELSE v_piso END;
            v_meta_segun := ''rentabilidad'';
        END IF;
    END IF;
    IF v_meta_segun <> ''ritmo'' THEN
        v_meta := least(v_meta_bruta, greatest(v_cap, v_piso));
        v_ref := NULL;
        v_faltan := greatest(v_meta - v_hechas, 0);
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
    IF position('-- 5b) Migración 432' IN v_def) = 0 THEN
        IF position(v_seis IN v_def) = 0 OR position(v_vars IN v_def) = 0 OR position('''meta'', v_meta, ' IN v_def) = 0 THEN
            RAISE EXCEPTION 'La función del tablero cambió: no encontré dónde poner la meta. No se aplicó nada';
        END IF;
        -- Si estaban la 427 o la 430: se saca su bloque (y la salida en plata de la 427)
        i := position('    -- 5b) Migración 4' IN v_def);
        IF i > 0 THEN
            v_def := substr(v_def, 1, i - 1) || substr(v_def, position(v_seis IN v_def));
            v_def := regexp_replace(v_def, '''plata'', v_plata,\s*', '');
        END IF;
        v_def := replace(v_def, v_vars, v_vars || E'\n    v432_mes date; v432_n integer; v432_i numeric; v432_v numeric; v432_f numeric; v432_a numeric; v432_ing numeric; v432_proy numeric; v432_var text[]; v432_fuera text[];'
                 || CASE WHEN position('v_meta_segun text' IN v_def) = 0 THEN E'\n    v_meta_segun text := ''ritmo'';' ELSE '' END);
        v_def := replace(v_def, v_seis, v_bloque || v_seis);
        IF position('''meta_segun'', v_meta_segun, ' IN v_def) > 0 THEN
            v_def := replace(v_def, '''meta_segun'', v_meta_segun, ', '''meta_segun'', v_meta_segun, ''meta_mes_referencia'', v432_mes, ');
        ELSE
            v_def := replace(v_def, '''meta'', v_meta, ', '''meta'', v_meta, ''meta_segun'', v_meta_segun, ''meta_mes_referencia'', v432_mes, ');
        END IF;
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

-- Resultado esperado: el mes pasado y este mes, en operaciones. «sale de» = contabilidad.
SELECT 'mes pasado' AS que, t ->> 'mes' AS mes, t #>> '{meta,hechas}' AS hechas, t #>> '{meta,piso}' AS equilibrio, t #>> '{meta,meta}' AS meta,
       t #>> '{meta,faltan}' AS faltan, t #>> '{meta,capacidad}' AS lo_maximo_posible, t #>> '{meta,meta_segun}' AS sale_de,
       t #>> '{meta,meta_mes_referencia}' AS con_los_numeros_de
  FROM (SELECT ops.fn_tablero_operaciones_mes((date_trunc('month', mae.fn_hoy()) - interval '1 month')::date) AS t) x
UNION ALL
SELECT 'este mes', t ->> 'mes', t #>> '{meta,hechas}', t #>> '{meta,piso}', t #>> '{meta,meta}', t #>> '{meta,faltan}', t #>> '{meta,capacidad}',
       t #>> '{meta,meta_segun}', t #>> '{meta,meta_mes_referencia}'
  FROM (SELECT ops.fn_tablero_operaciones_mes(NULL) AS t) x;
