-- =====================================================================================
-- Migración 486 · Salud del camión, enlace de seguimiento, datos imposibles y paradas del día (17/12/2026)
-- =====================================================================================
-- Pedido: «hagamos 1, 2, 3 y 4» (ideas de IronTrack Telematics llevadas a IronTrack GF):
--   1) Salud del camión: las luces del tablero que ya mandan Renault y Volvo (tel.lectura.testigos, registros con
--      disparador TELL_TALE: cada uno trae el estado de las 44 luces). Se guardan como avisos con desde/hasta y las de
--      mantenimiento que siguen encendidas más de tel.luz_ot_horas (24 h) abren una OT del camión (o se suman a la
--      abierta). Las de uso normal (giro, balizas, luces, freno de mano…) no se muestran.
--   2) Enlace de seguimiento para el cliente: sin usuario ni clave, por operación. Muestra solo dónde está su carga
--      (lo mismo que ve el usuario de cliente, migración 288) y deja de mostrar al entregarse o al vencer (15 días).
--   3) Datos imposibles: cada 10 minutos se revisan las lecturas de las últimas 6 horas. Un salto de posición que va y
--      vuelve (más de 160 km/h de ida y de vuelta) o una velocidad de más de 150 km/h deja la lectura en calidad 0
--      (todo el sistema usa calidad > 0). Un cuentakilómetros, contador de combustible u horas de motor fuera de orden
--      con sus vecinas se borra solo en esa lectura. Todo queda anotado en tel.lectura_descarte con el valor original.
--   4) Paradas del día: tel.fn_paradas_dia(camión, día), con el lugar conocido (mae.ubicacion o parada segura) o
--      «a X km de …», cuánto duró y cuánto estuvo con el motor en marcha.
-- Tareas: «luces_tablero» cada 5 minutos y «revisar_lecturas» cada 10 minutos.
-- No cambia web.version_base: la web pregunta si cada función existe (si no, no muestra el bloque).
-- Se puede correr más de una vez. Si da «lock timeout», se vuelve a correr.
-- =====================================================================================

-- ===================================== PARTE 1 =====================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- -------------------------------------------------------------------------------------
-- 1) Luces del tablero
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tel.luz_tipo (
    codigo     text PRIMARY KEY,               -- nombre rFMS (TellTale)
    nombre     text NOT NULL,
    que_hacer  text,
    clase      text NOT NULL CHECK (clase IN ('uso', 'aviso', 'mantenimiento')),
    orden      integer NOT NULL DEFAULT 100
);
COMMENT ON TABLE tel.luz_tipo IS 'Migración 486: luces del tablero (rFMS). uso = normal, no se muestra; aviso = se muestra; mantenimiento = se muestra y abre OT si sigue encendida';

INSERT INTO tel.luz_tipo (codigo, nombre, que_hacer, clase, orden) VALUES
 ('BRAKE_MALFUNCTION', 'Falla de frenos', 'Falla en los frenos. Indicar al chofer que detenga el camión en un lugar seguro y llame al taller.', 'mantenimiento', 1),
 ('EBS', 'Frenos electrónicos (EBS)', 'Falla en el freno del camión. Indicar al chofer que detenga el vehículo y se ponga en contacto con el taller.', 'mantenimiento', 2),
 ('ANTI_LOCK_BRAKE_FAILURE', 'Falla del ABS', 'El camión frena, pero las ruedas pueden bloquearse. Manejar con cuidado y revisar en el taller.', 'mantenimiento', 3),
 ('EBS_TRAILER_1_2', 'Frenos del semirremolque (EBS)', 'Falla en los frenos del semi. Detener el camión y revisar.', 'mantenimiento', 4),
 ('ABS_TRAILER', 'ABS del semirremolque', 'Revisar el ABS del semi en la próxima parada.', 'mantenimiento', 5),
 ('WORN_BRAKE_LININGS', 'Pastillas de freno gastadas', 'Programar el cambio de pastillas.', 'mantenimiento', 6),
 ('ENGINE_MIL_INDICATOR', 'Falla del motor (luz MIL)', 'El motor informa una falla. Pasar el escáner en el taller.', 'mantenimiento', 7),
 ('ENGINE_EMISSION_FAILURE', 'Falla de emisiones', 'Si no se arregla, el camión puede perder potencia. Revisar en el taller.', 'mantenimiento', 8),
 ('GENERAL_FAILURE', 'Falla general', 'El camión informa una falla. Revisar el mensaje del tablero y avisar al taller.', 'mantenimiento', 9),
 ('ENGINE_OIL', 'Presión de aceite', 'Presión de aceite baja. Detener el motor apenas sea seguro y llamar al taller.', 'mantenimiento', 10),
 ('ENGINE_OIL_LEVEL', 'Nivel de aceite', 'Falta aceite. Controlar y completar antes de seguir.', 'mantenimiento', 11),
 ('ENGINE_OIL_TEMPERATURE', 'Temperatura del aceite', 'Aceite caliente. Bajar la exigencia y avisar al taller si sigue.', 'mantenimiento', 12),
 ('ENGINE_COOLANT_TEMPERATURE', 'Temperatura del motor', 'Motor caliente. Parar en un lugar seguro, dejar enfriar y revisar el refrigerante.', 'mantenimiento', 13),
 ('ENGINE_COOLANT_LEVEL', 'Nivel de refrigerante', 'Falta refrigerante. Parar, dejar enfriar y completar.', 'mantenimiento', 14),
 ('BATTERY_CHARGING_CONDITION', 'Carga de la batería', 'Problema de carga (alternador o batería). Avisar al taller antes de que quede sin batería.', 'mantenimiento', 15),
 ('TRANSMISSION_MALFUNCTION', 'Falla de la caja', 'Revisar la caja de cambios en el taller.', 'mantenimiento', 16),
 ('TRANSMISSION_FLUID_TEMPERATURE', 'Temperatura de la caja', 'Caja caliente. Bajar la exigencia y avisar al taller si sigue.', 'mantenimiento', 17),
 ('STEERING_FAILURE', 'Falla de la dirección', 'Detener el camión y llamar al taller.', 'mantenimiento', 18),
 ('STEERING_FLUID_LEVEL', 'Líquido de la dirección', 'Controlar y completar el líquido de la dirección.', 'mantenimiento', 19),
 ('TIRE_MALFUNCTION', 'Falla de neumático', 'Revisar presión y estado de las cubiertas en la próxima parada.', 'mantenimiento', 20),
 ('AIR_FILTER_CLOGGED', 'Filtro de aire tapado', 'Cambiar o limpiar el filtro de aire.', 'mantenimiento', 21),
 ('FUEL_FILTER_DIFF_PRESSURE', 'Filtro de combustible', 'Cambiar el filtro de combustible.', 'mantenimiento', 22),
 ('AUXILLARY_AIR_PRESSURE', 'Presión de aire auxiliar', 'Revisar el sistema de aire.', 'mantenimiento', 23),
 ('AIRBAG', 'Airbag', 'Revisar el airbag en el taller.', 'mantenimiento', 24),
 ('ENGINE_COMPARTMENT_TEMPERATURE', 'Temperatura del compartimento del motor', 'Revisar en el taller.', 'mantenimiento', 25),
 ('SERVICE_CALL_FOR_MAINTENANCE', 'Pide service', 'El camión pide service. Coordinar el turno (lo maneja el plan de mantenimiento).', 'aviso', 30),
 ('TACHOGRAPH_INDICATOR', 'Tacógrafo', 'Aviso del tacógrafo: revisar la tarjeta del chofer o el equipo.', 'aviso', 31),
 ('ADVANCED_EMERGENCY_BREAKING', 'Frenado de emergencia', 'El frenado de emergencia automático está apagado o con falla. Revisar si sigue encendida.', 'aviso', 32),
 ('ESC_SWITCHED_OFF', 'Control de estabilidad apagado', 'El chofer apagó el control de estabilidad.', 'aviso', 33),
 ('LANE_DEPARTURE_WARNING_SWITCHED_OFF', 'Aviso de carril apagado', 'El chofer apagó el aviso de salida de carril.', 'aviso', 34),
 ('FUEL_LEVEL', 'Combustible bajo', 'Queda poco combustible: planificar la carga.', 'aviso', 35),
 ('ADBLUE_LEVEL', 'AdBlue bajo', 'Queda poco AdBlue. Si se acaba, el camión pierde potencia.', 'aviso', 36),
 ('WINDSCREEN_WASHER_FLUID', 'Líquido limpiaparabrisas', 'Completar el líquido limpiaparabrisas.', 'aviso', 37),
 ('SEAT_BELT', 'Cinturón de seguridad', 'El chofer no tiene puesto el cinturón.', 'aviso', 38),
 ('HATCH_OPEN', 'Escotilla abierta', 'Hay una tapa o escotilla abierta.', 'aviso', 39),
 ('TURN_SIGNALS', 'Giro', NULL, 'uso', 90), ('HAZARD_WARNING', 'Balizas', NULL, 'uso', 90),
 ('HIGH_BEAM_MAIN_BEAM', 'Luces altas', NULL, 'uso', 90), ('LOW_BEAM_DIPPED_BEAM', 'Luces bajas', NULL, 'uso', 90),
 ('POSITION_LIGHTS', 'Luces de posición', NULL, 'uso', 90), ('FRONT_FOG_LIGHT', 'Antiniebla delantero', NULL, 'uso', 90),
 ('REAR_FOG_LIGHT', 'Antiniebla trasero', NULL, 'uso', 90), ('PARKING_BRAKE', 'Freno de mano', NULL, 'uso', 90),
 ('BRAKE_LIGHTS', 'Luces de freno', NULL, 'uso', 90), ('TRAILER_CONNECTED', 'Semi enganchado', NULL, 'uso', 90),
 ('ACC', 'Crucero adaptativo', NULL, 'uso', 90), ('RETARDER', 'Retardador', NULL, 'uso', 90),
 ('ESC_INDICATOR', 'Control de estabilidad actuando', NULL, 'uso', 90), ('LANE_DEPARTURE_INDICATOR', 'Salida de carril', NULL, 'uso', 90),
 ('COOLING_AIR_CONDITIONING', 'Aire acondicionado', NULL, 'uso', 90), ('PARKING_HEATER', 'Calefacción de estacionamiento', NULL, 'uso', 90),
 ('PROVISION_HANDICAPPED_PERSON', 'Acceso para discapacitados', NULL, 'uso', 90), ('HEIGHT_CONTROL', 'Control de altura', NULL, 'uso', 90),
 ('ARTICULATION', 'Articulación', NULL, 'uso', 90), ('STOP_REQUEST', 'Pedido de parada', NULL, 'uso', 90),
 ('PRAM_REQUEST', 'Pedido de cochecito', NULL, 'uso', 90), ('BUS_STOP_BRAKE', 'Freno de parada', NULL, 'uso', 90),
 ('RAISING', 'Subiendo suspensión', NULL, 'uso', 90), ('LOWERING', 'Bajando suspensión', NULL, 'uso', 90),
 ('KNEELING', 'Arrodillamiento', NULL, 'uso', 90)
ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre, que_hacer = EXCLUDED.que_hacer, orden = EXCLUDED.orden;
-- (la clase no se pisa al volver a correr: si alguien la cambia a mano, queda)

-- Cada luz encendida, desde que aparece hasta que se apaga
CREATE TABLE IF NOT EXISTS tel.luz_tablero (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    camion_id    bigint NOT NULL REFERENCES mae.camion (id),
    codigo       text NOT NULL,
    color        text NOT NULL CHECK (color IN ('RED', 'YELLOW', 'INFO')),
    desde        timestamptz NOT NULL,
    hasta        timestamptz,                          -- vacío = sigue encendida
    latitud      numeric,
    longitud     numeric,
    odometro_km  numeric,
    horas_motor  numeric,
    cuenta_desde timestamptz NOT NULL,                  -- desde cuándo cuenta para abrir OT (se renueva al cerrar su OT)
    ot_id        bigint REFERENCES mae.orden_trabajo (id) ON DELETE SET NULL,
    creado_en    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tel.luz_tablero IS 'Migración 486: luces del tablero encendidas (desde/hasta), con la OT que abrieron';
CREATE UNIQUE INDEX IF NOT EXISTS ux_luz_tablero_abierta ON tel.luz_tablero (camion_id, codigo, color) WHERE hasta IS NULL;
CREATE INDEX IF NOT EXISTS ix_luz_tablero_camion ON tel.luz_tablero (camion_id, desde DESC);

CREATE TABLE IF NOT EXISTS tel.luz_cursor (
    camion_id  bigint PRIMARY KEY REFERENCES mae.camion (id),
    ts         timestamptz NOT NULL
);

-- Recorre los registros TELL_TALE nuevos de cada camión, en orden, y abre o cierra las luces
CREATE OR REPLACE FUNCTION tel.fn_procesar_luces(p_dias_inicio integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    s record; v_abiertas integer := 0; v_cerradas integer := 0; v_registros integer := 0; v_n integer;
BEGIN
    FOR s IN
        SELECT l.camion_id, l.ts, l.latitud, l.longitud, l.odometro_km, l.horas_motor,
               coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('c', x ->> 'TellTale', 'e', x ->> 'State'))
                           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(l.testigos) = 'array' THEN l.testigos ELSE '[]' END) x
                           LEFT JOIN tel.luz_tipo t ON t.codigo = x ->> 'TellTale'
                          WHERE x ->> 'State' IN ('RED', 'YELLOW', 'INFO') AND coalesce(t.clase, 'aviso') <> 'uso'), '[]') AS luces
          FROM tel.lectura l
          LEFT JOIN tel.luz_cursor c ON c.camion_id = l.camion_id
         WHERE l.disparador = 'TELL_TALE'
           AND l.ts > coalesce(c.ts, now() - make_interval(days => p_dias_inicio))
           AND l.ts <= now()
         ORDER BY l.camion_id, l.ts
    LOOP
        v_registros := v_registros + 1;
        -- Las que ya no están (o cambiaron de color)
        UPDATE tel.luz_tablero z SET hasta = s.ts
         WHERE z.camion_id = s.camion_id AND z.hasta IS NULL
           AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s.luces) y WHERE y ->> 'c' = z.codigo AND y ->> 'e' = z.color);
        GET DIAGNOSTICS v_n = ROW_COUNT; v_cerradas := v_cerradas + v_n;
        -- Las nuevas
        INSERT INTO tel.luz_tablero (camion_id, codigo, color, desde, latitud, longitud, odometro_km, horas_motor, cuenta_desde)
        SELECT s.camion_id, y ->> 'c', y ->> 'e', s.ts, s.latitud, s.longitud, s.odometro_km, s.horas_motor, s.ts
          FROM jsonb_array_elements(s.luces) y
        ON CONFLICT (camion_id, codigo, color) WHERE hasta IS NULL DO NOTHING;
        GET DIAGNOSTICS v_n = ROW_COUNT; v_abiertas := v_abiertas + v_n;
        INSERT INTO tel.luz_cursor (camion_id, ts) VALUES (s.camion_id, s.ts)
        ON CONFLICT (camion_id) DO UPDATE SET ts = EXCLUDED.ts;
    END LOOP;
    RETURN jsonb_build_object('registros', v_registros, 'encendidas', v_abiertas, 'apagadas', v_cerradas);
END $function$;
REVOKE ALL ON FUNCTION tel.fn_procesar_luces(integer) FROM PUBLIC;

-- Las luces de mantenimiento que siguen encendidas hace más de tel.luz_ot_horas abren (o se suman a) una OT del camión
CREATE OR REPLACE FUNCTION tel.fn_luces_a_ot()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    r record; v_ot bigint; v_lista text; v_det text; v_ots integer := 0; v_sumadas integer := 0;
    v_horas numeric := coalesce(ref.fn_parametro_num('tel.luz_ot_horas', 24), 24);
BEGIN
    -- Luz con su OT ya terminada, verificada o anulada que sigue encendida: vuelve a contar desde el cierre
    UPDATE tel.luz_tablero z SET ot_id = NULL, cuenta_desde = coalesce(o.anulada_en, o.verificada_en, o.terminada_en, now())
      FROM mae.orden_trabajo o
     WHERE z.ot_id = o.id AND z.hasta IS NULL AND o.estado IN ('terminada', 'verificada', 'anulada');

    FOR r IN
        SELECT z.camion_id, array_agg(z.id ORDER BY t.orden, z.desde) AS ids,
               string_agg(t.nombre || CASE z.color WHEN 'RED' THEN ' (roja)' ELSE ' (amarilla)' END, ', ' ORDER BY t.orden, z.desde) AS nombres,
               bool_or(z.color = 'RED') AS roja, min(z.desde) AS desde
          FROM tel.luz_tablero z
          JOIN tel.luz_tipo t ON t.codigo = z.codigo AND t.clase = 'mantenimiento'
          JOIN mae.camion c ON c.id = z.camion_id AND c.eliminado_en IS NULL
         WHERE z.hasta IS NULL AND z.ot_id IS NULL AND z.color IN ('RED', 'YELLOW')
           AND z.cuenta_desde <= now() - make_interval(secs => v_horas * 3600)
         GROUP BY z.camion_id
    LOOP
        v_lista := r.nombres;
        SELECT o.id INTO v_ot
          FROM tel.luz_tablero z JOIN mae.orden_trabajo o ON o.id = z.ot_id
         WHERE z.camion_id = r.camion_id AND z.hasta IS NULL AND o.estado IN ('pendiente', 'en_curso')
         ORDER BY o.id DESC LIMIT 1;
        IF v_ot IS NOT NULL THEN
            UPDATE tel.luz_tablero SET ot_id = v_ot WHERE id = ANY (r.ids);
            IF r.roja THEN UPDATE mae.orden_trabajo SET prioridad = 'urgente' WHERE id = v_ot AND prioridad <> 'urgente'; END IF;
            PERFORM mae.fn_nota_sistema(v_ot, 'Otra luz del tablero sigue encendida: ' || v_lista || '.', NULL);
            v_sumadas := v_sumadas + 1;
            CONTINUE;
        END IF;
        v_det := 'El camión informa ' || CASE WHEN cardinality(r.ids) = 1 THEN 'esta luz encendida' ELSE 'estas luces encendidas' END
              || ' en el tablero hace más de ' || v_horas || ' horas: ' || v_lista || '.'
              || ' Encendida desde el ' || to_char(r.desde AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI') || '.'
              || ' Lo informa la telemetría de la marca (Renault o Volvo). Revisar con el escáner del taller.';
        INSERT INTO mae.orden_trabajo (origen, camion_id, titulo, descripcion, prioridad)
        VALUES ('puntual', r.camion_id, left('Luz del tablero: ' || v_lista, 200), left(v_det, 2000),
                CASE WHEN r.roja THEN 'urgente' ELSE 'alta' END)
        RETURNING id INTO v_ot;
        UPDATE tel.luz_tablero SET ot_id = v_ot WHERE id = ANY (r.ids);
        PERFORM mae.fn_nota_sistema(v_ot, 'Generada sola por una luz del tablero que sigue encendida. Si después de cerrar la orden '
            || 'la luz sigue encendida otras ' || v_horas || ' horas, se abre otra.', NULL);
        v_ots := v_ots + 1;
    END LOOP;
    RETURN jsonb_build_object('ot_nuevas', v_ots, 'ot_con_luz_sumada', v_sumadas);
END $function$;
REVOKE ALL ON FUNCTION tel.fn_luces_a_ot() FROM PUBLIC;

CREATE OR REPLACE FUNCTION tel.fn_luces_tablero()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT tel.fn_procesar_luces(30) || tel.fn_luces_a_ot();
$function$;
REVOKE ALL ON FUNCTION tel.fn_luces_tablero() FROM PUBLIC;

-- -------------------------------------------------------------------------------------
-- 3) Datos imposibles
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tel.lectura_descarte (
    camion_id  bigint NOT NULL,
    ts         timestamptz NOT NULL,
    motivo     text NOT NULL CHECK (motivo IN ('salto_posicion', 'velocidad', 'posicion_cero', 'odometro', 'combustible', 'horas_motor')),
    detalle    jsonb NOT NULL DEFAULT '{}',          -- el valor original y sus vecinos
    creado_en  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (camion_id, ts, motivo)
);
COMMENT ON TABLE tel.lectura_descarte IS 'Migración 486: lecturas imposibles que se descartaron (calidad 0) o se corrigieron (contador borrado), con el valor original';

CREATE OR REPLACE FUNCTION tel.fn_distancia_km(lat1 numeric, lon1 numeric, lat2 numeric, lon2 numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path TO 'pg_catalog'
AS $function$
    SELECT (2 * 6371 * asin(least(1, sqrt(power(sin(radians((lat2 - lat1)::float8) / 2), 2)
           + cos(radians(lat1::float8)) * cos(radians(lat2::float8)) * power(sin(radians((lon2 - lon1)::float8) / 2), 2)))))::numeric;
$function$;

-- Revisa las lecturas de las últimas p_horas (menos los últimos 5 minutos, que todavía no tienen la siguiente)
CREATE OR REPLACE FUNCTION tel.fn_revisar_lecturas(p_horas integer DEFAULT 6)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_desde timestamptz := now() - make_interval(hours => p_horas);
    v_hasta timestamptz := now() - interval '5 minutes';
    v_pos integer := 0; v_vel integer := 0; v_cero integer := 0; v_odo integer := 0; v_comb integer := 0; v_hor integer := 0;
BEGIN
    -- Posición en 0,0
    WITH d AS (
        UPDATE tel.lectura l SET calidad = 0
         WHERE l.ts >= v_desde AND l.ts <= v_hasta AND l.calidad > 0 AND (l.latitud = 0 AND l.longitud = 0)
        RETURNING l.camion_id, l.ts)
    INSERT INTO tel.lectura_descarte (camion_id, ts, motivo) SELECT camion_id, ts, 'posicion_cero' FROM d ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_cero = ROW_COUNT;

    -- Velocidad imposible para un camión
    WITH d AS (
        UPDATE tel.lectura l SET calidad = 0
         WHERE l.ts >= v_desde AND l.ts <= v_hasta AND l.calidad > 0 AND l.velocidad_kmh > 150
        RETURNING l.camion_id, l.ts, l.velocidad_kmh)
    INSERT INTO tel.lectura_descarte (camion_id, ts, motivo, detalle)
    SELECT camion_id, ts, 'velocidad', jsonb_build_object('velocidad_kmh', velocidad_kmh) FROM d ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_vel = ROW_COUNT;

    -- Salto de posición que va y vuelve: lejos de la anterior y de la siguiente, que entre sí son coherentes
    WITH p AS (
        SELECT l.camion_id, l.ts, l.latitud la, l.longitud lo,
               lag(l.ts) OVER w ts0, lag(l.latitud) OVER w la0, lag(l.longitud) OVER w lo0,
               lead(l.ts) OVER w ts1, lead(l.latitud) OVER w la1, lead(l.longitud) OVER w lo1
          FROM tel.lectura l
         WHERE l.ts >= v_desde - interval '1 hour' AND l.ts <= now() AND l.calidad > 0 AND l.latitud IS NOT NULL AND l.longitud IS NOT NULL
        WINDOW w AS (PARTITION BY l.camion_id ORDER BY l.ts)),
    s AS (
        SELECT p.*, tel.fn_distancia_km(la0, lo0, la, lo) d0, tel.fn_distancia_km(la, lo, la1, lo1) d1,
               tel.fn_distancia_km(la0, lo0, la1, lo1) d01
          FROM p WHERE p.ts >= v_desde AND p.ts <= v_hasta AND ts0 IS NOT NULL AND ts1 IS NOT NULL),
    malos AS (
        SELECT * FROM s
         WHERE d0 > 1 AND d1 > 1
           AND d0 / greatest(extract(epoch FROM ts - ts0) / 3600, 1.0 / 3600) > 160
           AND d1 / greatest(extract(epoch FROM ts1 - ts) / 3600, 1.0 / 3600) > 160
           AND d01 / greatest(extract(epoch FROM ts1 - ts0) / 3600, 1.0 / 3600) <= 160
           AND d01 < least(d0, d1)),
    d AS (
        UPDATE tel.lectura l SET calidad = 0 FROM malos m
         WHERE l.camion_id = m.camion_id AND l.ts = m.ts
        RETURNING l.camion_id, l.ts, m.la, m.lo, m.d0, m.d1)
    INSERT INTO tel.lectura_descarte (camion_id, ts, motivo, detalle)
    SELECT camion_id, ts, 'salto_posicion', jsonb_build_object('latitud', la, 'longitud', lo, 'km_desde_la_anterior', round(d0, 1), 'km_hasta_la_siguiente', round(d1, 1))
      FROM d ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_pos = ROW_COUNT;

    -- Contadores fuera de orden: la anterior y la siguiente están en orden entre sí y esta no
    WITH p AS (
        SELECT l.camion_id, l.ts, l.odometro_km v, lag(l.odometro_km) OVER w v0, lead(l.odometro_km) OVER w v1
          FROM tel.lectura l
         WHERE l.ts >= v_desde - interval '1 hour' AND l.ts <= now() AND l.calidad > 0 AND l.odometro_km IS NOT NULL
        WINDOW w AS (PARTITION BY l.camion_id ORDER BY l.ts)),
    malos AS (SELECT * FROM p WHERE ts >= v_desde AND ts <= v_hasta AND v0 IS NOT NULL AND v1 IS NOT NULL
                AND v1 >= v0 - 0.5 AND (v < v0 - 0.5 OR v > v1 + 0.5)),
    d AS (UPDATE tel.lectura l SET odometro_km = NULL FROM malos m WHERE l.camion_id = m.camion_id AND l.ts = m.ts
          RETURNING l.camion_id, l.ts, m.v, m.v0, m.v1)
    INSERT INTO tel.lectura_descarte (camion_id, ts, motivo, detalle)
    SELECT camion_id, ts, 'odometro', jsonb_build_object('valor', v, 'anterior', v0, 'siguiente', v1) FROM d ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_odo = ROW_COUNT;

    WITH p AS (
        SELECT l.camion_id, l.ts, l.consumo_acumulado_l v, lag(l.consumo_acumulado_l) OVER w v0, lead(l.consumo_acumulado_l) OVER w v1
          FROM tel.lectura l
         WHERE l.ts >= v_desde - interval '1 hour' AND l.ts <= now() AND l.calidad > 0 AND l.consumo_acumulado_l IS NOT NULL
        WINDOW w AS (PARTITION BY l.camion_id ORDER BY l.ts)),
    malos AS (SELECT * FROM p WHERE ts >= v_desde AND ts <= v_hasta AND v0 IS NOT NULL AND v1 IS NOT NULL
                AND v1 >= v0 - 1 AND (v < v0 - 1 OR v > v1 + 1)),
    d AS (UPDATE tel.lectura l SET consumo_acumulado_l = NULL FROM malos m WHERE l.camion_id = m.camion_id AND l.ts = m.ts
          RETURNING l.camion_id, l.ts, m.v, m.v0, m.v1)
    INSERT INTO tel.lectura_descarte (camion_id, ts, motivo, detalle)
    SELECT camion_id, ts, 'combustible', jsonb_build_object('valor', v, 'anterior', v0, 'siguiente', v1) FROM d ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_comb = ROW_COUNT;

    WITH p AS (
        SELECT l.camion_id, l.ts, l.horas_motor v, lag(l.horas_motor) OVER w v0, lead(l.horas_motor) OVER w v1
          FROM tel.lectura l
         WHERE l.ts >= v_desde - interval '1 hour' AND l.ts <= now() AND l.calidad > 0 AND l.horas_motor IS NOT NULL
        WINDOW w AS (PARTITION BY l.camion_id ORDER BY l.ts)),
    malos AS (SELECT * FROM p WHERE ts >= v_desde AND ts <= v_hasta AND v0 IS NOT NULL AND v1 IS NOT NULL
                AND v1 >= v0 - 0.1 AND (v < v0 - 0.1 OR v > v1 + 0.1)),
    d AS (UPDATE tel.lectura l SET horas_motor = NULL FROM malos m WHERE l.camion_id = m.camion_id AND l.ts = m.ts
          RETURNING l.camion_id, l.ts, m.v, m.v0, m.v1)
    INSERT INTO tel.lectura_descarte (camion_id, ts, motivo, detalle)
    SELECT camion_id, ts, 'horas_motor', jsonb_build_object('valor', v, 'anterior', v0, 'siguiente', v1) FROM d ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_hor = ROW_COUNT;

    RETURN jsonb_build_object('salto_posicion', v_pos, 'velocidad', v_vel, 'posicion_cero', v_cero,
                              'odometro', v_odo, 'combustible', v_comb, 'horas_motor', v_hor);
END $function$;
REVOKE ALL ON FUNCTION tel.fn_revisar_lecturas(integer) FROM PUBLIC;

-- -------------------------------------------------------------------------------------
-- 1') La pantalla «Salud de los camiones»
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tel.fn_salud_flota(p_dias integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_fallas jsonb := '[]';
BEGIN
    -- Fallas del motor de la migración 484, si ya está aplicada
    IF to_regclass('tel.falla_motor') IS NOT NULL THEN
        EXECUTE $q$
            SELECT coalesce(jsonb_agg(jsonb_build_object('camion_id', f.camion_id, 'codigo', f.codigo,
                     'que_es', tel.fn_falla_que_es(f.codigo), 'desde', f.primera_vez, 'luz', f.luz, 'ot_id', f.ot_id)
                     ORDER BY f.primera_vez DESC), '[]')
              FROM tel.falla_motor f WHERE f.cerrada_en IS NULL $q$ INTO v_fallas;
    END IF;
    RETURN jsonb_build_object(
        'ot_horas', coalesce(ref.fn_parametro_num('tel.luz_ot_horas', 24), 24),
        'actualizado', (SELECT max(ts) FROM tel.luz_cursor),
        'camiones_con_dato', (SELECT count(*) FROM tel.luz_cursor c JOIN mae.camion m ON m.id = c.camion_id AND m.eliminado_en IS NULL
                               WHERE c.ts > now() - interval '7 days'),
        'abiertas', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                     'id', z.id, 'camion_id', z.camion_id, 'patente', c.patente, 'codigo', z.codigo,
                     'nombre', coalesce(t.nombre, z.codigo), 'que_hacer', t.que_hacer, 'clase', coalesce(t.clase, 'aviso'),
                     'color', z.color, 'desde', z.desde, 'latitud', z.latitud, 'longitud', z.longitud,
                     'odometro_km', z.odometro_km, 'horas_motor', z.horas_motor,
                     'ot_id', z.ot_id, 'ot_estado', o.estado)
                   ORDER BY CASE z.color WHEN 'RED' THEN 1 WHEN 'YELLOW' THEN 2 ELSE 3 END, coalesce(t.orden, 100), z.desde)
              FROM tel.luz_tablero z
              JOIN mae.camion c ON c.id = z.camion_id AND c.eliminado_en IS NULL
              LEFT JOIN tel.luz_tipo t ON t.codigo = z.codigo
              LEFT JOIN mae.orden_trabajo o ON o.id = z.ot_id
             WHERE z.hasta IS NULL), '[]'),
        'historial', coalesce((
            SELECT jsonb_agg(x ORDER BY x ->> 'desde' DESC) FROM (
                SELECT jsonb_build_object('id', z.id, 'patente', c.patente, 'codigo', z.codigo, 'nombre', coalesce(t.nombre, z.codigo),
                         'color', z.color, 'desde', z.desde, 'hasta', z.hasta, 'ot_id', z.ot_id) AS x
                  FROM tel.luz_tablero z
                  JOIN mae.camion c ON c.id = z.camion_id
                  LEFT JOIN tel.luz_tipo t ON t.codigo = z.codigo
                 WHERE z.hasta IS NOT NULL AND z.color <> 'INFO' AND z.desde > now() - make_interval(days => p_dias)
                   AND z.hasta - z.desde >= interval '10 minutes'
                 ORDER BY z.desde DESC LIMIT 200) h), '[]'),
        'fallas', (SELECT coalesce(jsonb_agg(f || jsonb_build_object('patente', c.patente)), '[]')
                     FROM jsonb_array_elements(v_fallas) f JOIN mae.camion c ON c.id = (f ->> 'camion_id')::bigint),
        'descartadas_7d', coalesce((SELECT jsonb_object_agg(motivo, n) FROM (
                     SELECT motivo, count(*) n FROM tel.lectura_descarte WHERE ts > now() - interval '7 days' GROUP BY motivo) d), '{}')
    );
END $function$;
REVOKE ALL ON FUNCTION tel.fn_salud_flota(integer) FROM PUBLIC;

-- -------------------------------------------------------------------------------------
-- 4) Paradas del día
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tel.fn_lugar_cercano(p_lat numeric, p_lng numeric)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH c AS (
        SELECT u.nombre, 'lugar' AS tipo, coalesce(nullif(u.radio_geocerca_m, 0), 500) AS radio_m,
               tel.fn_distancia_km(p_lat, p_lng, u.latitud, u.longitud) AS km
          FROM mae.ubicacion u
         WHERE u.eliminado_en IS NULL AND u.latitud IS NOT NULL AND u.longitud IS NOT NULL
           AND NOT (u.latitud = 0 AND u.longitud = 0)
        UNION ALL
        SELECT p.nombre, 'parada_segura', 300, tel.fn_distancia_km(p_lat, p_lng, p.latitud, p.longitud)
          FROM tel.parada_segura p
         WHERE p.activa AND p.latitud IS NOT NULL AND p.longitud IS NOT NULL)
    SELECT CASE
        WHEN (SELECT min(km * 1000 - radio_m) FROM c) <= 0 THEN
            (SELECT jsonb_build_object('texto', 'En ' || nombre, 'nombre', nombre, 'tipo', tipo, 'km', round(km, 1))
               FROM c WHERE km * 1000 <= radio_m ORDER BY km LIMIT 1)
        ELSE (SELECT jsonb_build_object('texto', 'A ' || CASE WHEN km < 10 THEN round(km, 1) ELSE round(km) END || ' km de ' || nombre,
                                        'nombre', nombre, 'tipo', tipo, 'km', round(km, 1))
                FROM c WHERE c.tipo = 'lugar' AND km <= 50 ORDER BY km LIMIT 1)
    END;
$function$;
REVOKE ALL ON FUNCTION tel.fn_lugar_cercano(numeric, numeric) FROM PUBLIC;

CREATE OR REPLACE FUNCTION tel.fn_paradas_dia(p_camion bigint, p_dia date DEFAULT NULL, p_minimo_min integer DEFAULT 5)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH dia AS (
        SELECT coalesce(p_dia, (now() AT TIME ZONE 'America/Argentina/Mendoza')::date) AS d),
    l AS (
        SELECT l.ts, l.latitud, l.longitud, coalesce(l.velocidad_kmh, 0) AS v,
               coalesce(l.rpm > 300, l.motor_encendido, false) AS motor, l.odometro_km
          FROM tel.lectura l, dia
         WHERE l.camion_id = p_camion AND l.calidad > 0 AND l.latitud IS NOT NULL AND l.longitud IS NOT NULL
           AND l.ts >= (dia.d::timestamp AT TIME ZONE 'America/Argentina/Mendoza')
           AND l.ts < ((dia.d + 1)::timestamp AT TIME ZONE 'America/Argentina/Mendoza')),
    m AS (
        SELECT l.*, l.v < 5 AS quieto, lead(l.ts) OVER (ORDER BY l.ts) AS sig FROM l),
    g AS (
        SELECT m.*, sum(CASE WHEN m.quieto THEN 0 ELSE 1 END) OVER (ORDER BY m.ts) AS grp FROM m),
    p AS (
        SELECT min(ts) AS desde, max(coalesce(sig, ts)) AS hasta,
               (array_agg(latitud ORDER BY ts))[1] AS lat, (array_agg(longitud ORDER BY ts))[1] AS lng,
               sum(CASE WHEN motor AND sig IS NOT NULL AND sig - ts <= interval '15 minutes'
                        THEN extract(epoch FROM sig - ts) ELSE 0 END) / 60 AS motor_min,
               bool_or(sig IS NULL) AS sigue
          FROM g WHERE quieto GROUP BY grp),
    q AS (
        SELECT p.*, round(extract(epoch FROM hasta - desde) / 60) AS minutos FROM p
         WHERE hasta - desde >= make_interval(mins => p_minimo_min))
    SELECT jsonb_build_object(
        'dia', (SELECT d FROM dia),
        'km', (SELECT round(max(odometro_km) - min(odometro_km)) FROM l WHERE odometro_km IS NOT NULL),
        'primera', (SELECT min(ts) FROM l), 'ultima', (SELECT max(ts) FROM l),
        'paradas', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                     'n', n, 'desde', desde, 'hasta', hasta, 'minutos', minutos, 'motor_min', round(motor_min),
                     'sigue', sigue, 'latitud', lat, 'longitud', lng, 'lugar', tel.fn_lugar_cercano(lat, lng)) ORDER BY n)
              FROM (SELECT q.*, row_number() OVER (ORDER BY desde) AS n FROM q) x), '[]'));
$function$;
REVOKE ALL ON FUNCTION tel.fn_paradas_dia(bigint, date, integer) FROM PUBLIC;

-- -------------------------------------------------------------------------------------
-- 2) Enlace de seguimiento para el cliente
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ops.enlace_seguimiento (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    token_hash     text NOT NULL UNIQUE,                -- sha256 del token: el token no se guarda
    servicio_id    bigint NOT NULL REFERENCES ops.servicio_comercial (id),
    cliente_id     bigint NOT NULL,
    creado_por     bigint,
    creado_en      timestamptz NOT NULL DEFAULT now(),
    vence_en       timestamptz NOT NULL,
    anulado_en     timestamptz,
    anulado_por    bigint,
    visitas        integer NOT NULL DEFAULT 0,
    ultima_visita  timestamptz
);
COMMENT ON TABLE ops.enlace_seguimiento IS 'Migración 486: enlaces para que el cliente vea dónde está su carga, sin usuario';
CREATE INDEX IF NOT EXISTS ix_enlace_seguimiento_servicio ON ops.enlace_seguimiento (servicio_id);

CREATE OR REPLACE FUNCTION ops.fn_crear_enlace_seguimiento(p_servicio bigint, p_dias integer DEFAULT 15)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := aud.fn_usuario_actual(); v_cli bigint; v_estado text; v_token text; v_vence timestamptz;
BEGIN
    IF v_usr IS NULL OR NOT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr
                                     AND rol_codigo IN ('operaciones', 'gerencia', 'ti', 'comercial', 'base_mendoza', 'analista_control')) THEN
        RAISE EXCEPTION 'El enlace lo crean Operaciones, Comercial, Telemetría, Gerencia o TI' USING ERRCODE = '42501';
    END IF;
    SELECT cliente_id, estado INTO v_cli, v_estado FROM ops.servicio_comercial WHERE id = p_servicio AND eliminado_en IS NULL;
    IF v_cli IS NULL THEN RAISE EXCEPTION 'La operación no existe' USING ERRCODE = 'P0002'; END IF;
    IF v_estado IN ('entregado', 'facturado', 'cancelado') THEN
        RAISE EXCEPTION 'La operación ya terminó: no hay nada que seguir' USING ERRCODE = '55000';
    END IF;
    v_token := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
    v_vence := now() + make_interval(days => greatest(1, least(coalesce(p_dias, 15), 60)));
    INSERT INTO ops.enlace_seguimiento (token_hash, servicio_id, cliente_id, creado_por, vence_en)
    VALUES (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_servicio, v_cli, v_usr, v_vence);
    RETURN jsonb_build_object('token', v_token, 'vence_en', v_vence);
END $function$;
REVOKE ALL ON FUNCTION ops.fn_crear_enlace_seguimiento(bigint, integer) FROM PUBLIC;

CREATE OR REPLACE FUNCTION ops.fn_anular_enlaces_seguimiento(p_servicio bigint)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual(); v_n integer;
BEGIN
    IF v_usr IS NULL OR NOT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr
                                     AND rol_codigo IN ('operaciones', 'gerencia', 'ti', 'comercial', 'base_mendoza', 'analista_control')) THEN
        RAISE EXCEPTION 'Los enlaces los anulan Operaciones, Comercial, Telemetría, Gerencia o TI' USING ERRCODE = '42501';
    END IF;
    UPDATE ops.enlace_seguimiento SET anulado_en = now(), anulado_por = v_usr
     WHERE servicio_id = p_servicio AND anulado_en IS NULL AND vence_en > now();
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END $function$;
REVOKE ALL ON FUNCTION ops.fn_anular_enlaces_seguimiento(bigint) FROM PUBLIC;

CREATE OR REPLACE FUNCTION ops.fn_enlaces_seguimiento(p_servicio bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT jsonb_build_object(
        'activos', count(*) FILTER (WHERE anulado_en IS NULL AND vence_en > now()),
        'visitas', coalesce(sum(visitas), 0),
        'ultima_visita', max(ultima_visita),
        'vence_en', max(vence_en) FILTER (WHERE anulado_en IS NULL AND vence_en > now()))
      FROM ops.enlace_seguimiento WHERE servicio_id = p_servicio;
$function$;
REVOKE ALL ON FUNCTION ops.fn_enlaces_seguimiento(bigint) FROM PUBLIC;

-- La página pública (sin usuario). Solo la posición de esa carga: sin chofer, sin datos internos.
CREATE OR REPLACE FUNCTION public.fn_seguimiento_publico(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    k ops.enlace_seguimiento%ROWTYPE; x jsonb; v_cliente text; v_op text; v_estado text;
BEGIN
    IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{20,40}$' THEN RETURN jsonb_build_object('estado', 'no_existe'); END IF;
    SELECT * INTO k FROM ops.enlace_seguimiento WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
    IF NOT FOUND THEN RETURN jsonb_build_object('estado', 'no_existe'); END IF;
    IF k.anulado_en IS NOT NULL THEN RETURN jsonb_build_object('estado', 'anulado'); END IF;
    IF k.vence_en <= now() THEN RETURN jsonb_build_object('estado', 'vencido'); END IF;
    UPDATE ops.enlace_seguimiento SET visitas = visitas + 1, ultima_visita = now() WHERE id = k.id;
    SELECT coalesce(nullif(btrim(c.nombre_fantasia), ''), c.razon_social) INTO v_cliente FROM mae.cliente c WHERE c.id = k.cliente_id;
    SELECT coalesce(s.numero_operacion::text, s.numero_servicio::text), s.estado INTO v_op, v_estado
      FROM ops.servicio_comercial s WHERE s.id = k.servicio_id;
    IF v_estado IN ('entregado', 'facturado') THEN
        RETURN jsonb_build_object('estado', 'entregado', 'cliente', v_cliente, 'operacion', v_op);
    END IF;
    IF v_estado = 'cancelado' THEN RETURN jsonb_build_object('estado', 'anulado'); END IF;
    SELECT e INTO x FROM jsonb_array_elements(ops.fn_mapa_de_cliente(k.cliente_id)) e
     WHERE (e ->> 'id')::bigint = k.servicio_id LIMIT 1;
    IF x IS NULL THEN
        RETURN jsonb_build_object('estado', 'sin_salir', 'cliente', v_cliente, 'operacion', v_op, 'vence_en', k.vence_en);
    END IF;
    RETURN jsonb_build_object('estado', 'en_viaje', 'cliente', v_cliente, 'operacion', v_op, 'vence_en', k.vence_en,
        'tractor', x ->> 'tractor', 'semi', x ->> 'semi', 'contenedor', x ->> 'contenedor', 'referencia', x ->> 'referencia',
        'en_base', coalesce((x ->> 'en_base')::boolean, false), 'lugar', x ->> 'lugar',
        'latitud', (x ->> 'lat')::numeric, 'longitud', (x ->> 'lng')::numeric, 'ts', x ->> 'ts',
        'cerca', CASE WHEN x ->> 'lat' IS NOT NULL THEN tel.fn_lugar_cercano((x ->> 'lat')::numeric, (x ->> 'lng')::numeric) ->> 'texto' END);
END $function$;
REVOKE ALL ON FUNCTION public.fn_seguimiento_publico(text) FROM PUBLIC;

-- -------------------------------------------------------------------------------------
-- Permisos: las tablas nuevas no se leen directo; las funciones de pantalla, como tel.fn_mapa_flota
-- -------------------------------------------------------------------------------------
DO $do$
DECLARE g text; t text; f text;
BEGIN
    FOREACH t IN ARRAY ARRAY['tel.luz_tipo', 'tel.luz_tablero', 'tel.luz_cursor', 'tel.lectura_descarte', 'ops.enlace_seguimiento'] LOOP
        EXECUTE format('REVOKE ALL ON %s FROM PUBLIC', t);
        FOREACH g IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = g) THEN EXECUTE format('REVOKE ALL ON %s FROM %I', t, g); END IF;
        END LOOP;
    END LOOP;
    -- Pantallas (lectura): los mismos roles que el mapa de flota
    FOREACH f IN ARRAY ARRAY['tel.fn_salud_flota(integer)', 'tel.fn_paradas_dia(bigint,date,integer)', 'ops.fn_enlaces_seguimiento(bigint)'] LOOP
        FOR g IN SELECT DISTINCT grantee FROM information_schema.routine_privileges
                  WHERE routine_schema = 'tel' AND routine_name = 'fn_mapa_flota' AND privilege_type = 'EXECUTE'
                    AND grantee NOT IN ('PUBLIC', 'anon', 'tc_cliente', 'tc_chofer') LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f, g);
        END LOOP;
    END LOOP;
    -- Crear y anular enlaces: los que escriben (la función controla el rol del usuario)
    FOREACH f IN ARRAY ARRAY['ops.fn_crear_enlace_seguimiento(bigint,integer)', 'ops.fn_anular_enlaces_seguimiento(bigint)'] LOOP
        FOR g IN SELECT DISTINCT grantee FROM information_schema.routine_privileges
                  WHERE routine_schema = 'tel' AND routine_name = 'fn_pedir_tablero' AND privilege_type = 'EXECUTE'
                    AND grantee NOT IN ('PUBLIC', 'anon', 'tc_cliente', 'tc_chofer') LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f, g);
        END LOOP;
    END LOOP;
    -- La página pública: como la del QR del playero
    FOR g IN SELECT DISTINCT grantee FROM information_schema.routine_privileges
              WHERE routine_schema = 'public' AND routine_name = 'fn_orden_carga_qr' AND privilege_type = 'EXECUTE' AND grantee <> 'PUBLIC' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_seguimiento_publico(text) TO %I', g);
    END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- ===================================== PARTE 2 =====================================
-- Primera pasada: las luces de los últimos 30 días y la revisión de las últimas 24 horas (no se toca lo más viejo).
SELECT tel.fn_procesar_luces(30) AS luces_primera_pasada;
SELECT tel.fn_revisar_lecturas(24) AS lecturas_revisadas;

DO $do$
BEGIN
    IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule('luces_tablero', '*/5 * * * *', 'SELECT tel.fn_luces_tablero()');
        PERFORM cron.schedule('revisar_lecturas', '3-59/10 * * * *', 'SELECT tel.fn_revisar_lecturas(6)');
    END IF;
END $do$;

-- Prueba interna (se deshace): un enlace de una operación en curso se lee por la página pública
DO $do$
DECLARE v_srv bigint; v_cli bigint; v_tok text := 'PruebaEnlace486_abcdefghij'; r jsonb;
BEGIN
    SELECT s.id, s.cliente_id INTO v_srv, v_cli FROM ops.servicio_comercial s
     WHERE s.eliminado_en IS NULL AND s.estado NOT IN ('entregado', 'facturado', 'cancelado') ORDER BY s.id DESC LIMIT 1;
    IF v_srv IS NULL THEN RAISE NOTICE 'Prueba 486: no hay operaciones abiertas'; RETURN; END IF;
    BEGIN
        INSERT INTO ops.enlace_seguimiento (token_hash, servicio_id, cliente_id, vence_en)
        VALUES (encode(sha256(convert_to(v_tok, 'UTF8')), 'hex'), v_srv, v_cli, now() + interval '1 day');
        r := public.fn_seguimiento_publico(v_tok);
        RAISE NOTICE 'Prueba 486: %', r;
        IF r ->> 'estado' NOT IN ('en_viaje', 'sin_salir') THEN RAISE EXCEPTION 'Prueba 486 falló: %', r; END IF;
        IF public.fn_seguimiento_publico('PruebaEnlace486_otracosa') ->> 'estado' <> 'no_existe' THEN RAISE EXCEPTION 'Prueba 486 falló: token ajeno'; END IF;
        RAISE EXCEPTION 'deshacer_prueba_486';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'deshacer_prueba_486' THEN RAISE; END IF;
    END;
END $do$;

SELECT 'migración 486 aplicada' AS que,
       (SELECT count(*) FROM tel.luz_tablero WHERE hasta IS NULL) AS luces_encendidas_ahora,
       (SELECT count(DISTINCT z.camion_id) FROM tel.luz_tablero z JOIN tel.luz_tipo t ON t.codigo = z.codigo AND t.clase = 'mantenimiento'
         WHERE z.hasta IS NULL AND z.color IN ('RED', 'YELLOW') AND z.cuenta_desde <= now() - interval '24 hours') AS camiones_que_abriran_ot,
       (SELECT count(*) FROM tel.lectura_descarte) AS lecturas_descartadas,
       (SELECT count(*) FROM cron.job WHERE jobname IN ('luces_tablero', 'revisar_lecturas')) AS tareas_programadas;
