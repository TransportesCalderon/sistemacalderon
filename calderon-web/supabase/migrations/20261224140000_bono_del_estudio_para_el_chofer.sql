-- =====================================================================================
-- Migración 509 · El bono de sueldo que se imprime es el PDF del estudio (no uno armado por el sistema)
-- 24/12/2026
--   La impresión de la liquidación ya no arma una «Liquidación de sueldo» propia: muestra las hojas del PDF que subió
--   RRHH (paso 2, fin.liquidacion_legal.col_pdf_ruta, depósito «documentos-rrhh»).
--   Para que el chofer también la pueda ver e imprimir desde «Mis liquidaciones», puede leer SOLO ese PDF, solo de sus
--   liquidaciones aprobadas o pagadas. Nada más del depósito de RRHH.
-- No toca datos ni activa RLS en tablas. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- ¿Este archivo es el bono del estudio de una liquidación aprobada o pagada del chofer que entró?
-- (en el depósito no corre el pre_request de la API: se identifica por el usuario de Supabase)
CREATE OR REPLACE FUNCTION fin.fn_es_mi_bono_del_estudio(p_archivo text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
  SELECT EXISTS (
    SELECT 1
      FROM seg.usuario u
      JOIN fin.liquidacion_mensual l ON l.chofer_id = u.chofer_id
      JOIN fin.liquidacion_legal g ON g.liquidacion_id = l.id AND g.eliminado_en IS NULL
     WHERE u.auth_user_id = auth.uid() AND u.activo AND u.chofer_id IS NOT NULL
       AND l.estado IN ('aprobada', 'pagada') AND l.eliminado_en IS NULL
       AND g.col_pdf_ruta = p_archivo)
$$;
REVOKE ALL ON FUNCTION fin.fn_es_mi_bono_del_estudio(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fin.fn_es_mi_bono_del_estudio(text) TO authenticated;

DO $do$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN RAISE NOTICE 'Sin storage.objects'; RETURN; END IF;
  EXECUTE 'DROP POLICY IF EXISTS documentos_rrhh_bono_del_chofer ON storage.objects';
  EXECUTE $p$CREATE POLICY documentos_rrhh_bono_del_chofer ON storage.objects FOR SELECT TO authenticated
              USING (bucket_id = 'documentos-rrhh' AND coalesce((SELECT auth.jwt()) ->> 'rol_bd', '') = 'tc_chofer'
                     AND fin.fn_es_mi_bono_del_estudio(name))$p$;
END $do$;

COMMIT;

SELECT 'migración 509 aplicada' AS que,
       EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND policyname = 'documentos_rrhh_bono_del_chofer') AS el_chofer_ve_su_bono,
       (SELECT count(*) FROM fin.liquidacion_legal g JOIN fin.liquidacion_mensual l ON l.id = g.liquidacion_id
         WHERE g.col_pdf_ruta IS NOT NULL AND g.eliminado_en IS NULL AND l.estado IN ('aprobada', 'pagada')) AS liquidaciones_con_bono;
