-- =====================================================================================
-- Migración 424 · Orden de carga y carga registrada a mano: que no queden sueltas ni se dupliquen
-- =====================================================================================
-- Caso (03/12/2026): OC-000039 (SDKZ68) y OC-000040 (SDKZ64) figuraban «vencidas sin ticket», pero las cargas ya se
-- habían registrado a mano desde Combustible › Cargas (cargas 166 y 167). La orden quedó suelta: pedía el ticket y,
-- al subírselo, aparecía en «para registrar», donde registrarla duplicaba la carga. Ya había pasado con la OC-000043
-- (379/380). Pedido: «no quiero que siga pasando».
--
--   1 · fue.fn_carga_parecida(orden, excepto): la carga del mismo tractor que no está en ninguna orden, registrada entre
--       1 h antes de autorizada la orden y 12 h después de que vence. Primero la de la misma estación; después la más
--       cercana a la hora en que se autorizó.
--   2 · Sola, al guardar una carga: si quedó sin orden y el tractor tiene UNA sola orden abierta (autorizada o
--       cargada, sin carga) que le corresponde, se unen. Disparador diferido tg_97_unir_orden en fue.carga_combustible:
--       corre al final de la transacción, cuando «Registrar carga» de la orden ya puso su carga. Nunca frena el guardado
--       de la carga: si algo falla, la deja como estaba.
--   3 · Freno: «Registrar carga» de una orden no crea otra carga si el tractor ya tiene una parecida sin orden
--       («Este tractor ya tiene registrada la carga N…»). Disparador tg_15_carga_parecida en fue.orden_carga.
--       No frena lo automático (Enex, remitos: fue.automatico) ni «Es otra carga».
--   4 · fue.fn_unir_orden_con_carga(orden, carga): botón «Es esta carga». Lo usan quienes registran cargas y
--       Gerencia, Adm. de combustible y TI (los mismos que suben el ticket por el chofer). La orden queda «cargada»
--       con su carga; si no tenía ticket, queda cerrada sin ticket (el ticket va con la carga).
--   5 · fue.fn_registrar_carga_orden_otra(orden, inicia_viaje, ajustes): «Es otra carga, registrar igual».
--   6 · fue.fn_cargas_parecidas(): para la pantalla, las órdenes abiertas (60 días) con una carga parecida.
-- No cambia web.version_base. Pide la 360 y la 379. Se puede correr más de una vez. No toca datos.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF coalesce((SELECT valor::text::int FROM ref.parametro WHERE codigo = 'web.version_base'), 0) < 304 THEN
        RAISE EXCEPTION 'Primero hay que aplicar la migración 304. La base está en la %',
            coalesce((SELECT valor::text FROM ref.parametro WHERE codigo = 'web.version_base'), '?');
    END IF;
    IF to_regprocedure('fue.fn_ordenes_vencidas_sin_ticket()') IS NULL THEN
        RAISE EXCEPTION 'Falta el cambio 360 (20261126140000_chile_vencida_sin_ticket.sql)';
    END IF;
    IF to_regprocedure('fue.fn_orden_sin_ticket(bigint,text)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 379 (20261127090000_orden_cerrada_sin_ticket.sql)';
    END IF;
    IF to_regprocedure('fue.fn_registrar_carga_orden(bigint,boolean,jsonb)') IS NULL OR to_regprocedure('fue.fn_puede_registrar_cargas()') IS NULL THEN
        RAISE EXCEPTION 'Faltan funciones de las órdenes de carga (fn_registrar_carga_orden, fn_puede_registrar_cargas)';
    END IF;
END $v$;

-- Copia los permisos de ejecución: solo roles tc_* (nunca tc_cliente) y authenticated (como la 304 y la 360)
CREATE OR REPLACE FUNCTION pg_temp.fn_copiar_permisos(p_de regprocedure, p_a regprocedure)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE g text;
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', p_a);
    FOR g IN SELECT r.rolname FROM pg_roles r
              WHERE (r.rolname LIKE 'tc\_%' AND r.rolname <> 'tc_cliente') OR r.rolname = 'authenticated' LOOP
        IF has_function_privilege(g, p_de, 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', p_a, g);
        END IF;
    END LOOP;
END $fn$;

-- ------------------------------------------------------------------ 1 · La carga parecida de una orden
CREATE OR REPLACE FUNCTION fue.fn_carga_parecida(o fue.orden_carga, p_excepto bigint DEFAULT NULL)
RETURNS bigint
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
    SELECT c.id
      FROM fue.carga_combustible c
     WHERE o.camion_id IS NOT NULL AND o.genset_id IS NULL
       AND c.camion_id = o.camion_id
       AND c.eliminado_en IS NULL AND c.estado_validacion <> 'anulada'
       AND c.id IS DISTINCT FROM p_excepto
       AND c.fecha_hora >= coalesce(o.autorizada_en, o.creada_en) - interval '1 hour'
       AND c.fecha_hora <= o.vence_en + interval '12 hours'
       AND NOT EXISTS (SELECT 1 FROM fue.orden_carga x WHERE x.carga_id = c.id)
     ORDER BY (c.estacion_id = o.estacion_id) DESC, abs(extract(epoch FROM c.fecha_hora - coalesce(o.autorizada_en, o.creada_en))), c.id
     LIMIT 1
$f$;
COMMENT ON FUNCTION fue.fn_carga_parecida(fue.orden_carga, bigint) IS
    'Migración 424: carga del mismo tractor sin orden, registrada entre 1 h antes de autorizada la orden y 12 h después de que vence (primero la de la misma estación).';
REVOKE ALL ON FUNCTION fue.fn_carga_parecida(fue.orden_carga, bigint) FROM PUBLIC;

-- ------------------------------------------------------------------ Unir una orden con una carga (interna)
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
    v_sin boolean;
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
    IF EXISTS (SELECT 1 FROM fue.orden_carga x WHERE x.carga_id = k.id) THEN
        RAISE EXCEPTION 'La carga % ya es de la orden %', k.id, (SELECT x.numero FROM fue.orden_carga x WHERE x.carga_id = k.id LIMIT 1) USING ERRCODE = '55000';
    END IF;
    IF k.fecha_hora < coalesce(o.autorizada_en, o.creada_en) - interval '1 hour' OR k.fecha_hora > o.vence_en + interval '12 hours' THEN
        RAISE EXCEPTION 'La carga % es de otro momento que la orden % (no está entre que se autorizó y que venció)', k.id, o.numero USING ERRCODE = '22023';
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
           observacion = left(concat_ws(' · ', nullif(btrim(observacion), ''), format('Unida con la carga %s (%s)', k.id, p_como)), 1000)
     WHERE id = o.id;
    PERFORM set_config('fue.uniendo_orden', '', true);
    RETURN jsonb_build_object('orden', o.numero, 'carga_id', k.id);
END $f$;
COMMENT ON FUNCTION fue.fn_unir_orden_con_carga_interna(bigint, bigint, text) IS
    'Migración 424: une una orden abierta con una carga ya registrada del mismo tractor (sin controlar quién). La usan fn_unir_orden_con_carga y el disparador tg_97_unir_orden.';
REVOKE ALL ON FUNCTION fue.fn_unir_orden_con_carga_interna(bigint, bigint, text) FROM PUBLIC;

-- ------------------------------------------------------------------ 4 · «Es esta carga»
CREATE OR REPLACE FUNCTION fue.fn_unir_orden_con_carga(p_orden bigint, p_carga bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
BEGIN
    IF NOT (fue.fn_puede_registrar_cargas()
            OR EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = aud.fn_usuario_actual() AND rol_codigo IN ('gerencia', 'adm_combustible', 'ti'))) THEN
        RAISE EXCEPTION 'Unir una orden con su carga lo hacen quienes registran cargas, Gerencia, Adm. de combustible o TI' USING ERRCODE = '42501';
    END IF;
    RETURN fue.fn_unir_orden_con_carga_interna(p_orden, p_carga, 'la carga ya estaba registrada');
END $f$;
COMMENT ON FUNCTION fue.fn_unir_orden_con_carga(bigint, bigint) IS
    'Migración 424: «Es esta carga». La orden queda cargada con la carga que ya estaba registrada; si no tenía ticket, cerrada sin ticket.';
SELECT pg_temp.fn_copiar_permisos('fue.fn_registrar_carga_orden(bigint,boolean,jsonb)'::regprocedure, 'fue.fn_unir_orden_con_carga(bigint,bigint)'::regprocedure);

-- ------------------------------------------------------------------ 5 · «Es otra carga, registrar igual»
CREATE OR REPLACE FUNCTION fue.fn_registrar_carga_orden_otra(p_orden bigint, p_inicia_viaje boolean, p_ajustes jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_r jsonb;
BEGIN
    PERFORM set_config('fue.es_otra_carga', p_orden::text, true);
    v_r := fue.fn_registrar_carga_orden(p_orden, p_inicia_viaje, p_ajustes);
    PERFORM set_config('fue.es_otra_carga', '', true);
    RETURN v_r;
END $f$;
COMMENT ON FUNCTION fue.fn_registrar_carga_orden_otra(bigint, boolean, jsonb) IS
    'Migración 424: «Registrar carga» de la orden aunque el tractor ya tenga una carga parecida sin orden (quien registra dijo que es otra).';
SELECT pg_temp.fn_copiar_permisos('fue.fn_registrar_carga_orden(bigint,boolean,jsonb)'::regprocedure, 'fue.fn_registrar_carga_orden_otra(bigint,boolean,jsonb)'::regprocedure);

-- ------------------------------------------------------------------ 3 · Freno: no crear otra carga si ya hay una parecida
CREATE OR REPLACE FUNCTION fue.fn_tg_orden_carga_parecida()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_id bigint; k fue.carga_combustible%ROWTYPE;
BEGIN
    IF NEW.genset_id IS NOT NULL OR NEW.camion_id IS NULL THEN RETURN NEW; END IF;
    IF coalesce(current_setting('fue.automatico', true), '') = '1'
       OR coalesce(current_setting('fue.uniendo_orden', true), '') = NEW.id::text
       OR coalesce(current_setting('fue.es_otra_carga', true), '') = NEW.id::text THEN
        RETURN NEW;
    END IF;
    v_id := fue.fn_carga_parecida(NEW, NEW.carga_id);
    IF v_id IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO k FROM fue.carga_combustible WHERE id = v_id;
    RAISE EXCEPTION 'Este tractor ya tiene registrada la carga % (% · % L · %). Si es la misma, tocá «Es esta carga»; si es otra, «Es otra carga».',
        k.id, to_char(k.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI'),
        translate(to_char(k.litros, 'FM999G990D00'), ',.', '.,'),
        coalesce((SELECT e.nombre FROM mae.estacion_servicio e WHERE e.id = k.estacion_id), 'sin estación')
        USING ERRCODE = '23505';
END $f$;
REVOKE ALL ON FUNCTION fue.fn_tg_orden_carga_parecida() FROM PUBLIC;
DROP TRIGGER IF EXISTS tg_15_carga_parecida ON fue.orden_carga;
CREATE TRIGGER tg_15_carga_parecida BEFORE UPDATE OF carga_id ON fue.orden_carga
    FOR EACH ROW WHEN (OLD.carga_id IS NULL AND NEW.carga_id IS NOT NULL)
    EXECUTE FUNCTION fue.fn_tg_orden_carga_parecida();

-- ------------------------------------------------------------------ 2 · Sola: la carga sin orden se une con su orden
CREATE OR REPLACE FUNCTION fue.fn_tg_unir_orden_sola()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE k fue.carga_combustible%ROWTYPE; v_ids bigint[]; v_err text;
BEGIN
    BEGIN
        SELECT * INTO k FROM fue.carga_combustible WHERE id = NEW.id;
        IF k.id IS NULL OR k.eliminado_en IS NOT NULL OR k.estado_validacion = 'anulada' OR k.camion_id IS NULL THEN RETURN NULL; END IF;
        IF EXISTS (SELECT 1 FROM fue.orden_carga x WHERE x.carga_id = k.id) THEN RETURN NULL; END IF;   -- ya es de una orden
        SELECT array_agg(o.id) INTO v_ids
          FROM fue.orden_carga o
         WHERE o.camion_id = k.camion_id AND o.genset_id IS NULL AND o.carga_id IS NULL AND o.estado IN ('autorizada', 'cargada')
           AND k.fecha_hora >= coalesce(o.autorizada_en, o.creada_en) - interval '1 hour'
           AND k.fecha_hora <= o.vence_en + interval '12 hours';
        IF coalesce(cardinality(v_ids), 0) = 1
           AND fue.fn_carga_parecida((SELECT o FROM fue.orden_carga o WHERE o.id = v_ids[1]), NULL) = k.id THEN
            PERFORM fue.fn_unir_orden_con_carga_interna(v_ids[1], k.id, 'sola: se registró sin pasar por la orden');
        END IF;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
        RAISE WARNING 'Migración 424: no se pudo unir la carga % con su orden: %', NEW.id, v_err;
    END;
    RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION fue.fn_tg_unir_orden_sola() FROM PUBLIC;
DROP TRIGGER IF EXISTS tg_97_unir_orden ON fue.carga_combustible;
CREATE CONSTRAINT TRIGGER tg_97_unir_orden AFTER INSERT ON fue.carga_combustible
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION fue.fn_tg_unir_orden_sola();

-- ------------------------------------------------------------------ 6 · Para la pantalla
CREATE OR REPLACE FUNCTION fue.fn_cargas_parecidas()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE v_puede boolean := fue.fn_puede_registrar_cargas()
            OR EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = aud.fn_usuario_actual() AND rol_codigo IN ('gerencia', 'adm_combustible', 'ti'));
BEGIN
    IF NOT v_puede THEN RAISE EXCEPTION 'Sin permiso para ver las cargas de las órdenes' USING ERRCODE = '42501'; END IF;
    RETURN coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                   'orden_id', x.id, 'numero', x.numero, 'carga_id', k.id, 'fecha_hora', k.fecha_hora, 'litros', k.litros,
                   'estacion', e.nombre, 'misma_estacion', k.estacion_id = x.estacion_id, 'medio_pago', k.medio_pago,
                   'importe', k.importe_original, 'moneda', k.moneda) ORDER BY x.id)
          FROM (SELECT o.*, fue.fn_carga_parecida(o, NULL) AS parecida
                  FROM fue.orden_carga o
                 WHERE o.estado IN ('autorizada', 'cargada') AND o.carga_id IS NULL AND o.genset_id IS NULL AND o.camion_id IS NOT NULL
                   AND coalesce(o.autorizada_en, o.creada_en) > now() - interval '60 days') x
          JOIN fue.carga_combustible k ON k.id = x.parecida
          LEFT JOIN mae.estacion_servicio e ON e.id = k.estacion_id), '[]'::jsonb);
END $f$;
COMMENT ON FUNCTION fue.fn_cargas_parecidas() IS
    'Migración 424: órdenes abiertas (60 días) cuyo tractor ya tiene una carga registrada sin orden en ese momento, para «Es esta carga».';
SELECT pg_temp.fn_copiar_permisos('fue.fn_ordenes_vencidas_sin_ticket()'::regprocedure, 'fue.fn_cargas_parecidas()'::regprocedure);

COMMIT;

-- Resultado: lo que hoy quedaría para «Es esta carga»
SELECT 'migración 424 aplicada' AS que,
       to_regprocedure('fue.fn_unir_orden_con_carga(bigint,bigint)') IS NOT NULL
         AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tg_97_unir_orden' AND tgrelid = 'fue.carga_combustible'::regclass)
         AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tg_15_carga_parecida' AND tgrelid = 'fue.orden_carga'::regclass) AS con_union_y_freno,
       coalesce((SELECT string_agg(o.numero || ' → carga ' || fue.fn_carga_parecida(o, NULL), ', ' ORDER BY o.id)
                   FROM fue.orden_carga o
                  WHERE o.estado IN ('autorizada', 'cargada') AND o.carga_id IS NULL AND o.genset_id IS NULL AND o.camion_id IS NOT NULL
                    AND coalesce(o.autorizada_en, o.creada_en) > now() - interval '60 days'
                    AND fue.fn_carga_parecida(o, NULL) IS NOT NULL), 'ninguna') AS ordenes_con_carga_ya_registrada;
