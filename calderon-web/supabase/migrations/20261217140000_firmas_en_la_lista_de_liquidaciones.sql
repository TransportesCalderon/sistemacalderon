-- =====================================================================================
-- Migración 482 · La lista de liquidaciones muestra cuáles ya están firmadas (17/12/2026)
-- =====================================================================================
-- Pedido: en Liquidaciones, un botón por chofer para avisar que ya firmó y, al lado del nombre, el check de firmado.
-- La firma se guarda como hasta ahora (fin.fn_adjuntar_firmada): el escaneo, o una marca «FIRMADA-SIN-ESCANEAR» cuando
-- se confirma sin escaneo (web del 17/12). La lista (fin.fn_liquidaciones) no traía esos datos:
--   · fin.fn_firmas_liquidaciones(ids): por cada liquidación, la ruta de la copia firmada y cuándo.
--     Permisos copiados de fin.fn_liquidaciones. Solo lee. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION fin.fn_firmas_liquidaciones(p_ids bigint[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', l.id,
               'firmada_ruta', to_jsonb(l) ->> 'firmada_ruta',
               'firmada_en', to_jsonb(l) ->> 'firmada_en')), '[]'::jsonb)
      FROM fin.liquidacion_mensual l
     WHERE l.id = ANY (p_ids);
$function$;
REVOKE ALL ON FUNCTION fin.fn_firmas_liquidaciones(bigint[]) FROM PUBLIC;

DO $do$
DECLARE g record;
BEGIN
    FOR g IN SELECT DISTINCT r.rolname FROM pg_proc p, aclexplode(p.proacl) a JOIN pg_roles r ON r.oid = a.grantee
              WHERE p.pronamespace = 'fin'::regnamespace AND p.proname = 'fn_liquidaciones'
                AND a.privilege_type = 'EXECUTE' AND r.rolname <> 'postgres' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_firmas_liquidaciones(bigint[]) TO %I', g.rolname);
    END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 482 aplicada' AS que,
       (SELECT count(*) FROM fin.liquidacion_mensual l WHERE (to_jsonb(l) ->> 'firmada_ruta') IS NOT NULL) AS liquidaciones_firmadas;
