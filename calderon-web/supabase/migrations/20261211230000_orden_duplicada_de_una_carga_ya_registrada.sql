-- Migración 463 · Órdenes de carga duplicadas: la carga ya está registrada (aunque sea con otra orden)
-- No cambia web.version_base. Necesita la 424 (20261203235500_orden_y_carga_a_mano.sql): correrla primero.
--
-- Caso (11/12/2026): OC-000055, OC-000063, OC-000065 y OC-000070 aparecían en «Cargas de órdenes para registrar»
-- con la carga ya registrada (cargas 188, 194, 198 y 201: mismo tractor, misma estación, mismos litros).
-- Dos caminos: el chofer informó la carga con el ticket después de que la oficina ya la había registrado, o el
-- tractor tuvo dos órdenes para una sola carga. Registrarlas desde ahí duplicaba el combustible.
-- La 424 sola no alcanzaba: solo miraba cargas que no fueran de ninguna orden y una ventana de tiempo corta.
--
-- Qué hace:
--   1 · fue.fn_carga_misma(orden, excepto, horas): «la misma carga» = mismo tractor, misma estación y los mismos
--       litros que cargó la orden (hasta 1 L de diferencia), aunque ya sea de otra orden. Desde <horas> antes de
--       autorizada la orden hasta 12 h después de terminada.
--   2 · fue.fn_carga_parecida (la de la 424) ahora mira primero «la misma carga» (hasta 48 h antes) y después lo de
--       siempre. Con eso la pantalla muestra «Este tractor ya tiene registrada la carga N» con «Es esta carga» /
--       «Es otra carga», y «Registrar carga» frena antes de duplicar.
--   3 · «Es esta carga» ahora también une cuando la carga ya es de otra orden (queda anotado de cuál).
--   4 · Sola: cuando una orden queda «cargada» y la misma carga ya está registrada (hasta 12 h antes), se une sola y
--       no aparece en «para registrar». Disparador tg_16_misma_carga. Nunca frena al chofer: si algo falla, sigue.
-- No toca datos (las cuatro órdenes van en un script aparte). No activa RLS. Se puede correr más de una vez.
-- Resultado: una fila por orden abierta que hoy tiene su carga ya registrada, y si se uniría sola o con el botón.

BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fue.fn_unir_orden_con_carga_interna(bigint,bigint,text)') IS NULL OR to_regprocedure('fue.fn_cargas_parecidas()') IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tg_15_carga_parecida' AND tgrelid = 'fue.orden_carga'::regclass) THEN
        RAISE EXCEPTION 'Falta la migración 424 (20261203235500_orden_y_carga_a_mano.sql): correrla primero';
    END IF;
END $v$;

-- ------------------------------------------------------------------ 1 · La misma carga
CREATE OR REPLACE FUNCTION fue.fn_carga_misma(o fue.orden_carga, p_excepto bigint DEFAULT NULL, p_horas_antes integer DEFAULT 48)
RETURNS bigint
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT c.id
      FROM fue.carga_combustible c
     WHERE o.camion_id IS NOT NULL AND o.genset_id IS NULL AND o.litros_cargados IS NOT NULL
       AND c.camion_id = o.camion_id AND c.estacion_id = o.estacion_id
       AND c.eliminado_en IS NULL AND c.estado_validacion <> 'anulada'
       AND c.id IS DISTINCT FROM p_excepto
       AND abs(c.litros - o.litros_cargados) <= 1
       AND c.fecha_hora >= coalesce(o.autorizada_en, o.creada_en) - make_interval(hours => p_horas_antes)
       AND c.fecha_hora <= greatest(o.vence_en, o.cargada_en, o.creada_en) + interval '12 hours'
     ORDER BY abs(c.litros - o.litros_cargados), abs(extract(epoch FROM c.fecha_hora - coalesce(o.autorizada_en, o.creada_en))), c.id
     LIMIT 1
$f$;
COMMENT ON FUNCTION fue.fn_carga_misma(fue.orden_carga, bigint, integer) IS
    'Migración 463: carga ya registrada del mismo tractor, en la misma estación y por los mismos litros que cargó la orden (±1 L), aunque sea de otra orden.';
REVOKE ALL ON FUNCTION fue.fn_carga_misma(fue.orden_carga, bigint, integer) FROM PUBLIC;

-- ------------------------------------------------------------------ 2 · La parecida: primero la misma; después, la de la 424
CREATE OR REPLACE FUNCTION fue.fn_carga_parecida(o fue.orden_carga, p_excepto bigint DEFAULT NULL)
RETURNS bigint
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT coalesce(
        fue.fn_carga_misma(o, p_excepto, 48),
        (SELECT c.id
           FROM fue.carga_combustible c
          WHERE o.camion_id IS NOT NULL AND o.genset_id IS NULL
            AND c.camion_id = o.camion_id
            AND c.eliminado_en IS NULL AND c.estado_validacion <> 'anulada'
            AND c.id IS DISTINCT FROM p_excepto
            AND c.fecha_hora >= coalesce(o.autorizada_en, o.creada_en) - interval '1 hour'
            AND c.fecha_hora <= o.vence_en + interval '12 hours'
            AND NOT EXISTS (SELECT 1 FROM fue.orden_carga x WHERE x.carga_id = c.id)
          ORDER BY (c.estacion_id = o.estacion_id) DESC, abs(extract(epoch FROM c.fecha_hora - coalesce(o.autorizada_en, o.creada_en))), c.id
          LIMIT 1))
$f$;
COMMENT ON FUNCTION fue.fn_carga_parecida(fue.orden_carga, bigint) IS
    'Migración 424 y 463: primero la misma carga (mismo tractor, estación y litros, aunque sea de otra orden); si no, una carga del tractor sin orden entre 1 h antes de autorizada y 12 h después de que vence.';
REVOKE ALL ON FUNCTION fue.fn_carga_parecida(fue.orden_carga, bigint) FROM PUBLIC;

-- ------------------------------------------------------------------ 3 · Unir (la de la 424; ahora también si la carga ya es de otra orden y es la misma)
CREATE OR REPLACE FUNCTION fue.fn_unir_orden_con_carga_interna(p_orden bigint, p_carga bigint, p_como text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    o fue.orden_carga%ROWTYPE;
    k fue.carga_combustible%ROWTYPE;
    v_usr bigint := aud.fn_usuario_actual();
    v_sin boolean; v_misma boolean; v_otra text;
BEGIN
    SELECT * INTO o FROM fue.orden_carga WHERE id = p_orden FOR UPDATE;
    IF o.id IS NULL OR o.genset_id IS NOT NULL OR o.camion_id IS NULL THEN RAISE EXCEPTION 'La orden no existe' USING ERRCODE = 'P0002'; END IF;
    IF o.carga_id IS NOT NULL THEN RAISE EXCEPTION 'La orden % ya tiene su carga registrada', o.numero USING ERRCODE = '55000'; END IF;
    IF o.estado NOT IN ('autorizada', 'cargada') THEN
        RAISE EXCEPTION 'La orden % está «%»: solo se une una orden autorizada o cargada', o.numero, o.estado USING ERRCODE = '55000';
    END IF;
    SELECT * INTO k FROM fue.carga_combustible WHERE id = p_carga FOR UPDATE;
    IF k.id IS NULL OR k.eliminado_en IS NOT NULL OR k.estado_validacion = 'anulada' THEN
        RAISE EXCEPTION 'La carga % no existe o está anulada', p_carga USING ERRCODE = 'P0002';
    END IF;
    IF k.camion_id IS DISTINCT FROM o.camion_id THEN
        RAISE EXCEPTION 'La carga % es de otro tractor que la orden %', k.id, o.numero USING ERRCODE = '22023';
    END IF;
    -- 463: la misma carga (estación y litros) se une aunque ya sea de otra orden o esté fuera de la ventana corta
    v_misma := k.estacion_id = o.estacion_id AND o.litros_cargados IS NOT NULL AND abs(k.litros - o.litros_cargados) <= 1
               AND k.fecha_hora >= coalesce(o.autorizada_en, o.creada_en) - interval '48 hours'
               AND k.fecha_hora <= greatest(o.vence_en, o.cargada_en, o.creada_en) + interval '12 hours';
    SELECT string_agg(x.numero, ', ' ORDER BY x.id) INTO v_otra FROM fue.orden_carga x WHERE x.carga_id = k.id;
    IF NOT v_misma THEN
        IF v_otra IS NOT NULL THEN
            RAISE EXCEPTION 'La carga % ya es de la orden %', k.id, v_otra USING ERRCODE = '55000';
        END IF;
        IF k.fecha_hora < coalesce(o.autorizada_en, o.creada_en) - interval '1 hour' OR k.fecha_hora > o.vence_en + interval '12 hours' THEN
            RAISE EXCEPTION 'La carga % es de otro momento que la orden % (no está entre que se autorizó y que venció)', k.id, o.numero USING ERRCODE = '22023';
        END IF;
    END IF;

    v_sin := jsonb_array_length(coalesce(o.tickets, '[]'::jsonb)) = 0 AND o.sin_ticket_motivo IS NULL;
    PERFORM set_config('fue.uniendo_orden', o.id::text, true);
    UPDATE fue.orden_carga
       SET estado = 'cargada',
           cargada_en = coalesce(cargada_en, k.fecha_hora),
           litros_cargados = coalesce(litros_cargados, round(k.litros, 1)),
           carga_id = k.id,
           sin_ticket_motivo = CASE WHEN v_sin THEN left(format('La carga %s ya estaba registrada: el ticket va con la carga', k.id), 300) ELSE sin_ticket_motivo END,
           sin_ticket_por = CASE WHEN v_sin THEN v_usr ELSE sin_ticket_por END,
           sin_ticket_en = CASE WHEN v_sin THEN now() ELSE sin_ticket_en END,
           observacion = left(concat_ws(' · ', nullif(btrim(observacion), ''),
                                        format('Unida con la carga %s (%s)', k.id, p_como) || coalesce(', que ya era de la orden ' || v_otra, '')), 1000)
     WHERE id = o.id;
    PERFORM set_config('fue.uniendo_orden', '', true);
    RETURN jsonb_build_object('orden', o.numero, 'carga_id', k.id);
END $f$;
COMMENT ON FUNCTION fue.fn_unir_orden_con_carga_interna(bigint, bigint, text) IS
    'Migración 424 y 463: une una orden abierta con una carga ya registrada del mismo tractor (sin controlar quién). Si es la misma carga (estación y litros), también cuando ya es de otra orden.';
REVOKE ALL ON FUNCTION fue.fn_unir_orden_con_carga_interna(bigint, bigint, text) FROM PUBLIC;

-- ------------------------------------------------------------------ 4 · Sola: la orden queda cargada y su carga ya estaba
CREATE OR REPLACE FUNCTION fue.fn_tg_orden_misma_carga()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_id bigint; v_otra text; v_err text;
BEGIN
    BEGIN
        IF NEW.genset_id IS NOT NULL OR NEW.camion_id IS NULL OR NEW.carga_id IS NOT NULL OR NEW.estado <> 'cargada' THEN RETURN NEW; END IF;
        IF TG_OP = 'UPDATE' AND OLD.estado = 'cargada' AND OLD.litros_cargados IS NOT DISTINCT FROM NEW.litros_cargados THEN RETURN NEW; END IF;
        v_id := fue.fn_carga_misma(NEW, NULL, 12);
        IF v_id IS NULL THEN RETURN NEW; END IF;
        SELECT string_agg(x.numero, ', ' ORDER BY x.id) INTO v_otra FROM fue.orden_carga x WHERE x.carga_id = v_id AND x.id IS DISTINCT FROM NEW.id;
        NEW.carga_id := v_id;
        NEW.observacion := left(concat_ws(' · ', nullif(btrim(NEW.observacion), ''),
                                          format('Unida sola con la carga %s: ya estaba registrada', v_id) || coalesce(' con la orden ' || v_otra, '')), 1000);
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
        RAISE WARNING 'Migración 463: no se pudo revisar si la carga de la orden ya estaba registrada: %', v_err;
    END;
    RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION fue.fn_tg_orden_misma_carga() FROM PUBLIC;
DROP TRIGGER IF EXISTS tg_16_misma_carga ON fue.orden_carga;
CREATE TRIGGER tg_16_misma_carga BEFORE INSERT OR UPDATE ON fue.orden_carga
    FOR EACH ROW EXECUTE FUNCTION fue.fn_tg_orden_misma_carga();

NOTIFY pgrst, 'reload schema';

SELECT * FROM (
    SELECT 1 AS orden, 'orden con la carga ya registrada' AS que, o.numero, m.carga, k.litros AS litros_carga, o.litros_cargados AS litros_orden,
           (SELECT string_agg(x.numero, ', ') FROM fue.orden_carga x WHERE x.carga_id = m.carga) AS la_carga_es_de,
           CASE WHEN fue.fn_carga_misma(o, NULL, 12) = m.carga THEN 'desde ahora se une sola'
                WHEN fue.fn_carga_misma(o, NULL, 48) = m.carga THEN 'misma carga, más de 12 h de diferencia: botón «Es esta carga»'
                ELSE 'carga sin orden del tractor: botón «Es esta carga»' END AS como
      FROM fue.orden_carga o
      CROSS JOIN LATERAL (SELECT fue.fn_carga_parecida(o, NULL) AS carga) m
      JOIN fue.carga_combustible k ON k.id = m.carga
     WHERE o.estado IN ('autorizada', 'cargada') AND o.carga_id IS NULL AND o.genset_id IS NULL AND o.camion_id IS NOT NULL
       AND coalesce(o.autorizada_en, o.creada_en) > now() - interval '60 days'
    UNION ALL
    SELECT 2, 'migración 463 aplicada', NULL, NULL, NULL, NULL, NULL, NULL
) x ORDER BY orden, numero;

COMMIT;
