-- Migración 465 · Liquidación: pasar el «Exceso de ralentí» a la liquidación siguiente (o devolverlo)
-- No cambia web.version_base. Necesita la 453 (ralentí en la liquidación de su mes).
--
-- Pedido (11/12/2026): «no me deja mover el ralentí y el combustible a descontar de período de liquidación».
-- El combustible ya se puede pasar (migración 452). Para el ralentí no había forma: esto la agrega, igual que la 452.
--
-- Qué cambia:
--   · fin.cierre_ralenti_liquidacion: en qué período se descuenta un cierre de ralentí cuando no es el que le toca.
--   · fin.fn_ralenti_pasar(cierre, sentido, motivo): lo pasa a la liquidación siguiente («siguiente») o lo devuelve
--     («anterior», nunca antes de su período original; como mucho tres meses adelante). Con motivo. Solo si las dos
--     liquidaciones (la que lo pierde y la que lo recibe) no están cerradas ni pagadas. RRHH, Finanzas, Gerencia o TI.
--   · fin.fn_ralenti_de_liquidacion(liquidación): los cierres de ralentí que se descuentan en esa liquidación (para la web).
--   · La regla de la 453 (fin.fn_ralenti_en_periodo) respeta ese cambio. Los borradores se ponen al día solos.
-- El cierre de ralentí no se toca (litros, precio, importe): solo cambia en qué liquidación se descuenta.
-- No toca datos. No activa RLS. Se puede correr más de una vez.
-- Resultado: «migración 465 aplicada», si la web la puede usar y si está corrida la 452 (la del combustible).

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_ralenti_en_periodo(bigint,date,timestamptz,date,timestamptz,timestamptz)') IS NULL
       OR to_regprocedure('fin.fn_liq_poner_al_dia_ralenti(bigint,date)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 453 (ralentí en la liquidación de su mes): correrla primero';
    END IF;
END $do$;

CREATE TABLE IF NOT EXISTS fin.cierre_ralenti_liquidacion (
    cierre_id  bigint PRIMARY KEY REFERENCES fue.cierre_ralenti (id),
    periodo    date NOT NULL CHECK (periodo = date_trunc('month', periodo)::date),
    motivo     text NOT NULL,
    pasado_por bigint,
    pasado_en  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE fin.cierre_ralenti_liquidacion IS 'Migración 465 · En qué período de liquidación se descuenta un cierre de ralentí cuando se pasó a mano a otra liquidación.';

-- El período que le toca a un cierre de ralentí sin que nadie lo mueva (la regla de la 453)
CREATE OR REPLACE FUNCTION fin.fn_ralenti_periodo_original(p_chofer bigint, p_mes date, p_creado timestamptz)
RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE
        WHEN date_trunc('month', p_mes)::date < coalesce((SELECT (valor #>> '{}')::date FROM ref.parametro WHERE codigo = 'fin.liq_ralenti_por_mes_desde' AND eliminado_en IS NULL), 'infinity'::date)
            THEN fin.fn_periodo_de((p_creado AT TIME ZONE 'America/Argentina/Mendoza')::date)
        WHEN EXISTS (SELECT 1 FROM fin.liquidacion_mensual l
                      WHERE l.chofer_id = p_chofer AND l.periodo = date_trunc('month', p_mes)::date AND l.estado IN ('aprobada', 'pagada')
                        AND l.eliminado_en IS NULL AND l.aprobada_en IS NOT NULL AND l.aprobada_en < p_creado)
            THEN (date_trunc('month', p_mes) + interval '1 month')::date
        ELSE date_trunc('month', p_mes)::date
    END
$function$;

-- ¿Este cierre de ralentí se descuenta en este período? (la de la 453; ahora primero mira si se pasó a mano)
CREATE OR REPLACE FUNCTION fin.fn_ralenti_en_periodo(p_chofer bigint, p_mes date, p_creado timestamptz, p_periodo date, p_desde timestamptz, p_hasta timestamptz)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT coalesce(
        (SELECT x.periodo = p_periodo
           FROM fin.cierre_ralenti_liquidacion x JOIN fue.cierre_ralenti k ON k.id = x.cierre_id
          WHERE k.chofer_id = p_chofer AND k.mes = p_mes AND k.creado_en = p_creado AND k.eliminado_en IS NULL
          LIMIT 1),
        CASE
        WHEN date_trunc('month', p_mes)::date < coalesce((SELECT (valor #>> '{}')::date FROM ref.parametro WHERE codigo = 'fin.liq_ralenti_por_mes_desde' AND eliminado_en IS NULL), 'infinity'::date)
            THEN p_creado >= p_desde AND p_creado < p_hasta
        -- la liquidación de su mes; si ya estaba cerrada cuando se hizo el cierre, la siguiente
        WHEN EXISTS (SELECT 1 FROM fin.liquidacion_mensual l
                      WHERE l.chofer_id = p_chofer AND l.periodo = date_trunc('month', p_mes)::date AND l.estado IN ('aprobada', 'pagada')
                        AND l.eliminado_en IS NULL AND l.aprobada_en IS NOT NULL AND l.aprobada_en < p_creado)
            THEN p_periodo = (date_trunc('month', p_mes) + interval '1 month')::date
        ELSE p_periodo = date_trunc('month', p_mes)::date
        END)
$function$;

-- Lo que ve la web: los cierres de ralentí que se descuentan en una liquidación
CREATE OR REPLACE FUNCTION fin.fn_ralenti_de_liquidacion(p_liq bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l fin.liquidacion_mensual%ROWTYPE; r record; v_desde timestamptz; v_hasta timestamptz; v jsonb;
BEGIN
    IF aud.fn_usuario_actual() IS NULL THEN RAISE EXCEPTION 'Iniciá sesión' USING ERRCODE = '42501'; END IF;
    SELECT * INTO l FROM fin.liquidacion_mensual WHERE id = p_liq AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'La liquidación no existe' USING ERRCODE = 'P0002'; END IF;
    SELECT * INTO r FROM fin.fn_rango_periodo(l.periodo);
    v_desde := r.desde::timestamp AT TIME ZONE 'America/Argentina/Mendoza';
    v_hasta := (r.hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Mendoza';
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', k.id, 'numero', k.numero || ' (' || to_char(k.mes, 'MM/YYYY') || ')', 'litros', k.exceso_l,
               'importe', round(ops.fn_a_moneda_base(k.importe, k.moneda, r.hasta), 2),
               'periodo_original', fin.fn_ralenti_periodo_original(k.chofer_id, k.mes, k.creado_en),
               'pasado', x.cierre_id IS NOT NULL, 'motivo', x.motivo) ORDER BY k.mes, k.id), '[]'::jsonb)
      INTO v
      FROM fue.cierre_ralenti k
      LEFT JOIN fin.cierre_ralenti_liquidacion x ON x.cierre_id = k.id
     WHERE k.chofer_id = l.chofer_id AND k.estado = 'cerrado' AND k.eliminado_en IS NULL AND coalesce(k.importe, 0) > 0
       AND fin.fn_ralenti_en_periodo(k.chofer_id, k.mes, k.creado_en, l.periodo, v_desde, v_hasta);
    RETURN jsonb_build_object('liquidacion', l.id, 'periodo', l.periodo, 'se_puede_cambiar', l.estado = 'borrador', 'cierres', v);
END $function$;

-- Pasarlo a la liquidación siguiente o devolverlo
CREATE OR REPLACE FUNCTION fin.fn_ralenti_pasar(p_cierre bigint, p_sentido text, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_rol_liq(ARRAY['rrhh','finanzas','gerencia','ti'], 'El ralentí a descontar lo cambian RRHH, Finanzas, Gerencia o TI');
    k fue.cierre_ralenti%ROWTYPE; v_orig date; v_hoy date; v_nuevo date; v_mal text;
BEGIN
    SELECT * INTO k FROM fue.cierre_ralenti WHERE id = p_cierre AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'El cierre de ralentí no existe' USING ERRCODE = 'P0002'; END IF;
    IF k.estado <> 'cerrado' OR coalesce(k.importe, 0) <= 0 THEN
        RAISE EXCEPTION '% no tiene ralentí a descontar', k.numero USING ERRCODE = '55000';
    END IF;
    IF p_sentido IS NULL OR p_sentido NOT IN ('siguiente', 'anterior') THEN
        RAISE EXCEPTION 'Elegí si pasa a la liquidación siguiente o vuelve a la anterior' USING ERRCODE = '22023';
    END IF;
    IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'Escribí por qué (por ejemplo: se descuenta el mes que viene)' USING ERRCODE = '22023'; END IF;
    v_orig := fin.fn_ralenti_periodo_original(k.chofer_id, k.mes, k.creado_en);
    v_hoy := coalesce((SELECT x.periodo FROM fin.cierre_ralenti_liquidacion x WHERE x.cierre_id = k.id), v_orig);
    v_nuevo := (v_hoy + CASE p_sentido WHEN 'siguiente' THEN interval '1 month' ELSE interval '-1 month' END)::date;
    IF v_nuevo < v_orig THEN
        RAISE EXCEPTION '% ya está en su período original (%): no puede ir más atrás', k.numero, to_char(v_orig, 'MM/YYYY') USING ERRCODE = '55000';
    END IF;
    IF v_nuevo > (v_orig + interval '3 months')::date THEN
        RAISE EXCEPTION '% ya se pasó tres veces: no puede ir más adelante', k.numero USING ERRCODE = '55000';
    END IF;
    SELECT string_agg(l.numero || ' (' || to_char(l.periodo, 'MM/YYYY') || ', ' || l.estado || ')', ', ') INTO v_mal
      FROM fin.liquidacion_mensual l
     WHERE l.chofer_id = k.chofer_id AND l.periodo IN (v_hoy, v_nuevo) AND l.estado IN ('aprobada', 'pagada') AND l.eliminado_en IS NULL;
    IF v_mal IS NOT NULL THEN
        RAISE EXCEPTION 'No se puede: % ya está cerrada. Reabrila primero', v_mal USING ERRCODE = '55000';
    END IF;
    IF v_nuevo = v_orig THEN
        DELETE FROM fin.cierre_ralenti_liquidacion WHERE cierre_id = k.id;
    ELSE
        INSERT INTO fin.cierre_ralenti_liquidacion (cierre_id, periodo, motivo, pasado_por) VALUES (k.id, v_nuevo, left(btrim(p_motivo), 300), v_usr)
        ON CONFLICT (cierre_id) DO UPDATE SET periodo = EXCLUDED.periodo, motivo = EXCLUDED.motivo, pasado_por = EXCLUDED.pasado_por, pasado_en = now();
    END IF;
    PERFORM fin.fn_liq_poner_al_dia_ralenti(k.chofer_id, least(v_hoy, v_nuevo));
    RETURN jsonb_build_object('cierre', k.numero, 'de', v_hoy, 'a', v_nuevo);
END $function$;

-- Permisos
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_ralenti_periodo_original(bigint,date,timestamptz)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_ralenti_en_periodo(bigint,date,timestamptz,date,timestamptz,timestamptz)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_ralenti_de_liquidacion(bigint)', 'fin.fn_resumen_liquidacion(date)'],
        ['fin.fn_ralenti_pasar(bigint,text,text)', 'fin.fn_guardar_valores_gerencia(date,numeric,numeric)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x WHERE c.oid = 'fin.liquidacion_valor_gerencia'::regclass LOOP
        EXECUTE format('GRANT %s ON fin.cierre_ralenti_liquidacion TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- Control (no guarda nada)
DO $t$
BEGIN
    IF jsonb_typeof(fin.fn_resumen_liquidacion(DATE '2026-11-01') -> 'choferes') <> 'array' THEN
        RAISE EXCEPTION 'Migración 465: el resumen para liquidar dejó de funcionar';
    END IF;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 465 aplicada' AS resultado,
       CASE WHEN to_regrole('tc_app') IS NULL THEN 'no existe el rol tc_app'
            WHEN has_function_privilege('tc_app', 'fin.fn_ralenti_pasar(bigint,text,text)', 'EXECUTE')
             AND has_function_privilege('tc_app', 'fin.fn_ralenti_de_liquidacion(bigint)', 'EXECUTE') THEN 'sí' ELSE 'NO: avisar' END AS la_web_puede_pasar_el_ralenti,
       CASE WHEN to_regprocedure('fin.fn_combustible_pasar(bigint,text,text)') IS NULL THEN 'NO: falta correr la migración 452'
            WHEN has_function_privilege('tc_app', 'fin.fn_combustible_pasar(bigint,text,text)', 'EXECUTE')
             AND has_function_privilege('tc_app', 'fin.fn_combustible_de_liquidacion(bigint)', 'EXECUTE') THEN 'sí' ELSE 'NO: avisar' END AS la_web_puede_pasar_el_combustible;

COMMIT;
