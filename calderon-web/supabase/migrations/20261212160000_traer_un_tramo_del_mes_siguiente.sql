-- Migración 467 · Liquidación: traer a este mes un tramo que el chofer hizo después del corte
-- No cambia web.version_base. Usa las funciones de tramos tal como están hoy (movimientos de la Pizarra).
--
-- Pedido (11/12/2026): Vicari hizo Entre Ríos → Mendoza (Op. 6306) del 27 al 30/11; el corte de noviembre es el 26/11,
-- así que el tramo cae en diciembre. Pero ese tramo se pagó con noviembre: «debemos poder tener esa flexibilidad».
-- Hasta hoy solo se podía sacar un tramo de una liquidación («no se liquida acá»), no traer uno del mes siguiente.
--
-- Qué cambia:
--   · fin.movimiento_traido: qué movimiento se trajo a qué liquidación, con motivo, quién y cuándo.
--   · fin.fn_tramos_para_traer(liquidación): para la pantalla, los movimientos cargados y terminados que el chofer
--     tomó después del corte (hasta un mes) y los que ya se trajeron.
--   · fin.fn_traer_tramo(liquidación, movimiento, traer, motivo): lo trae a esta liquidación o lo devuelve. Con motivo.
--     Solo con la liquidación en borrador y si el movimiento no está en una liquidación aprobada o pagada. RRHH o TI.
--   · fin.fn_movimientos_liquidacion (parche de una línea): la liquidación que lo trae lo cuenta como propio y la del
--     mes siguiente deja de contarlo, así no se paga dos veces. Los borradores del chofer se recalculan solos.
-- El bono y los km salen como siempre (línea del recorrido, partir en Mendoza, ajuste a mano).
-- No toca datos. No activa RLS. Se puede correr más de una vez.
-- Resultado: «migración 467 aplicada», si el parche quedó puesto y si la web la puede usar.

BEGIN;

DO $do$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'fin' AND p.proname = 'fn_segmentos_liquidacion' AND p.pronargs = 2)
       OR to_regprocedure('fin.fn_movimientos_liquidacion(bigint)') IS NULL
       OR to_regprocedure('fin.fn_liq_tramos(bigint)') IS NULL OR to_regprocedure('fin.fn_guardar_tramo_liquidacion(bigint,boolean,numeric,text,numeric,text,bigint)') IS NULL THEN
        RAISE EXCEPTION 'Migración 467: las funciones de tramos de la liquidación no son las que esperaba (fn_segmentos_liquidacion, fn_movimientos_liquidacion, fn_liq_tramos, fn_guardar_tramo_liquidacion): avisar antes de seguir';
    END IF;
END $do$;

CREATE TABLE IF NOT EXISTS fin.movimiento_traido (
    tramo_id       bigint NOT NULL,
    chofer_id      bigint NOT NULL REFERENCES mae.chofer (id),
    liquidacion_id bigint NOT NULL REFERENCES fin.liquidacion_mensual (id),
    motivo         text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 3 AND 300),
    traido_por     bigint,
    traido_en      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tramo_id, chofer_id)
);
CREATE INDEX IF NOT EXISTS ix_movimiento_traido_liq ON fin.movimiento_traido (liquidacion_id);
COMMENT ON TABLE fin.movimiento_traido IS 'Migración 467 · Movimientos de la Pizarra que el chofer tomó después del corte y se liquidan en la liquidación anterior (traídos a mano).';

-- Reglas chicas que usa el parche
CREATE OR REPLACE FUNCTION fin.fn_liq_tiene_traidos(p_liq bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT EXISTS (SELECT 1 FROM fin.movimiento_traido t WHERE t.liquidacion_id = p_liq) $function$;

CREATE OR REPLACE FUNCTION fin.fn_tramo_traido_a(p_liq bigint, p_tramo bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT EXISTS (SELECT 1 FROM fin.movimiento_traido t WHERE t.liquidacion_id = p_liq AND t.tramo_id = p_tramo) $function$;

CREATE OR REPLACE FUNCTION fin.fn_tramo_traido_a_otra(p_liq bigint, p_chofer bigint, p_tramo bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT EXISTS (SELECT 1 FROM fin.movimiento_traido t JOIN fin.liquidacion_mensual o ON o.id = t.liquidacion_id AND o.estado <> 'anulada' AND o.eliminado_en IS NULL
                    WHERE t.tramo_id = p_tramo AND t.chofer_id = p_chofer AND t.liquidacion_id <> p_liq)
$function$;

-- El parche: una sola línea de fin.fn_movimientos_liquidacion (de dónde salen los movimientos del chofer)
DO $do$
DECLARE v text;
    a constant text := $a$CROSS JOIN LATERAL fin.fn_segmentos_liquidacion(l.chofer_id, l.hasta) x)$a$;
    n constant text := $n$CROSS JOIN LATERAL (SELECT sa.* FROM fin.fn_segmentos_liquidacion(l.chofer_id, l.hasta) sa WHERE NOT fin.fn_tramo_traido_a_otra(l.id, l.chofer_id, sa.tramo_id) UNION ALL SELECT sy.* FROM fin.fn_segmentos_liquidacion(l.chofer_id, (l.hasta + interval '1 month')::date) sy WHERE fin.fn_liq_tiene_traidos(l.id) AND fin.fn_tramo_traido_a(l.id, sy.tramo_id) AND NOT EXISTS (SELECT 1 FROM fin.fn_segmentos_liquidacion(l.chofer_id, l.hasta) sb WHERE sb.tramo_id = sy.tramo_id)) x)$n$;
BEGIN
    v := replace(pg_get_functiondef('fin.fn_movimientos_liquidacion(bigint)'::regprocedure), E'\r', '');
    IF position('fin.fn_tramo_traido_a_otra(' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a, ''))) / length(a) <> 1 THEN
            RAISE EXCEPTION 'Migración 467: fin.fn_movimientos_liquidacion no es la que esperaba (de dónde toma los movimientos del chofer): avisar antes de seguir';
        END IF;
        EXECUTE replace(v, a, n);
    END IF;
END $do$;

-- Para la pantalla: lo que se puede traer y lo ya traído
CREATE OR REPLACE FUNCTION fin.fn_tramos_para_traer(p_liq bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l fin.liquidacion_mensual%ROWTYPE; v_sig jsonb; v_tra jsonb;
BEGIN
    IF aud.fn_usuario_actual() IS NULL THEN RAISE EXCEPTION 'Iniciá sesión' USING ERRCODE = '42501'; END IF;
    SELECT * INTO l FROM fin.liquidacion_mensual WHERE id = p_liq AND eliminado_en IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'La liquidación no existe' USING ERRCODE = 'P0002'; END IF;
    -- lo que tomó después del corte (hasta un mes), cargado y terminado, que nadie trajo todavía
    SELECT coalesce(jsonb_agg(jsonb_build_object('tramo_id', y.tramo_id, 'operacion', y.operacion, 'tractor', y.tractor,
                                                 'recorrido', y.origen || ' → ' || y.destino,
                                                 'desde', (y.desde AT TIME ZONE 'America/Argentina/Mendoza')::date,
                                                 'hasta', (y.hasta AT TIME ZONE 'America/Argentina/Mendoza')::date) ORDER BY y.desde), '[]'::jsonb)
      INTO v_sig
      FROM fin.fn_segmentos_liquidacion(l.chofer_id, (l.hasta + interval '1 month')::date) y
     WHERE l.estado = 'borrador' AND y.con_carga AND y.terminado AND y.origen_id IS DISTINCT FROM y.destino_id
       AND NOT EXISTS (SELECT 1 FROM fin.fn_segmentos_liquidacion(l.chofer_id, l.hasta) b WHERE b.tramo_id = y.tramo_id)
       AND NOT EXISTS (SELECT 1 FROM fin.movimiento_traido t WHERE t.tramo_id = y.tramo_id AND t.chofer_id = l.chofer_id);
    SELECT coalesce(jsonb_agg(jsonb_build_object('tramo_id', t.tramo_id, 'operacion', m.operacion, 'tractor', m.tractor, 'recorrido', m.recorrido,
                                                 'desde', (m.desde AT TIME ZONE 'America/Argentina/Mendoza')::date,
                                                 'hasta', (m.hasta AT TIME ZONE 'America/Argentina/Mendoza')::date,
                                                 'motivo', t.motivo) ORDER BY m.desde), '[]'::jsonb)
      INTO v_tra
      FROM fin.movimiento_traido t
      LEFT JOIN LATERAL (SELECT x.* FROM fin.fn_movimientos_liquidacion(l.id) x WHERE t.tramo_id = ANY (x.tramos) LIMIT 1) m ON true
     WHERE t.liquidacion_id = l.id;
    RETURN jsonb_build_object('liquidacion', l.id, 'corte', l.hasta, 'se_puede_cambiar', l.estado = 'borrador', 'siguientes', v_sig, 'traidos', v_tra);
END $function$;

-- Traer o devolver
CREATE OR REPLACE FUNCTION fin.fn_traer_tramo(p_liq bigint, p_tramo bigint, p_traer boolean, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_rol_liq(ARRAY['rrhh','ti'], 'Los tramos de la liquidación los deciden RRHH o TI');
    l fin.liquidacion_mensual%ROWTYPE; v_otra text; v_liq bigint;
BEGIN
    SELECT * INTO l FROM fin.liquidacion_mensual WHERE id = p_liq AND eliminado_en IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La liquidación no existe' USING ERRCODE = 'P0002'; END IF;
    IF l.estado <> 'borrador' THEN RAISE EXCEPTION 'La liquidación no está en borrador: para cambiar sus tramos, reabrila' USING ERRCODE = '55000'; END IF;
    IF p_traer IS NULL THEN RAISE EXCEPTION 'Decí si se trae o se devuelve' USING ERRCODE = '22023'; END IF;
    -- en una liquidación ya cerrada no se toca
    SELECT lm.numero || ' (' || to_char(lm.periodo, 'MM/YYYY') || ')' INTO v_otra
      FROM fin.liquidacion_renglon r JOIN fin.liquidacion_mensual lm ON lm.id = r.liquidacion_id
     WHERE r.codigo = 'CANON' AND r.eliminado_en IS NULL AND lm.estado IN ('aprobada', 'pagada') AND lm.eliminado_en IS NULL AND lm.chofer_id = l.chofer_id
       AND ((jsonb_typeof(r.referencia -> 'tramos') = 'array' AND (r.referencia -> 'tramos') @> to_jsonb(p_tramo))
            OR (jsonb_typeof(r.referencia -> 'movimientos') = 'array' AND (r.referencia -> 'movimientos') @> to_jsonb(p_tramo))
            OR (jsonb_typeof(r.referencia -> 'partes') = 'array'
                AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.referencia -> 'partes') e WHERE (-(e #>> '{}')::bigint) / 10 = p_tramo)))
     LIMIT 1;
    IF v_otra IS NOT NULL THEN
        RAISE EXCEPTION 'Ese tramo ya está en la liquidación %, que está cerrada: para cambiarlo, reabrila', v_otra USING ERRCODE = '55000';
    END IF;
    IF p_traer THEN
        IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN
            RAISE EXCEPTION 'Escribí por qué se liquida en este mes (por ejemplo: se pagó con noviembre)' USING ERRCODE = '22023';
        END IF;
        IF EXISTS (SELECT 1 FROM fin.movimiento_traido t WHERE t.tramo_id = p_tramo AND t.chofer_id = l.chofer_id AND t.liquidacion_id <> l.id) THEN
            RAISE EXCEPTION 'Ese tramo ya se trajo a otra liquidación: devolvelo desde ahí primero' USING ERRCODE = '55000';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM fin.fn_segmentos_liquidacion(l.chofer_id, (l.hasta + interval '1 month')::date) y
                        WHERE y.tramo_id = p_tramo AND y.con_carga AND y.terminado)
           OR EXISTS (SELECT 1 FROM fin.fn_segmentos_liquidacion(l.chofer_id, l.hasta) b WHERE b.tramo_id = p_tramo) THEN
            RAISE EXCEPTION 'Ese tramo no es del mes siguiente de este chofer, o todavía no terminó' USING ERRCODE = '22023';
        END IF;
        INSERT INTO fin.movimiento_traido (tramo_id, chofer_id, liquidacion_id, motivo, traido_por)
        VALUES (p_tramo, l.chofer_id, l.id, left(btrim(p_motivo), 300), v_usr)
        ON CONFLICT (tramo_id, chofer_id) DO UPDATE SET motivo = EXCLUDED.motivo, traido_por = EXCLUDED.traido_por, traido_en = now();
        -- primero las liquidaciones más nuevas (lo sueltan), después esta (lo toma)
        FOR v_liq IN SELECT x.id FROM fin.liquidacion_mensual x WHERE x.chofer_id = l.chofer_id AND x.estado = 'borrador' AND x.eliminado_en IS NULL ORDER BY x.hasta DESC, x.id DESC LOOP
            PERFORM fin.fn_liq_tramos(v_liq);
        END LOOP;
    ELSE
        DELETE FROM fin.movimiento_traido WHERE tramo_id = p_tramo AND chofer_id = l.chofer_id AND liquidacion_id = l.id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Ese tramo no estaba traído a esta liquidación' USING ERRCODE = 'P0002'; END IF;
        -- primero esta (lo suelta), después las más nuevas (lo vuelven a tomar)
        FOR v_liq IN SELECT x.id FROM fin.liquidacion_mensual x WHERE x.chofer_id = l.chofer_id AND x.estado = 'borrador' AND x.eliminado_en IS NULL ORDER BY x.hasta, x.id LOOP
            PERFORM fin.fn_liq_tramos(v_liq);
        END LOOP;
    END IF;
    RETURN jsonb_build_object('liquidacion', l.numero, 'tramo', p_tramo, 'traido', p_traer);
END $function$;

-- Permisos: leer como los tramos; traer como «no se liquida acá»
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['fin.fn_liq_tiene_traidos(bigint)', 'fin.fn_movimientos_liquidacion(bigint)'],
        ['fin.fn_tramo_traido_a(bigint,bigint)', 'fin.fn_movimientos_liquidacion(bigint)'],
        ['fin.fn_tramo_traido_a_otra(bigint,bigint,bigint)', 'fin.fn_movimientos_liquidacion(bigint)'],
        ['fin.fn_tramos_para_traer(bigint)', 'fin.fn_tramos_liquidacion(bigint)'],
        ['fin.fn_traer_tramo(bigint,bigint,boolean,text)', 'fin.fn_guardar_tramo_liquidacion(bigint,boolean,numeric,text,numeric,text,bigint)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x WHERE c.oid = 'fin.movimiento_liquidacion'::regclass LOOP
        EXECUTE format('GRANT %s ON fin.movimiento_traido TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- Control (no guarda nada): las liquidaciones en borrador se siguen pudiendo leer
DO $t$
DECLARE r record; n integer := 0;
BEGIN
    FOR r IN SELECT id FROM fin.liquidacion_mensual WHERE estado = 'borrador' AND eliminado_en IS NULL ORDER BY id DESC LIMIT 5 LOOP
        PERFORM count(*) FROM fin.fn_movimientos_liquidacion(r.id);
        PERFORM count(*) FROM fin.fn_tramos_liquidacion(r.id);
        n := n + 1;
    END LOOP;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 467 aplicada' AS resultado,
       position('fin.fn_tramo_traido_a_otra(' IN pg_get_functiondef('fin.fn_movimientos_liquidacion(bigint)'::regprocedure)) > 0 AS parche_puesto,
       CASE WHEN to_regrole('tc_app') IS NULL THEN 'no existe el rol tc_app'
            WHEN has_function_privilege('tc_app', 'fin.fn_traer_tramo(bigint,bigint,boolean,text)', 'EXECUTE')
             AND has_function_privilege('tc_app', 'fin.fn_tramos_para_traer(bigint)', 'EXECUTE') THEN 'sí' ELSE 'NO: avisar' END AS la_web_la_puede_usar;

COMMIT;
