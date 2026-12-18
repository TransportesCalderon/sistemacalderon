-- =====================================================================================
-- Migración 494 · El cierre no sale de una carga anulada (SWTB72)
-- =====================================================================================
-- Caso (18/12/2026): «quiero crear un cierre del tractor SWTB72, pero no me deja». El viaje VC-000109 salía de la
-- carga #218 (17/12 17:56, 1.422,51 L), que se anuló («mal cargados los tickets»). La buena, #229 (17/12 17:41,
-- 1.383,36 L), se registró 10 minutos DESPUÉS de anular la #218: cuando se anuló no había con qué reemplazarla, y el
-- viaje quedó saliendo de la anulada. Con la carga del 18/12 (#237) se preparó el cierre CV-000823 desde la #218
-- (anulada) hasta la #237, y ese cierre no se podía usar.
--
--   · ops.fn_preparar_cierre_combustible(viaje): si el viaje sale de una carga anulada, primero lo pasa a la que la
--     reemplazó (ops.fn_viaje_corregir_salida, de la 475). Si no hay con qué, frena y dice por qué (antes preparaba
--     el cierre desde la anulada).
--   · ops.fn_viaje_corregir_salida(camión): al pasar el viaje a la carga buena, anula el cierre en BORRADOR que salía
--     de la anulada (se vuelve a preparar desde la buena). Los calculados o aprobados no se tocan.
--   · Permisos: quien prepara un cierre puede correr la corrección (antes solo la base).
--   · Parte 2: corrige el SWTB72 (VC-000109 → #229, anula CV-000823 y prepara el cierre nuevo #229 → #237) y los
--     viajes abiertos de otros camiones que salgan de una carga anulada, si se puede. Lista el resultado.
-- Se puede correr más de una vez. Va en dos partes (como la 475): si alguna da «lock timeout», se vuelve a correr.
-- =====================================================================================

-- ===================================== PARTE 1 =====================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1 · Al corregir la salida del viaje, el cierre en borrador que salía de la anulada se anula
DO $$
DECLARE
  v_def text := pg_get_functiondef('ops.fn_viaje_corregir_salida(bigint)'::regprocedure);
  v_ancla text := 'PERFORM set_config(''ops.viaje_salida_fn'', '''', true);';
  v_n int;
BEGIN
  IF position('Migración 494' IN v_def) > 0 THEN
    RETURN;
  END IF;
  v_n := (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'No se encontró dónde agregar el cambio en ops.fn_viaje_corregir_salida (% coincidencias): no se cambió nada', v_n;
  END IF;
  EXECUTE replace(v_def, v_ancla, v_ancla || $txt$
        -- Migración 494: el cierre en borrador que salía de la carga anulada se anula (se prepara de nuevo desde la buena)
        UPDATE fue.cierre_viaje k
           SET estado = 'anulado', anulado_en = now(), anulado_por = aud.fn_usuario_actual(),
               motivo_anulacion = format('Salía de la carga #%s, que se anuló: el viaje %s sale ahora de la #%s', v.carga_salida_id, v.numero, c.carga_id)
         WHERE k.camion_id = p_camion AND k.carga_salida_id = v.carga_salida_id AND k.estado = 'borrador' AND k.eliminado_en IS NULL;$txt$);
END $$;

-- 2 · Preparar el cierre: si el viaje sale de una carga anulada, primero se corrige
CREATE OR REPLACE FUNCTION ops.fn_preparar_cierre_combustible(p_viaje bigint)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v ops.viaje_chofer%ROWTYPE; cv record; v_id bigint; k record; v_como text;
BEGIN
    SELECT * INTO v FROM ops.viaje_chofer WHERE id = p_viaje AND eliminado_en IS NULL;
    IF NOT FOUND OR v.estado = 'anulado' THEN
        RAISE EXCEPTION 'El viaje no existe o está anulado' USING ERRCODE = 'P0002';
    END IF;

    -- Migración 494: si sale de una carga anulada, pasa a la que la reemplazó; si no hay, no se prepara
    IF EXISTS (SELECT 1 FROM fue.carga_combustible s WHERE s.id = v.carga_salida_id AND (s.estado_validacion = 'anulada' OR s.eliminado_en IS NOT NULL)) THEN
        PERFORM ops.fn_viaje_corregir_salida(v.camion_id);
        SELECT * INTO v FROM ops.viaje_chofer WHERE id = p_viaje;
        IF EXISTS (SELECT 1 FROM fue.carga_combustible s WHERE s.id = v.carga_salida_id AND (s.estado_validacion = 'anulada' OR s.eliminado_en IS NOT NULL)) THEN
            SELECT r.como INTO v_como FROM ops.fn_salida_que_reemplaza(p_viaje) r LIMIT 1;
            RAISE EXCEPTION 'El viaje % sale de la carga #%, que está anulada. %', v.numero, v.carga_salida_id,
                coalesce(v_como, 'Registrá la carga buena como corte de viaje y el viaje la toma sola.') USING ERRCODE = '55000';
        END IF;
    END IF;

    SELECT id, estado, chofer_responsable_id, version_fila INTO cv
      FROM fue.cierre_viaje
     WHERE carga_salida_id = v.carga_salida_id AND estado <> 'anulado' AND eliminado_en IS NULL;
    IF FOUND THEN
        IF cv.estado = 'borrador' AND cv.chofer_responsable_id IS NULL THEN
            UPDATE fue.cierre_viaje SET chofer_responsable_id = v.chofer_id WHERE id = cv.id;
        END IF;
        RETURN cv.id;
    END IF;
    SELECT * INTO k FROM ops.fn_corte_siguiente(v.camion_id, v.salida_ts);
    IF k.carga_id IS NULL THEN
        RAISE EXCEPTION 'El combustible se calcula cuando el tractor registra la carga a tanque lleno de llegada' USING ERRCODE = '55000';
    END IF;
    IF fue.fn_es_propietario() THEN
        INSERT INTO fue.cierre_viaje (camion_id, carga_salida_id, carga_llegada_id, salida_ts, llegada_ts, chofer_responsable_id)
        VALUES (v.camion_id, v.carga_salida_id, k.carga_id, v.salida_ts, k.fecha_hora, v.chofer_id)
        RETURNING id INTO v_id;
    ELSE
        INSERT INTO fue.cierre_viaje (camion_id, carga_salida_id, chofer_responsable_id)
        VALUES (v.camion_id, v.carga_salida_id, v.chofer_id)
        RETURNING id INTO v_id;
    END IF;
    RETURN v_id;
END $function$;

-- 3 · Quien prepara un cierre puede correr la corrección (copia los permisos de ops.fn_preparar_cierre_combustible)
DO $$
DECLARE g record;
BEGIN
  FOR g IN
    SELECT DISTINCT a.grantee::regrole::text AS rol
      FROM pg_proc p, aclexplode(p.proacl) a
     WHERE p.oid = 'ops.fn_preparar_cierre_combustible(bigint)'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_viaje_corregir_salida(bigint) TO %s', g.rol);
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_salida_que_reemplaza(bigint) TO %s', g.rol);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- ===================================== PARTE 2 =====================================
-- Corrige los viajes abiertos que salen de una carga anulada (el SWTB72 y los que se puedan) y prepara sus cierres
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TEMP TABLE _m494 (camion_id bigint, resultado jsonb) ON COMMIT DROP;
INSERT INTO _m494
SELECT q.camion_id, ops.fn_viaje_corregir_salida(q.camion_id)
  FROM (SELECT DISTINCT vc.camion_id
          FROM ops.viaje_chofer vc JOIN fue.carga_combustible s ON s.id = vc.carga_salida_id
         WHERE vc.estado = 'abierto' AND vc.eliminado_en IS NULL
           AND (s.estado_validacion = 'anulada' OR s.eliminado_en IS NOT NULL)) q;

-- El cierre de los viajes corregidos (si ya tienen la carga de llegada)
CREATE TEMP TABLE _m494c (viaje text, cierre text, error text) ON COMMIT DROP;
DO $$
DECLARE e record; v_id bigint;
BEGIN
  FOR e IN SELECT x ->> 'viaje' AS numero FROM _m494 m CROSS JOIN LATERAL jsonb_array_elements(m.resultado) x WHERE x ? 'carga_nueva' LOOP
    BEGIN
      v_id := ops.fn_preparar_cierre_combustible((SELECT id FROM ops.viaje_chofer WHERE numero = e.numero));
      INSERT INTO _m494c SELECT e.numero, k.numero, NULL FROM fue.cierre_viaje k WHERE k.id = v_id;
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO _m494c VALUES (e.numero, NULL, SQLERRM);
    END;
  END LOOP;
END $$;

SELECT 'migración 494 aplicada' AS que, c.patente, x ->> 'viaje' AS viaje,
       CASE WHEN x ? 'carga_nueva'
            THEN format('Sale ahora de la carga #%s (antes #%s, anulada)', x ->> 'carga_nueva', x ->> 'carga_anulada')
            ELSE format('Sin corregir (carga anulada #%s): %s', x ->> 'carga_anulada', x ->> 'sin_corregir') END AS viaje_detalle,
       coalesce('Cierre ' || k.cierre, k.error) AS cierre
  FROM _m494 m CROSS JOIN LATERAL jsonb_array_elements(m.resultado) x
  LEFT JOIN mae.camion c ON c.id = m.camion_id
  LEFT JOIN _m494c k ON k.viaje = x ->> 'viaje'
UNION ALL
SELECT 'migración 494 aplicada', NULL, NULL, 'No había viajes abiertos saliendo de una carga anulada', NULL
 WHERE NOT EXISTS (SELECT 1 FROM _m494 m CROSS JOIN LATERAL jsonb_array_elements(m.resultado) x);

COMMIT;
