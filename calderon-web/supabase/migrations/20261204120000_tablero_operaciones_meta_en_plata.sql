-- =====================================================================================
-- Migración 427 · REEMPLAZADA por la 430 (20261204130000_tablero_operaciones_meta_por_rentabilidad.sql)
-- La 427 mostraba la meta en plata en el tablero de Operaciones. Se corrigió: a Operaciones se le habla en cantidad de
-- operaciones y la plata se usa solo para calcular la meta. Este archivo ya no hace nada: correr la 430.
-- =====================================================================================
SELECT 'La 427 fue reemplazada: correr 20261204130000_tablero_operaciones_meta_por_rentabilidad.sql' AS aviso;
