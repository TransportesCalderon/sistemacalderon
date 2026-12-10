-- Migración 459 · Liquidación de sueldo: la diferencia entre el bono y la planilla, con la gratificación adentro
-- No cambia web.version_base. Necesita la 445 y la 458.
--
-- Problema (10/12/2026): «Los haberes de la liquidación de sueldo suman 1.907.951 y la planilla 1.907.950: tienen que
-- dar lo mismo», aun con el margen de redondeo en 500. El usuario: «está sacando mal alguna cuenta». Tenía razón.
-- Causa: el mensaje muestra haberes 1.907.951 y planilla 1.907.950 (1 peso), pero la «diferencia» que decide si se
-- puede cerrar se calculaba SIEMPRE restando la gratificación al bono: (1.324.001 − 219.115 + 583.950) − 1.907.950 =
-- −219.114. Eso vale cuando el estudio pone la gratificación APARTE de lo que le mandamos; en este bono está ADENTRO
-- (el imponible del bono, 1.324.001, ya es el de las novedades, 1.324.000). La 445 corrigió los avisos del imponible
-- para los dos casos, pero no esta cuenta.
-- Qué cambia: la diferencia se calcula de las dos formas (gratificación adentro y aparte) y vale la que cierra mejor,
-- igual que hace el control del imponible. No toca datos. Se puede correr más de una vez.
-- Resultado: una fila por liquidación en borrador con bono cargado: haberes, planilla, diferencia y si se puede cerrar.

BEGIN;

DO $do$
DECLARE v text;
    a constant text := $a$v_dif := (g.col_imponible - g.col_gratificacion + g.col_no_imponible) - (v_nov_imp + v_nov_noimp);$a$;
    n constant text := $n$v_dif := (g.col_imponible - g.col_gratificacion + g.col_no_imponible) - (v_nov_imp + v_nov_noimp); IF abs((g.col_imponible + g.col_no_imponible) - (v_nov_imp + v_nov_noimp)) < abs(v_dif) THEN v_dif := (g.col_imponible + g.col_no_imponible) - (v_nov_imp + v_nov_noimp); END IF;   -- 459: la gratificación puede ir adentro$n$;
BEGIN
    IF to_regprocedure('fin.fn_calculo_legal(bigint)') IS NULL THEN RAISE EXCEPTION 'Falta fin.fn_calculo_legal: avisar antes de seguir'; END IF;
    v := replace(pg_get_functiondef('fin.fn_calculo_legal(bigint)'::regprocedure), E'\r', '');
    IF position('459: la gratificación puede ir adentro' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a, ''))) / length(a) <> 1 THEN
            RAISE EXCEPTION 'Migración 459: fin.fn_calculo_legal calcula la diferencia de otra forma: %',
                (SELECT string_agg(btrim(x), ' ⏎ ') FROM regexp_split_to_table(v, E'\n') x WHERE x LIKE '%v_dif%');
        END IF;
        EXECUTE replace(v, a, n);
    END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT set_config('app.usuario_id',
       (SELECT ur.usuario_id::text FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id AND u.activo
         WHERE ur.rol_codigo IN ('ti', 'rrhh') ORDER BY (ur.rol_codigo = 'ti') DESC, ur.usuario_id LIMIT 1), true);

SELECT 'migración 459 aplicada' AS resultado, l.numero AS liquidacion, ops.fn_nombre_chofer(l.chofer_id) AS chofer,
       c.calc ->> 'total_haberes' AS haberes_del_bono, c.calc ->> 'planilla_bruto' AS planilla,
       g.col_gratificacion AS gratificacion, c.calc ->> 'diferencia' AS diferencia,
       (abs((c.calc ->> 'diferencia')::numeric) <= ref.fn_parametro_num('fin.liq_bono_tolerancia', 10)
        AND jsonb_array_length(c.calc -> 'faltan') = 0) AS se_puede_cerrar,
       c.calc -> 'faltan' AS que_le_falta
  FROM fin.liquidacion_mensual l
  JOIN fin.liquidacion_legal g ON g.liquidacion_id = l.id AND g.eliminado_en IS NULL AND g.col_imponible IS NOT NULL
  CROSS JOIN LATERAL (SELECT fin.fn_calculo_legal(l.id) AS calc) c
 WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL
 ORDER BY 3;

COMMIT;
