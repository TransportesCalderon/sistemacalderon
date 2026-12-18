-- Migración 491: Iris · un parte por día por área (para bajar el gasto de la API).
--
-- Pedido (18/12/2026): «está usando muchos tokens Iris, está impagable». Del 7/12 al 18/12 los partes por área
-- se generaban cada 30 minutos de 7 a 21 h y llegaban todos los días al tope de USD 4 (≈ 85 % del gasto de Iris,
-- unos USD 120 por mes). Decisión: un parte por día por área, a la mañana, en las 5 áreas.
--
-- * Los partes automáticos corren solo entre las 8 y las 9 (hora de Mendoza, la misma de Chile en verano) y cada
--   área espera 20 horas desde el último: sale uno por día por área, a las 8. Si nada cambió, no llama al modelo.
-- * Tope diario de los automáticos: USD 1 (5 partes cuestan ≈ USD 0,40–0,60).
-- * «Pedir revisar ahora» (Gerencia y TI) sigue igual, a mano.
-- * El chat, la lectura de comprobantes y tickets y el informe de los lunes no cambian.
-- Para volver a como estaba: hora_desde 7, hora_hasta 21, cada_min 30, tope 4.

SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
  IF (SELECT count(*) FROM ref.parametro WHERE eliminado_en IS NULL
        AND codigo IN ('ia.partes_hora_desde', 'ia.partes_hora_hasta', 'ia.partes_tope_usd_dia')) <> 3 THEN
    RAISE EXCEPTION 'Falta algún parámetro de los partes de Iris: no se cambió nada';
  END IF;
END $$;

UPDATE ref.parametro SET valor = to_jsonb(8) WHERE codigo = 'ia.partes_hora_desde' AND eliminado_en IS NULL;
UPDATE ref.parametro SET valor = to_jsonb(9) WHERE codigo = 'ia.partes_hora_hasta' AND eliminado_en IS NULL;
UPDATE ref.parametro SET valor = to_jsonb(1) WHERE codigo = 'ia.partes_tope_usd_dia' AND eliminado_en IS NULL;
UPDATE ia.area SET cada_min = 1200 WHERE activa;

SELECT 'migración 491 aplicada' AS que,
       (SELECT string_agg(codigo || ' = ' || valor::text, ' · ' ORDER BY codigo) FROM ref.parametro
         WHERE eliminado_en IS NULL AND codigo IN ('ia.partes_hora_desde', 'ia.partes_hora_hasta', 'ia.partes_tope_usd_dia')) AS parametros,
       (SELECT string_agg(codigo || ' cada ' || cada_min || ' min', ' · ' ORDER BY orden) FROM ia.area WHERE activa) AS areas;
