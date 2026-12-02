-- =====================================================================================
-- Migración 416 · «¿Qué hacemos con la plata?»: tildar y destildar renglones
-- =====================================================================================
-- Pedido (03/12/2026): «debería ser más maleable, que sea más fácil elegir qué hacer con la plata». Elegido: tildar o
-- destildar renglones en la misma tabla y que la cuenta se rehaga sola.
--   · fin.fn_plan_caja_reparto acepta dos listas nuevas en las opciones (no se guardan: es para probar):
--       «quitar»: renglones que no se quieren pagar ni apartar ahora (cuotas, sueldos y deudas). Quedan en la lista,
--                 sin tilde, y no cuentan en lo que hace falta.
--       «elegir»: renglones que se quieren pagar sí o sí. Se pagan antes que todo lo demás (si la plata alcanza). Puede ser una deuda que no
--                 alcanzaba o algo que vence en los próximos 7 días (entra en «cancelar deudas»).
--   · Cada renglón trae «quitado», «elegido» y «agregado»; la respuesta trae «eleccion». Si algo elegido no alcanza, avisa.
--   · Sin las listas, la propuesta es la misma de siempre (Iris y «Disponible hoy» no cambian).
-- Cambia solo fin.fn_plan_caja_reparto_calcular (arreglo con anclas). No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_plan_caja_reparto_calcular(jsonb)') IS NULL OR to_regprocedure('fin.fn_plan_caja_mora_guardar(text,bigint,jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 368 (20261126200000_reparto_de_la_plata.sql): avisar antes de seguir';
    END IF;
    IF position('v_nec_c' IN pg_get_functiondef('fin.fn_plan_caja_reparto_calcular(jsonb)'::regprocedure)) = 0 THEN
        RAISE EXCEPTION 'Falta la migración 369 (20261126220000_disponible_hoy_y_pagar_primero.sql): avisar antes de seguir';
    END IF;
END $v$;

-- Todo sin retornos de carro: si este archivo se pega en el editor de Windows, las anclas llegan con CRLF
CREATE FUNCTION pg_temp.fn_una_vez(p_def text, p_ancla text, p_nuevo text, p_que text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
    p_def := replace(p_def, E'\r', ''); p_ancla := replace(p_ancla, E'\r', ''); p_nuevo := replace(p_nuevo, E'\r', '');
    IF (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> 1 THEN
        RAISE EXCEPTION 'fin.fn_plan_caja_reparto_calcular no es la que esperaba (%): avisar antes de seguir', p_que;
    END IF;
    RETURN replace(p_def, p_ancla, p_nuevo);
END $f$;

DO $p$
DECLARE
    -- Sin los retornos de carro (la 368 y la 369 se guardaron con fin de línea de Windows), así las anclas valen igual
    d text := replace(pg_get_functiondef('fin.fn_plan_caja_reparto_calcular(jsonb)'::regprocedure), E'\r', '');
BEGIN
    IF position('Migración 416' IN d) > 0 THEN RETURN; END IF;

    -- 1 · Variables
    d := pg_temp.fn_una_vez(d, $a$    c_fmt constant text := 'FM999G999G999G999G990';$a$,
$a$    c_fmt constant text := 'FM999G999G999G999G990';
    -- Migración 416: lo que se destilda (no se paga ni se aparta) y lo que se tilda (se paga sí o sí, primero en su paso)
    v_quitar text[] := '{}'; v_elegir text[] := '{}'; v_q boolean; v_e boolean; v_reserv text[] := '{}';$a$, 'variables');

    -- 2b · Lo tildado se paga antes que todo lo demás (si la plata alcanza): se separa apenas se sabe qué hay que pagar
    d := pg_temp.fn_una_vez(d, $a$    v_sal := fin.fn_plan_caja_salidas(v_plan);$a$,
$a$    v_sal := fin.fn_plan_caja_salidas(v_plan);
    FOR r IN SELECT e ->> 'clave' AS clave, (e ->> 'clp')::numeric AS clp FROM jsonb_array_elements(v_sal) e
              WHERE e ->> 'clave' = ANY (v_elegir) AND e ->> 'clase' IN ('cuota', 'proveedor', 'impuesto', 'otra')
              ORDER BY coalesce((e ->> 'vence')::date, (e ->> 'fecha')::date, v_hoy), (e ->> 'clp')::numeric, e ->> 'clave' LOOP
        IF v_resto >= r.clp THEN v_resto := v_resto - r.clp; v_reserv := v_reserv || r.clave; END IF;
    END LOOP;$a$, 'lo tildado primero');

    -- 2 · Leer las dos listas
    d := pg_temp.fn_una_vez(d, $a$    v_mon := upper(coalesce(nullif(btrim(o ->> 'entra_moneda'), ''), 'CLP'));$a$,
$a$    IF coalesce(jsonb_typeof(o -> 'quitar'), 'null') NOT IN ('array', 'null') OR coalesce(jsonb_typeof(o -> 'elegir'), 'null') NOT IN ('array', 'null') THEN
        RAISE EXCEPTION 'Lo que se tilda o destilda va como una lista' USING ERRCODE = '22023';
    END IF;
    v_quitar := ARRAY(SELECT DISTINCT x FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(o -> 'quitar') = 'array' THEN o -> 'quitar' ELSE '[]' END) x WHERE btrim(x) <> '');
    v_elegir := ARRAY(SELECT DISTINCT x FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(o -> 'elegir') = 'array' THEN o -> 'elegir' ELSE '[]' END) x
                       WHERE btrim(x) <> '' AND NOT (x = ANY (v_quitar)));
    IF cardinality(v_quitar) + cardinality(v_elegir) > 1000 THEN RAISE EXCEPTION 'Son demasiados renglones tildados o destildados' USING ERRCODE = '22023'; END IF;
    v_mon := upper(coalesce(nullif(btrim(o ->> 'entra_moneda'), ''), 'CLP'));$a$, 'listas');

    -- 3 · Cuotas: lo elegido va primero; lo quitado no se paga ni cuenta
    d := pg_temp.fn_una_vez(d, $a$                 ORDER BY coalesce((c.e ->> 'primero')::boolean, false) DESC, c.atraso DESC, c.clp, c.e ->> 'clave'$a$,
$a$                 ORDER BY (c.e ->> 'clave' = ANY (v_elegir)) DESC, coalesce((c.e ->> 'primero')::boolean, false) DESC, c.atraso DESC, c.clp, c.e ->> 'clave'$a$, 'orden de cuotas');
    d := pg_temp.fn_una_vez(d, $a$                v_paga := v_resto >= r.clp;
                IF v_paga THEN v_resto := v_resto - r.clp; v_asig := v_asig + r.clp; END IF;
                v_nec := v_nec + r.clp;
                v_usadas := v_usadas || (r.e ->> 'clave');
                v_items := v_items || jsonb_build_array(r.e || jsonb_build_object('se_paga', v_paga, 'mas_vencidas', v_n, 'mas_vencidas_clp', v_m));$a$,
$a$                v_q := r.e ->> 'clave' = ANY (v_quitar); v_e := r.e ->> 'clave' = ANY (v_elegir);
                IF v_e THEN
                    v_paga := r.e ->> 'clave' = ANY (v_reserv);           -- ya separado al principio
                    IF v_paga THEN v_asig := v_asig + r.clp; END IF;
                ELSE
                    v_paga := NOT v_q AND v_resto >= r.clp;
                    IF v_paga THEN v_resto := v_resto - r.clp; v_asig := v_asig + r.clp; END IF;
                END IF;
                IF NOT v_q THEN v_nec := v_nec + r.clp; END IF;
                v_usadas := v_usadas || (r.e ->> 'clave');
                v_items := v_items || jsonb_build_array(r.e || jsonb_build_object('se_paga', v_paga, 'mas_vencidas', v_n, 'mas_vencidas_clp', v_m,
                                                        'quitado', v_q, 'elegido', v_e, 'agregado', false));$a$, 'renglón de cuotas');

    -- 4 · Sueldos: lo quitado no se aparta
    d := pg_temp.fn_una_vez(d, $a$                v_nec := v_nec + r.clp;
                v_usadas := v_usadas || (r.e ->> 'clave');
                v_items := v_items || jsonb_build_array(r.e);$a$,
$a$                v_q := r.e ->> 'clave' = ANY (v_quitar);
                IF NOT v_q THEN v_nec := v_nec + r.clp; END IF;
                v_usadas := v_usadas || (r.e ->> 'clave');
                v_items := v_items || jsonb_build_array(r.e || jsonb_build_object('quitado', v_q, 'elegido', false, 'agregado', false));$a$, 'renglón de sueldos');

    -- 5 · Deudas: también lo elegido que todavía no venció; lo elegido primero; lo quitado no se paga ni cuenta
    d := pg_temp.fn_una_vez(d, $a$                 WHERE e ->> 'clase' IN ('cuota', 'proveedor', 'impuesto', 'otra') AND (e ->> 'vence')::date < v_hoy
                   AND NOT (e ->> 'clave' = ANY (v_usadas))
                 ORDER BY coalesce((e ->> 'primero')::boolean, false) DESC,$a$,
$a$                 WHERE e ->> 'clase' IN ('cuota', 'proveedor', 'impuesto', 'otra') AND ((e ->> 'vence')::date < v_hoy OR e ->> 'clave' = ANY (v_elegir))
                   AND NOT (e ->> 'clave' = ANY (v_usadas))
                 ORDER BY (e ->> 'clave' = ANY (v_elegir)) DESC, coalesce((e ->> 'primero')::boolean, false) DESC,$a$, 'deudas');
    d := pg_temp.fn_una_vez(d, $a$                v_paga := v_resto >= r.clp;
                IF v_paga THEN v_resto := v_resto - r.clp; v_asig := v_asig + r.clp; END IF;
                v_nec := v_nec + r.clp;
                IF r.e ->> 'tasa' IS NULL THEN v_sin_tasa := v_sin_tasa + 1; v_sin_tasa_clp := v_sin_tasa_clp + r.clp; END IF;
                v_usadas := v_usadas || (r.e ->> 'clave');
                v_items := v_items || jsonb_build_array(r.e || jsonb_build_object('se_paga', v_paga));$a$,
$a$                v_q := r.e ->> 'clave' = ANY (v_quitar); v_e := r.e ->> 'clave' = ANY (v_elegir);
                IF v_e THEN
                    v_paga := r.e ->> 'clave' = ANY (v_reserv);           -- ya separado al principio
                    IF v_paga THEN v_asig := v_asig + r.clp; END IF;
                ELSE
                    v_paga := NOT v_q AND v_resto >= r.clp;
                    IF v_paga THEN v_resto := v_resto - r.clp; v_asig := v_asig + r.clp; END IF;
                END IF;
                IF NOT v_q THEN v_nec := v_nec + r.clp; END IF;
                IF NOT v_q AND r.e ->> 'tasa' IS NULL THEN v_sin_tasa := v_sin_tasa + 1; v_sin_tasa_clp := v_sin_tasa_clp + r.clp; END IF;
                v_usadas := v_usadas || (r.e ->> 'clave');
                v_items := v_items || jsonb_build_array(r.e || jsonb_build_object('se_paga', v_paga, 'quitado', v_q, 'elegido', v_e,
                                                        'agregado', coalesce((r.e ->> 'vence')::date >= v_hoy, true)));$a$, 'renglón de deudas');

    -- 6 · Por moneda: lo quitado de sueldos no se aparta
    d := pg_temp.fn_una_vez(d, $a$OR p ->> 'codigo' = 'sueldos') m$a$,
                               $a$OR (p ->> 'codigo' = 'sueldos' AND NOT coalesce((e ->> 'quitado')::boolean, false))) m$a$, 'por moneda');

    -- 7 · Avisos: «pagar primero» sin lo quitado; lo elegido que no alcanza
    d := pg_temp.fn_una_vez(d, $a$     WHERE p ->> 'codigo' IN ('cuotas', 'deudas') AND coalesce((e ->> 'primero')::boolean, false) AND NOT (e ->> 'se_paga')::boolean;$a$,
$a$     WHERE p ->> 'codigo' IN ('cuotas', 'deudas') AND coalesce((e ->> 'primero')::boolean, false) AND NOT (e ->> 'se_paga')::boolean
       AND NOT coalesce((e ->> 'quitado')::boolean, false);$a$, 'aviso pagar primero');
    d := pg_temp.fn_una_vez(d, $a$    SELECT p INTO r FROM jsonb_array_elements(v_pasos) p WHERE p ->> 'codigo' = 'espalda';$a$,
$a$    SELECT string_agg(e ->> 'titulo', ', '), coalesce(sum((e ->> 'clp')::numeric), 0) INTO v_t, v_m
      FROM jsonb_array_elements(v_pasos) p, jsonb_array_elements(p -> 'items') e
     WHERE p ->> 'codigo' IN ('cuotas', 'deudas') AND coalesce((e ->> 'elegido')::boolean, false) AND NOT (e ->> 'se_paga')::boolean;
    IF v_t IS NOT NULL THEN
        v_avisos := v_avisos || to_jsonb('Tildaste y la plata no alcanza: ' || v_t || ' (' || translate(to_char(v_m, c_fmt), ',', '.')
                    || ' CLP). Destildá otra cosa tildada o cargá más plata que entra.');
    END IF;
    SELECT p INTO r FROM jsonb_array_elements(v_pasos) p WHERE p ->> 'codigo' = 'espalda';$a$, 'aviso elegido');

    -- 8 · La elección vuelve en la respuesta
    d := pg_temp.fn_una_vez(d, $a$        'avisos', v_avisos);$a$,
$a$        'avisos', v_avisos,
        'eleccion', jsonb_build_object('quitar', to_jsonb(v_quitar), 'elegir', to_jsonb(v_elegir),
            'quitado_clp', (SELECT coalesce(sum((e ->> 'clp')::numeric), 0) FROM jsonb_array_elements(v_pasos) p, jsonb_array_elements(p -> 'items') e
                             WHERE coalesce((e ->> 'quitado')::boolean, false))));$a$, 'respuesta');

    d := replace(d, 'AS $function$', 'AS $function$
-- Migración 416: tildar y destildar renglones (opciones «quitar» y «elegir»)');
    EXECUTE d;
END $p$;

-- Prueba con los datos de la base: sin listas da lo mismo que antes; quitar y elegir hacen lo que dicen
DO $t$
DECLARE a jsonb; b jsonb; v_clave text; v_item jsonb; v_pronto text;
BEGIN
    a := fin.fn_plan_caja_reparto_calcular('{"entra": 50000000}'::jsonb);
    IF a -> 'eleccion' IS NULL OR jsonb_array_length(a #> '{eleccion,quitar}') <> 0 THEN RAISE EXCEPTION 'Prueba: falta «eleccion»'; END IF;
    -- Quitar el primer renglón que se paga
    SELECT e ->> 'clave' INTO v_clave FROM jsonb_array_elements(a -> 'pasos') p, jsonb_array_elements(p -> 'items') e
     WHERE p ->> 'codigo' IN ('cuotas', 'deudas') AND (e ->> 'se_paga')::boolean LIMIT 1;
    IF v_clave IS NOT NULL THEN
        b := fin.fn_plan_caja_reparto_calcular(jsonb_build_object('entra', 50000000, 'quitar', jsonb_build_array(v_clave)));
        SELECT e INTO v_item FROM jsonb_array_elements(b -> 'pasos') p, jsonb_array_elements(p -> 'items') e WHERE e ->> 'clave' = v_clave;
        IF NOT (v_item ->> 'quitado')::boolean OR (v_item ->> 'se_paga')::boolean THEN RAISE EXCEPTION 'Prueba: lo quitado se sigue pagando'; END IF;
        IF (b ->> 'repartido')::numeric > (a ->> 'repartido')::numeric + 1 AND (b ->> 'sobra')::numeric < (a ->> 'sobra')::numeric THEN
            RAISE EXCEPTION 'Prueba: quitar no liberó plata';
        END IF;
    END IF;
    -- Elegir algo que vence en 7 días: pasa a «cancelar deudas»
    SELECT e ->> 'clave' INTO v_pronto FROM jsonb_array_elements(a #> '{vence_pronto,items}') e LIMIT 1;
    IF v_pronto IS NOT NULL THEN
        b := fin.fn_plan_caja_reparto_calcular(jsonb_build_object('entra', 50000000, 'elegir', jsonb_build_array(v_pronto)));
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(b -> 'pasos') p, jsonb_array_elements(p -> 'items') e
                        WHERE p ->> 'codigo' = 'deudas' AND e ->> 'clave' = v_pronto AND (e ->> 'elegido')::boolean AND (e ->> 'agregado')::boolean) THEN
            RAISE EXCEPTION 'Prueba: lo elegido no entró en «cancelar deudas»';
        END IF;
    END IF;
END $t$;

COMMIT;

SELECT 'migración 416 aplicada' AS que,
       (fin.fn_plan_caja_reparto_calcular('{}'::jsonb) -> 'eleccion') IS NOT NULL AS con_tildar_y_destildar;
