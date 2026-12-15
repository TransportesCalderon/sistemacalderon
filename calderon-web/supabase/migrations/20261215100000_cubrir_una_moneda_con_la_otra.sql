-- Migración 470 · Fondos de choferes: al cerrar el período, cubrir la moneda que falta con la que sobra
--
-- Pedido (15/12/2026): al chofer se le pasan CLP para gastos en Argentina y los cambia él. Al cierre le «sobran» CLP y le
-- «faltan» ARS. Quien cierra el período decide si lo que sobra de una moneda cubre lo que falta de la otra, al tipo de
-- cambio contable de la fecha de corte (Finanzas › Tipos de cambio), no al valor que fija Gerencia. Vale en los dos sentidos.
--
-- Cómo queda guardado: dos movimientos nuevos del fondo, con la fecha de corte, que pone el cierre:
--   cambio_entra  (suma a la moneda que faltaba)   ·   cambio_sale  (resta de la moneda que sobraba)
-- Después el cierre es el de siempre: a la liquidación pasa lo que queda. No llevan asiento (la cuenta de fondos de los
-- libros está en CLP y el cambio es al tipo de cambio contable: no la mueve). Al reabrir el período se anulan solos.
--
-- No toca datos. Se puede correr más de una vez. No cambia web.version_base.

DO $mig$
DECLARE
    v_falta text := '';
    v_fn text;
BEGIN
    FOREACH v_fn IN ARRAY ARRAY[
        'fin.fn_cerrar_fondo(bigint,date)', 'fin.fn_reabrir_fondo(bigint,date,text)', 'fin.fn_contabilizar_fondo(bigint)',
        'fin.fn_fondo_periodos(bigint)', 'fin.fn_efecto_fondo(text,text,numeric)', 'fin.fn_tc_clp_o_null(text,date)',
        'fin.fn_rango_periodo(date)', 'fin.fn_exigir_fondos()', 'fin.fn_ultimo_cierre_fondo(bigint)']
    LOOP
        IF to_regprocedure(v_fn) IS NULL THEN v_falta := v_falta || ' ' || v_fn; END IF;
    END LOOP;
    IF v_falta <> '' THEN
        RAISE EXCEPTION 'Migración 470: faltan funciones:%. No se cambió nada.', v_falta;
    END IF;
END $mig$;

-- 1 · Los dos tipos nuevos de movimiento
ALTER TABLE fin.movimiento_fondo_chofer DROP CONSTRAINT IF EXISTS ck_ff_tipo;
ALTER TABLE fin.movimiento_fondo_chofer ADD CONSTRAINT ck_ff_tipo
    CHECK (tipo = ANY (ARRAY['entrega'::text, 'devolucion'::text, 'gasto'::text, 'cierre'::text, 'cambio_entra'::text, 'cambio_sale'::text]));

-- 2 · Cuánto mueve el saldo cada movimiento (igual que antes, más los dos nuevos)
CREATE OR REPLACE FUNCTION fin.fn_efecto_fondo(p_tipo text, p_estado text, p_importe numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
AS $function$
    SELECT CASE WHEN p_tipo = 'entrega' AND p_estado = 'registrado' THEN p_importe
                WHEN p_tipo = 'devolucion' AND p_estado = 'registrado' THEN -p_importe
                WHEN p_tipo = 'gasto' AND p_estado = 'aprobado' THEN -p_importe
                WHEN p_tipo = 'cierre' AND p_estado = 'registrado' THEN -p_importe
                -- Migración 470: una moneda cubre a la otra al cerrar
                WHEN p_tipo = 'cambio_entra' AND p_estado = 'registrado' THEN p_importe
                WHEN p_tipo = 'cambio_sale' AND p_estado = 'registrado' THEN -p_importe
                ELSE 0 END
$function$;

-- 3 · Arreglos con ancla en tres funciones que ya existen
DROP TABLE IF EXISTS _mig470;
CREATE TEMP TABLE _mig470 (orden int, cambio text, resultado text);

DO $mig$
DECLARE
    c record;
    v_def text;
    v_n int;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            (1, 'fin.fn_contabilizar_fondo(bigint)', 'el cambio de moneda no lleva asiento',
             $a$OR f.tipo = 'cierre' OR f.importe = 0 THEN$a$,
             $n$OR f.tipo = 'cierre' OR f.tipo IN ('cambio_entra','cambio_sale') OR f.importe = 0 THEN$n$,
             $m$'cambio_entra'$m$),
            (2, 'fin.fn_fondo_periodos(bigint)', 'el resumen del período suma lo cubierto',
             $a$               coalesce(sum(m.importe) FILTER (WHERE m.tipo = 'devolucion'), 0) AS devuelto,$a$,
             $n$               coalesce(sum(m.importe) FILTER (WHERE m.tipo = 'devolucion'), 0) AS devuelto, coalesce(sum(CASE m.tipo WHEN 'cambio_entra' THEN m.importe WHEN 'cambio_sale' THEN -m.importe END), 0) AS cambio,$n$,
             $m$AS cambio,$m$),
            (3, 'fin.fn_fondo_periodos(bigint)', 'el resumen del período muestra lo cubierto',
             $a$'por_revisar', q.por_revisar, 'devuelto', q.devuelto,$a$,
             $n$'por_revisar', q.por_revisar, 'devuelto', q.devuelto, 'cambio', q.cambio,$n$,
             $m$'cambio', q.cambio,$m$),
            (4, 'fin.fn_fondo_periodos(bigint)', 'un período con solo un cambio también se ve',
             $a$OR q.por_revisar <> 0 OR coalesce(q.cierre, 0) <> 0)),$a$,
             $n$OR q.por_revisar <> 0 OR q.cambio <> 0 OR coalesce(q.cierre, 0) <> 0)),$n$,
             $m$OR q.cambio <> 0$m$),
            (5, 'fin.fn_reabrir_fondo(bigint,date,text)', 'al reabrir se anulan los cambios de moneda del cierre',
             $a$    -- Migración 448: un cierre por moneda, y el permiso vale para un renglón: se anulan de a uno$a$,
             $n$    -- Migración 470: los cambios de moneda que puso el cierre se anulan con él, de a uno
    DECLARE v_cambio bigint; BEGIN FOR v_cambio IN SELECT c.id FROM fin.movimiento_fondo_chofer c WHERE c.chofer_id = p_chofer AND c.periodo = v_per AND c.tipo IN ('cambio_entra','cambio_sale') AND c.estado = 'registrado' AND c.eliminado_en IS NULL ORDER BY c.id LOOP PERFORM set_config('fin.fondo_fn', '1', true); PERFORM set_config('fin.fondo_cambio_fn', '1', true); UPDATE fin.movimiento_fondo_chofer SET estado = 'anulado', motivo = left('Se reabrió el período: ' || btrim(p_motivo), 500) WHERE id = v_cambio; END LOOP; PERFORM set_config('fin.fondo_cambio_fn', '', true); END;
    -- Migración 448: un cierre por moneda, y el permiso vale para un renglón: se anulan de a uno$n$,
             $m$Migración 470$m$)
        ) AS t(orden, fn, cambio, ancla, nuevo, marca)
        ORDER BY 1
    LOOP
        v_def := replace(pg_get_functiondef(to_regprocedure(c.fn)), E'\r', '');
        IF position(c.marca IN v_def) > 0 THEN
            INSERT INTO _mig470 VALUES (c.orden, c.cambio, 'ya estaba');
            CONTINUE;
        END IF;
        v_n := (length(v_def) - length(replace(v_def, c.ancla, ''))) / length(c.ancla);
        IF v_n <> 1 THEN
            RAISE EXCEPTION 'Migración 470, cambio % (%): el renglón esperado de % aparece % veces (tenía que ser 1). No se cambió nada.',
                c.orden, c.cambio, c.fn, v_n;
        END IF;
        EXECUTE replace(v_def, c.ancla, c.nuevo);
        INSERT INTO _mig470 VALUES (c.orden, c.cambio, 'puesto');
    END LOOP;
END $mig$;

-- 4 · Los cambios de moneda solo los pone el cierre y solo los saca el reabrir
CREATE OR REPLACE FUNCTION fin.tg_fondo_cambio_solo_cierre()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF coalesce(current_setting('fin.fondo_cambio_fn', true), '') = '1' THEN RETURN NEW; END IF;
    IF TG_OP = 'INSERT' THEN
        RAISE EXCEPTION 'Cubrir una moneda con la otra se hace al cerrar el período del fondo' USING ERRCODE = '42501';
    END IF;
    IF NEW.estado IS DISTINCT FROM OLD.estado OR NEW.periodo IS DISTINCT FROM OLD.periodo OR NEW.eliminado_en IS DISTINCT FROM OLD.eliminado_en THEN
        RAISE EXCEPTION 'Este movimiento lo puso el cierre del período: para sacarlo, reabrí el período' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS tg_32_cambio_solo_cierre ON fin.movimiento_fondo_chofer;
CREATE TRIGGER tg_32_cambio_solo_cierre BEFORE INSERT OR UPDATE ON fin.movimiento_fondo_chofer
    FOR EACH ROW WHEN (NEW.tipo IN ('cambio_entra', 'cambio_sale')) EXECUTE FUNCTION fin.tg_fondo_cambio_solo_cierre();

-- 5 · La cuenta: qué se cubre con qué (no guarda nada)
CREATE OR REPLACE FUNCTION fin.fn_fondo_cubrir_cuenta(p_chofer bigint, p_periodo date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_per date := date_trunc('month', p_periodo)::date;
    v_hasta date;
    v_mon text[] := '{}'; v_sal numeric[] := '{}'; v_tc numeric[] := '{}';
    s record; i int; j int; v_necesita numeric; v_hay numeric; v_cubre numeric; v_usa numeric;
    v_cambios jsonb := '[]'; v_antes jsonb := '[]'; v_quedan jsonb := '[]';
    v_sin text := NULL; v_traba text := NULL; v_n int;
    v_fmt text := 'FM999,999,999,990.00';
BEGIN
    SELECT r.hasta INTO v_hasta FROM fin.fn_rango_periodo(v_per) r;
    FOR s IN
        SELECT btrim(m.moneda::text) AS moneda, sum(fin.fn_efecto_fondo(m.tipo, m.estado, m.importe)) AS saldo
          FROM fin.movimiento_fondo_chofer m
         WHERE m.chofer_id = p_chofer AND m.periodo <= v_per AND m.eliminado_en IS NULL
         GROUP BY btrim(m.moneda::text)
        HAVING sum(fin.fn_efecto_fondo(m.tipo, m.estado, m.importe)) <> 0
         ORDER BY 1
    LOOP
        v_mon := v_mon || s.moneda; v_sal := v_sal || s.saldo; v_tc := v_tc || fin.fn_tc_clp_o_null(s.moneda, v_hasta);
        v_antes := v_antes || jsonb_build_object('moneda', s.moneda, 'saldo', s.saldo);
    END LOOP;
    v_n := coalesce(array_length(v_mon, 1), 0);
    -- ¿hay una moneda que falte y otra que sobre?
    IF NOT (EXISTS (SELECT 1 FROM unnest(v_sal) x WHERE x < 0) AND EXISTS (SELECT 1 FROM unnest(v_sal) x WHERE x > 0)) THEN
        RETURN jsonb_build_object('periodo', v_per, 'fecha_cambio', v_hasta, 'saldos', v_antes, 'cambios', '[]'::jsonb, 'quedan', v_antes, 'traba', NULL);
    END IF;
    -- Con una entrega marcada para descontarse por otro monto (pasaporte, visa), la liquidación hace su propia cuenta
    -- sobre el saldo de esa moneda: no se mezcla con esto.
    IF to_regproc('fin.fn_fondo_es_extraordinario') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM fin.movimiento_fondo_chofer m WHERE m.chofer_id = $1 AND m.periodo <= $2 AND m.eliminado_en IS NULL
                    AND m.periodo > coalesce(fin.fn_ultimo_cierre_fondo($1), ''-infinity''::date)
                    AND fin.fn_fondo_es_extraordinario(m.id, m.tipo, m.estado, m.detalle)' INTO i USING p_chofer, v_per;
        IF i > 0 THEN v_traba := 'Este chofer tiene una entrega marcada para descontarse por otro monto en la liquidación: el período se cierra sin cubrir una moneda con la otra.'; END IF;
    END IF;
    FOR i IN 1 .. v_n LOOP
        IF v_tc[i] IS NULL OR v_tc[i] <= 0 THEN v_sin := coalesce(v_sin || ', ', '') || v_mon[i]; END IF;
    END LOOP;
    IF v_traba IS NULL AND v_sin IS NOT NULL THEN
        v_traba := 'Falta el tipo de cambio de ' || v_sin || ' al ' || to_char(v_hasta, 'DD/MM/YYYY') || ': cargalo en Finanzas › Tipos de cambio.';
    END IF;
    IF v_traba IS NOT NULL THEN
        RETURN jsonb_build_object('periodo', v_per, 'fecha_cambio', v_hasta, 'saldos', v_antes, 'cambios', '[]'::jsonb, 'quedan', v_antes, 'traba', v_traba);
    END IF;
    FOR i IN 1 .. v_n LOOP
        CONTINUE WHEN v_sal[i] >= 0;
        FOR j IN 1 .. v_n LOOP
            EXIT WHEN v_sal[i] >= 0;
            CONTINUE WHEN v_sal[j] <= 0;
            v_necesita := -v_sal[i] * v_tc[i];      -- en CLP
            v_hay := v_sal[j] * v_tc[j];            -- en CLP
            IF v_hay >= v_necesita THEN
                v_cubre := -v_sal[i];
                v_usa := least(round(v_necesita / v_tc[j], 2), v_sal[j]);
            ELSE
                v_usa := v_sal[j];
                v_cubre := least(round(v_hay / v_tc[i], 2), -v_sal[i]);
            END IF;
            CONTINUE WHEN v_cubre <= 0 OR v_usa <= 0;
            v_sal[i] := v_sal[i] + v_cubre;
            v_sal[j] := v_sal[j] - v_usa;
            v_cambios := v_cambios || jsonb_build_object(
                'falta', v_mon[i], 'cubre', v_cubre, 'sobra', v_mon[j], 'usa', v_usa,
                -- cuántas unidades de la moneda que sobra vale una de la que falta
                'tasa', round(v_tc[i] / v_tc[j], 6),
                'texto', 'Cubre ' || v_mon[i] || ' ' || translate(to_char(v_cubre, v_fmt), ',.', '.,') || ' con ' || v_mon[j] || ' '
                         || translate(to_char(v_usa, v_fmt), ',.', '.,') || ' · tipo de cambio contable del ' || to_char(v_hasta, 'DD/MM/YYYY')
                         || ': 1.000 ' || v_mon[i] || ' = ' || translate(to_char(round(1000 * v_tc[i] / v_tc[j], 2), v_fmt), ',.', '.,') || ' ' || v_mon[j]);
        END LOOP;
    END LOOP;
    FOR i IN 1 .. v_n LOOP
        IF v_sal[i] <> 0 THEN v_quedan := v_quedan || jsonb_build_object('moneda', v_mon[i], 'saldo', v_sal[i]); END IF;
    END LOOP;
    RETURN jsonb_build_object('periodo', v_per, 'fecha_cambio', v_hasta, 'saldos', v_antes, 'cambios', v_cambios, 'quedan', v_quedan, 'traba', NULL);
END $function$;

-- 6 · Para la pantalla: lo que pasaría si se cubre (solo quien puede cerrar)
CREATE OR REPLACE FUNCTION fin.fn_fondo_cubrir_previa(p_chofer bigint, p_periodo date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    PERFORM fin.fn_exigir_fondos();
    RETURN fin.fn_fondo_cubrir_cuenta(p_chofer, p_periodo);
END $function$;

-- 7 · Cerrar el período cubriendo una moneda con la otra
CREATE OR REPLACE FUNCTION fin.fn_cerrar_fondo_cubriendo(p_chofer bigint, p_periodo date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_per date := date_trunc('month', p_periodo)::date;
    k jsonb; c jsonb; v_hasta date; v_ult date; v_n integer; v_cierre jsonb;
BEGIN
    PERFORM fin.fn_exigir_fondos();
    -- Lo mismo que controla el cierre, antes de escribir nada
    v_ult := fin.fn_ultimo_cierre_fondo(p_chofer);
    IF v_ult IS NOT NULL AND v_ult >= v_per THEN
        RAISE EXCEPTION 'Ese período ya está cerrado para este chofer' USING ERRCODE = '55000';
    END IF;
    SELECT count(*) INTO v_n FROM fin.movimiento_fondo_chofer
     WHERE chofer_id = p_chofer AND periodo <= v_per AND estado IN ('por_revisar','apelado') AND eliminado_en IS NULL;
    IF v_n > 0 THEN
        RAISE EXCEPTION 'Hay % gasto(s) por revisar del período: aprobalos o rechazalos antes de cerrar', v_n USING ERRCODE = '55000';
    END IF;
    k := fin.fn_fondo_cubrir_cuenta(p_chofer, v_per);
    IF (k ->> 'traba') IS NOT NULL THEN
        RAISE EXCEPTION '%', k ->> 'traba' USING ERRCODE = '55000';
    END IF;
    IF jsonb_array_length(k -> 'cambios') = 0 THEN
        RAISE EXCEPTION 'No hay una moneda que sobre y otra que falte: cerrá el período sin cubrir' USING ERRCODE = '55000';
    END IF;
    v_hasta := (k ->> 'fecha_cambio')::date;
    FOR c IN SELECT * FROM jsonb_array_elements(k -> 'cambios') LOOP
        PERFORM set_config('fin.fondo_fn', '1', true); PERFORM set_config('fin.fondo_cambio_fn', '1', true);
        INSERT INTO fin.movimiento_fondo_chofer (chofer_id, tipo, fecha, periodo, moneda, importe, estado, detalle)
        VALUES (p_chofer, 'cambio_entra', v_hasta, v_per, c ->> 'falta', (c ->> 'cubre')::numeric, 'registrado', left(c ->> 'texto', 500));
        PERFORM set_config('fin.fondo_fn', '1', true); PERFORM set_config('fin.fondo_cambio_fn', '1', true);
        INSERT INTO fin.movimiento_fondo_chofer (chofer_id, tipo, fecha, periodo, moneda, importe, estado, detalle)
        VALUES (p_chofer, 'cambio_sale', v_hasta, v_per, c ->> 'sobra', (c ->> 'usa')::numeric, 'registrado', left(c ->> 'texto', 500));
    END LOOP;
    PERFORM set_config('fin.fondo_cambio_fn', '', true);
    -- El cierre de siempre (si frena, no queda nada de lo anterior)
    v_cierre := fin.fn_cerrar_fondo(p_chofer, v_per);
    RETURN v_cierre || jsonb_build_object('cambios', k -> 'cambios');
END $function$;

-- 8 · Permisos: los mismos que cerrar el período
DO $mig$
DECLARE
    a record; v_fn text;
BEGIN
    FOREACH v_fn IN ARRAY ARRAY['fin.fn_fondo_cubrir_previa(bigint,date)', 'fin.fn_cerrar_fondo_cubriendo(bigint,date)', 'fin.fn_fondo_cubrir_cuenta(bigint,date)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_fn);
    END LOOP;
    FOR a IN
        SELECT DISTINCT x.grantee::regrole::text AS rol
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) x
         WHERE p.oid = 'fin.fn_cerrar_fondo(bigint,date)'::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> 0
    LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_fondo_cubrir_previa(bigint,date) TO %s', a.rol);
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_cerrar_fondo_cubriendo(bigint,date) TO %s', a.rol);
    END LOOP;
END $mig$;

NOTIFY pgrst, 'reload schema';

-- Resultado esperado: 5 renglones «puesto» (o «ya estaba» si se corre otra vez) y, al final,
-- «migración 470 aplicada · la web la puede usar: sí».
SELECT orden, cambio, resultado FROM _mig470
UNION ALL
SELECT 99, 'migración 470 aplicada',
       'la web la puede usar: ' || CASE WHEN has_function_privilege('tc_app', 'fin.fn_cerrar_fondo_cubriendo(bigint,date)', 'EXECUTE')
                                         AND has_function_privilege('tc_app', 'fin.fn_fondo_cubrir_previa(bigint,date)', 'EXECUTE') THEN 'sí' ELSE 'NO' END
ORDER BY 1;
