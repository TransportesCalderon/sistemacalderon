-- =====================================================================================
-- Migración 426 · La firma del cierre se exige cuando el camión ya llegó a la base (03/12/2026)
-- Pedido: «la carga de cierre se hace en Chile, y la firma, en la base operativa de Mendoza… luego de la carga del cierre,
--          aún no llega al transporte, por lo que no puede trabar todo. Si el camión ya pisó la base luego del cierre y
--          todavía no se sube la firma, ahí sí debería trabar todo lo que hoy traba».
--   · fue.fn_cierre_en_base_desde(cierre): la primera vez que el camión del cierre estuvo dentro de la base operativa
--     (ops.fn_base_operativa, por GPS) después de la llegada del cierre. NULL = todavía no llegó.
--   · fue.fn_cierres_sin_cerrar_chofer(chofer): un cierre aprobado sin firma cuenta como pendiente solo si el camión ya
--     pisó la base. De ahí salen todas las trabas de hoy (pedir, aprobar y autorizar fondos, y el aviso al chofer).
--     El cierre en borrador («sin aprobar») traba igual que antes.
--   · Si la base operativa no está cargada, o se apaga con el parámetro fue.firma_cierre_espera_base = false, queda como antes.
-- No cambia datos. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $guard$
BEGIN
    IF to_regprocedure('fue.fn_cierres_sin_cerrar_chofer(bigint)') IS NULL OR to_regprocedure('ops.fn_base_operativa()') IS NULL
       OR to_regclass('tel.lectura') IS NULL THEN
        RAISE EXCEPTION 'Faltan los cierres de viaje, la base operativa o el GPS: no se aplicó nada';
    END IF;
END $guard$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fue.firma_cierre_espera_base', 'true'::jsonb,
       'Migración 426 · true: el acta de cierre sin firmar traba recién cuando el camión llegó a la base operativa (GPS). false: traba desde que se aprueba el cierre.'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fue.firma_cierre_espera_base');

CREATE OR REPLACE FUNCTION fue.fn_cierre_en_base_desde(p_cierre bigint)
RETURNS timestamptz
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT min(l.ts)
      FROM fue.cierre_viaje c
      JOIN ops.fn_base_operativa() b ON true
      JOIN tel.lectura l ON l.camion_id = c.camion_id AND l.ts > c.llegada_ts AND l.geom IS NOT NULL
                        AND extensions.st_dwithin(l.geom, b.geom, b.radio_m)
     WHERE c.id = p_cierre
$function$;
COMMENT ON FUNCTION fue.fn_cierre_en_base_desde(bigint) IS
    'Migración 426: desde cuándo el camión del cierre está (o estuvo) en la base operativa después de la llegada del cierre; NULL si todavía no llegó.';

CREATE OR REPLACE FUNCTION fue.fn_cierres_sin_cerrar_chofer(p_chofer bigint)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    -- Migración 426: «sin firmar» recién cuando el camión ya pisó la base (ahí se firma el acta)
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'numero', x.numero, 'patente', x.patente,
               'motivo', CASE WHEN x.estado = 'borrador' THEN 'sin aprobar' ELSE 'sin firmar' END,
               'llegada', x.llegada_ts, 'en_base_desde', x.en_base) ORDER BY x.llegada_ts), '[]')
      FROM (SELECT c.id, c.numero, m.patente, c.estado, c.llegada_ts,
                   CASE WHEN c.estado = 'aprobado' THEN fue.fn_cierre_en_base_desde(c.id) END AS en_base
              FROM fue.cierre_viaje c JOIN mae.camion m ON m.id = c.camion_id
             WHERE c.chofer_responsable_id = p_chofer AND c.eliminado_en IS NULL
               AND (c.estado = 'borrador' OR c.estado = 'aprobado' AND NOT EXISTS (SELECT 1 FROM fue.cierre_firma f WHERE f.cierre_id = c.id))) x
     WHERE x.estado = 'borrador'
        OR x.en_base IS NOT NULL
        OR coalesce((SELECT p.valor::text FROM ref.parametro p WHERE p.codigo = 'fue.firma_cierre_espera_base' AND p.eliminado_en IS NULL), 'true') <> 'true'
        OR NOT EXISTS (SELECT 1 FROM ops.fn_base_operativa())
$function$;

-- Permisos de la función nueva: los de la que ya estaba
DO $g$
DECLARE r record;
BEGIN
    REVOKE ALL ON FUNCTION fue.fn_cierre_en_base_desde(bigint) FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(a.grantee::regrole::text) END AS rol
               FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE p.oid = 'fue.fn_cierres_sin_cerrar_chofer(bigint)'::regprocedure AND a.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_cierre_en_base_desde(bigint) TO %s', r.rol);
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: los cierres aprobados sin firma, y si hoy traban o no
SELECT c.numero AS cierre, m.patente, ops.fn_nombre_chofer(c.chofer_responsable_id) AS chofer,
       to_char(c.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI') AS llegada_del_cierre,
       coalesce(to_char(fue.fn_cierre_en_base_desde(c.id) AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'), 'todavía no llegó') AS en_la_base_desde,
       CASE WHEN fue.fn_cierre_en_base_desde(c.id) IS NOT NULL OR NOT EXISTS (SELECT 1 FROM ops.fn_base_operativa()) THEN 'sí' ELSE 'no' END AS traba,
       (SELECT b.nombre FROM ops.fn_base_operativa() b) AS base
  FROM fue.cierre_viaje c JOIN mae.camion m ON m.id = c.camion_id
 WHERE c.eliminado_en IS NULL AND c.estado = 'aprobado' AND NOT EXISTS (SELECT 1 FROM fue.cierre_firma f WHERE f.cierre_id = c.id)
 ORDER BY c.llegada_ts;
