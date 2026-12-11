-- Migración 461 · Liquidación: se descuenta «por lo que salió del banco» solo la entrega que se marca (el pasaporte), no todo lo extraordinario
-- No cambia web.version_base. Necesita la 460.
--
-- Pedido (11/12/2026): «no es con todos los costos extraordinarios, es solo con ese, que se usó para el pasaporte».
-- La 460 pasaba a CLP, por lo que salió del banco, TODAS las entregas extraordinarias en otra moneda. Estaba de más.
--
-- Qué cambia:
--   · Todo el fondo en otra moneda vuelve al valor que fija Gerencia (cada ARS 1.000 = CLP 1.250), también los adelantos.
--   · La excepción es entrega por entrega: solo las que están marcadas «se descuenta por lo que salió del banco».
--   · Esta migración marca las entregas extraordinarias en otra moneda que dicen «pasaporte» en el detalle. Ninguna más.
--   · Para marcar o desmarcar otra: select fin.fn_fondo_marcar_al_costo(<id de la entrega>, true o false);  (RRHH, Finanzas o TI)
-- Pone al día los borradores. Las aprobadas y pagadas no cambian. No activa RLS. Se puede correr más de una vez.
-- Resultado: las entregas que quedaron marcadas y cómo queda el fondo de cada borrador que cambió.

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_liq_fondo_a_base(numeric,text,date,numeric,numeric)') IS NULL
       OR to_regprocedure('fin.fn_fondo_es_extraordinario(bigint,text,text,text)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 460: correrla primero';
    END IF;
END $do$;

CREATE TABLE IF NOT EXISTS fin.fondo_al_costo (
    movimiento_id bigint PRIMARY KEY REFERENCES fin.movimiento_fondo_chofer(id),
    marcado_por   bigint,
    marcado_en    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE fin.fondo_al_costo IS 'Entregas del fondo que en la liquidación se descuentan por lo que salió del banco (no por el valor de Gerencia). Migración 461.';

CREATE TEMP TABLE _antes461 ON COMMIT DROP AS
SELECT l.id, l.numero, l.chofer_id, l.periodo, (fin.fn_liq_fondo_de(l.chofer_id, l.periodo) ->> 'fondo_base')::numeric AS antes
  FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL;

-- La usa la cuenta de la 460. Desde la 461 el nombre queda corto: ya no alcanza con ser extraordinaria,
-- tiene que estar marcada «por lo que salió del banco».
CREATE OR REPLACE FUNCTION fin.fn_fondo_es_extraordinario(p_id bigint, p_tipo text, p_estado text, p_detalle text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT p_tipo = 'entrega' AND p_estado = 'registrado' AND EXISTS (SELECT 1 FROM fin.fondo_al_costo a WHERE a.movimiento_id = p_id)
$function$;

CREATE OR REPLACE FUNCTION fin.fn_fondo_marcar_al_costo(p_movimiento bigint, p_marcar boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_fondos();
BEGIN
    IF NOT EXISTS (SELECT 1 FROM fin.movimiento_fondo_chofer WHERE id = p_movimiento AND tipo = 'entrega' AND eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'Solo se marca una entrega de dinero' USING ERRCODE = 'P0002';
    END IF;
    IF coalesce(p_marcar, false) THEN
        INSERT INTO fin.fondo_al_costo (movimiento_id, marcado_por) VALUES (p_movimiento, v_usr) ON CONFLICT (movimiento_id) DO NOTHING;
    ELSE
        DELETE FROM fin.fondo_al_costo WHERE movimiento_id = p_movimiento;
    END IF;
END $function$;

CREATE OR REPLACE FUNCTION fin.tg_al_costo_pone_al_dia_liquidacion()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r record;
BEGIN
    BEGIN
        SELECT m.chofer_id, m.periodo INTO r FROM fin.movimiento_fondo_chofer m
         WHERE m.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.movimiento_id ELSE NEW.movimiento_id END;
        IF FOUND THEN PERFORM fin.fn_liq_poner_al_dia(r.chofer_id, r.periodo, false); END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'No se pudo poner al día la liquidación: %', SQLERRM;
    END;
    RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION fin.tg_al_costo_pone_al_dia_liquidacion() FROM PUBLIC;
DROP TRIGGER IF EXISTS tg_95_liquidacion_al_dia ON fin.fondo_al_costo;
CREATE TRIGGER tg_95_liquidacion_al_dia AFTER INSERT OR DELETE ON fin.fondo_al_costo
    FOR EACH ROW EXECUTE FUNCTION fin.tg_al_costo_pone_al_dia_liquidacion();

DO $g$
DECLARE r record;
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_fondo_marcar_al_costo(bigint, boolean) FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
               FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.oid = 'fin.fn_fondo_marcar_clase(bigint,text)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_fondo_marcar_al_costo(bigint, boolean) TO %s', r.rol);
    END LOOP;
    -- la tabla, con los mismos permisos que la de clases
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(c.relacl) x WHERE c.oid = 'fin.fondo_clase'::regclass LOOP
        EXECUTE format('GRANT %s ON fin.fondo_al_costo TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- Las del pasaporte: extraordinarias, en otra moneda, vigentes
INSERT INTO fin.fondo_al_costo (movimiento_id)
SELECT m.id FROM fin.movimiento_fondo_chofer m
 WHERE m.tipo = 'entrega' AND m.estado = 'registrado' AND m.eliminado_en IS NULL AND m.moneda::text <> ref.fn_moneda_base()
   AND coalesce(m.detalle, '') ~* 'pasaporte' AND fin.fn_fondo_clase_de(m.id, m.detalle) = 'extraordinario'
ON CONFLICT (movimiento_id) DO NOTHING;

-- Poner al día todos los borradores (los que la 460 había cambiado vuelven al valor de Gerencia)
DO $t$
DECLARE r record;
BEGIN
    FOR r IN SELECT DISTINCT chofer_id, periodo FROM _antes461 LOOP
        PERFORM fin.fn_liq_poner_al_dia(r.chofer_id, r.periodo, false);
    END LOOP;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT * FROM (
    SELECT 1 AS orden, 'entrega marcada' AS que, ops.fn_nombre_chofer(m.chofer_id) AS chofer, m.numero AS numero, m.id AS id_entrega, m.fecha, m.detalle,
           m.moneda::text AS moneda, m.importe, fin.fn_fondo_costo_base(m.id, m.importe, m.moneda::text, m.fecha) AS se_descuenta_en_clp,
           NULL::numeric AS fondo_antes, NULL::numeric AS fondo_ahora
      FROM fin.fondo_al_costo a JOIN fin.movimiento_fondo_chofer m ON m.id = a.movimiento_id
    UNION ALL
    SELECT 2, 'borrador que cambió', ops.fn_nombre_chofer(a.chofer_id), a.numero, NULL, a.periodo, NULL, NULL, NULL, NULL, a.antes, f.ahora
      FROM _antes461 a CROSS JOIN LATERAL (SELECT (fin.fn_liq_fondo_de(a.chofer_id, a.periodo) ->> 'fondo_base')::numeric AS ahora) f
     WHERE a.antes IS DISTINCT FROM f.ahora
    UNION ALL
    SELECT 3, 'migración 461 aplicada', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
) x ORDER BY orden, chofer, fecha;

COMMIT;
