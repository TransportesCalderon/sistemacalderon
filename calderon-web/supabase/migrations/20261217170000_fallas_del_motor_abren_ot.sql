-- =====================================================================================
-- Migración 484 · Las fallas del motor que informa el GPS abren solas una orden de trabajo (17/12/2026)
-- =====================================================================================
-- Pedido: «Fallas del motor que abren una orden de trabajo sola: el equipo ya manda los códigos de falla. Cuando llega
-- uno, se crea la orden en Mantenimiento.» (idea 2 de la revisión de WARA).
--
-- De dónde salen las fallas: los GPS de IronTrack Telematics (FMC880 por OBD; FMC650 por FMS DM1 o adaptador CAN).
-- IronTrack Telematics las entrega en GET {tel.api_irontrack_url}/fallas?starttime=&stoptime= (Basic auth, el mismo
-- usuario de la API: Vault irontrack_usuario / irontrack_clave). Respuesta:
--   {"Fallas": [{"VIN", "CustomerVehicleName", "CreatedDateTime", "Codigos": [...], "Cantidad", "Luz", "Fuente"}],
--    "MoreDataAvailable": bool}
--
-- Qué hace:
--   1) Habilita la marca «irontrack» en la importación de APIs (hasta hoy solo aceptaba renault y volvo, así que la
--      conexión con IronTrack Telematics no podía andar): los CHECK de tel.cursor_api, tel.registro_api y
--      tel.vehiculo_api, y el control de tel.fn_importar_api_camiones (tel.fn_probar_api_camiones queda igual: tiene las
--      direcciones de Renault y Volvo fijas).
--   2) tel.falla_motor: una fila por falla abierta de cada camión (código, primera y última vez, cuántas veces, OT).
--      Una falla se cierra cuando su OT se termina, se verifica o se anula. Si después vuelve a aparecer, abre otra OT.
--   3) tel.fn_registrar_fallas(marca, respuesta): guarda las fallas y abre la OT. Una OT por camión: si el camión ya
--      tiene una OT abierta por fallas del motor, el código nuevo se suma a esa OT con una nota.
--      OT: origen «puntual», sin pedido de nadie (creado_por vacío, como las del plan), prioridad «urgente» si el tablero
--      marca luz roja y «alta» en los demás casos. Le aparece al Jefe de mantenimiento como nueva (mae.fn_avisos_ot).
--   4) tel.fn_importar_fallas(marca, origen): pide las fallas desde la última vez y llama a la anterior. Si todavía no
--      está la clave en Vault no hace nada (ni deja error).
--   5) tel.fn_importar_irontrack_si_hay_clave(): la importación de siempre (tel.fn_importar_api_camiones) para
--      IronTrack Telematics, solo cuando ya está la clave. Así las tareas pueden quedar programadas desde hoy.
-- Tareas: «telemetria_irontrack» cada 2 minutos y «fallas_motor_irontrack» cada 10 minutos.
--
-- No cambia la web ni web.version_base: las OT aparecen en Mantenimiento como cualquier OT puntual.
-- Se puede correr más de una vez. Si da «lock timeout», se vuelve a correr.
-- =====================================================================================

-- ===================================== PARTE 1 =====================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1) La marca «irontrack» en la importación de APIs ----------------------------------------
DO $do$
DECLARE t text; c record;
BEGIN
    FOREACH t IN ARRAY ARRAY['tel.cursor_api', 'tel.registro_api', 'tel.vehiculo_api'] LOOP
        FOR c IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                  WHERE conrelid = t::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%marca%renault%' LOOP
            IF c.def NOT ILIKE '%irontrack%' THEN
                EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', t, c.conname);
                EXECUTE format($q$ALTER TABLE %s ADD CONSTRAINT %I CHECK (marca = ANY (ARRAY['renault', 'volvo', 'trackerway', 'irontrack']))$q$, t, c.conname);
            END IF;
        END LOOP;
    END LOOP;
END $do$;

DO $do$
DECLARE f text; v_def text; v_nuevo text;
BEGIN
    -- Solo la importación: tel.fn_probar_api_camiones tiene las direcciones de Renault y Volvo fijas y queda como está.
    -- En la base real el IF y el RAISE están en líneas separadas: se reemplazan por separado.
    FOREACH f IN ARRAY ARRAY['tel.fn_importar_api_camiones(text,text)'] LOOP
        IF to_regprocedure(f) IS NULL THEN CONTINUE; END IF;
        v_def := pg_get_functiondef(f::regprocedure);
        IF v_def LIKE '%''irontrack''%' THEN CONTINUE; END IF;   -- ya estaba
        v_nuevo := replace(replace(v_def,
            $$IF p_marca NOT IN ('renault', 'volvo') THEN$$,
            $$IF p_marca NOT IN ('renault', 'volvo', 'irontrack') THEN$$),
            $$'Marca % no válida: renault o volvo'$$, $$'Marca % no válida: renault, volvo o irontrack'$$);
        IF v_nuevo = v_def THEN
            RAISE EXCEPTION 'Migración 484: no encontré el control de marca en %; no se cambió nada', f;
        END IF;
        EXECUTE v_nuevo;   -- CREATE OR REPLACE: conserva dueño y permisos
    END LOOP;
END $do$;

-- 2) Fallas del motor ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tel.falla_motor (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    camion_id   bigint NOT NULL REFERENCES mae.camion (id) ON DELETE RESTRICT,
    codigo      text NOT NULL CHECK (length(codigo) BETWEEN 1 AND 40),
    marca       text NOT NULL,
    fuente      text,                          -- OBD, FMS o CAN
    luz         text,                          -- luz de falla del tablero (solo FMS): rojo, amarillo, info
    primera_vez timestamptz NOT NULL,
    ultima_vez  timestamptz NOT NULL,
    veces       integer NOT NULL DEFAULT 1,
    ot_id       bigint REFERENCES mae.orden_trabajo (id) ON DELETE SET NULL,
    cerrada_en  timestamptz,                   -- cuando su OT se terminó, se verificó o se anuló
    creado_en   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tel.falla_motor IS 'Migración 484: fallas del motor que informa el GPS; cada una abre (o se suma a) una OT del camión';
CREATE UNIQUE INDEX IF NOT EXISTS ux_falla_motor_abierta ON tel.falla_motor (camion_id, codigo) WHERE cerrada_en IS NULL;
CREATE INDEX IF NOT EXISTS ix_falla_motor_ot ON tel.falla_motor (ot_id);
REVOKE ALL ON tel.falla_motor FROM PUBLIC;
DO $do$
DECLARE g text;
BEGIN
    FOREACH g IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = g) THEN
            EXECUTE format('REVOKE ALL ON tel.falla_motor FROM %I', g);
        END IF;
    END LOOP;
END $do$;

-- Hasta dónde se pidieron las fallas de cada marca
CREATE TABLE IF NOT EXISTS tel.falla_cursor (
    marca          text PRIMARY KEY,
    hasta          timestamptz NOT NULL,
    actualizado_en timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON tel.falla_cursor FROM PUBLIC;
DO $do$
DECLARE g text;
BEGIN
    FOREACH g IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = g) THEN
            EXECUTE format('REVOKE ALL ON tel.falla_cursor FROM %I', g);
        END IF;
    END LOOP;
END $do$;

-- Qué es un código, en palabras: familia del código OBD y algunos códigos comunes (definiciones SAE J2012).
-- Los de camión (J1939) llegan como «SPN:FMI» o «SPN-FMI»: se muestran así y se buscan en el manual de la marca.
CREATE OR REPLACE FUNCTION tel.fn_falla_que_es(p_codigo text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE
        WHEN c IN ('P0300') THEN 'falla de encendido en varios cilindros'
        WHEN c ~ '^P030[1-8]$' THEN 'falla de encendido en el cilindro ' || right(c, 1)
        WHEN c = 'P0420' THEN 'eficiencia del catalizador baja (banco 1)'
        WHEN c = 'P0171' THEN 'mezcla pobre (banco 1)'
        WHEN c = 'P0172' THEN 'mezcla rica (banco 1)'
        WHEN c = 'P0101' THEN 'sensor de flujo de aire (MAF) fuera de rango'
        WHEN c = 'P0087' THEN 'presión del riel de combustible muy baja'
        WHEN c = 'P0299' THEN 'turbo con presión baja'
        WHEN c = 'P0401' THEN 'flujo de EGR insuficiente'
        WHEN c = 'P2002' THEN 'filtro de partículas (DPF) con eficiencia baja (banco 1)'
        WHEN c = 'SIN-CODIGO' THEN 'el equipo informa fallas pero no mandó el código'
        WHEN c ~ '^[0-9]+[:-][0-9]+$' THEN 'falla J1939: SPN ' || split_part(replace(c, ':', '-'), '-', 1) || ', FMI ' || split_part(replace(c, ':', '-'), '-', 2)
        WHEN c ~ '^P[0-9A-F]{4}$' THEN 'motor o transmisión'
        WHEN c ~ '^C[0-9A-F]{4}$' THEN 'chasis (frenos, suspensión, dirección)'
        WHEN c ~ '^B[0-9A-F]{4}$' THEN 'carrocería o cabina'
        WHEN c ~ '^U[0-9A-F]{4}$' THEN 'comunicación entre computadoras del vehículo'
        ELSE NULL
    END
    FROM (SELECT upper(btrim(p_codigo)) AS c) x;
$function$;

-- Guarda las fallas de una respuesta de la API y abre (o completa) la OT de cada camión
CREATE OR REPLACE FUNCTION tel.fn_registrar_fallas(p_marca text, p_respuesta jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    e jsonb; v_vin text; v_nombre text; v_cam bigint; v_ts timestamptz; v_cod text; v_cods text[]; v_luz text; v_fuente text;
    v_nuevas integer := 0; v_repetidas integer := 0; v_sin_camion jsonb := '[]'; v_ots integer := 0; v_sumadas integer := 0;
    r record; v_ot bigint; v_lista text; v_det text; v_prio text;
BEGIN
    -- Las fallas cuya OT ya se terminó, se verificó o se anuló quedan cerradas
    UPDATE tel.falla_motor f SET cerrada_en = coalesce(o.anulada_en, o.verificada_en, o.terminada_en, now())
      FROM mae.orden_trabajo o
     WHERE f.ot_id = o.id AND f.cerrada_en IS NULL AND o.estado IN ('terminada', 'verificada', 'anulada');

    FOR e IN SELECT x FROM jsonb_array_elements(coalesce(p_respuesta -> 'Fallas', '[]')) x LOOP
        v_vin := coalesce(e ->> 'VIN', e ->> 'Vin');
        v_nombre := e ->> 'CustomerVehicleName';
        v_ts := nullif(e ->> 'CreatedDateTime', '')::timestamptz;
        IF v_vin IS NULL OR v_ts IS NULL THEN CONTINUE; END IF;
        SELECT va.camion_id INTO v_cam FROM tel.vehiculo_api va WHERE va.marca = p_marca AND va.vin = v_vin AND va.camion_id IS NOT NULL LIMIT 1;
        v_cam := coalesce(v_cam, tel.fn_camion_de_vin(v_vin, coalesce(v_nombre, v_vin)));
        IF v_cam IS NULL THEN
            IF NOT v_sin_camion ? v_vin THEN v_sin_camion := v_sin_camion || to_jsonb(v_vin); END IF;
            CONTINUE;
        END IF;
        v_luz := nullif(e ->> 'Luz', '');
        v_fuente := nullif(e ->> 'Fuente', '');
        v_cods := ARRAY(SELECT DISTINCT upper(btrim(c)) FROM jsonb_array_elements_text(coalesce(e -> 'Codigos', '[]')) c WHERE btrim(c) <> '');
        IF cardinality(v_cods) = 0 THEN
            IF coalesce(nullif(e ->> 'Cantidad', '')::numeric, 0) > 0 THEN v_cods := ARRAY['SIN-CODIGO']; ELSE CONTINUE; END IF;
        END IF;
        FOREACH v_cod IN ARRAY v_cods LOOP
            v_cod := left(v_cod, 40);
            UPDATE tel.falla_motor SET ultima_vez = greatest(ultima_vez, v_ts), primera_vez = least(primera_vez, v_ts),
                   veces = veces + 1, luz = coalesce(v_luz, luz), fuente = coalesce(v_fuente, fuente)
             WHERE camion_id = v_cam AND codigo = v_cod AND cerrada_en IS NULL;
            IF FOUND THEN v_repetidas := v_repetidas + 1; CONTINUE; END IF;
            -- Un registro de antes de cerrar la falla anterior (el arreglo) no abre otra
            IF EXISTS (SELECT 1 FROM tel.falla_motor WHERE camion_id = v_cam AND codigo = v_cod AND cerrada_en >= v_ts) THEN
                CONTINUE;
            END IF;
            INSERT INTO tel.falla_motor (camion_id, codigo, marca, fuente, luz, primera_vez, ultima_vez)
            VALUES (v_cam, v_cod, p_marca, v_fuente, v_luz, v_ts, v_ts)
            ON CONFLICT DO NOTHING;
            IF FOUND THEN v_nuevas := v_nuevas + 1; END IF;
        END LOOP;
    END LOOP;

    -- Una OT por camión con las fallas nuevas
    FOR r IN SELECT f.camion_id, array_agg(f.id ORDER BY f.primera_vez, f.codigo) AS ids,
                    array_agg(f.codigo ORDER BY f.primera_vez, f.codigo) AS codigos,
                    min(f.primera_vez) AS desde, bool_or(f.luz = 'rojo') AS roja,
                    string_agg(DISTINCT f.fuente, ', ') AS fuentes
               FROM tel.falla_motor f
              WHERE f.cerrada_en IS NULL AND f.ot_id IS NULL
              GROUP BY f.camion_id LOOP
        v_lista := (SELECT string_agg(CASE WHEN c = 'SIN-CODIGO' THEN 'sin código (el equipo informa fallas pero no mandó cuáles)'
                                           ELSE c || coalesce(' (' || tel.fn_falla_que_es(c) || ')', '') END, '; ') FROM unnest(r.codigos) c);
        -- ¿Ya tiene una OT abierta por fallas del motor?
        SELECT o.id INTO v_ot
          FROM tel.falla_motor f JOIN mae.orden_trabajo o ON o.id = f.ot_id
         WHERE f.camion_id = r.camion_id AND f.cerrada_en IS NULL AND o.estado IN ('pendiente', 'en_curso')
         ORDER BY o.id DESC LIMIT 1;
        IF v_ot IS NOT NULL THEN
            UPDATE tel.falla_motor SET ot_id = v_ot WHERE id = ANY (r.ids);
            IF r.roja THEN
                UPDATE mae.orden_trabajo SET prioridad = 'urgente' WHERE id = v_ot AND prioridad <> 'urgente';
            END IF;
            PERFORM mae.fn_nota_sistema(v_ot, 'El GPS informó otra falla del motor: ' || v_lista
                || CASE WHEN r.roja THEN '. El tablero marca luz roja.' ELSE '.' END, NULL);
            v_sumadas := v_sumadas + 1;
            CONTINUE;
        END IF;
        v_prio := CASE WHEN r.roja THEN 'urgente' ELSE 'alta' END;
        v_det := 'El GPS (IronTrack Telematics) informó ' || CASE WHEN cardinality(r.codigos) = 1 THEN 'esta falla' ELSE 'estas fallas' END
              || ' del motor: ' || v_lista || '.'
              || ' Primera vez: ' || to_char(r.desde AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI') || '.'
              || coalesce(' Llegó por ' || r.fuentes || '.', '')
              || CASE WHEN r.roja THEN ' El tablero marca luz roja: revisarlo cuanto antes.' ELSE '' END
              || ' Confirmar con el escáner del taller antes de cambiar piezas.';
        INSERT INTO mae.orden_trabajo (origen, camion_id, titulo, descripcion, prioridad)
        VALUES ('puntual', r.camion_id,
                left('Falla del motor: ' || replace(array_to_string(r.codigos[1:4], ', '), 'SIN-CODIGO', 'sin código') || CASE WHEN cardinality(r.codigos) > 4 THEN ' y ' || (cardinality(r.codigos) - 4) || ' más' ELSE '' END, 200),
                left(v_det, 2000), v_prio)
        RETURNING id INTO v_ot;
        UPDATE tel.falla_motor SET ot_id = v_ot WHERE id = ANY (r.ids);
        PERFORM mae.fn_nota_sistema(v_ot, 'Generada sola por una falla del motor que informó el GPS. Cuando se termine o se anule, '
            || 'si la falla vuelve a aparecer se abre otra orden.', NULL);
        v_ots := v_ots + 1;
    END LOOP;

    RETURN jsonb_build_object('fallas_nuevas', v_nuevas, 'repetidas', v_repetidas, 'ot_nuevas', v_ots,
                              'ot_con_falla_sumada', v_sumadas, 'sin_camion', v_sin_camion);
END $function$;
REVOKE ALL ON FUNCTION tel.fn_registrar_fallas(text, jsonb) FROM PUBLIC;

-- Pide las fallas a la API desde la última vez
CREATE OR REPLACE FUNCTION tel.fn_importar_fallas(p_marca text DEFAULT 'irontrack', p_origen text DEFAULT 'manual')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr text; v_clave text; v_base text; v_desde timestamptz; v_hasta timestamptz := now() - interval '1 minute';
    v_estado integer; v_cuerpo text; v_json jsonb; r jsonb; v_err text; v_t0 timestamptz := clock_timestamp(); v_url text;
BEGIN
    IF p_marca NOT IN ('irontrack') THEN
        RAISE EXCEPTION 'Las fallas del motor por API solo vienen de IronTrack Telematics (irontrack)' USING ERRCODE = '22023';
    END IF;
    BEGIN
        EXECUTE format($q$SELECT max(decrypted_secret) FILTER (WHERE name = %L), max(decrypted_secret) FILTER (WHERE name = %L)
                            FROM vault.decrypted_secrets$q$, p_marca || '_usuario', p_marca || '_clave')
           INTO v_usr, v_clave;
    EXCEPTION WHEN OTHERS THEN v_usr := NULL;
    END;
    v_base := ref.fn_parametro_texto('tel.api_' || p_marca || '_url', NULL);
    -- Sin clave o sin dirección todavía: no hace nada (la tarea programada queda esperando)
    IF v_usr IS NULL OR v_clave IS NULL OR v_base IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'marca', p_marca, 'esperando', 'falta la clave en Vault o la dirección de la API');
    END IF;

    SELECT greatest(c.hasta, now() - interval '24 hours') INTO v_desde FROM tel.falla_cursor c WHERE c.marca = p_marca;
    v_desde := coalesce(v_desde, now() - interval '24 hours');
    IF v_hasta <= v_desde THEN RETURN jsonb_build_object('ok', true, 'marca', p_marca, 'nada', true); END IF;

    BEGIN
        v_url := v_base || '/fallas?starttime=' || to_char(v_desde AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              || '&stoptime=' || to_char(v_hasta AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
        SELECT h.status, h.content INTO v_estado, v_cuerpo FROM tel.fn_http_basico(v_url, v_usr, v_clave, 'application/json') h;
        IF v_estado <> 200 THEN
            RAISE EXCEPTION 'Fallas del motor: la API respondió % (%)', v_estado, left(v_cuerpo, 200);
        END IF;
        v_json := v_cuerpo::jsonb;
        r := tel.fn_registrar_fallas(p_marca, v_json);
        -- Si quedaron más (tope de la API), sigue desde la última que llegó
        IF coalesce((v_json ->> 'MoreDataAvailable')::boolean, false) THEN
            SELECT max((x ->> 'CreatedDateTime')::timestamptz) INTO v_hasta FROM jsonb_array_elements(v_json -> 'Fallas') x;
        END IF;
        INSERT INTO tel.falla_cursor (marca, hasta) VALUES (p_marca, v_hasta)
        ON CONFLICT (marca) DO UPDATE SET hasta = greatest(tel.falla_cursor.hasta, EXCLUDED.hasta), actualizado_en = now();
    EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
    END;

    -- Se anota solo si pasó algo (error o fallas), para no llenar el registro cada 10 minutos
    IF v_err IS NOT NULL OR coalesce((r ->> 'fallas_nuevas')::int, 0) + coalesce((r ->> 'ot_nuevas')::int, 0) > 0
       OR jsonb_array_length(coalesce(r -> 'sin_camion', '[]')) > 0 THEN
        INSERT INTO tel.registro_api (marca, operacion, url, formato, http_estado, ok, duracion_ms, detalle)
        VALUES (p_marca, 'fallas_' || p_origen, v_base || '/fallas', 'IronTrack', v_estado, v_err IS NULL,
                (extract(epoch FROM clock_timestamp() - v_t0) * 1000)::integer,
                coalesce(v_err, format('%s fallas nuevas, %s OT nuevas, %s OT con otra falla%s',
                    r ->> 'fallas_nuevas', r ->> 'ot_nuevas', r ->> 'ot_con_falla_sumada',
                    CASE WHEN jsonb_array_length(r -> 'sin_camion') > 0
                         THEN format('; sin camión enlazado: %s', (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(r -> 'sin_camion') x))
                         ELSE '' END)));
    END IF;
    RETURN jsonb_build_object('ok', v_err IS NULL, 'marca', p_marca, 'error', v_err) || coalesce(r, '{}'::jsonb);
END $function$;
REVOKE ALL ON FUNCTION tel.fn_importar_fallas(text, text) FROM PUBLIC;

-- La importación de siempre para IronTrack Telematics, solo cuando ya está la clave en Vault
CREATE OR REPLACE FUNCTION tel.fn_importar_irontrack_si_hay_clave()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_hay boolean;
BEGIN
    BEGIN
        EXECUTE $q$SELECT count(*) = 2 FROM vault.decrypted_secrets WHERE name IN ('irontrack_usuario', 'irontrack_clave')
                     AND coalesce(decrypted_secret, '') <> ''$q$ INTO v_hay;
    EXCEPTION WHEN OTHERS THEN v_hay := false;
    END;
    IF NOT coalesce(v_hay, false) THEN
        RETURN jsonb_build_object('ok', false, 'esperando', 'falta irontrack_clave en Vault');
    END IF;
    RETURN tel.fn_importar_api_camiones('irontrack', 'programada');
END $function$;
REVOKE ALL ON FUNCTION tel.fn_importar_irontrack_si_hay_clave() FROM PUBLIC;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- ===================================== PARTE 2 =====================================
DO $do$
BEGIN
    IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule('telemetria_irontrack', '*/2 * * * *', 'SELECT tel.fn_importar_irontrack_si_hay_clave()');
        PERFORM cron.schedule('fallas_motor_irontrack', '*/10 * * * *', $$SELECT tel.fn_importar_fallas('irontrack', 'programada')$$);
    END IF;
END $do$;

-- Prueba interna (se deshace): un camión cualquiera con dos fallas → una OT; otra falla → se suma a la misma OT.
DO $do$
DECLARE v_cam bigint; v_pat text; r1 jsonb; r2 jsonb; v_ot bigint; v_notas integer; v_prio text;
BEGIN
    SELECT c.id, c.patente INTO v_cam, v_pat FROM mae.camion c
     WHERE c.eliminado_en IS NULL AND length(regexp_replace(upper(coalesce(c.patente, '')), '[^A-Z0-9]', '', 'g')) >= 5
       AND tel.fn_camion_de_vin('ZZ-PRUEBA-484', c.patente) = c.id
       AND NOT EXISTS (SELECT 1 FROM tel.falla_motor f WHERE f.camion_id = c.id AND f.cerrada_en IS NULL)
     ORDER BY c.id LIMIT 1;
    IF v_cam IS NULL THEN RAISE NOTICE 'Prueba 484: no hay camiones'; RETURN; END IF;
    BEGIN
        r1 := tel.fn_registrar_fallas('irontrack', jsonb_build_object('Fallas', jsonb_build_array(
                jsonb_build_object('VIN', 'ZZ-PRUEBA-484', 'CustomerVehicleName', v_pat, 'CreatedDateTime', now() - interval '20 minutes',
                                   'Codigos', jsonb_build_array('P0300', 'P0420'), 'Cantidad', 2, 'Fuente', 'OBD'),
                jsonb_build_object('VIN', 'ZZ-PRUEBA-484', 'CustomerVehicleName', v_pat, 'CreatedDateTime', now() - interval '15 minutes',
                                   'Codigos', jsonb_build_array('P0300'), 'Cantidad', 1, 'Fuente', 'OBD'))));
        SELECT ot_id INTO v_ot FROM tel.falla_motor WHERE camion_id = v_cam AND codigo = 'P0420' AND cerrada_en IS NULL;
        r2 := tel.fn_registrar_fallas('irontrack', jsonb_build_object('Fallas', jsonb_build_array(
                jsonb_build_object('VIN', 'ZZ-PRUEBA-484', 'CustomerVehicleName', v_pat, 'CreatedDateTime', now() - interval '5 minutes',
                                   'Codigos', jsonb_build_array('520207:9'), 'Cantidad', 1, 'Luz', 'rojo', 'Fuente', 'FMS'))));
        SELECT count(*) INTO v_notas FROM mae.orden_trabajo_nota WHERE ot_id = v_ot;
        SELECT prioridad INTO v_prio FROM mae.orden_trabajo WHERE id = v_ot;
        RAISE NOTICE 'Prueba 484: primera pasada %, segunda pasada %, OT %, notas %, prioridad final %', r1, r2, v_ot, v_notas, v_prio;
        IF (r1 ->> 'ot_nuevas')::int <> 1 OR (r2 ->> 'ot_con_falla_sumada')::int <> 1 OR v_prio <> 'urgente' THEN
            RAISE EXCEPTION 'Prueba 484 falló: % / % / %', r1, r2, v_prio;
        END IF;
        RAISE EXCEPTION 'deshacer_prueba_484';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'deshacer_prueba_484' THEN RAISE; END IF;
    END;
END $do$;

SELECT 'migración 484 aplicada' AS que,
       (SELECT pg_get_functiondef('tel.fn_importar_api_camiones(text,text)'::regprocedure) LIKE '%''irontrack''%') AS importacion_acepta_irontrack,
       (SELECT count(*) FROM cron.job WHERE jobname IN ('telemetria_irontrack', 'fallas_motor_irontrack')) AS tareas_programadas,
       (SELECT count(*) = 2 FROM vault.secrets WHERE name IN ('irontrack_usuario', 'irontrack_clave')) AS clave_en_vault,
       (SELECT count(*) FROM tel.falla_motor) AS fallas_guardadas;
