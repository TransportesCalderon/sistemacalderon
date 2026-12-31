-- Pedidos de dinero del chofer: el análisis de Iris cuenta también la liquidación del mes anterior que falta pagar.
-- Necesita la 386. No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Pedido (31/12/2026), con el PF-000242: «no está mal el comentario, pero no tiene en cuenta que tiene una liquidación
-- pendiente de abonar (diciembre)». Al empezar un período lo generado son pocos días y casi todos quedaban «pasados».
--   · fin.fn_liq_sin_pagar_de(chofer, período): lo que falta pagarle de la liquidación de ese período.
--       cerrada → el monto a transferir · en preparación con el bono del estudio → el monto a transferir de hoy
--       en preparación sin el bono → estimado: haberes − el % de cargas (fin.ff_tope_descuento_pct) − descuentos.
--     Si el fondo de ese período no está cerrado, no se resta acá: ya está en «sin rendir» (no se cuenta dos veces).
--   · fin.fn_tope_sumar_pendiente(análisis, chofer): suma eso a lo generado en mano y rehace el veredicto.
--   · Lo usan el cálculo al pedir (y el freno al chofer), y los pedidos abiertos, siempre con lo que falta pagar HOY: si
--     mientras tanto se paga la liquidación, deja de contar.
-- Solo mira el período anterior al que corre. Resultado esperado: «aplicada» y cuántos choferes cambian.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $r$
BEGIN
    IF to_regprocedure('fin.fn_tope_fondo_calcular(bigint,text,numeric,bigint)') IS NULL OR to_regprocedure('fin.fn_analisis_de_pedidos()') IS NULL
       OR to_regprocedure('fin.fn_mi_tope_fondo(text,numeric)') IS NULL OR to_regprocedure('fin.fn_calculo_legal(bigint)') IS NULL
       OR to_regprocedure('fin.fn_liq_fondo_de(bigint,date)') IS NULL THEN
        RAISE EXCEPTION 'Faltan el tope de pedidos (386) o las liquidaciones (451): avisame antes de seguir';
    END IF;
    IF to_regprocedure('fin.fn_tope_fondo_calcular_periodo(bigint,text,numeric,bigint)') IS NULL THEN
        ALTER FUNCTION fin.fn_tope_fondo_calcular(bigint, text, numeric, bigint) RENAME TO fn_tope_fondo_calcular_periodo;
    END IF;
    IF to_regprocedure('fin.fn_mi_tope_fondo_periodo(text,numeric)') IS NULL THEN
        ALTER FUNCTION fin.fn_mi_tope_fondo(text, numeric) RENAME TO fn_mi_tope_fondo_periodo;
    END IF;
END $r$;

CREATE OR REPLACE FUNCTION fin.fn_liq_sin_pagar_de(p_chofer bigint, p_periodo date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l fin.liquidacion_mensual%ROWTYPE; v_bono boolean; v_imp numeric; v_est boolean := false; v_reint numeric; v_fondo numeric := 0; v_tc numeric;
        v_pct numeric := least(greatest(ref.fn_parametro_num('fin.ff_tope_descuento_pct', 20), 0), 90);
BEGIN
    SELECT * INTO l FROM fin.liquidacion_mensual
     WHERE chofer_id = p_chofer AND periodo = p_periodo AND estado IN ('borrador', 'aprobada') AND eliminado_en IS NULL
     ORDER BY (estado = 'aprobada') DESC, id DESC LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_bono := EXISTS (SELECT 1 FROM fin.liquidacion_legal WHERE liquidacion_id = l.id AND eliminado_en IS NULL AND col_liquido IS NOT NULL);
    IF l.estado = 'aprobada' OR v_bono THEN
        v_imp := (fin.fn_calculo_legal(l.id) ->> 'a_pagar')::numeric;
        IF v_imp IS NULL AND l.estado = 'aprobada' THEN v_imp := l.neto; END IF;
    END IF;
    IF v_imp IS NULL THEN
        SELECT coalesce(sum(importe), 0) INTO v_reint FROM fin.liquidacion_renglon
         WHERE liquidacion_id = l.id AND codigo = 'REINTEGRO' AND tipo <> 'descuento' AND eliminado_en IS NULL;
        v_imp := (coalesce(l.remunerativo, 0) + coalesce(l.no_remunerativo, 0) - v_reint) * (100 - v_pct) / 100 + v_reint - coalesce(l.descuentos, 0);
        v_est := true;
    END IF;
    -- El fondo que la liquidación descuenta y que todavía figura «sin rendir» (moneda sin cierre en ese período): se vuelve a sumar
    IF EXISTS (SELECT 1 FROM fin.liquidacion_renglon WHERE liquidacion_id = l.id AND origen = 'sistema' AND codigo IN ('FONDO', 'REINTEGRO') AND eliminado_en IS NULL) THEN
        SELECT coalesce(sum((f.value ->> 'saldo_base')::numeric), 0) INTO v_fondo
          FROM jsonb_array_elements(fin.fn_liq_fondo_de(p_chofer, l.periodo) -> 'fondo') f
         WHERE NOT EXISTS (SELECT 1 FROM fin.movimiento_fondo_chofer m
                            WHERE m.chofer_id = p_chofer AND m.periodo = l.periodo AND m.tipo = 'cierre' AND m.estado = 'registrado'
                              AND m.eliminado_en IS NULL AND m.moneda::text = f.value ->> 'moneda');
    END IF;
    v_tc := CASE WHEN l.moneda = 'CLP' THEN 1 ELSE fin.fn_tc_clp_o_null(l.moneda::text, mae.fn_hoy()) END;
    IF v_tc IS NULL THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('liquidacion_id', l.id, 'numero', l.numero, 'periodo', l.periodo, 'estado', l.estado, 'estimado', v_est,
                              'importe_clp', round((v_imp + v_fondo) * v_tc), 'fondo_ya_en_sin_rendir_clp', round(v_fondo * v_tc));
END $function$;
COMMENT ON FUNCTION fin.fn_liq_sin_pagar_de(bigint, date) IS '31/12/2026: lo que falta pagarle al chofer de la liquidación de un período (cerrada o en preparación). Interna.';

CREATE OR REPLACE FUNCTION fin.fn_tope_sumar_pendiente(p_analisis jsonb, p_chofer bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE a jsonb := p_analisis; p jsonb; v_pend numeric; v_per numeric; v_tot numeric; v_comp numeric; v_sin numeric; v_abi numeric; v_pide numeric; v_aviso numeric;
        v_estado text; v_texto text; v_mes text; v_de text;
        m constant text[] := ARRAY['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
BEGIN
    IF a IS NULL OR jsonb_typeof(a) <> 'object' OR (a ->> 'periodo') IS NULL THEN RETURN a; END IF;
    v_per := coalesce((a ->> 'en_mano_periodo')::numeric, (a ->> 'en_mano')::numeric, 0);
    p := fin.fn_liq_sin_pagar_de(p_chofer, ((a ->> 'periodo')::date - interval '1 month')::date);
    v_pend := coalesce((p ->> 'importe_clp')::numeric, 0);
    -- Sin nada pendiente (y sin haberlo sumado antes), queda el análisis de siempre
    IF v_pend = 0 AND NOT a ? 'en_mano_periodo' THEN RETURN a; END IF;
    v_tot := v_per + v_pend;
    v_sin := coalesce((a ->> 'sin_rendir_clp')::numeric, 0); v_abi := coalesce((a ->> 'pedidos_abiertos_clp')::numeric, 0);
    v_pide := coalesce((a #>> '{pide,clp}')::numeric, 0); v_comp := v_sin + v_abi + v_pide; v_aviso := coalesce((a ->> 'aviso_pct')::numeric, 80);
    v_estado := CASE WHEN v_per <= 0 AND v_pend = 0 THEN 'sin_datos'
                     WHEN v_comp > v_tot THEN 'pasado'
                     WHEN v_comp >= v_tot * v_aviso / 100 THEN 'cerca' ELSE 'ok' END;
    v_mes := m[extract(month FROM coalesce((p ->> 'periodo')::date, (a ->> 'periodo')::date))::integer];
    v_de := format('%s CLP en mano', translate(to_char(greatest(v_tot, 0), 'FM999,999,999,990'), ',', '.'))
         || CASE WHEN v_pend <> 0 THEN format(': %s de lo que va del período y %s de la liquidación de %s, %s',
                      translate(to_char(v_per, 'FM999,999,999,990'), ',', '.'), translate(to_char(v_pend, 'FM999,999,999,990'), ',', '.'), v_mes,
                      CASE WHEN p ->> 'estado' = 'aprobada' THEN 'cerrada y sin pagar' WHEN (p ->> 'estimado')::boolean THEN 'en preparación, estimado' ELSE 'en preparación' END)
                 ELSE '' END;
    v_texto := CASE v_estado
        WHEN 'sin_datos' THEN a ->> 'texto'
        WHEN 'pasado' THEN format('Pasado del límite: tiene %s CLP sin rendir%s%s y le queda por cobrar %s. No puede pedir más hasta rendir sus gastos.',
            translate(to_char(v_sin, 'FM999,999,999,990'), ',', '.'),
            CASE WHEN v_abi > 0 THEN ', ' || translate(to_char(v_abi, 'FM999,999,999,990'), ',', '.') || ' CLP en otros pedidos' ELSE '' END,
            CASE WHEN v_pide > 0 THEN ', pide ' || translate(to_char(v_pide, 'FM999,999,999,990'), ',', '.') || ' CLP' ELSE '' END, v_de)
        ELSE format('%s: lo sin rendir%s es el %s %% de lo que le queda por cobrar (%s).%s',
            CASE WHEN v_estado = 'cerca' THEN 'Está llegando al límite' ELSE 'Dentro del límite' END,
            CASE WHEN v_pide > 0 THEN ' más lo que pide' ELSE '' END,
            CASE WHEN v_tot > 0 THEN round(greatest(v_comp, 0) / v_tot * 100)::text ELSE '0' END, v_de,
            CASE WHEN v_estado = 'cerca' THEN ' Que rinda sus gastos antes del próximo pedido.' ELSE '' END) END;
    RETURN a || jsonb_build_object(
        'estado', v_estado, 'texto', v_texto, 'en_mano_periodo', v_per, 'en_mano', v_tot, 'liquidacion_sin_pagar', CASE WHEN v_pend <> 0 THEN p END,
        'comprometido_clp', v_comp, 'margen_clp', v_tot - v_comp,
        'usado_pct', CASE WHEN v_tot > 0 THEN round(greatest(v_comp, 0) / v_tot * 100) END,
        'puede_pedir_hasta_clp', greatest(v_tot - v_sin - v_abi, 0));
END $function$;
COMMENT ON FUNCTION fin.fn_tope_sumar_pendiente(jsonb, bigint) IS '31/12/2026: suma al análisis del tope la liquidación del período anterior sin pagar (la de hoy). Interna.';

CREATE OR REPLACE FUNCTION fin.fn_tope_fondo_calcular(p_chofer bigint, p_moneda text DEFAULT NULL, p_importe numeric DEFAULT 0, p_excluir bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT fin.fn_tope_sumar_pendiente(fin.fn_tope_fondo_calcular_periodo(p_chofer, p_moneda, p_importe, p_excluir), p_chofer) $function$;

-- El chofer: el mismo texto de siempre, aclarando que cuenta la liquidación sin pagar
CREATE OR REPLACE FUNCTION fin.fn_mi_tope_fondo(p_moneda text DEFAULT NULL, p_importe numeric DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE a jsonb := fin.fn_mi_tope_fondo_periodo(p_moneda, p_importe);
BEGIN
    IF a IS NULL OR coalesce(jsonb_typeof(a -> 'liquidacion_sin_pagar'), 'null') = 'null' OR (a ->> 'texto_chofer') IS NULL THEN RETURN a; END IF;
    RETURN a || jsonb_build_object('texto_chofer', (a ->> 'texto_chofer') || ' Ya cuenta tu liquidación del mes anterior, que falta pagar.');
END $function$;

-- Los pedidos abiertos: el análisis guardado, con lo que falta pagar hoy
CREATE OR REPLACE FUNCTION fin.fn_analisis_de_pedidos()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    IF NOT (fin.fn_puedo_aprobar_fondos() OR fin.fn_puedo_depositar_fondos() OR fin.fn_puedo_pedir_fondos()
            OR EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = aud.fn_usuario_actual() AND rol_codigo IN ('gerencia', 'auditor'))) THEN
        RAISE EXCEPTION 'No tenés acceso a los pedidos de FF Chofer' USING ERRCODE = '42501';
    END IF;
    RETURN coalesce((SELECT jsonb_object_agg(p.id::text, fin.fn_tope_sumar_pendiente(p.analisis, p.chofer_id)) FROM fin.pedido_fondo p
                      WHERE p.estado IN ('solicitado', 'pendiente', 'aprobado') AND p.analisis IS NOT NULL), '{}'::jsonb);
END $function$;

-- Permisos: las internas, a nadie; la del chofer, los que tenía (fn_analisis_de_pedidos conserva los suyos)
DO $p$
DECLARE a record; f text; v_acl aclitem[];
BEGIN
    FOREACH f IN ARRAY ARRAY['fin.fn_liq_sin_pagar_de(bigint,date)', 'fin.fn_tope_sumar_pendiente(jsonb,bigint)',
                             'fin.fn_tope_fondo_calcular(bigint,text,numeric,bigint)', 'fin.fn_mi_tope_fondo(text,numeric)'] LOOP
        EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC';
        FOR a IN SELECT x.rolname FROM pg_roles x WHERE x.rolname LIKE 'tc\_%' OR x.rolname IN ('authenticated', 'anon') LOOP
            EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM ' || quote_ident(a.rolname);
        END LOOP;
    END LOOP;
    SELECT proacl INTO v_acl FROM pg_proc WHERE oid = 'fin.fn_mi_tope_fondo_periodo(text,numeric)'::regprocedure;
    FOR a IN SELECT DISTINCT quote_ident(pg_get_userbyid(x.grantee)) AS rol FROM aclexplode(v_acl) x WHERE x.privilege_type = 'EXECUTE' AND x.grantee <> 0 LOOP
        EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_mi_tope_fondo(text,numeric) TO ' || a.rol;
    END LOOP;
END $p$;

-- Prueba con los choferes de esta base (solo lee)
DO $t$
DECLARE c record; a jsonb;
BEGIN
    FOR c IN SELECT id FROM mae.chofer WHERE eliminado_en IS NULL ORDER BY id LIMIT 40 LOOP
        a := fin.fn_tope_fondo_calcular(c.id, 'CLP', 1000, NULL);
        IF a ->> 'estado' NOT IN ('ok', 'cerca', 'pasado', 'sin_datos') OR (a ->> 'texto') IS NULL THEN RAISE EXCEPTION 'chofer %: %', c.id, a; END IF;
        IF fin.fn_tope_sumar_pendiente(a, c.id) <> a THEN RAISE EXCEPTION 'chofer %: sumar dos veces cambia el resultado', c.id; END IF;
    END LOOP;
END $t$;

NOTIFY pgrst, 'reload schema';
COMMIT;

WITH c AS (SELECT fin.fn_tope_fondo_calcular_periodo(ch.id, NULL, 0, NULL) AS antes, fin.fn_tope_fondo_calcular(ch.id, NULL, 0, NULL) AS ahora
             FROM mae.chofer ch WHERE ch.eliminado_en IS NULL AND (ch.fecha_egreso IS NULL OR ch.fecha_egreso >= mae.fn_hoy()))
SELECT 'aplicada'
       || E'\nchoferes con la liquidación anterior sin pagar: ' || count(*) FILTER (WHERE jsonb_typeof(ahora -> 'liquidacion_sin_pagar') = 'object')
       || E'\n   de ellos, estimadas (falta el bono del estudio): ' || count(*) FILTER (WHERE (ahora #>> '{liquidacion_sin_pagar,estimado}')::boolean)
       || E'\npasados del límite: antes ' || count(*) FILTER (WHERE antes ->> 'estado' = 'pasado') || ' · ahora ' || count(*) FILTER (WHERE ahora ->> 'estado' = 'pasado') AS resultado
  FROM c;
