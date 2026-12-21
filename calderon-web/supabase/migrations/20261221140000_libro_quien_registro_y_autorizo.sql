-- =====================================================================================
-- Migración 497 · Libro del tanque: quién registró cada movimiento y quién lo autorizó
-- 21/12/2026 · Va DESPUÉS de la 496 (usa fue.orden_bomba).
-- fue.fn_libro_base_quien(p_ids) devuelve, para los movimientos pedidos:
--   registro  → el usuario que lo cargó (creado_por)
--   autorizo  → quién lo autorizó, y cómo:
--      'orden'      la orden de la bomba (496) o la orden de carga de la carga
--      'validacion' sin orden: quien validó la carga
--      'aprobacion' compras y otros movimientos: quien los aprobó
--      'sin'        carga o descarga de camión que nadie autorizó (todavía)
-- Solo lectura. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION fue.fn_libro_base_quien(p_ids bigint[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id,
           'registro', ur.nombre,
           'autorizo', a.nombre,
           'como', a.como,
           'ref', a.ref)), '[]'::jsonb)
    FROM fue.movimiento_combustible m
    LEFT JOIN seg.usuario ur ON ur.id = m.creado_por
    LEFT JOIN fue.carga_combustible c ON c.id = m.carga_id
    LEFT JOIN LATERAL (
      SELECT x.nombre, x.como, x.ref FROM (
        -- 1) la orden de la bomba (carga o descarga)
        SELECT u.nombre, 'orden'::text AS como, ob.numero AS ref, 1 AS prioridad
          FROM fue.orden_bomba ob LEFT JOIN seg.usuario u ON u.id = ob.autorizada_por
         WHERE ob.estado = 'hecha'
           AND ((m.carga_id IS NOT NULL AND ob.carga_id = m.carga_id) OR (m.operacion IS NOT NULL AND ob.operacion = m.operacion))
        UNION ALL
        -- 2) la orden de carga de la carga
        SELECT u.nombre, 'orden', oc.numero, 2
          FROM fue.orden_carga oc LEFT JOIN seg.usuario u ON u.id = oc.creada_por
         WHERE m.carga_id IS NOT NULL AND oc.carga_id = m.carga_id AND oc.estado <> 'anulada'
        UNION ALL
        -- 3) sin orden: quien validó la carga
        SELECT u.nombre, 'validacion', NULL, 3
          FROM seg.usuario u WHERE c.validada_por IS NOT NULL AND u.id = c.validada_por
        UNION ALL
        -- 4) compras y otros movimientos: quien los aprobó
        SELECT u.nombre, 'aprobacion', NULL, 4
          FROM seg.usuario u WHERE m.estado_aprobacion = 'aprobado' AND u.id = m.resuelto_por
        UNION ALL
        -- 5) carga o descarga de camión que nadie autorizó
        SELECT NULL, 'sin', NULL, 5
         WHERE m.tipo IN ('salida_carga_propia', 'entrada_camion') AND m.anula_id IS NULL
      ) x ORDER BY x.prioridad LIMIT 1
    ) a ON true
   WHERE m.id = ANY (p_ids)
$$;

DO $do$
DECLARE
  g record;
BEGIN
  REVOKE ALL ON FUNCTION fue.fn_libro_base_quien(bigint[]) FROM PUBLIC;
  FOR g IN SELECT DISTINCT grantee FROM information_schema.role_table_grants
            WHERE table_schema = 'fue' AND table_name = 'movimiento_combustible' AND privilege_type = 'SELECT'
              AND grantee NOT IN ('PUBLIC', 'postgres')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_libro_base_quien(bigint[]) TO %I', g.grantee);
  END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 497 aplicada' AS que,
       fue.fn_libro_base_quien(ARRAY(SELECT id FROM fue.movimiento_combustible WHERE eliminado_en IS NULL ORDER BY fecha_hora DESC LIMIT 5)) AS ultimos;
