-- Migración 458 · Cerrar la liquidación: la suma de haberes contra la planilla admite el mismo redondeo que el bono
-- No cambia web.version_base. Necesita la 445 (parámetro fin.liq_bono_tolerancia).
--
-- Problema (10/12/2026): «Los haberes de la liquidación de sueldo suman 1.907.951 y la planilla 1.907.950: tienen que
-- dar lo mismo». Es 1 peso de redondeo del bono del estudio (imponible 1.324.001 + no imponible 583.950) y no dejaba cerrar.
-- Causa: al cerrar, esa comparación exigía diferencia exactamente 0. Los controles del imponible y del no imponible ya
-- admitían el margen de redondeo (fin.liq_bono_tolerancia, hoy 500), pero este último control no.
-- Qué cambia: al cerrar se usa el mismo margen. Una diferencia mayor sigue frenando, con el mismo mensaje.
-- No toca datos. Se puede correr más de una vez.
-- Resultado esperado: «migración 458 aplicada | cierre_con_margen = true | margen = 500».

BEGIN;

DO $do$
DECLARE v text;
    a constant text := $a$IF (c ->> 'diferencia')::numeric <> 0 THEN$a$;
    n constant text := $n$IF abs((c ->> 'diferencia')::numeric) > ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) THEN   -- 458: mismo margen de redondeo que el bono$n$;
BEGIN
    IF to_regprocedure('fin.fn_aprobar_liquidacion(bigint,integer)') IS NULL THEN
        RAISE EXCEPTION 'Falta fin.fn_aprobar_liquidacion: avisar antes de seguir';
    END IF;
    v := replace(pg_get_functiondef('fin.fn_aprobar_liquidacion(bigint,integer)'::regprocedure), E'\r', '');
    IF position($x$abs((c ->> 'diferencia')::numeric) > ref.fn_parametro_num('fin.liq_bono_tolerancia'$x$ IN v) = 0 THEN
        IF (length(v) - length(replace(v, a, ''))) / length(a) <> 1 THEN
            RAISE EXCEPTION 'Migración 458: fin.fn_aprobar_liquidacion no es la que esperaba (control de haberes contra planilla): avisar antes de seguir';
        END IF;
        EXECUTE replace(v, a, n);
    END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 458 aplicada' AS resultado,
       position('fin.liq_bono_tolerancia' IN pg_get_functiondef('fin.fn_aprobar_liquidacion(bigint,integer)'::regprocedure)) > 0 AS cierre_con_margen,
       ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) AS margen;

COMMIT;
