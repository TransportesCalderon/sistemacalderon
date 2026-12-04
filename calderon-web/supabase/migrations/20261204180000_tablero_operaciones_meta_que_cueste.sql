-- =====================================================================================
-- Migración 436 · REEMPLAZADA por la 437 (20261204190000_tablero_operaciones_meta_en_escalera.sql)
-- La 436 ponía la meta en «el mes anterior + 10 %»: subía sola todos los meses. La 437 la reemplaza por una escalera
-- (sube al cumplirse, se mantiene si no) y conserva el ideal de Gerencia. Este archivo ya no hace nada: correr la 437.
-- =====================================================================================
SELECT 'La 436 fue reemplazada: correr 20261204190000_tablero_operaciones_meta_en_escalera.sql' AS aviso;
