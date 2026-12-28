-- Migración 493: las paradas seguras en el modo guía del chofer.
--
-- Pedido (18/12/2026, captura de la guía): los puntos de la ruta sirven para dibujarla, no son paradas; en el mapa
-- sí podrían ir las paradas seguras como un punto.
--
-- * ops.fn_paradas_seguras_chofer(): las paradas seguras activas (tel.parada_segura) para el chofer que llama:
--   nombre, país, notas, ubicación y link. Solo lee. La app muestra las que quedan a menos de 3 km de su ruta.
-- * Permisos copiados de ops.fn_mi_ruta (la app del chofer). tel.fn_paradas_seguras (la de la oficina) no cambia.

SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION ops.fn_paradas_seguras_chofer()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
BEGIN
  PERFORM ops.fn_exigir_mi_chofer();
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', p.id,
             'nombre', p.nombre,
             'pais', p.pais,
             'notas', nullif(btrim(coalesce(p.notas, '')), ''),
             'lat', round(p.latitud, 6),
             'lng', round(p.longitud, 6),
             'link', p.link)
           ORDER BY p.nombre)
      FROM tel.parada_segura p
     WHERE p.activa AND p.latitud IS NOT NULL AND p.longitud IS NOT NULL), '[]'::jsonb);
END
$$;

DO $$
DECLARE
  g record;
BEGIN
  REVOKE ALL ON FUNCTION ops.fn_paradas_seguras_chofer() FROM PUBLIC;
  FOR g IN
    SELECT DISTINCT a.grantee::regrole::text AS rol
      FROM pg_proc p, aclexplode(p.proacl) a
     WHERE p.oid = 'ops.fn_mi_ruta()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_paradas_seguras_chofer() TO %s', g.rol);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 493 aplicada' AS que,
       (SELECT count(*) FROM tel.parada_segura WHERE activa AND latitud IS NOT NULL) AS paradas_seguras_activas;
