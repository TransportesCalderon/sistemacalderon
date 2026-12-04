-- =====================================================================================
-- Migración 437 · Tablero de operaciones: la meta en escalera (04/12/2026). Reemplaza a la 436.
-- Pedido: «si siempre pedimos un 10 % más, van a ser pocas las veces que lleguemos. Revisá todo y… dejalo extremadamente bien».
--
-- Qué se buscó en una meta:
--   1) que cueste, pero que se pueda;                         2) que no suba sola todos los meses;
--   3) que no se mueva durante el mes;                        4) que nunca pida más de lo que la flota puede hacer;
--   5) que nunca quede debajo de lo que hace falta para no perder plata;
--   6) que no castigue un mes muy bueno ni se desplome por un mes malo.
--
-- La regla (todo en operaciones por día, para que febrero y diciembre pidan lo mismo en proporción):
--   · Nivel   = lo que venimos haciendo: el promedio de los últimos 3 meses cerrados (con 10 operaciones o más).
--   · Escalón = una parte (ops.tablero_meta_escalon_pct, 25 %) de lo que falta entre el nivel y lo máximo posible de la flota.
--               Cuanto más cerca del máximo, más chico el escalón: nunca pide lo imposible.
--   · Primer mes:            meta = nivel + un escalón.
--   · Si se cumplió la meta: el mes siguiente sube un escalón, desde la meta cumplida (o desde el nivel, si ya es más alto).
--   · Si no se cumplió:      la meta se mantiene igual hasta que se cumpla. No sube.
--   · Si pasan ops.tablero_meta_fallos_reacomodo (3) meses seguidos sin cumplirla: se reacomoda al nivel de hoy + un escalón.
--   · Topes: nunca menos que el equilibrio (432) ni más que lo máximo posible.
--   · La meta del mes se fija la primera vez que se arma el tablero en ese mes y se guarda (ops.meta_mensual): no cambia
--     aunque después cambien los camiones disponibles o las operaciones. Los meses anteriores sin meta guardada muestran
--     la que les habría tocado con la regla del primer mes.
--   · El ideal de Gerencia (ganar ops.tablero_ideal_sobre_gasto_pct, 50 %, sobre lo gastado) sigue como marca aparte.
-- Necesita la 432. Sirve se haya corrido o no la 436. Vuelve a armar el tablero de un mes anterior (425).
-- =====================================================================================
BEGIN;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('ops.tablero_meta_escalon_pct', '25', 'Migración 437 · Cada escalón de la meta de operaciones: este % de lo que falta entre lo que venimos haciendo y lo máximo posible de la flota.'),
    ('ops.tablero_meta_fallos_reacomodo', '3', 'Migración 437 · Meses seguidos sin cumplir la meta de operaciones después de los cuales la meta se reacomoda a lo que venimos haciendo.'),
    ('ops.tablero_ideal_sobre_gasto_pct', '50', 'Migración 436 · Ideal de Gerencia para el tablero de operaciones: ganar este % sobre todo lo que se gasta.')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

CREATE TABLE IF NOT EXISTS ops.meta_mensual (
    mes             date PRIMARY KEY CHECK (mes = date_trunc('month', mes)::date),
    meta            integer NOT NULL CHECK (meta >= 0),
    meta_por_dia    numeric NOT NULL,
    nivel_por_dia   numeric,
    regla           text NOT NULL CHECK (regla IN ('inicio', 'escalon', 'se_mantiene', 'reacomodo')),
    fallos_seguidos integer NOT NULL DEFAULT 0,
    capacidad       integer,
    equilibrio      integer,
    ideal           integer,
    detalle         jsonb NOT NULL DEFAULT '{}',
    fijada_en       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ops.meta_mensual IS
    'Migración 437 · La meta de operaciones de cada mes, fijada la primera vez que se arma el tablero en ese mes (escalera: sube al cumplirse, se mantiene si no).';
REVOKE ALL ON ops.meta_mensual FROM PUBLIC;

-- Las operaciones propias de un mes, con el mismo criterio que el tablero (sin canceladas, sin terceros, sin vacíos sin precio)
CREATE OR REPLACE FUNCTION ops.fn_tablero_ops_mes(p_mes date)
RETURNS integer
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT count(*)::integer
      FROM ops.servicio_comercial s
     WHERE s.eliminado_en IS NULL AND s.estado <> 'cancelado' AND s.transportista_id IS NULL
       AND s.fecha_operacion >= date_trunc('month', p_mes)::date AND s.fecha_operacion < (date_trunc('month', p_mes) + interval '1 month')::date
       AND NOT (coalesce(s.contenedor_vacio, false)
                AND nullif(ven.fn_precio_servicio(s.id) ->> 'importe', '') IS NULL
                AND NOT EXISTS (SELECT 1 FROM ven.factura_renglon r JOIN ven.factura fa ON fa.id = r.factura_id
                                 WHERE r.servicio_id = s.id AND fa.estado IN ('emitida', 'cobrada') AND fa.eliminado_en IS NULL))
$function$;
REVOKE ALL ON FUNCTION ops.fn_tablero_ops_mes(date) FROM PUBLIC;

-- La meta de un mes. Si ya está fijada, devuelve esa. Si no, la calcula con la escalera y, si p_guardar, la deja fijada.
CREATE OR REPLACE FUNCTION ops.fn_tablero_meta_del_mes(p_mes date, p_capacidad integer, p_equilibrio integer, p_ideal integer, p_guardar boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_mes date := date_trunc('month', p_mes)::date;
    v_dias integer := extract(day FROM (date_trunc('month', p_mes) + interval '1 month' - interval '1 day'))::integer;
    v_k numeric := least(greatest(coalesce(ref.fn_parametro_num('ops.tablero_meta_escalon_pct', 25), 25), 1), 100) / 100;
    v_max_fallos integer := greatest(coalesce(ref.fn_parametro_num('ops.tablero_meta_fallos_reacomodo', 3), 3), 1)::integer;
    m ops.meta_mensual%ROWTYPE; a ops.meta_mensual%ROWTYPE;
    v_cap_dia numeric := greatest(coalesce(p_capacidad, 0), 0)::numeric / v_dias;
    v_nivel numeric; v_meses integer; v_ops_nivel integer; v_dias_nivel integer;
    v_hechas_ant integer; v_base numeric; v_tasa numeric; v_regla text; v_fallos integer := 0; v_meta integer;
BEGIN
    SELECT * INTO m FROM ops.meta_mensual WHERE mes = v_mes;
    IF FOUND THEN
        RETURN jsonb_build_object('meta', m.meta, 'regla', m.regla, 'fijada', true, 'nivel', round(m.nivel_por_dia * v_dias), 'fallos', m.fallos_seguidos,
                                  'meta_anterior', m.detalle -> 'meta_anterior', 'hechas_anterior', m.detalle -> 'hechas_anterior',
                                  'meses_del_nivel', m.detalle -> 'meses_del_nivel', 'escalon_pct', m.detalle -> 'escalon_pct', 'capacidad', m.capacidad);
    END IF;

    -- Nivel: lo que venimos haciendo (hasta 3 meses cerrados anteriores, con 10 operaciones o más), en operaciones por día
    SELECT count(*)::integer, sum(x.n)::integer, sum(x.d)::integer INTO v_meses, v_ops_nivel, v_dias_nivel
      FROM (SELECT ops.fn_tablero_ops_mes(g.mes::date) AS n,
                   extract(day FROM (g.mes + interval '1 month' - interval '1 day'))::integer AS d
              FROM generate_series(v_mes - interval '3 months', v_mes - interval '1 month', interval '1 month') g(mes)) x
     WHERE x.n >= 10;
    IF coalesce(v_meses, 0) > 0 THEN v_nivel := v_ops_nivel::numeric / v_dias_nivel; END IF;

    SELECT * INTO a FROM ops.meta_mensual WHERE mes = (v_mes - interval '1 month')::date;
    IF FOUND THEN
        v_hechas_ant := ops.fn_tablero_ops_mes(a.mes);
        IF v_hechas_ant >= a.meta THEN
            -- Se cumplió: sube un escalón, desde la meta cumplida (o desde el nivel, si ya es más alto)
            v_regla := 'escalon';
            v_base := greatest(a.meta_por_dia, coalesce(v_nivel, 0));
            v_tasa := v_base + v_k * greatest(v_cap_dia - v_base, 0);
        ELSIF a.fallos_seguidos + 1 >= v_max_fallos AND v_nivel IS NOT NULL THEN
            -- Varios meses seguidos sin llegar: la meta quedó lejos, se reacomoda a lo que venimos haciendo
            v_regla := 'reacomodo';
            v_base := v_nivel;
            v_tasa := v_base + v_k * greatest(v_cap_dia - v_base, 0);
        ELSE
            -- No se cumplió: la meta se mantiene (no sube ni baja)
            v_regla := 'se_mantiene';
            v_base := coalesce(a.nivel_por_dia, v_nivel);
            v_tasa := a.meta_por_dia;
            v_fallos := a.fallos_seguidos + 1;
        END IF;
    ELSIF v_nivel IS NOT NULL THEN
        v_regla := 'inicio';
        v_base := v_nivel;
        v_tasa := v_base + v_k * greatest(v_cap_dia - v_base, 0);
    ELSE
        RETURN NULL;   -- sin historia: el tablero se queda con la meta que ya tenía
    END IF;

    v_meta := round(v_tasa * v_dias)::integer;
    -- Topes: nunca más de lo máximo posible ni menos que el equilibrio
    IF coalesce(p_capacidad, 0) > 0 THEN v_meta := least(v_meta, greatest(p_capacidad, coalesce(p_equilibrio, 0))); END IF;
    v_meta := greatest(v_meta, coalesce(p_equilibrio, 0));

    IF p_guardar THEN
        INSERT INTO ops.meta_mensual (mes, meta, meta_por_dia, nivel_por_dia, regla, fallos_seguidos, capacidad, equilibrio, ideal, detalle)
        VALUES (v_mes, v_meta, v_meta::numeric / v_dias, v_base, v_regla, v_fallos, p_capacidad, p_equilibrio, p_ideal,
                jsonb_build_object('meta_anterior', a.meta, 'hechas_anterior', v_hechas_ant, 'meses_del_nivel', v_meses, 'escalon_pct', round(v_k * 100)))
        ON CONFLICT (mes) DO NOTHING;
    END IF;
    RETURN jsonb_build_object('meta', v_meta, 'regla', v_regla, 'fijada', p_guardar, 'nivel', round(v_base * v_dias), 'fallos', v_fallos,
                              'meta_anterior', a.meta, 'hechas_anterior', v_hechas_ant, 'meses_del_nivel', v_meses, 'escalon_pct', round(v_k * 100),
                              'capacidad', p_capacidad);
END $function$;
REVOKE ALL ON FUNCTION ops.fn_tablero_meta_del_mes(date, integer, integer, integer, boolean) FROM PUBLIC;

DO $meta$
DECLARE v_def text; i integer;
    v_bloque constant text := '    -- 5c) Migración 437 · La meta en escalera (y el ideal de Gerencia, con la contabilidad de la 432)
    IF v_meta_segun = ''contabilidad'' THEN
        DECLARE v437_g numeric := coalesce(ref.fn_parametro_num(''ops.tablero_ideal_sobre_gasto_pct'', 50), 50); v437_den numeric;
        BEGIN
            -- Ideal: n × (precio − variable) − fijo ≥ g × (n × variable + fijo)
            v437_den := v432_i / v432_n - (1 + v437_g / 100) * v432_v / v432_n;
            v_ref := CASE WHEN v437_den > 0 THEN ceil((1 + v437_g / 100) * v432_f / v437_den)::integer END;
        END;
    END IF;
    -- El mes en curso fija su meta la primera vez; un mes cerrado muestra la que quedó fijada (o la que le habría tocado)
    v437 := ops.fn_tablero_meta_del_mes(v_mes, v_cap, v_piso, v_ref, NOT (v_hoy = v_fin AND v_hoy < mae.fn_hoy()));
    IF v437 IS NOT NULL THEN
        v_meta := greatest((v437 ->> ''meta'')::integer, coalesce(v_piso, 0));
        v_meta_bruta := (v437 ->> ''meta'')::integer;
        v_faltan := greatest(v_meta - v_hechas, 0);
        v_meta_segun := ''escalera'';
    END IF;

';
    v_seis constant text := '    -- 6) Semana por semana (12 semanas, de lunes a domingo)';
    v_vars constant text := 'v_n integer; v_n2 integer; v_j jsonb; v_t text;';
BEGIN
    IF to_regprocedure('ops.fn_tablero_operaciones()') IS NULL THEN
        RAISE EXCEPTION 'Falta ops.fn_tablero_operaciones() (migración 399): no se aplicó nada';
    END IF;
    v_def := replace(pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure), E'\r', '');
    IF position('-- 5b) Migración 432' IN v_def) = 0 THEN
        RAISE EXCEPTION 'Primero hay que correr la migración 432 (20261204150000_tablero_operaciones_meta_por_contabilidad.sql): no se aplicó nada';
    END IF;
    IF position('-- 5c) Migración 437' IN v_def) = 0 THEN
        IF position(v_seis IN v_def) = 0 OR position(v_vars IN v_def) = 0 OR position('''meta_segun'', v_meta_segun, ' IN v_def) = 0
           OR position('''referencia'', v_ref,' IN v_def) = 0 THEN
            RAISE EXCEPTION 'La función del tablero cambió: no encontré dónde poner la meta. No se aplicó nada';
        END IF;
        -- Si estaba la 436: se saca su bloque
        i := position('    -- 5c) Migración 436' IN v_def);
        IF i > 0 THEN v_def := substr(v_def, 1, i - 1) || substr(v_def, position(v_seis IN v_def)); END IF;
        v_def := replace(v_def, v_vars, v_vars || E'\n    v437 jsonb;');
        v_def := replace(v_def, v_seis, v_bloque || v_seis);
        v_def := replace(v_def, '''meta_segun'', v_meta_segun, ', '''meta_segun'', v_meta_segun, ''meta_escalera'', v437, ');
        IF position('''ideal_sobre_gasto_pct''' IN v_def) = 0 THEN
            v_def := replace(v_def, '''referencia'', v_ref,', '''referencia'', v_ref, ''ideal_sobre_gasto_pct'', coalesce(ref.fn_parametro_num(''ops.tablero_ideal_sobre_gasto_pct'', 50), 50),');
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

-- Resultado esperado: el mes pasado (meta que le habría tocado) y este mes (meta fijada). «regla» = inicio en la primera corrida.
SELECT 'mes pasado' AS que, t ->> 'mes' AS mes, t #>> '{meta,hechas}' AS hechas, t #>> '{meta,piso}' AS equilibrio, t #>> '{meta,meta}' AS meta,
       t #>> '{meta,referencia}' AS ideal, t #>> '{meta,capacidad}' AS lo_maximo_posible, t #>> '{meta,meta_escalera,nivel}' AS venimos_haciendo,
       t #>> '{meta,meta_escalera,regla}' AS regla, t #>> '{meta,meta_escalera,fijada}' AS fijada
  FROM (SELECT ops.fn_tablero_operaciones_mes((date_trunc('month', mae.fn_hoy()) - interval '1 month')::date) AS t) x
UNION ALL
SELECT 'este mes', t ->> 'mes', t #>> '{meta,hechas}', t #>> '{meta,piso}', t #>> '{meta,meta}', t #>> '{meta,referencia}', t #>> '{meta,capacidad}',
       t #>> '{meta,meta_escalera,nivel}', t #>> '{meta,meta_escalera,regla}', t #>> '{meta,meta_escalera,fijada}'
  FROM (SELECT ops.fn_tablero_operaciones_mes(NULL) AS t) x;
