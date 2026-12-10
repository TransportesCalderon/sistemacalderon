-- Migración 454 · Bono de sueldo: la diferencia que se toma como redondeo del estudio pasa de 10 a 500 pesos
-- No cambia web.version_base. Necesita la 445.
--
-- Pedido (10/12/2026): en la liquidación de un chofer con baja a mitad de mes, el bono del estudio trae imponible
-- 438.230 con 87.646 de gratificación (queda 350.584) y las novedades del sistema dan 350.867: 283 pesos de diferencia,
-- por cómo redondea el estudio el mes incompleto. El sistema no dejaba cerrar la liquidación.
-- Qué cambia: fin.liq_bono_tolerancia = 500 (antes 10). Una diferencia de hasta 500 pesos entre el bono (con la
-- gratificación adentro o aparte) y las novedades se toma como redondeo y deja cerrar. Vale igual para el no imponible.
-- Diferencias más grandes siguen frenando. No toca liquidaciones. Se puede correr más de una vez.
-- Resultado esperado: «migración 454 aplicada | tolerancia = 500».

BEGIN;

DO $do$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.liq_bono_tolerancia') THEN
        RAISE EXCEPTION 'Falta la migración 445 (gratificación adentro): correrla primero';
    END IF;
END $do$;

UPDATE ref.parametro SET valor = '500'::jsonb
 WHERE codigo = 'fin.liq_bono_tolerancia' AND valor IS DISTINCT FROM '500'::jsonb;

SELECT 'migración 454 aplicada' AS resultado, ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) AS tolerancia;

COMMIT;
