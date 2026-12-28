-- =====================================================================================
-- Migración 505 · Carga en Chile: orden cargada como «transferencia» que se pagó con la tarjeta de flota
-- =====================================================================================
-- Caso (23/12/2026): la OC-000088 se creó eligiendo «Transferencia» por error y el chofer pagó con la tarjeta de flota.
-- Finanzas la veía como «Transferir a la estación» (riesgo de pagarla dos veces) y la lista de órdenes decía
-- «Tarjeta de flota», porque ese texto se le pone a toda orden de Chile sin mirar cómo se paga.
--
-- Qué cambia:
--   · fin.fn_pago_carga_era_tarjeta(id): Finanzas (o TI) marca que una carga pendiente «por transferencia» se pagó con
--     la tarjeta de flota. El pendiente pasa a tarjeta y queda hecho, con la nota. No genera ningún pago.
--     Si la carga ya quedó registrada como deuda con OTRO proveedor (el de la estación), frena y avisa: eso se corrige aparte.
--   · fue.fn_ordenes_por_transferencia(): qué órdenes se pagan por transferencia (lo que dice Finanzas; si Finanzas no
--     la tiene, lo que dice la orden).
--   · fue.fn_ordenes_carga (la lista de órdenes): agrega «transferencia» a cada orden. La función de hoy queda igual,
--     con el nombre fue.fn_ordenes_carga_sin_medio. Si la lista no es como se esperaba, esa parte NO se toca y el
--     resultado lo dice.
-- No toca órdenes, cargas ni pagos. No activa RLS. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $do$
BEGIN
    IF to_regclass('fin.pago_carga') IS NULL OR to_regprocedure('fin.fn_pago_carga_tarjeta(bigint,text)') IS NULL
       OR to_regprocedure('fin.fn_exigir_finanzas()') IS NULL OR to_regprocedure('fin.fn_proveedor_de_carga(bigint,text)') IS NULL THEN
        RAISE EXCEPTION 'Migración 505: falta el aviso a Finanzas de las cargas de Chile (migración 290). No se cambió nada.';
    END IF;
END $do$;

-- ------------------------------------------------------------------ 1 · Finanzas: «se pagó con la tarjeta de flota»
CREATE OR REPLACE FUNCTION fin.fn_pago_carga_era_tarjeta(p_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_usr bigint := fin.fn_exigir_finanzas(); g fin.pago_carga%ROWTYPE; v_prov bigint; v_otro bigint; v_medio_carga text;
BEGIN
    SELECT * INTO g FROM fin.pago_carga WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'No existe' USING ERRCODE = 'P0002'; END IF;
    IF g.medio <> 'transferencia' THEN RAISE EXCEPTION 'Esta carga ya figura con la tarjeta de flota' USING ERRCODE = '22023'; END IF;
    IF g.estado <> 'pendiente' OR g.orden_pago_id IS NOT NULL THEN
        RAISE EXCEPTION 'Ya está %: no se puede cambiar', CASE WHEN g.orden_pago_id IS NOT NULL THEN 'transferida' ELSE g.estado END USING ERRCODE = '55000';
    END IF;
    v_prov := fin.fn_proveedor_de_carga(g.estacion_id, 'tarjeta');
    v_otro := fin.fn_proveedor_de_carga(g.estacion_id, 'cuenta_corriente');
    -- La carga ya registrada: si quedó como deuda con la estación y la estación es otro proveedor, no alcanza con esto
    SELECT to_jsonb(k) ->> 'medio_pago' INTO v_medio_carga
      FROM fue.orden_carga o JOIN fue.carga_combustible k ON k.id = o.carga_id WHERE o.id = g.orden_id;
    IF v_medio_carga IS NOT NULL AND v_medio_carga <> 'tarjeta' AND v_prov IS DISTINCT FROM v_otro THEN
        RAISE EXCEPTION 'La carga quedó registrada como deuda con la estación y no con la tarjeta: avisale a TI para corregirla' USING ERRCODE = '55000';
    END IF;
    UPDATE fin.pago_carga
       SET medio = 'tarjeta', proveedor_id = coalesce(v_prov, proveedor_id), estado = 'hecho', hecho_por = v_usr, hecho_en = now(),
           nota = 'Se pagó con la tarjeta de flota (la orden decía transferencia). No se transfirió nada.'
     WHERE id = p_id;
END $f$;
COMMENT ON FUNCTION fin.fn_pago_carga_era_tarjeta(bigint) IS 'Migración 505: una carga de Chile pendiente «por transferencia» que en realidad se pagó con la tarjeta de flota.';

-- ------------------------------------------------------------------ 2 · qué órdenes se pagan por transferencia
CREATE OR REPLACE FUNCTION fue.fn_ordenes_por_transferencia()
RETURNS bigint[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT coalesce(array_agg(o.id), '{}'::bigint[])
      FROM fue.orden_carga o LEFT JOIN fin.pago_carga g ON g.orden_id = o.id
     WHERE coalesce(g.medio, o.detalle ->> 'medio_pago') = 'transferencia'
$f$;
COMMENT ON FUNCTION fue.fn_ordenes_por_transferencia() IS 'Migración 505: órdenes de carga que se pagan por transferencia a la estación (manda lo que dice Finanzas).';

-- ------------------------------------------------------------------ 3 · la lista de órdenes lo muestra
DO $do$
DECLARE v_oid oid; p record; v_ret text;
BEGIN
    IF to_regprocedure('fue.fn_ordenes_carga_sin_medio(integer)') IS NULL THEN
        v_oid := to_regprocedure('fue.fn_ordenes_carga(integer)');
        IF v_oid IS NULL THEN RETURN; END IF;
        SELECT pr.proretset, pr.prorettype::regtype::text AS ret INTO p FROM pg_proc pr WHERE pr.oid = v_oid;
        IF p.proretset OR p.ret NOT IN ('json', 'jsonb') THEN RETURN; END IF;      -- no es como se esperaba: no se toca
        ALTER FUNCTION fue.fn_ordenes_carga(integer) RENAME TO fn_ordenes_carga_sin_medio;
    END IF;
    v_oid := 'fue.fn_ordenes_carga_sin_medio(integer)'::regprocedure;
    SELECT pr.prosecdef, pr.provolatile, pr.prorettype::regtype::text AS ret, pg_get_function_arguments(pr.oid) AS args
      INTO p FROM pg_proc pr WHERE pr.oid = v_oid;
    v_ret := p.ret;
    EXECUTE format($w$
        CREATE OR REPLACE FUNCTION fue.fn_ordenes_carga(%s)
        RETURNS %s
        LANGUAGE sql %s %s
        SET search_path TO 'pg_catalog', 'public', 'extensions'
        AS $f$
            -- Migración 505: la lista de siempre (fue.fn_ordenes_carga_sin_medio) + «transferencia» en cada orden
            SELECT CASE WHEN jsonb_typeof(b.j) <> 'array' THEN b.j
                        ELSE coalesce((SELECT jsonb_agg(CASE WHEN jsonb_typeof(x.e) = 'object'
                                                             THEN x.e || jsonb_build_object('transferencia', coalesce((x.e ->> 'id')::bigint = ANY (t.ids), false))
                                                             ELSE x.e END ORDER BY x.n)
                                         FROM jsonb_array_elements(b.j) WITH ORDINALITY x(e, n)), '[]'::jsonb) END::%s
              FROM (SELECT fue.fn_ordenes_carga_sin_medio($1)::jsonb AS j) b,
                   (SELECT fue.fn_ordenes_por_transferencia() AS ids) t
        $f$ $w$,
        p.args, v_ret, CASE p.provolatile WHEN 'v' THEN 'VOLATILE' ELSE 'STABLE' END,
        CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_ret);
END $do$;

-- ------------------------------------------------------------------ permisos: los mismos que las funciones hermanas
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_pago_carga_era_tarjeta(bigint)', 'fin.fn_pago_carga_tarjeta(bigint,text)'],
        ['fue.fn_ordenes_por_transferencia()', 'fue.fn_ordenes_carga_sin_medio(integer)'],
        ['fue.fn_ordenes_carga(integer)', 'fue.fn_ordenes_carga_sin_medio(integer)']] LOOP
        CONTINUE WHEN to_regprocedure(par[1]) IS NULL OR to_regprocedure(par[2]) IS NULL;
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
                  WHERE p.oid = par[2]::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', par[1], pg_get_userbyid(r.grantee));
        END LOOP;
    END LOOP;
    IF to_regprocedure('fue.fn_ordenes_carga_sin_medio(integer)') IS NULL THEN
        REVOKE ALL ON FUNCTION fue.fn_ordenes_por_transferencia() FROM PUBLIC;
    END IF;
END $g$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Resultado esperado: «migración 505 aplicada | true | true» y cuántas cargas por transferencia siguen pendientes en Finanzas.
SELECT 'migración 505 aplicada' AS resultado,
       to_regprocedure('fin.fn_pago_carga_era_tarjeta(bigint)') IS NOT NULL AS finanzas_puede_marcar_que_fue_con_tarjeta,
       to_regprocedure('fue.fn_ordenes_carga_sin_medio(integer)') IS NOT NULL AS la_lista_muestra_la_transferencia,
       (SELECT count(*) FROM fin.pago_carga WHERE medio = 'transferencia' AND estado = 'pendiente') AS transferencias_pendientes;
