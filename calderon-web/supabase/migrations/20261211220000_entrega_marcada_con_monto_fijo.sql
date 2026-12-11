-- Migración 462 · Liquidación: a una entrega marcada se le puede fijar cuántos CLP se descuentan
-- No cambia web.version_base. Necesita la 461.
--
-- Pedido (11/12/2026): los ARS 430.000 del pasaporte de Peña salieron de varias cuentas; en la liquidación no van con el
-- valor de Gerencia: se le descuentan CLP 253.000. O sea, el monto lo decide la empresa, no sale del banco.
--
-- Qué cambia:
--   · Cada entrega marcada (fin.fondo_al_costo) puede llevar un «monto fijo» en CLP. Si lo tiene, se descuenta eso.
--   · Si no lo tiene, sigue como en la 461: lo que salió del banco en CLP; si no hay, el cambio del día.
--   · fin.fn_fondo_marcar_al_costo(entrega, marcar, monto) para marcar con monto fijo (RRHH, Finanzas o TI).
--   · Cambiar el monto pone al día el borrador sola.
-- Esta migración NO carga ningún monto: el de Peña va en un script aparte.
-- No activa RLS. Se puede correr más de una vez.
-- Resultado: las entregas marcadas, con su monto fijo (vacío si no tienen) y cuánto se descuenta.

BEGIN;

DO $do$
BEGIN
    IF to_regclass('fin.fondo_al_costo') IS NULL OR to_regprocedure('fin.fn_fondo_costo_base(bigint,numeric,text,date)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 461: correrla primero';
    END IF;
END $do$;

ALTER TABLE fin.fondo_al_costo ADD COLUMN IF NOT EXISTS monto_fijo numeric(14,2);
ALTER TABLE fin.fondo_al_costo DROP CONSTRAINT IF EXISTS fondo_al_costo_monto_fijo_check;
ALTER TABLE fin.fondo_al_costo ADD CONSTRAINT fondo_al_costo_monto_fijo_check CHECK (monto_fijo IS NULL OR monto_fijo > 0);
COMMENT ON COLUMN fin.fondo_al_costo.monto_fijo IS 'CLP que se descuentan por esta entrega en la liquidación, fijados por la empresa. Vacío: lo que salió del banco. Migración 462.';

-- Lo que se descuenta por una entrega, en la moneda base: el monto fijo; si no, lo que salió del banco; si no, el cambio del día
CREATE OR REPLACE FUNCTION fin.fn_fondo_costo_base(p_id bigint, p_importe numeric, p_moneda text, p_fecha date)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE WHEN btrim(p_moneda) = ref.fn_moneda_base() THEN p_importe
                ELSE coalesce(
                    (SELECT a.monto_fijo FROM fin.fondo_al_costo a WHERE a.movimiento_id = p_id),
                    (SELECT mv.monto FROM fin.movimiento mv JOIN fin.cuenta_dinero cd ON cd.id = mv.cuenta_dinero_id
                      WHERE mv.origen = 'fondo' AND mv.origen_id = p_id AND mv.estado = 'vigente' AND mv.eliminado_en IS NULL
                        AND cd.moneda = ref.fn_moneda_base() ORDER BY mv.id DESC LIMIT 1),
                    ops.fn_a_moneda_base(p_importe, btrim(p_moneda), p_fecha),
                    fin.fn_liq_a_base(p_importe, btrim(p_moneda), fin.fn_periodo_de(p_fecha))) END
$function$;

CREATE OR REPLACE FUNCTION fin.fn_fondo_marcar_al_costo(p_movimiento bigint, p_marcar boolean, p_monto_fijo numeric)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_fondos();
BEGIN
    IF NOT EXISTS (SELECT 1 FROM fin.movimiento_fondo_chofer WHERE id = p_movimiento AND tipo = 'entrega' AND eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'Solo se marca una entrega de dinero' USING ERRCODE = 'P0002';
    END IF;
    IF p_monto_fijo IS NOT NULL AND p_monto_fijo <= 0 THEN
        RAISE EXCEPTION 'El monto a descontar tiene que ser mayor que cero' USING ERRCODE = '22023';
    END IF;
    IF coalesce(p_marcar, false) THEN
        INSERT INTO fin.fondo_al_costo (movimiento_id, marcado_por, monto_fijo) VALUES (p_movimiento, v_usr, p_monto_fijo)
        ON CONFLICT (movimiento_id) DO UPDATE SET monto_fijo = EXCLUDED.monto_fijo, marcado_por = EXCLUDED.marcado_por, marcado_en = now();
    ELSE
        DELETE FROM fin.fondo_al_costo WHERE movimiento_id = p_movimiento;
    END IF;
END $function$;

-- Cambiar el monto también pone al día el borrador
DROP TRIGGER IF EXISTS tg_95_liquidacion_al_dia ON fin.fondo_al_costo;
CREATE TRIGGER tg_95_liquidacion_al_dia AFTER INSERT OR UPDATE OR DELETE ON fin.fondo_al_costo
    FOR EACH ROW EXECUTE FUNCTION fin.tg_al_costo_pone_al_dia_liquidacion();

DO $g$
DECLARE r record;
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_fondo_marcar_al_costo(bigint, boolean, numeric) FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
               FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.oid = 'fin.fn_fondo_marcar_al_costo(bigint,boolean)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_fondo_marcar_al_costo(bigint, boolean, numeric) TO %s', r.rol);
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

SELECT * FROM (
    SELECT 1 AS orden, 'entrega marcada' AS que, ops.fn_nombre_chofer(m.chofer_id) AS chofer, m.numero, m.moneda::text AS moneda, m.importe,
           a.monto_fijo, fin.fn_fondo_costo_base(m.id, m.importe, m.moneda::text, m.fecha) AS se_descuenta_en_clp
      FROM fin.fondo_al_costo a JOIN fin.movimiento_fondo_chofer m ON m.id = a.movimiento_id
    UNION ALL
    SELECT 2, 'migración 462 aplicada', NULL, NULL, NULL, NULL, NULL, NULL
) x ORDER BY orden, chofer, numero;

COMMIT;
