-- =====================================================================================
-- Migración 434 · Planificador de caja: «si seguimos trabajando como venimos»
-- =====================================================================================
-- Pedido (04/12/2026): «Al tablero de finanzas también se le tiene que agregar una proyección de cómo estaría todo si
-- siguiéramos trabajando como venimos. Porque tira la caja para abajo, cuando se supone que si seguimos trabajando como
-- venimos en promedio, debería seguir ingresando dinero.»
--
-- Causa: desde la 433 el plan estima los gastos de operar de las semanas que vienen (combustible, peajes y canon), pero
-- no lo que esas operaciones van a cobrar: solo cuenta facturas, prefacturas y viajes ya cargados. Por eso la línea baja.
--
-- Qué agrega fin.fn_plan_caja_calcular (arreglo con ancla, mismo lugar que la 433), cuando se piden los gastos de operar
-- (con_variables, lo que manda la web en el planificador y el tablero) o con la opción con_ritmo:
--   · «Cobros de las operaciones que vienen»: una entrada por semana = ingresos por fletes (cuentas 4.1) del último mes
--     cerrado ÷ días del mes × 7 (lo mismo que usa la 433 para los gastos y la meta del tablero de operaciones). Empieza
--     recién cuando se cobraría lo que se hace desde hoy: hoy + días para facturar + lo que se tarda en cobrar (promedio
--     del último año entre la factura y el cobro; o fin.plan_caja_ritmo_dias_cobro si se carga). Lo de antes ya está en
--     el plan (facturas, prefacturas y viajes sin facturar): no se cuenta dos veces. Certeza probable: entra en la caja
--     esperada, no en la «si solo entra lo seguro».
--   · «Sueldos de choferes (estimado)»: el 10 de cada mes (fin.sueldos_choferes_dia_vence) cuyo período todavía no tiene
--     liquidaciones, el líquido del último período liquidado (sin el canon, que ya está en los gastos de operar de la 433).
-- «¿Qué hacemos con la plata?», «Disponible hoy» e Iris no lo usan (no piden con_variables). Interruptor general:
-- fin.plan_caja_estimar_ritmo (true). No cambia datos ni web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_plan_caja_calcular(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Falta el planificador de caja (migración 367): avisar antes de seguir';
    END IF;
END $v$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor, x.descripcion FROM (VALUES
    ('fin.plan_caja_estimar_ritmo', 'true'::jsonb, 'Planificador de caja: estimar los cobros de las operaciones que vienen y los sueldos de choferes de los meses sin liquidar (migración 434)'),
    ('fin.plan_caja_ritmo_dias_cobro', '0'::jsonb, 'Planificador de caja: días entre la factura y el cobro para las operaciones que vienen (0 = el promedio del último año)')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

DO $p$
DECLARE
    d text := replace(pg_get_functiondef('fin.fn_plan_caja_calcular(jsonb)'::regprocedure), E'\r', '');
    v_ancla text := '    -- ── Avisos de la caja ──';
    v_bloque text := $b$    -- Migración 434: si seguimos trabajando como venimos (cobros de las operaciones que vienen y sueldos de choferes)
    DECLARE
        r_on boolean := coalesce((p_opciones ->> 'con_ritmo')::boolean, (p_opciones ->> 'con_variables')::boolean, false)
                        AND coalesce(ref.fn_parametro_texto('fin.plan_caja_estimar_ritmo', 'true'), 'true') <> 'false';
        r_mes date := (date_trunc('month', mae.fn_hoy()::timestamp) - interval '1 month')::date;
        r_dias_mes integer; r_ing numeric; r_lag integer; r_desde date; r_cob integer; r_k integer;
        r_per date; r_neto numeric; r_canon numeric := 0; r_dia integer; r_pago date; r_hay_var boolean;
    BEGIN
        IF r_on THEN
            r_dias_mes := extract(day FROM (r_mes + interval '1 month' - interval '1 day'))::integer;
            SELECT coalesce(sum(l.haber - l.debe), 0) INTO r_ing
              FROM fin.asiento a JOIN fin.asiento_linea l ON l.asiento_id = a.id JOIN fin.cuenta_contable c ON c.id = l.cuenta_id
             WHERE a.fecha >= r_mes AND a.fecha < (r_mes + interval '1 month')::date AND c.codigo LIKE '4.1%';
            -- Lo que se tarda en cobrar: cargado, o el promedio del último año entre la factura y el cobro
            r_cob := nullif(ref.fn_parametro_num('fin.plan_caja_ritmo_dias_cobro', 0)::integer, 0);
            IF r_cob IS NULL THEN
                SELECT CASE WHEN count(*) >= 3 THEN round(avg(f.cobrada_en - f.fecha_emision))::integer END INTO r_cob
                  FROM ven.factura f
                 WHERE f.estado = 'cobrada' AND f.eliminado_en IS NULL AND f.cobrada_en IS NOT NULL AND f.fecha_emision IS NOT NULL
                   AND f.cobrada_en >= v_hoy - 365 AND f.cobrada_en >= f.fecha_emision;
                IF r_cob IS NULL THEN
                    SELECT CASE WHEN count(*) >= 3 THEN round(avg(f.vence - f.fecha_emision))::integer END INTO r_cob
                      FROM ven.factura f WHERE f.eliminado_en IS NULL AND f.vence IS NOT NULL AND f.fecha_emision >= v_hoy - 365;
                END IF;
                r_cob := coalesce(r_cob, 30);
            END IF;
            r_cob := least(greatest(r_cob, 0), 120);
            r_lag := v_dias_fact + r_cob;
            r_desde := v_hoy + r_lag;
            IF r_ing > 0 THEN
                FOR r_k IN 0 .. v_sem - 1 LOOP
                    -- días de la semana k (desde hoy) en que ya se cobra lo que se hace desde hoy
                    CONTINUE WHEN v_lunes + r_k * 7 + 6 < r_desde;
                    v_items := v_items || jsonb_build_array(jsonb_build_object(
                        'origen', 'ritmo', 'id', r_k, 'periodo', to_char(r_mes, 'YYYY-MM'), 'sentido', 'entrada', 'grupo', 'ritmo',
                        'titulo', 'Cobros de las operaciones que vienen (al ritmo de ' || lower(to_char(r_mes, 'TMMonth')) || ')',
                        'detalle', 'Lo que se haga desde hoy, cobrado a unos ' || r_lag || ' días',
                        'fecha', greatest(v_lunes + r_k * 7, r_desde, v_hoy), 'fecha_base', greatest(v_lunes + r_k * 7, r_desde, v_hoy),
                        'supuesto', 'Fletes facturados en ' || to_char(r_mes, 'MM/YYYY') || ': '
                                    || translate(to_char(r_ing, 'FM999G999G999G990'), ',', '.') || ' CLP (÷ ' || r_dias_mes || ' días × '
                                    || (v_lunes + r_k * 7 + 6 - greatest(v_lunes + r_k * 7, r_desde, v_hoy) + 1) || '). Se cobra a unos ' || r_lag
                                    || ' días: ' || v_dias_fact || ' para facturar + ' || r_cob || ' de cobro',
                        'moneda', 'CLP',
                        'monto', round(r_ing / r_dias_mes * (v_lunes + r_k * 7 + 6 - greatest(v_lunes + r_k * 7, r_desde, v_hoy) + 1)),
                        'certeza', 'probable', 'contar', true, 'ajustada', false, 'ajustable', false));
                END LOOP;
                v_avisos := v_avisos || to_jsonb('Incluye lo que cobrarían las operaciones que se hagan desde hoy, al ritmo de ' || to_char(r_mes, 'MM/YYYY')
                            || ' (' || translate(to_char(r_ing, 'FM999G999G999G990'), ',', '.') || ' CLP de fletes en el mes), desde el '
                            || to_char(r_desde, 'DD/MM') || ': ' || v_dias_fact || ' días para facturar + ' || r_cob || ' de cobro. Es una estimación: entra en la caja esperada, no en la segura.');
            ELSE
                v_avisos := v_avisos || to_jsonb('No hay fletes contabilizados en ' || to_char(r_mes, 'MM/YYYY') || ': no se pueden estimar los cobros de las operaciones que vienen.');
            END IF;

            -- Sueldos de choferes de los meses que todavía no tienen liquidación: el líquido del último período liquidado
            IF to_regclass('fin.liquidacion_mensual') IS NOT NULL THEN
                SELECT l.periodo, sum(l.neto) INTO r_per, r_neto FROM fin.liquidacion_mensual l
                 WHERE l.estado <> 'anulada' AND l.eliminado_en IS NULL
                   AND l.periodo = (SELECT max(x.periodo) FROM fin.liquidacion_mensual x WHERE x.estado <> 'anulada' AND x.eliminado_en IS NULL)
                 GROUP BY l.periodo;
                r_hay_var := EXISTS (SELECT 1 FROM jsonb_array_elements(v_items) i WHERE i ->> 'origen' = 'variable');
                IF r_hay_var AND to_regclass('ops.viaje_chofer_item') IS NOT NULL THEN
                    -- el canon ya va en los gastos de operar (433): no se cuenta dos veces
                    SELECT coalesce(sum(i.canon * coalesce(fin.fn_tc_clp_o_null(coalesce(i.canon_moneda, 'CLP'), v_hoy), 1)), 0) INTO r_canon
                      FROM ops.viaje_chofer_item i JOIN ops.viaje_chofer v ON v.id = i.viaje_id
                     WHERE i.eliminado_en IS NULL AND v.eliminado_en IS NULL AND coalesce(v.estado, '') NOT IN ('anulado', 'cancelado')
                       AND (v.salida_ts AT TIME ZONE 'America/Argentina/Mendoza')::date >= r_mes
                       AND (v.salida_ts AT TIME ZONE 'America/Argentina/Mendoza')::date < (r_mes + interval '1 month')::date;
                END IF;
                r_dia := least(greatest(ref.fn_parametro_num('fin.sueldos_choferes_dia_vence', 10)::integer, 1), 28);
                IF coalesce(r_neto, 0) - r_canon > 0 THEN
                    FOR r_k IN 0 .. 7 LOOP
                        r_pago := (date_trunc('month', v_hoy::timestamp) + make_interval(months => r_k))::date + (r_dia - 1);
                        CONTINUE WHEN r_pago < v_hoy;
                        EXIT WHEN r_pago > v_fin;
                        CONTINUE WHEN EXISTS (SELECT 1 FROM fin.liquidacion_mensual x
                                               WHERE x.periodo = (date_trunc('month', r_pago::timestamp) - interval '1 month')::date
                                                 AND x.estado <> 'anulada' AND x.eliminado_en IS NULL);
                        v_items := v_items || jsonb_build_array(jsonb_build_object(
                            'origen', 'ritmo_sueldos', 'id', to_char(r_pago, 'YYYYMM')::bigint,
                            'periodo', to_char((date_trunc('month', r_pago::timestamp) - interval '1 month')::date, 'YYYY-MM'),
                            'sentido', 'salida', 'grupo', 'sueldos',
                            'titulo', 'Sueldos de choferes del período ' || to_char((date_trunc('month', r_pago::timestamp) - interval '1 month')::date, 'MM/YYYY') || ' (estimado)',
                            'detalle', 'Todavía sin liquidaciones: se estima con el último período liquidado',
                            'fecha', r_pago, 'fecha_base', r_pago,
                            'supuesto', 'Líquido del período ' || to_char(r_per, 'MM/YYYY') || ': ' || translate(to_char(r_neto, 'FM999G999G999G990'), ',', '.') || ' CLP'
                                        || CASE WHEN r_canon > 0 THEN ' menos el canon (' || translate(to_char(r_canon, 'FM999G999G999G990'), ',', '.') || ', ya está en los gastos de operar)' ELSE '' END,
                            'moneda', 'CLP', 'monto', round(r_neto - r_canon), 'certeza', 'probable', 'contar', true, 'ajustada', false, 'ajustable', false));
                    END LOOP;
                END IF;
            END IF;
        END IF;
    END;

$b$;
BEGIN
    IF position('Migración 434' IN d) > 0 THEN RETURN; END IF;
    IF (length(d) - length(replace(d, v_ancla, ''))) / length(v_ancla) <> 1 THEN
        RAISE EXCEPTION 'fin.fn_plan_caja_calcular no es la que esperaba: avisar antes de seguir';
    END IF;
    EXECUTE replace(d, v_ancla, v_bloque || v_ancla);
END $p$;

-- Prueba con los datos de la base: sin la opción, el plan es el mismo; con la opción, se arma sin error
DO $t$
DECLARE a jsonb; b jsonb;
BEGIN
    a := fin.fn_plan_caja_calcular('{"moneda": "CLP"}'::jsonb);
    b := fin.fn_plan_caja_calcular('{"moneda": "CLP", "con_ritmo": true}'::jsonb);
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(a -> 'partidas') p WHERE p ->> 'origen' IN ('ritmo', 'ritmo_sueldos')) THEN
        RAISE EXCEPTION 'Prueba: sin la opción no tiene que estimar';
    END IF;
    IF b -> 'plan' IS NULL THEN RAISE EXCEPTION 'Prueba: el plan con la opción no se armó'; END IF;
END $t$;

COMMIT;

SELECT 'migración 434 aplicada' AS que,
       (SELECT count(*) FROM jsonb_array_elements(fin.fn_plan_caja_calcular('{"moneda": "CLP", "con_ritmo": true}') -> 'partidas') p WHERE p ->> 'origen' = 'ritmo') AS semanas_con_cobros_estimados,
       (SELECT min(p ->> 'fecha') FROM jsonb_array_elements(fin.fn_plan_caja_calcular('{"moneda": "CLP", "con_ritmo": true}') -> 'partidas') p WHERE p ->> 'origen' = 'ritmo') AS desde,
       (SELECT max((p ->> 'monto')::numeric) FROM jsonb_array_elements(fin.fn_plan_caja_calcular('{"moneda": "CLP", "con_ritmo": true}') -> 'partidas') p WHERE p ->> 'origen' = 'ritmo') AS por_semana_clp,
       (SELECT count(*) FROM jsonb_array_elements(fin.fn_plan_caja_calcular('{"moneda": "CLP", "con_ritmo": true}') -> 'partidas') p WHERE p ->> 'origen' = 'ritmo_sueldos') AS meses_de_sueldos_estimados,
       (SELECT fin.fn_plan_caja_calcular('{"moneda": "CLP", "con_ritmo": true}') -> 'resumen' ->> 'saldo_final') AS caja_esperada_ultima_semana;
