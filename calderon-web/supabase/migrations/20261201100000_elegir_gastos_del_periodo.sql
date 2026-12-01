-- =====================================================================================
-- Migración 396 · Fondo fijo: elegir qué gastos entran en el período que se cierra
-- =====================================================================================
-- Pedido (01/12/2026): una transferencia de fondo fijo se hace el 26/02 y los gastos se reportan el 27, 28, 1 y 2 (ya son
-- del período siguiente). Al cerrar febrero el saldo queda «sin rendir» y se le descuenta al chofer algo que no corresponde.
-- Quien liquida tiene que poder elegir qué gastos entran en el período.
--
-- Decisión del usuario: se pueden mover gastos y vueltos (devoluciones), en los dos sentidos (traer al período que se
-- cierra los del siguiente, o mandar al siguiente uno del que se cierra), solo entre períodos seguidos y abiertos.
-- Las entregas de dinero quedan en su período.
--
-- Qué cambia:
--   · fin.movimiento_fondo_chofer.periodo deja de estar en la lista de inmutables: lo cambia solo
--     fin.fn_cambiar_periodo_fondo (trigger tg_31_periodo). Columna nueva periodo_cambio (de, a, motivo, por, en).
--   · fin.fn_cambiar_periodo_fondo(movimientos, período, motivo): RRHH, Finanzas o TI (fin.fn_exigir_fondos, como cerrar el
--     período). Frena si es una entrega o un cierre, si está anulado o rechazado, si no es el período anterior o el siguiente,
--     si alguno de los dos períodos ya está cerrado o si la liquidación de alguno está aprobada o pagada.
--   · fin.fn_movimientos_json (lo que muestra la cuenta del chofer): suma periodo_cambio (envoltorio; la anterior queda _sin_396).
-- El cierre del período, el saldo y la liquidación siguen leyendo el período del movimiento: no cambian.
-- No cambia web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_cerrar_fondo(bigint,date)') IS NULL OR to_regprocedure('fin.fn_exigir_fondos()') IS NULL
       OR to_regprocedure('fin.fn_movimientos_json(bigint,date,date)') IS NULL THEN
        RAISE EXCEPTION 'Faltan funciones del fondo fijo: no se aplicó nada';
    END IF;
END $v$;

ALTER TABLE fin.movimiento_fondo_chofer ADD COLUMN IF NOT EXISTS periodo_cambio jsonb;
COMMENT ON COLUMN fin.movimiento_fondo_chofer.periodo_cambio IS
    'Migración 396: si el período se cambió a mano (fin.fn_cambiar_periodo_fondo): de, a, motivo, por (usuario) y en.';

-- El período ya no es inmutable para todos: solo lo cambia la función
DROP TRIGGER IF EXISTS tg_30_inmutables ON fin.movimiento_fondo_chofer;
CREATE TRIGGER tg_30_inmutables BEFORE UPDATE ON fin.movimiento_fondo_chofer
    FOR EACH ROW EXECUTE FUNCTION aud.fn_columnas_inmutables('numero', 'chofer_id', 'tipo', 'fecha', 'moneda', 'importe');

CREATE OR REPLACE FUNCTION fin.fn_fondo_periodo_solo_funcion()
RETURNS trigger
LANGUAGE plpgsql
AS $f$
BEGIN
    IF NEW.periodo IS DISTINCT FROM OLD.periodo AND coalesce(current_setting('fin.fondo_periodo_fn', true), '') <> '1' THEN
        RAISE EXCEPTION 'El período del movimiento % se cambia con «Incluir en el período» (fin.fn_cambiar_periodo_fondo)', OLD.numero
            USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END $f$;
COMMENT ON FUNCTION fin.fn_fondo_periodo_solo_funcion() IS 'Migración 396: el período de un movimiento del fondo solo lo cambia fin.fn_cambiar_periodo_fondo.';
DROP TRIGGER IF EXISTS tg_31_periodo ON fin.movimiento_fondo_chofer;
CREATE TRIGGER tg_31_periodo BEFORE UPDATE ON fin.movimiento_fondo_chofer
    FOR EACH ROW EXECUTE FUNCTION fin.fn_fondo_periodo_solo_funcion();

-- ------------------------------------------------------------------ cambiar el período de gastos y vueltos
CREATE OR REPLACE FUNCTION fin.fn_cambiar_periodo_fondo(p_movimientos bigint[], p_periodo date, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    v_per date := date_trunc('month', p_periodo)::date; m fin.movimiento_fondo_chofer%ROWTYPE;
    v_chofer bigint; v_ult date; v_dif int; v_n int := 0; v_vistos int := 0; v_nums text[] := '{}'; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
    PERFORM fin.fn_exigir_fondos();
    IF p_periodo IS NULL THEN RAISE EXCEPTION 'Elegí el período' USING ERRCODE = '22023'; END IF;
    IF coalesce(cardinality(p_movimientos), 0) = 0 THEN RAISE EXCEPTION 'Elegí los gastos' USING ERRCODE = '22023'; END IF;
    IF length(v_motivo) < 3 THEN
        RAISE EXCEPTION 'Escribí por qué (por ejemplo: gastos del viaje de la entrega del 26/02)' USING ERRCODE = '22023';
    END IF;
    FOR m IN SELECT * FROM fin.movimiento_fondo_chofer
              WHERE id = ANY (p_movimientos) AND eliminado_en IS NULL ORDER BY id FOR UPDATE LOOP
        v_vistos := v_vistos + 1;
        IF v_chofer IS NULL THEN
            v_chofer := m.chofer_id;
            v_ult := fin.fn_ultimo_cierre_fondo(m.chofer_id);
        ELSIF m.chofer_id <> v_chofer THEN
            RAISE EXCEPTION 'Los movimientos son de distintos choferes' USING ERRCODE = '22023';
        END IF;
        IF m.tipo NOT IN ('gasto', 'devolucion') THEN
            RAISE EXCEPTION '% es %: solo se cambian de período los gastos y los vueltos (las entregas quedan en su período)',
                m.numero, CASE m.tipo WHEN 'entrega' THEN 'una entrega de dinero' ELSE 'un cierre' END USING ERRCODE = '55000';
        END IF;
        IF m.estado IN ('anulado', 'rechazado') THEN
            RAISE EXCEPTION '% está %: no se cambia de período', m.numero, m.estado USING ERRCODE = '55000';
        END IF;
        CONTINUE WHEN m.periodo = v_per;
        v_dif := (extract(year FROM v_per)::int * 12 + extract(month FROM v_per)::int)
               - (extract(year FROM m.periodo)::int * 12 + extract(month FROM m.periodo)::int);
        IF abs(v_dif) <> 1 THEN
            RAISE EXCEPTION '% es del período %: solo se puede pasar al período anterior o al siguiente', m.numero, to_char(m.periodo, 'MM/YYYY')
                USING ERRCODE = '55000';
        END IF;
        IF v_ult IS NOT NULL AND (m.periodo <= v_ult OR v_per <= v_ult) THEN
            RAISE EXCEPTION 'El período % ya está cerrado para este chofer: reabrilo primero', to_char(least(m.periodo, v_per), 'MM/YYYY')
                USING ERRCODE = '55000';
        END IF;
        IF EXISTS (SELECT 1 FROM fin.liquidacion_mensual l
                    WHERE l.chofer_id = m.chofer_id AND l.periodo IN (m.periodo, v_per) AND l.estado IN ('aprobada', 'pagada') AND l.eliminado_en IS NULL) THEN
            RAISE EXCEPTION 'La liquidación de % o de % ya está aprobada o pagada: reabrila primero',
                to_char(m.periodo, 'MM/YYYY'), to_char(v_per, 'MM/YYYY') USING ERRCODE = '55000';
        END IF;
        PERFORM set_config('fin.fondo_fn', '1', true);
        PERFORM set_config('fin.fondo_periodo_fn', '1', true);
        UPDATE fin.movimiento_fondo_chofer
           SET periodo = v_per,
               periodo_cambio = jsonb_build_object('de', m.periodo, 'a', v_per, 'motivo', left(v_motivo, 300),
                                                   'por', aud.fn_usuario_actual(), 'en', now())
         WHERE id = m.id;
        PERFORM set_config('fin.fondo_periodo_fn', '', true);
        v_n := v_n + 1;
        v_nums := v_nums || m.numero;
    END LOOP;
    IF v_vistos < cardinality(p_movimientos) THEN
        RAISE EXCEPTION 'Algún movimiento no existe o está borrado' USING ERRCODE = 'P0002';
    END IF;
    RETURN jsonb_build_object('periodo', v_per, 'cambiados', v_n, 'numeros', to_jsonb(v_nums));
END $f$;
COMMENT ON FUNCTION fin.fn_cambiar_periodo_fondo(bigint[], date, text) IS
    'Migración 396: pasa gastos y vueltos del fondo al período anterior o al siguiente (los dos abiertos), con motivo.';
DO $g$
DECLARE r record;
BEGIN
    -- Si cerrar el período tiene permisos propios, esta usa los mismos; si no (abierta a todos), queda igual que ella
    IF (SELECT proacl FROM pg_proc WHERE oid = 'fin.fn_cerrar_fondo(bigint,date)'::regprocedure) IS NULL THEN RETURN; END IF;
    REVOKE ALL ON FUNCTION fin.fn_cambiar_periodo_fondo(bigint[], date, text) FROM PUBLIC;
    -- Los mismos roles que pueden cerrar el período
    FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'fin.fn_cerrar_fondo(bigint,date)'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_cambiar_periodo_fondo(bigint[], date, text) TO %I', pg_get_userbyid(r.grantee));
    END LOOP;
END $g$;

-- ------------------------------------------------------------------ la cuenta del chofer muestra si el período se cambió
DO $w$
DECLARE r record;
BEGIN
    IF pg_get_function_result('fin.fn_movimientos_json(bigint,date,date)'::regprocedure) <> 'jsonb' THEN
        RAISE NOTICE 'fin.fn_movimientos_json no devuelve jsonb: la pantalla no muestra el cambio de período';
        RETURN;
    END IF;
    IF to_regprocedure('fin.fn_movimientos_json_sin_396(bigint,date,date)') IS NULL THEN
        ALTER FUNCTION fin.fn_movimientos_json(bigint, date, date) RENAME TO fn_movimientos_json_sin_396;
    END IF;
    EXECUTE $f$
    CREATE OR REPLACE FUNCTION fin.fn_movimientos_json(p_chofer bigint, p_desde date, p_hasta date)
    RETURNS jsonb
    LANGUAGE sql
    STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $g$
        SELECT coalesce(jsonb_agg(CASE WHEN m.periodo_cambio IS NULL THEN e.x
                                       ELSE e.x || jsonb_build_object('periodo_cambio', m.periodo_cambio) END ORDER BY e.i), '[]'::jsonb)
          FROM jsonb_array_elements(coalesce(fin.fn_movimientos_json_sin_396(p_chofer, p_desde, p_hasta), '[]'::jsonb)) WITH ORDINALITY e(x, i)
          LEFT JOIN fin.movimiento_fondo_chofer m ON m.id = (e.x ->> 'id')::bigint
    $g$;
    $f$;
    COMMENT ON FUNCTION fin.fn_movimientos_json(bigint, date, date) IS 'Migración 396: envoltorio que suma periodo_cambio a cada movimiento.';
    IF (SELECT proacl FROM pg_proc WHERE oid = 'fin.fn_movimientos_json_sin_396(bigint,date,date)'::regprocedure) IS NULL THEN RETURN; END IF;
    REVOKE ALL ON FUNCTION fin.fn_movimientos_json(bigint, date, date) FROM PUBLIC;
    FOR r IN SELECT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'fin.fn_movimientos_json_sin_396(bigint,date,date)'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_movimientos_json(bigint, date, date) TO %I', pg_get_userbyid(r.grantee));
    END LOOP;
END $w$;

COMMIT;

SELECT 'Migración 396 aplicada: en la cuenta del chofer ya se pueden traer o mandar gastos entre períodos' AS resultado;
