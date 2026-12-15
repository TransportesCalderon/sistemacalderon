-- Migración 471 · El exceso de ralentí se cobra al precio del litro que fija Gerencia
--
-- Pedido (15/12/2026): el cierre de ralentí de noviembre tomó CLP 1.531,14 por litro (promedio de las cargas del mes).
-- Lo que se le descuenta al chofer es lo que fija Gerencia (noviembre: CLP 1.520), igual que el combustible por viaje.
--
-- Qué cambia: el precio que propone el ralentí del mes (fue.fn_ralenti_mes) pasa a ser, en este orden:
--   1) el precio de Gerencia de ese mes (Administración › Liquidaciones › Valores que fija Gerencia),
--   2) el precio fijo del parámetro fue.ralenti_precio_litro, si lo hubiera,
--   3) el promedio de las cargas del mes (como antes).
-- El cierre (fue.fn_cerrar_ralenti) ya usa ese precio propuesto: no se toca. «Precio promedio» se sigue guardando como dato.
--
-- No toca datos: los cierres ya hechos se corrigen con el script que va por el chat. Se puede correr más de una vez.

DO $mig$
DECLARE
    v_def text; v_n int;
    v_ancla text := $a$               nullif(ref.fn_parametro_num('fue.ralenti_precio_litro', 0), 0) AS fijo),$a$;
    v_nuevo text := $n$               coalesce(fin.fn_liq_precio_combustible(date_trunc('month', p_mes)::date), nullif(ref.fn_parametro_num('fue.ralenti_precio_litro', 0), 0)) AS fijo),  -- Migración 471: primero el precio de Gerencia$n$;
BEGIN
    IF to_regprocedure('fue.fn_ralenti_mes(date)') IS NULL OR to_regprocedure('fin.fn_liq_precio_combustible(date)') IS NULL THEN
        RAISE EXCEPTION 'Migración 471: falta fue.fn_ralenti_mes(date) o fin.fn_liq_precio_combustible(date) (migración 449). No se cambió nada.';
    END IF;
    v_def := replace(pg_get_functiondef('fue.fn_ralenti_mes(date)'::regprocedure), E'\r', '');
    IF position('fn_liq_precio_combustible' IN v_def) > 0 THEN
        RAISE NOTICE 'Migración 471: ya estaba puesta';
        RETURN;
    END IF;
    v_n := (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla);
    IF v_n <> 1 THEN
        RAISE EXCEPTION 'Migración 471: el renglón esperado de fue.fn_ralenti_mes aparece % veces (tenía que ser 1). No se cambió nada.', v_n;
    END IF;
    EXECUTE replace(v_def, v_ancla, v_nuevo);
END $mig$;

NOTIFY pgrst, 'reload schema';

-- Resultado esperado: «migración 471 aplicada | el_ralenti_usa_el_precio_de_gerencia = true | precio de noviembre = 1520».
SELECT 'migración 471 aplicada' AS resultado,
       position('fn_liq_precio_combustible' IN pg_get_functiondef('fue.fn_ralenti_mes(date)'::regprocedure)) > 0 AS el_ralenti_usa_el_precio_de_gerencia,
       fin.fn_liq_precio_combustible('2026-11-01'::date) AS precio_de_gerencia_noviembre;
