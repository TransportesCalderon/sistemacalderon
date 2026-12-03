-- =====================================================================================
-- Migración 424 · Tablero de operaciones: «UPDATE requires a WHERE clause» (03/12/2026)
-- La base no deja correr desde la web un UPDATE sin WHERE. ops.fn_tablero_operaciones() (399) tenía dos, sobre su
-- tabla temporal de camiones: en el editor SQL andaba y en la pantalla no.
-- Parche con ancla: les agrega «WHERE true». No cambia datos ni cuentas. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $parche$
DECLARE v_def text; v_nuevo text;
BEGIN
    IF to_regprocedure('ops.fn_tablero_operaciones()') IS NULL THEN
        RAISE EXCEPTION 'Falta ops.fn_tablero_operaciones() (migración 399): no se aplicó nada';
    END IF;
    v_def := replace(pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure), E'\r', '');
    v_nuevo := replace(v_def, 'ELSE v_hoy - ult_mov END;', 'ELSE v_hoy - ult_mov END WHERE true;');
    v_nuevo := replace(v_nuevo, 'ELSE ''parado'' END;', 'ELSE ''parado'' END WHERE true;');
    IF v_nuevo = v_def AND position('ELSE ''parado'' END WHERE true;' IN v_def) = 0 THEN
        RAISE EXCEPTION 'No encontré los UPDATE sin WHERE en ops.fn_tablero_operaciones(): no se aplicó nada';
    END IF;
    IF v_nuevo <> v_def THEN EXECUTE v_nuevo; END IF;
END $parche$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: «sí» en las dos columnas
SELECT CASE WHEN position('END WHERE true;' IN pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure)) > 0 THEN 'sí' ELSE 'no' END AS "424 aplicada",
       CASE WHEN pg_get_functiondef('ops.fn_tablero_operaciones()'::regprocedure) ~* 'UPDATE t399_cam SET (dias_parado|situacion)[^;]*END;' THEN 'no' ELSE 'sí' END AS "sin UPDATE sin WHERE";
