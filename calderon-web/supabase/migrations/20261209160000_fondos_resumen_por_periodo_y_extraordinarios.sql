-- Migración 446 · Fondos de choferes: resumen por período, corte en lo cerrado y entregas extraordinarias
-- No cambia web.version_base. No toca los movimientos ni su contabilidad.
--
-- Pedido (09/12/2026), con la planilla de liquidación de un chofer como modelo:
--   1) De los períodos de fondo fijo ya cerrados, un resumen de lo entregado y lo devuelto (como en la planilla: cada
--      entrega con su fecha, total entregado, gastos presentados, subtotal, pesos devueltos y diferencia, por moneda).
--   2) Que la cuenta corte ahí: lo de los períodos cerrados no tiene que seguir apareciendo en la lista.
--   3) Diferenciar el fondo fijo para viajes de lo extraordinario del chofer (adelanto, pago de la visa de trabajo, del
--      pasaporte, etc.).
--
-- Cómo queda:
--   · fin.fn_fondo_periodos(chofer): cada período con movimientos, con su resumen por moneda y la lista de entregas y
--     devoluciones. La web muestra el detalle solo del período abierto; los cerrados quedan como un renglón con su resumen.
--   · Clase de cada entrega: «viaje» o «extraordinario». Se guarda APARTE (tabla fin.fondo_clase), sin tocar el movimiento,
--     para no mover su asiento ni su conciliación con el banco. Si nadie la marcó, se deduce del detalle (adelanto,
--     personal, visa, pasaporte, préstamo, residencia…). Se marca con fin.fn_fondo_marcar_clase (RRHH, Finanzas o TI).
--   · El saldo y el cierre no cambian: lo extraordinario sigue siendo plata entregada al chofer; solo se muestra separado.
-- No carga datos de ejemplo, no activa RLS. Se puede correr más de una vez.
-- Resultado esperado: «migración 446 aplicada | entregas_que_se_ven_extraordinarias | la_web_la_puede_usar = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_fondo_chofer(bigint,date,date)') IS NULL OR to_regprocedure('fin.fn_ultimo_cierre_fondo(bigint)') IS NULL
       OR to_regprocedure('fin.fn_rango_periodo(date)') IS NULL THEN
        RAISE EXCEPTION 'Faltan los fondos de choferes (migración 61 y siguientes): avisar antes de seguir';
    END IF;
END $do$;

-- 1) La clase de una entrega, aparte del movimiento
CREATE TABLE IF NOT EXISTS fin.fondo_clase (
    movimiento_id bigint PRIMARY KEY REFERENCES fin.movimiento_fondo_chofer (id),
    clase         text NOT NULL CHECK (clase IN ('viaje', 'extraordinario')),
    marcado_por   bigint,
    marcado_en    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE fin.fondo_clase IS 'Migración 446 · Si una entrega de fondo es para el viaje o es algo extraordinario del chofer (adelanto, visa, pasaporte). Solo las marcadas a mano; el resto se deduce del detalle.';

CREATE OR REPLACE FUNCTION fin.fn_fondo_clase_de(p_movimiento bigint, p_detalle text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce((SELECT c.clase FROM fin.fondo_clase c WHERE c.movimiento_id = p_movimiento),
                    CASE WHEN coalesce(p_detalle, '') ~* '\m(adelanto|personal|visa|pasaporte|pr[eé]stamo|residencia|migraci|c[eé]dula|extraordinari)' THEN 'extraordinario' ELSE 'viaje' END)
$function$;

CREATE OR REPLACE FUNCTION fin.fn_fondo_marcar_clase(p_movimiento bigint, p_clase text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_fondos();
BEGIN
    IF p_clase NOT IN ('viaje', 'extraordinario') THEN RAISE EXCEPTION 'Elegí si es fondo de viaje o extraordinario' USING ERRCODE = '22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM fin.movimiento_fondo_chofer WHERE id = p_movimiento AND tipo = 'entrega' AND eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'Solo se marca una entrega de dinero' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO fin.fondo_clase (movimiento_id, clase, marcado_por) VALUES (p_movimiento, p_clase, v_usr)
    ON CONFLICT (movimiento_id) DO UPDATE SET clase = EXCLUDED.clase, marcado_por = EXCLUDED.marcado_por, marcado_en = now();
END $function$;

-- 2) El resumen de cada período del chofer
CREATE OR REPLACE FUNCTION fin.fn_fondo_periodos(p_chofer bigint)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH m AS (
        SELECT x.*, CASE WHEN x.tipo = 'entrega' THEN fin.fn_fondo_clase_de(x.id, x.detalle) END AS clase
          FROM fin.movimiento_fondo_chofer x
         WHERE x.chofer_id = p_chofer AND x.eliminado_en IS NULL AND x.estado NOT IN ('anulado', 'rechazado')),
    por_moneda AS (
        SELECT m.periodo, m.moneda::text AS moneda,
               coalesce(sum(m.importe) FILTER (WHERE m.tipo = 'entrega' AND m.clase = 'viaje'), 0) AS entregado_viaje,
               coalesce(sum(m.importe) FILTER (WHERE m.tipo = 'entrega' AND m.clase = 'extraordinario'), 0) AS extraordinario,
               coalesce(sum(m.importe) FILTER (WHERE m.tipo = 'gasto' AND m.estado = 'aprobado'), 0) AS gastos,
               count(*) FILTER (WHERE m.tipo = 'gasto' AND m.estado = 'aprobado') AS gastos_cantidad,
               coalesce(sum(m.importe) FILTER (WHERE m.tipo = 'gasto' AND m.estado IN ('por_revisar', 'apelado')), 0) AS por_revisar,
               coalesce(sum(m.importe) FILTER (WHERE m.tipo = 'devolucion'), 0) AS devuelto,
               sum(m.importe) FILTER (WHERE m.tipo = 'cierre') AS cierre
          FROM m GROUP BY m.periodo, m.moneda),
    per AS (SELECT DISTINCT periodo FROM m)
    SELECT jsonb_build_object(
        'ultimo_cierre', fin.fn_ultimo_cierre_fondo(p_chofer),
        'periodos', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'periodo', p.periodo,
            'desde', (SELECT r.desde FROM fin.fn_rango_periodo(p.periodo) r), 'hasta', (SELECT r.hasta FROM fin.fn_rango_periodo(p.periodo) r),
            'cerrado', coalesce(p.periodo <= fin.fn_ultimo_cierre_fondo(p_chofer), false),
            'monedas', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                            'moneda', q.moneda, 'entregado_viaje', q.entregado_viaje, 'extraordinario', q.extraordinario,
                            'gastos', q.gastos, 'gastos_cantidad', q.gastos_cantidad, 'por_revisar', q.por_revisar, 'devuelto', q.devuelto,
                            -- como en la planilla: entregado − gastos presentados = subtotal; menos lo devuelto = diferencia
                            'subtotal', q.entregado_viaje - q.gastos, 'diferencia', q.entregado_viaje - q.gastos - q.devuelto,
                            'cierre', q.cierre) ORDER BY q.moneda), '[]')
                          FROM por_moneda q WHERE q.periodo = p.periodo
                           AND (q.entregado_viaje <> 0 OR q.extraordinario <> 0 OR q.gastos <> 0 OR q.devuelto <> 0 OR q.por_revisar <> 0 OR coalesce(q.cierre, 0) <> 0)),
            'entregas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'numero', e.numero, 'fecha', e.fecha, 'moneda', e.moneda, 'importe', e.importe,
                                                                     'detalle', e.detalle, 'clase', e.clase) ORDER BY e.fecha, e.id), '[]')
                           FROM m e WHERE e.periodo = p.periodo AND e.tipo = 'entrega'),
            'devoluciones', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'numero', e.numero, 'fecha', e.fecha, 'moneda', e.moneda, 'importe', e.importe,
                                                                         'detalle', e.detalle) ORDER BY e.fecha, e.id), '[]')
                               FROM m e WHERE e.periodo = p.periodo AND e.tipo = 'devolucion'))
            ORDER BY p.periodo DESC) FROM per p), '[]'))
$function$;

-- 3) Permisos: leer como la cuenta del fondo; marcar como entregar dinero
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_fondo_periodos(bigint)', 'fin.fn_fondo_chofer(bigint,date,date)'],
        ['fin.fn_fondo_clase_de(bigint,text)', 'fin.fn_fondo_chofer(bigint,date,date)'],
        ['fin.fn_fondo_marcar_clase(bigint,text)', 'fin.fn_anular_movimiento_fondo(bigint,text)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x WHERE c.oid = 'fin.movimiento_fondo_chofer'::regclass LOOP
        EXECUTE format('GRANT %s ON fin.fondo_clase TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- 4) Control (no toca datos)
DO $t$
BEGIN
    IF fin.fn_fondo_clase_de(NULL, 'Hay que revisar el peaje') <> 'viaje' OR fin.fn_fondo_clase_de(NULL, 'FF Chofer PF-000058: Gastos personales') <> 'extraordinario' OR fin.fn_fondo_clase_de(NULL, 'Viaje a Bs As') <> 'viaje' THEN
        RAISE EXCEPTION 'Migración 446: la clase que se deduce del detalle no es la esperada';
    END IF;
    IF jsonb_typeof(fin.fn_fondo_periodos(-1) -> 'periodos') <> 'array' THEN RAISE EXCEPTION 'Migración 446: el resumen no devuelve la lista de períodos'; END IF;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 446 aplicada' AS resultado,
       (SELECT count(*) FROM fin.movimiento_fondo_chofer m WHERE m.tipo = 'entrega' AND m.eliminado_en IS NULL AND m.estado = 'registrado'
          AND fin.fn_fondo_clase_de(m.id, m.detalle) = 'extraordinario') AS entregas_que_se_ven_extraordinarias,
       has_function_privilege('tc_app', 'fin.fn_fondo_periodos(bigint)', 'EXECUTE') AS la_web_la_puede_usar;

COMMIT;
