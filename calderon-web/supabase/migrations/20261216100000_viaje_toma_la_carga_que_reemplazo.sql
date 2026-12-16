-- =====================================================================================
-- Migración 475 · El viaje sale de la carga que reemplazó a la anulada (también cuando hay más de una cerca)
-- =====================================================================================
-- Caso (16/12/2026): SPKP65 (Reim, Francisco). La carga de salida se anuló y se registró la buena, pero el viaje
-- siguió saliendo de la anulada: Telemetría mostraba «salió 14/12/2026 10:03», la fecha de la carga anulada, y desde
-- ahí medía km, litros y programador. Lo mismo pasaba en el cierre de combustible que salía de esa carga.
--
-- La 381 ya hacía esto, pero solo si había UNA sola carga de corte posible a 3 días o menos. Si había dos (por ejemplo,
-- la buena y el próximo lleno, o tanque y mochila en la misma parada), no elegía y dejaba la anulada.
--
--   · ops.fn_salida_que_reemplaza(viaje): qué carga reemplaza a la salida anulada, y si no hay, por qué.
--       1. La que la reemplaza con «anula_id» (siguiendo la cadena hasta una vigente). Si está a tanque lleno y no
--          estaba marcada como corte de viaje, se marca (la anulada lo era).
--       2. Si no, entre las cargas de corte vigentes del camión a 3 días o menos que no sean la salida de otro viaje o
--          cierre: la más cercana en el tiempo a la anulada; si en esa parada hay otra de corte dentro de las 2 horas
--          siguientes, la última de la parada.
--       3. Si no hay ninguna de corte pero sí una a tanque lleno cerca, no la elige: avisa que hay que marcarla como
--          corte de viaje (y al marcarla el viaje la toma solo).
--   · ops.fn_viaje_corregir_salida(camión): usa esa regla. Después acomoda los cierres en borrador del camión
--     (fue.fn_acomodar_viajes_camion, de la 298) para que el cierre salga de la carga buena.
--   · tg_59_viaje_sigue_salida: corre también cuando cambia «anula_id», el camión o «tanque lleno» de una carga.
--   · Incluye lo de la 381 (se puede correr aunque la 381 no se haya corrido).
--   · Al final corrige los viajes abiertos que hoy salen de una carga anulada y lista los que no pudo corregir y por qué.
-- Se puede correr más de una vez.
--
-- Va en dos partes (16/12: la primera versión, en una sola transacción, chocó con la app: «deadlock detected»):
--   1 · funciones y disparadores. Los disparadores se reemplazan con CREATE OR REPLACE TRIGGER (no DROP), que no frena
--       a quien solo lee las tablas. Si las tablas están ocupadas, espera hasta 10 s y avisa en vez de trabarse.
--   2 · corrección de los viajes abiertos, en otra transacción.
-- Si alguna parte da «lock timeout» o «deadlock», se vuelve a correr entera: no deja nada a medias.
-- =====================================================================================

-- ===================================== PARTE 1 =====================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- Lo que no cambia en un viaje: número, camión y carga de salida (esta solo la cambia ops.fn_viaje_corregir_salida)
CREATE OR REPLACE FUNCTION ops.fn_viaje_chofer_inmutables()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.numero IS DISTINCT FROM OLD.numero OR NEW.camion_id IS DISTINCT FROM OLD.camion_id
       OR (NEW.carga_salida_id IS DISTINCT FROM OLD.carga_salida_id AND coalesce(current_setting('ops.viaje_salida_fn', true), '') <> '1') THEN
        RAISE EXCEPTION 'La columna ops.viaje_chofer (número, camión o carga de salida) es inmutable (id=%): registrar anulación, nueva versión o nueva vigencia',
            OLD.id USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END $function$;

CREATE OR REPLACE TRIGGER tg_30_inmutables BEFORE UPDATE ON ops.viaje_chofer FOR EACH ROW EXECUTE FUNCTION ops.fn_viaje_chofer_inmutables();

-- -----------------------------------------------------------------------------
-- Qué carga reemplaza a la salida anulada de un viaje (o por qué no hay)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.fn_salida_que_reemplaza(p_viaje bigint)
RETURNS TABLE (carga_id bigint, fecha_hora timestamptz, marcar_corte boolean, como text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v record; c record; u record; v_lleno record;
BEGIN
    SELECT vc.id, vc.camion_id, vc.carga_salida_id, vc.salida_ts, s.fecha_hora AS fecha_anulada,
           (s.estado_validacion = 'anulada' OR s.eliminado_en IS NOT NULL) AS anulada
      INTO v
      FROM ops.viaje_chofer vc JOIN fue.carga_combustible s ON s.id = vc.carga_salida_id
     WHERE vc.id = p_viaje;
    IF v.id IS NULL THEN RETURN; END IF;
    IF NOT v.anulada THEN
        RETURN QUERY SELECT NULL::bigint, NULL::timestamptz, false, 'La carga de salida está vigente'::text; RETURN;
    END IF;

    -- 1 · La que la reemplaza con anula_id, siguiendo la cadena hasta una vigente
    WITH RECURSIVE cad AS (
        SELECT x.id, x.camion_id, x.fecha_hora, x.es_frontera, x.tanque_lleno AND x.deposito_id IS NULL AND x.tanque_reefer_id IS NULL AS tanque_lleno,
               x.estado_validacion, x.eliminado_en, 1 AS n
          FROM fue.carga_combustible x WHERE x.anula_id = v.carga_salida_id
        UNION ALL
        SELECT x.id, x.camion_id, x.fecha_hora, x.es_frontera, x.tanque_lleno AND x.deposito_id IS NULL AND x.tanque_reefer_id IS NULL,
               x.estado_validacion, x.eliminado_en, cad.n + 1
          FROM fue.carga_combustible x JOIN cad ON x.anula_id = cad.id WHERE cad.n < 20)
    SELECT * INTO c FROM cad
     WHERE cad.estado_validacion <> 'anulada' AND cad.eliminado_en IS NULL AND cad.camion_id = v.camion_id
     ORDER BY cad.n DESC, cad.id DESC LIMIT 1;
    IF c.id IS NOT NULL THEN
        IF c.fecha_hora > now() THEN
            RETURN QUERY SELECT NULL::bigint, NULL::timestamptz, false,
                format('La carga #%s que la reemplaza tiene fecha futura', c.id); RETURN;
        ELSIF c.es_frontera THEN
            RETURN QUERY SELECT c.id, c.fecha_hora, false, format('La reemplaza la carga #%s', c.id); RETURN;
        ELSIF c.tanque_lleno THEN
            RETURN QUERY SELECT c.id, c.fecha_hora, true,
                format('La reemplaza la carga #%s (a tanque lleno; pasa a ser corte de viaje, como la anulada)', c.id); RETURN;
        END IF;
        -- la que la reemplaza no está a tanque lleno: no puede ser salida; se busca por fecha
    END IF;

    -- 2 · Cargas de corte vigentes del camión a 3 días o menos, libres: la más cercana; en su parada, la última
    SELECT x.id, x.fecha_hora INTO c
      FROM fue.carga_combustible x
     WHERE x.camion_id = v.camion_id AND x.es_frontera AND x.estado_validacion <> 'anulada' AND x.eliminado_en IS NULL
       AND x.id <> v.carga_salida_id AND x.fecha_hora <= now()
       AND abs(extract(epoch FROM x.fecha_hora - v.fecha_anulada)) <= 3 * 86400
       AND NOT EXISTS (SELECT 1 FROM ops.viaje_chofer o WHERE o.carga_salida_id = x.id AND o.id <> v.id
                          AND o.estado <> 'anulado' AND o.eliminado_en IS NULL)
       AND NOT EXISTS (SELECT 1 FROM fue.cierre_viaje k WHERE k.carga_salida_id = x.id
                          AND k.estado <> 'anulado' AND k.eliminado_en IS NULL)
     ORDER BY abs(extract(epoch FROM x.fecha_hora - v.fecha_anulada)), x.id DESC
     LIMIT 1;
    IF c.id IS NOT NULL THEN
        SELECT x.id, x.fecha_hora INTO u
          FROM fue.carga_combustible x
         WHERE x.camion_id = v.camion_id AND x.es_frontera AND x.estado_validacion <> 'anulada' AND x.eliminado_en IS NULL
           AND x.fecha_hora > c.fecha_hora AND x.fecha_hora <= c.fecha_hora + interval '2 hours' AND x.fecha_hora <= now()
           AND NOT EXISTS (SELECT 1 FROM ops.viaje_chofer o WHERE o.carga_salida_id = x.id AND o.id <> v.id
                              AND o.estado <> 'anulado' AND o.eliminado_en IS NULL)
           AND NOT EXISTS (SELECT 1 FROM fue.cierre_viaje k WHERE k.carga_salida_id = x.id
                              AND k.estado <> 'anulado' AND k.eliminado_en IS NULL)
         ORDER BY x.fecha_hora DESC, x.id DESC LIMIT 1;
        IF u.id IS NOT NULL THEN c := u; END IF;
        RETURN QUERY SELECT c.id, c.fecha_hora, false,
            format('La carga de corte más cercana a la anulada es la #%s', c.id); RETURN;
    END IF;

    -- 3 · Ninguna de corte: ¿hay una a tanque lleno cerca sin marcar?
    SELECT x.id, x.fecha_hora INTO v_lleno
      FROM fue.carga_combustible x
     WHERE x.camion_id = v.camion_id AND x.tanque_lleno AND NOT x.es_frontera AND x.deposito_id IS NULL AND x.tanque_reefer_id IS NULL
       AND x.estado_validacion <> 'anulada' AND x.eliminado_en IS NULL AND x.fecha_hora <= now()
       AND abs(extract(epoch FROM x.fecha_hora - v.fecha_anulada)) <= 3 * 86400
     ORDER BY abs(extract(epoch FROM x.fecha_hora - v.fecha_anulada)) LIMIT 1;
    IF v_lleno.id IS NOT NULL THEN
        RETURN QUERY SELECT NULL::bigint, NULL::timestamptz, false,
            format('La carga #%s (%s) está a tanque lleno pero no está marcada como corte de viaje: marcala y el viaje la toma sola',
                   v_lleno.id, to_char(v_lleno.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI'));
        RETURN;
    END IF;
    RETURN QUERY SELECT NULL::bigint, NULL::timestamptz, false,
        'No hay otra carga a tanque lleno del camión a 3 días o menos de la anulada: registrá la carga buena como corte de viaje'::text;
END $function$;
REVOKE ALL ON FUNCTION ops.fn_salida_que_reemplaza(bigint) FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- Cada viaje abierto del camión con la salida anulada pasa a la carga que la reemplaza
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.fn_viaje_corregir_salida(p_camion bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v record; c record; r jsonb := '[]'::jsonb;
BEGIN
    FOR v IN SELECT vc.id, vc.numero, vc.carga_salida_id, vc.salida_ts
               FROM ops.viaje_chofer vc JOIN fue.carga_combustible s ON s.id = vc.carga_salida_id
              WHERE vc.camion_id = p_camion AND vc.estado = 'abierto' AND vc.eliminado_en IS NULL
                AND (s.estado_validacion = 'anulada' OR s.eliminado_en IS NOT NULL)
              ORDER BY vc.salida_ts
              FOR UPDATE OF vc LOOP
        SELECT * INTO c FROM ops.fn_salida_que_reemplaza(v.id);
        IF c.carga_id IS NULL THEN
            r := r || jsonb_build_object('viaje', v.numero, 'carga_anulada', v.carga_salida_id, 'sin_corregir', c.como);
            CONTINUE;
        END IF;
        IF c.marcar_corte THEN
            UPDATE fue.carga_combustible SET es_frontera = true WHERE id = c.carga_id AND NOT es_frontera;
        END IF;
        PERFORM set_config('ops.viaje_salida_fn', '1', true);
        PERFORM set_config('ops.viaje_chofer_fn', '1', true);
        UPDATE ops.viaje_chofer SET carga_salida_id = c.carga_id, salida_ts = c.fecha_hora WHERE id = v.id;
        PERFORM set_config('ops.viaje_salida_fn', '', true);
        r := r || jsonb_build_object('viaje', v.numero, 'carga_anulada', v.carga_salida_id, 'carga_nueva', c.carga_id,
                                     'salida_antes', v.salida_ts, 'salida_ahora', c.fecha_hora, 'como', c.como);
    END LOOP;

    -- Los cierres en borrador del camión se acomodan a los cortes vigentes (migración 298)
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(r) e WHERE e ? 'carga_nueva')
       AND to_regprocedure('fue.fn_acomodar_viajes_camion(bigint,text)') IS NOT NULL THEN
        BEGIN
            PERFORM fue.fn_acomodar_viajes_camion(p_camion, 'La carga de salida se anuló y se registró la buena');
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'No se acomodaron los cierres del camión %: %', p_camion, SQLERRM;
        END;
    END IF;
    RETURN r;
END $function$;
REVOKE ALL ON FUNCTION ops.fn_viaje_corregir_salida(bigint) FROM PUBLIC;

-- Corre sola al registrar una carga, anularla, cambiarle la fecha, el camión, el corte, el tanque lleno o el reemplazo
CREATE OR REPLACE FUNCTION ops.fn_tg_viaje_sigue_salida()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE r jsonb;
BEGIN
    IF NEW.camion_id IS NULL THEN RETURN NULL; END IF;
    BEGIN
        r := ops.fn_viaje_corregir_salida(NEW.camion_id);
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(r) e WHERE e ? 'carga_nueva') THEN
            RAISE NOTICE 'Viaje con la salida corregida: %', r;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'No se corrigió la salida del viaje del camión %: %', NEW.camion_id, SQLERRM;
    END;
    RETURN NULL;
END $function$;

CREATE OR REPLACE TRIGGER tg_59_viaje_sigue_salida
    AFTER INSERT OR UPDATE OF es_frontera, tanque_lleno, estado_validacion, fecha_hora, eliminado_en, anula_id, camion_id
    ON fue.carga_combustible
    FOR EACH ROW EXECUTE FUNCTION ops.fn_tg_viaje_sigue_salida();

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ===================================== PARTE 2 =====================================
-- Corrige los viajes abiertos que hoy salen de una carga anulada
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TEMP TABLE _m475 (camion_id bigint, resultado jsonb) ON COMMIT DROP;
INSERT INTO _m475
SELECT q.camion_id, ops.fn_viaje_corregir_salida(q.camion_id)
  FROM (SELECT DISTINCT vc.camion_id
          FROM ops.viaje_chofer vc JOIN fue.carga_combustible s ON s.id = vc.carga_salida_id
         WHERE vc.estado = 'abierto' AND vc.eliminado_en IS NULL
           AND (s.estado_validacion = 'anulada' OR s.eliminado_en IS NOT NULL)) q;

SELECT 'Listo: el viaje sale de la carga que reemplazó a la anulada' AS resultado,
       c.patente, e ->> 'viaje' AS viaje,
       CASE WHEN e ? 'carga_nueva'
            THEN format('Salida corregida: carga #%s (%s) → #%s (%s)', e ->> 'carga_anulada',
                        to_char((e ->> 'salida_antes')::timestamptz AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI'),
                        e ->> 'carga_nueva',
                        to_char((e ->> 'salida_ahora')::timestamptz AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI'))
            ELSE format('Sin corregir (sale de la carga anulada #%s): %s', e ->> 'carga_anulada', e ->> 'sin_corregir') END AS detalle
  FROM _m475 m CROSS JOIN LATERAL jsonb_array_elements(m.resultado) e
  LEFT JOIN mae.camion c ON c.id = m.camion_id
UNION ALL
SELECT 'Listo: el viaje sale de la carga que reemplazó a la anulada', NULL, NULL,
       'No había viajes abiertos saliendo de una carga anulada'
 WHERE NOT EXISTS (SELECT 1 FROM _m475 m CROSS JOIN LATERAL jsonb_array_elements(m.resultado) e);

COMMIT;
