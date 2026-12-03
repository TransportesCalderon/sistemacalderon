-- =====================================================================================
-- Migración 428 · Los sueldos de los choferes vencen el 10 del mes siguiente
-- =====================================================================================
-- Pedido (03/12/2026): «los sueldos de los choferes también vencen el 10 del mes siguiente» (como los de la estructura).
-- Hasta hoy el planificador ponía cada liquidación 4 días después del cierre del período (fin.plan_caja_dias_sueldos):
-- la de noviembre (27/10 al 26/11) vencía el 30/11 y ya figuraba atrasada en el plan, en «¿Qué hacemos con la plata?»
-- y en el consejo de Iris.
--
--   · Parámetro nuevo fin.sueldos_choferes_dia_vence = 10: el día del mes siguiente al del período en que vence la
--     liquidación (período 11/2026 → 10/12/2026). Se cambia desde la base si algún día es otro.
--   · fin.fn_plan_caja_calcular: la fecha y el vencimiento de cada liquidación salen de ahí; el supuesto dice
--     «Vence el 10 del mes siguiente (10/12)». Una fecha cargada a mano en el plan sigue mandando.
--     Arreglo sobre la función viva con anclas exactas (se sacan los \r antes, por si se guardó con CRLF).
--   · Como el reparto, «Disponible hoy» e Iris leen el vencimiento del plan, cambian solos.
--   · fin.plan_caja_dias_sueldos queda sin uso (no se borra).
-- No cambia web.version_base ni datos. Se puede correr más de una vez. Antes de terminar arma el plan con los datos de
-- la base: si falla, no queda nada aplicado.
-- =====================================================================================
BEGIN;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fin.sueldos_choferes_dia_vence', '10'::jsonb,
       'Migración 428: día del mes siguiente al del período en que vencen los sueldos de los choferes (liquidaciones).'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.sueldos_choferes_dia_vence');

DO $m$
DECLARE
    d text := replace(pg_get_functiondef('fin.fn_plan_caja_calcular(jsonb)'::regprocedure), E'\r', '');
    n integer;
    a1 constant text := $a$    v_dias_sueldo integer := greatest(ref.fn_parametro_num('fin.plan_caja_dias_sueldos', 4)::integer, 0);$a$;
    r1 constant text := $a$    v_dias_sueldo integer := greatest(ref.fn_parametro_num('fin.plan_caja_dias_sueldos', 4)::integer, 0);
    -- Migración 428: los sueldos de los choferes vencen el día 10 (parámetro) del mes siguiente al del período
    v_dia_sueldo integer := least(greatest(ref.fn_parametro_num('fin.sueldos_choferes_dia_vence', 10)::integer, 1), 28);$a$;
    a2 constant text := $a$'fecha', greatest(v_hoy, coalesce(a.fecha, l.hasta + v_dias_sueldo)), 'fecha_base', l.hasta + v_dias_sueldo,$a$;
    r2 constant text := $a$'fecha', greatest(v_hoy, coalesce(a.fecha, (date_trunc('month', l.periodo::timestamp) + interval '1 month')::date + (v_dia_sueldo - 1))),
               'fecha_base', (date_trunc('month', l.periodo::timestamp) + interval '1 month')::date + (v_dia_sueldo - 1),$a$;
    a3 constant text := $a$ELSE v_dias_sueldo || ' días después del cierre del período (' || to_char(l.hasta, 'DD/MM') || ')' END,$a$;
    r3 constant text := $a$ELSE 'Vence el ' || v_dia_sueldo || ' del mes siguiente ('
                                     || to_char((date_trunc('month', l.periodo::timestamp) + interval '1 month')::date + (v_dia_sueldo - 1), 'DD/MM') || ')' END,$a$;
BEGIN
    IF position('Migración 428' IN d) > 0 THEN RETURN; END IF;   -- ya estaba
    FOR n IN 1..3 LOOP
        DECLARE
            an text := CASE n WHEN 1 THEN a1 WHEN 2 THEN a2 ELSE a3 END;
            re text := CASE n WHEN 1 THEN r1 WHEN 2 THEN r2 ELSE r3 END;
            c integer := (length(d) - length(replace(d, an, ''))) / length(an);
        BEGIN
            IF c <> 1 THEN
                RAISE EXCEPTION 'fin.fn_plan_caja_calcular no es la que esperaba (ancla % aparece % veces). No se cambió nada.', n, c;
            END IF;
            d := replace(d, an, re);
        END;
    END LOOP;
    EXECUTE d;
END $m$;

-- Prueba con los datos de la base: el plan se arma y las liquidaciones vencen el día del parámetro
DO $p$
DECLARE v_plan jsonb := fin.fn_plan_caja_calcular('{"moneda": "CLP"}'::jsonb); v_malas integer;
BEGIN
    IF v_plan IS NULL THEN RAISE EXCEPTION 'El plan de caja no se pudo armar: no se aplicó nada'; END IF;
    SELECT count(*) INTO v_malas
      FROM fin.liquidacion_mensual l
     WHERE l.eliminado_en IS NULL AND l.estado IN ('borrador', 'aprobada')
       AND EXISTS (SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.**') x
                    WHERE jsonb_typeof(x) = 'object' AND x ->> 'origen' = 'liquidacion' AND (x ->> 'id')::bigint = l.id
                      AND x ->> 'fecha_base' IS NOT NULL
                      AND (x ->> 'fecha_base')::date <> (date_trunc('month', l.periodo::timestamp) + interval '1 month')::date
                                                          + (least(greatest(ref.fn_parametro_num('fin.sueldos_choferes_dia_vence', 10)::integer, 1), 28) - 1));
    IF v_malas > 0 THEN RAISE EXCEPTION 'Hay % liquidaciones con otro vencimiento en el plan: no se aplicó nada', v_malas; END IF;
END $p$;

COMMIT;

SELECT 'migración 428 aplicada' AS que,
       position('Migración 428' IN pg_get_functiondef('fin.fn_plan_caja_calcular(jsonb)'::regprocedure)) > 0 AS con_vencimiento_el_10,
       (SELECT string_agg(DISTINCT to_char(l.periodo, 'MM/YYYY') || ' → ' || to_char((date_trunc('month', l.periodo::timestamp) + interval '1 month')::date + (least(greatest(ref.fn_parametro_num('fin.sueldos_choferes_dia_vence', 10)::integer, 1), 28) - 1), 'DD/MM/YYYY'), ', ')
          FROM fin.liquidacion_mensual l WHERE l.eliminado_en IS NULL AND l.estado IN ('borrador', 'aprobada')) AS liquidaciones_abiertas_vencen;
