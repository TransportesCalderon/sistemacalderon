-- Migración 449 · Liquidación: el precio del combustible a descontar y la conversión de pesos argentinos los fija Gerencia
-- No cambia web.version_base.
--
-- Pedido (09/12/2026): hay dos números que el sistema NO tiene que calcular solo:
--   1) El costo del combustible que se descuenta al chofer: lo pone Gerencia. Hoy: CLP 1.520 por litro.
--      (Antes: el precio promedio de las cargas del mes.)
--   2) La conversión de pesos argentinos a chilenos: cada ARS 1.000 se descuentan CLP 1.250.
--      (Antes: el tipo de cambio del día de cierre del período.)
--
-- Cómo queda:
--   · fin.liquidacion_valor_gerencia: los dos valores, con el período desde el que rigen. Un período usa los suyos o,
--     si no tiene, los del último período anterior que tenga (no hace falta cargarlos todos los meses).
--   · Los carga solo Gerencia o TI (fin.fn_guardar_valores_gerencia). Verlos, cualquier usuario del sistema.
--   · fin.fn_resumen_liquidacion (de donde sale la liquidación): el combustible a descontar = litros × el precio de
--     Gerencia; el saldo del fondo fijo en ARS pasa a CLP con el valor de Gerencia. Si falta el valor, avisa y no inventa.
--   · También las actas y las cuotas (visa y otros) que estén en ARS usan el valor de Gerencia.
--   · Otras monedas (USD) siguen con Tipos de cambio. El ralentí no cambia (su importe se fija al cerrarlo).
--   · Las liquidaciones ya preparadas NO cambian solas: hay que tocar «Preparar todas» (solo las que están en borrador).
-- Carga los dos valores que dio la empresa, desde noviembre 2026. No carga datos de ejemplo, no activa RLS.
-- Se puede correr más de una vez.
-- Resultado esperado: «migración 449 aplicada | combustible_clp_por_litro = 1520 | clp_por_1000_ars = 1250 |
--   resumen_usa_los_valores = true | actas_y_cuotas = true | la_web_la_puede_usar = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_resumen_liquidacion(date)') IS NULL OR to_regprocedure('fin.fn_exigir_rol_liq(text[],text)') IS NULL
       OR to_regprocedure('fin.fn_rango_periodo(date)') IS NULL OR to_regprocedure('ops.fn_a_moneda_base(numeric,text,date)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las liquidaciones (migración 63 y siguientes): avisar antes de seguir';
    END IF;
    IF ref.fn_moneda_base() <> 'CLP' THEN
        RAISE EXCEPTION 'La moneda base no es CLP: avisar antes de seguir';
    END IF;
END $do$;

-- 1) Los valores
CREATE TABLE IF NOT EXISTS fin.liquidacion_valor_gerencia (
    periodo                   date PRIMARY KEY CHECK (periodo = date_trunc('month', periodo)::date),
    combustible_clp_por_litro numeric NOT NULL CHECK (combustible_clp_por_litro > 0),
    clp_por_1000_ars          numeric NOT NULL CHECK (clp_por_1000_ars > 0),
    cargado_por               bigint,
    cargado_en                timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE fin.liquidacion_valor_gerencia IS 'Migración 449 · Valores de la liquidación que fija Gerencia: precio del litro de combustible a descontar y cuántos CLP se descuentan por cada ARS 1.000. Rigen desde su período hasta que se cargue otro.';

INSERT INTO fin.liquidacion_valor_gerencia (periodo, combustible_clp_por_litro, clp_por_1000_ars)
VALUES (DATE '2026-11-01', 1520, 1250)
ON CONFLICT (periodo) DO NOTHING;

-- 2) Leerlos
CREATE OR REPLACE FUNCTION fin.fn_liq_precio_combustible(p_periodo date)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT v.combustible_clp_por_litro FROM fin.liquidacion_valor_gerencia v
     WHERE v.periodo <= date_trunc('month', p_periodo)::date ORDER BY v.periodo DESC LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION fin.fn_liq_a_base(p_importe numeric, p_moneda text, p_periodo date)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE
        WHEN p_importe IS NULL THEN NULL
        WHEN btrim(p_moneda) = 'CLP' THEN p_importe
        WHEN btrim(p_moneda) = 'ARS' THEN round(p_importe * (SELECT v.clp_por_1000_ars FROM fin.liquidacion_valor_gerencia v
                                                              WHERE v.periodo <= date_trunc('month', p_periodo)::date ORDER BY v.periodo DESC LIMIT 1) / 1000, 2)
        ELSE ops.fn_a_moneda_base(p_importe, btrim(p_moneda), (SELECT r.hasta FROM fin.fn_rango_periodo(date_trunc('month', p_periodo)::date) r))
    END
$function$;

CREATE OR REPLACE FUNCTION fin.fn_valores_gerencia(p_periodo date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual();
    v_per date := date_trunc('month', p_periodo)::date; v record;
BEGIN
    IF v_usr IS NULL THEN RAISE EXCEPTION 'Iniciá sesión' USING ERRCODE = '42501'; END IF;
    SELECT * INTO v FROM fin.liquidacion_valor_gerencia x WHERE x.periodo <= v_per ORDER BY x.periodo DESC LIMIT 1;
    RETURN jsonb_build_object(
        'periodo', v_per, 'rige_desde', v.periodo,
        'combustible_clp_por_litro', v.combustible_clp_por_litro, 'clp_por_1000_ars', v.clp_por_1000_ars,
        'cargado_en', v.cargado_en,
        'cargado_por', (SELECT u.nombre FROM seg.usuario u WHERE u.id = v.cargado_por),
        'puede_cambiar', EXISTS (SELECT 1 FROM seg.usuario_rol ur WHERE ur.usuario_id = v_usr AND ur.rol_codigo IN ('gerencia','ti')),
        'en_borrador', (SELECT count(*) FROM fin.liquidacion_mensual l WHERE l.periodo = v_per AND l.estado = 'borrador' AND l.eliminado_en IS NULL));
END $function$;

-- 3) Cargarlos: solo Gerencia o TI
CREATE OR REPLACE FUNCTION fin.fn_guardar_valores_gerencia(p_periodo date, p_combustible numeric, p_clp_por_1000_ars numeric)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_rol_liq(ARRAY['gerencia','ti'], 'El precio del combustible y la conversión de pesos argentinos los fija Gerencia');
    v_per date := date_trunc('month', p_periodo)::date;
BEGIN
    IF p_periodo IS NULL THEN RAISE EXCEPTION 'Elegí el período' USING ERRCODE = '22023'; END IF;
    IF coalesce(p_combustible, 0) <= 0 THEN RAISE EXCEPTION 'Escribí el precio del litro de combustible (en CLP)' USING ERRCODE = '22023'; END IF;
    IF coalesce(p_clp_por_1000_ars, 0) <= 0 THEN RAISE EXCEPTION 'Escribí cuántos CLP se descuentan por cada ARS 1.000' USING ERRCODE = '22023'; END IF;
    IF p_combustible > 100000 OR p_clp_por_1000_ars > 1000000 THEN RAISE EXCEPTION 'El valor es demasiado alto: revisalo' USING ERRCODE = '22023'; END IF;
    INSERT INTO fin.liquidacion_valor_gerencia (periodo, combustible_clp_por_litro, clp_por_1000_ars, cargado_por)
    VALUES (v_per, p_combustible, p_clp_por_1000_ars, v_usr)
    ON CONFLICT (periodo) DO UPDATE SET combustible_clp_por_litro = EXCLUDED.combustible_clp_por_litro,
        clp_por_1000_ars = EXCLUDED.clp_por_1000_ars, cargado_por = EXCLUDED.cargado_por, cargado_en = now();
    RETURN fin.fn_valores_gerencia(v_per);
END $function$;

-- 4) La cuenta de la liquidación usa esos valores (parche con anclas de una línea)
DO $do$
DECLARE v text; k integer; n integer; par text[];
    -- obligatorios: se reemplazan todas las veces que aparecen
    cambios constant text[] := ARRAY[
        $a$fue.fn_precio_promedio_mes((c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date)$a$,
        $n$fin.fn_liq_precio_combustible(v_per)$n$,
        $a$ops.fn_a_moneda_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda, r.hasta)$a$,
        $n$fin.fn_liq_a_base(coalesce(f.cerrado, f.saldo_abierto, 0), f.moneda::text, v_per)$n$];
BEGIN
    v := replace(pg_get_functiondef('fin.fn_resumen_liquidacion(date)'::regprocedure), E'\r', '');
    IF position('fin.fn_liq_precio_combustible(v_per)' IN v) = 0 THEN
        FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
            par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
            n := (length(v) - length(replace(v, par[1], ''))) / length(par[1]);
            IF n < 1 THEN
                RAISE EXCEPTION 'Migración 449: fin.fn_resumen_liquidacion no es la que esperaba (cambio % de 2: «%»): avisar antes de seguir', k, left(par[1], 60);
            END IF;
            v := replace(v, par[1], par[2]);
        END LOOP;
        EXECUTE v;
    END IF;
END $do$;

-- Actas, cuotas y avisos al preparar: si la función no es la esperada, no se toca y el resultado lo dice
DO $do$
DECLARE v text; k integer; par text[]; f text; ok boolean := true;
    cambios constant text[] := ARRAY[
        $a$ops.fn_a_moneda_base(ai.importe_descuento, ai.moneda, (ai.fecha AT TIME ZONE 'America/Argentina/Mendoza')::date) AS base$a$,
        $n$fin.fn_liq_a_base(ai.importe_descuento, ai.moneda::text, v_per) AS base$n$,
        $a$CASE WHEN cg.moneda = l.moneda THEN q.importe ELSE ops.fn_a_moneda_base(q.importe, cg.moneda, r.hasta) END AS base$a$,
        $n$fin.fn_liq_a_base(q.importe, cg.moneda::text, v_per) AS base$n$,
        $a$'Combustible a descontar sin precio promedio del mes: revisar'$a$,
        $n$'Falta el precio del combustible a descontar: lo carga Gerencia en Administración › Liquidaciones'$n$,
        $a$'Saldo del fondo en otra moneda sin cotización: cargala en Tipos de cambio'$a$,
        $n$'Saldo del fondo en otra moneda sin valor: la conversión de pesos argentinos la carga Gerencia en Administración › Liquidaciones (otras monedas, en Tipos de cambio)'$n$];
BEGIN
    SELECT p.oid::regprocedure::text INTO f FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
     WHERE s.nspname = 'fin' AND p.prosrc LIKE '%fin.fn_resumen_liquidacion(v_per)%' AND p.prosrc LIKE '%''COMBUSTIBLE''%' ORDER BY p.oid LIMIT 1;
    IF f IS NULL THEN RETURN; END IF;
    v := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
    IF position('fin.fn_liq_a_base(q.importe' IN v) > 0 THEN RETURN; END IF;
    FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
        par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
        IF (length(v) - length(replace(v, par[1], ''))) / length(par[1]) <> 1 THEN ok := false; EXIT; END IF;
        v := replace(v, par[1], par[2]);
    END LOOP;
    IF ok THEN EXECUTE v; END IF;
END $do$;

-- 5) Permisos: los mismos que sus vecinas
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_liq_precio_combustible(date)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_liq_a_base(numeric,text,date)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_valores_gerencia(date)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_guardar_valores_gerencia(date,numeric,numeric)', 'fin.fn_guardar_indicadores(date,numeric,numeric,numeric,numeric)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x WHERE c.oid = 'fin.indicador_mensual'::regclass LOOP
        EXECUTE format('GRANT %s ON fin.liquidacion_valor_gerencia TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- 6) Control (no guarda nada)
DO $t$
BEGIN
    IF fin.fn_liq_a_base(1000, 'ARS', DATE '2026-11-01') IS DISTINCT FROM
           (SELECT clp_por_1000_ars FROM fin.liquidacion_valor_gerencia WHERE periodo <= DATE '2026-11-01' ORDER BY periodo DESC LIMIT 1)
       OR fin.fn_liq_a_base(500, 'CLP', DATE '2026-11-01') <> 500
       OR fin.fn_liq_precio_combustible(DATE '2027-03-15') IS NULL THEN
        RAISE EXCEPTION 'Migración 449: la conversión o el precio no dan lo esperado';
    END IF;
    IF jsonb_typeof(fin.fn_resumen_liquidacion(DATE '2026-11-01') -> 'choferes') <> 'array' THEN
        RAISE EXCEPTION 'Migración 449: el resumen para liquidar dejó de funcionar';
    END IF;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 449 aplicada' AS resultado,
       fin.fn_liq_precio_combustible(DATE '2026-11-01') AS combustible_clp_por_litro,
       fin.fn_liq_a_base(1000, 'ARS', DATE '2026-11-01') AS clp_por_1000_ars,
       position('fin.fn_liq_a_base(coalesce(f.cerrado' IN pg_get_functiondef('fin.fn_resumen_liquidacion(date)'::regprocedure)) > 0 AS resumen_usa_los_valores,
       EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
                WHERE s.nspname = 'fin' AND p.prosrc LIKE '%fin.fn_liq_a_base(q.importe%') AS actas_y_cuotas,
       has_function_privilege('tc_app', 'fin.fn_valores_gerencia(date)', 'EXECUTE')
         AND has_function_privilege('tc_app', 'fin.fn_guardar_valores_gerencia(date,numeric,numeric)', 'EXECUTE') AS la_web_la_puede_usar;

COMMIT;
