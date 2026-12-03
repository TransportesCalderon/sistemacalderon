-- =====================================================================================
-- Migración 433 · Planificador de caja: los gastos de operar de las semanas que vienen (03/12/2026)
-- Pedido (sobre el gráfico «La caja de las próximas 13 semanas»): «debería contemplar también los gastos variables de las
--          operaciones (combustible, peajes, canon)».
-- Hasta hoy el plan solo contaba lo ya cargado: el combustible, los peajes y el canon de las operaciones que todavía no se
-- hicieron no salían, y la caja esperada quedaba más alta de lo real.
--   · Agrega una salida estimada por semana, «Gastos de operar estimados», con lo que se gastó el último mes cerrado:
--       combustible y peajes  = cuentas del parámetro fin.plan_caja_cuentas_variables (5.1.01 y 5.1.02), de la contabilidad
--       canon de los choferes = el canon cargado en los viajes de chofer que salieron ese mes
--     dividido por los días del mes × 7. La primera semana va en proporción a los días que le quedan.
--   · Va como «probable»: entra en la caja esperada y en la de «solo lo seguro».
--   · Lo pide la web con la opción con_variables (planificador y tablero financiero). «¿Qué hacemos con la plata?» y el
--     consejo de Iris no lo usan: ya tienen su reserva para operar. Se apaga del todo con fin.plan_caja_estimar_variables = false.
--   · Lo ya cargado (combustible por transferir, facturas, fondos) sigue saliendo aparte: es lo ya gastado, no lo que viene.
-- No cambia datos ni web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('fin.plan_caja_estimar_variables', 'true', 'Migración 433 · true: el planificador de caja suma cada semana los gastos de operar estimados (combustible, peajes y canon) con lo gastado el último mes cerrado.'),
    ('fin.plan_caja_cuentas_variables', '["5.1.01","5.1.02"]', 'Migración 433 · Cuentas contables que el planificador de caja toma como gasto de operar de cada semana (combustible y peajes). El canon sale de los viajes de chofer.')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

DO $parche$
DECLARE v_def text; v_pos integer; v_linea text;
    v_bloque constant text := '    -- ── Migración 433 · Gastos de operar estimados de las semanas que vienen (combustible, peajes y canon)
    DECLARE v433_mes date; v433_dias integer; v433_cta numeric; v433_canon numeric; v433_sem numeric; v433_cod text[]; v433_nom text;
    BEGIN
        -- Solo cuando lo pide quien llama (el planificador y el tablero); el reparto y el consejo de Iris ya tienen su reserva para operar
        IF coalesce((p_opciones ->> ''con_variables'')::boolean, false)
           AND coalesce((SELECT p.valor::text FROM ref.parametro p WHERE p.codigo = ''fin.plan_caja_estimar_variables'' AND p.eliminado_en IS NULL), ''true'') = ''true'' THEN
            v433_mes := (date_trunc(''month'', v_hoy::timestamp) - interval ''1 month'')::date;
            v433_dias := extract(day FROM (date_trunc(''month'', v_hoy::timestamp) - interval ''1 day''))::integer;
            v433_nom := (ARRAY[''enero'',''febrero'',''marzo'',''abril'',''mayo'',''junio'',''julio'',''agosto'',''septiembre'',''octubre'',''noviembre'',''diciembre''])[extract(month FROM v433_mes)::integer];
            v433_cod := ARRAY(SELECT jsonb_array_elements_text(coalesce((SELECT p.valor FROM ref.parametro p WHERE p.codigo = ''fin.plan_caja_cuentas_variables'' AND p.eliminado_en IS NULL),
                              ''["5.1.01","5.1.02"]''::jsonb)));
            SELECT coalesce(sum(l.debe - l.haber), 0) INTO v433_cta
              FROM fin.asiento a JOIN fin.asiento_linea l ON l.asiento_id = a.id JOIN fin.cuenta_contable c ON c.id = l.cuenta_id
             WHERE a.fecha >= v433_mes AND a.fecha < date_trunc(''month'', v_hoy::timestamp)::date AND c.codigo = ANY (v433_cod);
            SELECT coalesce(sum(it.canon * fin.fn_tc_clp_o_null(coalesce(it.canon_moneda::text, ''CLP''), v_hoy)), 0) INTO v433_canon
              FROM ops.viaje_chofer_item it JOIN ops.viaje_chofer vj ON vj.id = it.viaje_id
             WHERE it.eliminado_en IS NULL AND it.canon IS NOT NULL AND vj.eliminado_en IS NULL AND vj.estado <> ''anulado''
               AND (vj.salida_ts AT TIME ZONE ''America/Argentina/Mendoza'')::date >= v433_mes
               AND (vj.salida_ts AT TIME ZONE ''America/Argentina/Mendoza'')::date < date_trunc(''month'', v_hoy::timestamp)::date;
            v433_cta := greatest(v433_cta, 0);
            v433_sem := round((v433_cta + v433_canon) / v433_dias * 7);
            IF v433_sem > 0 THEN
                SELECT jsonb_agg(jsonb_build_object(
                           ''origen'', ''variable'', ''id'', g.n, ''sentido'', ''salida'', ''grupo'', ''operar'',
                           ''titulo'', ''Gastos de operar estimados · semana del '' || to_char(greatest(v_lunes + g.n * 7, v_hoy), ''DD/MM''),
                           ''detalle'', ''Combustible, peajes y canon de las operaciones que se van a hacer esa semana'',
                           ''fecha'', greatest(v_lunes + g.n * 7, v_hoy), ''fecha_base'', NULL,
                           ''supuesto'', ''Estimado con lo gastado en '' || v433_nom || '': combustible y peajes ''
                                         || translate(to_char(round(v433_cta), ''FM999G999G999G990''), '','', ''.'') || '' y canon ''
                                         || translate(to_char(round(v433_canon), ''FM999G999G999G990''), '','', ''.'') || '' en el mes''
                                         || CASE WHEN g.n = 0 AND v_hoy > v_lunes THEN '' (esta semana, solo los días que quedan)'' ELSE '''' END,
                           ''moneda'', ''CLP'',
                           ''monto'', CASE WHEN g.n = 0 THEN round(v433_sem * (7 - (v_hoy - v_lunes)) / 7.0) ELSE v433_sem END,
                           ''certeza'', ''probable'', ''contar'', true, ''ajustada'', false, ''ajustable'', false) ORDER BY g.n)
                  INTO v_j FROM generate_series(0, v_sem - 1) g(n);
                v_items := v_items || coalesce(v_j, ''[]''::jsonb);
                v_avisos := v_avisos || to_jsonb((''El plan suma cada semana '' || translate(to_char(v433_sem, ''FM999G999G999G990''), '','', ''.'')
                    || '' CLP de gastos de operar estimados (combustible, peajes y canon, con lo gastado en '' || v433_nom
                    || ''). No estima lo que se va a facturar por operaciones nuevas.'')::text);
            END IF;
        END IF;
    END;

';
BEGIN
    IF to_regprocedure('fin.fn_plan_caja_calcular(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Falta el planificador de caja (migración 367): no se aplicó nada';
    END IF;
    v_def := replace(pg_get_functiondef('fin.fn_plan_caja_calcular(jsonb)'::regprocedure), E'\r', '');
    IF position('Migración 433' IN v_def) = 0 THEN
        v_pos := position('Avisos de la caja' IN v_def);
        IF v_pos = 0 OR position('Avisos de la caja' IN substr(v_def, v_pos + 10)) > 0 THEN
            RAISE EXCEPTION 'El planificador cambió: no encontré (una sola vez) dónde sumar los gastos de operar. No se aplicó nada';
        END IF;
        -- El bloque va antes de la línea del comentario «Avisos de la caja»
        v_pos := v_pos - position(E'\n' IN reverse(substr(v_def, 1, v_pos))) + 1;
        v_def := substr(v_def, 1, v_pos) || v_bloque || substr(v_def, v_pos + 1);
        EXECUTE v_def;
    END IF;
END $parche$;

-- Prueba con los datos de la base (solo lee): si el plan no se puede armar, no queda nada aplicado
DO $prueba$
DECLARE r jsonb;
BEGIN
    r := fin.fn_plan_caja_calcular('{"con_variables": true}'::jsonb);
    IF jsonb_typeof(r -> 'plan') <> 'array' THEN RAISE EXCEPTION 'PRUEBA 433: el plan no se pudo armar'; END IF;
END $prueba$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: cuánto suma por semana y cómo queda la caja esperada al final del plan
SELECT 'migración 433 aplicada' AS que,
       (SELECT count(*) FROM jsonb_array_elements(r -> 'partidas') p WHERE p ->> 'origen' = 'variable') AS semanas_con_estimado,
       (SELECT max((p ->> 'monto')::numeric) FROM jsonb_array_elements(r -> 'partidas') p WHERE p ->> 'origen' = 'variable') AS gastos_de_operar_por_semana_clp,
       (SELECT p ->> 'supuesto' FROM jsonb_array_elements(r -> 'partidas') p WHERE p ->> 'origen' = 'variable' AND (p ->> 'id')::int = 1) AS de_donde_sale,
       r #>> '{plan,-1,saldo}' AS caja_esperada_ultima_semana
  FROM (SELECT fin.fn_plan_caja_calcular('{"con_variables": true}'::jsonb) AS r) x;
