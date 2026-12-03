-- =====================================================================================
-- Migración 430 · REEMPLAZADA por la 432 (20261204150000_tablero_operaciones_meta_por_contabilidad.sql)
-- La 430 calculaba la meta de operaciones con la cuenta de Iris. La 432 la calcula con la contabilidad del mes (la misma
-- del Tablero financiero) y deja la cuenta de Iris solo como respaldo. Este archivo ya no hace nada: correr la 432.
-- =====================================================================================
SELECT 'La 430 fue reemplazada: correr 20261204150000_tablero_operaciones_meta_por_contabilidad.sql' AS aviso;
