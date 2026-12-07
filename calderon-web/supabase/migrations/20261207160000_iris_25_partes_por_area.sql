-- Iris 25 · Iris como parte del equipo, etapa 1: revisa sola cada área y deja su parte
-- (numeración propia de Iris: NO cambia web.version_base). Necesita el informe semanal de Iris (IA-4) aplicado.
--
-- Qué hace:
--   · Cada 30 minutos (de 7 a 21, hora de Mendoza) Iris lee los datos de cada área —Operaciones, Combustible y
--     telemetría, Finanzas, Ventas y Contabilidad— y deja un parte: semáforo, una frase, hasta 5 hallazgos
--     (qué pasa, por qué importa, qué haría) y las preguntas que le haría al equipo.
--   · Si los datos de un área no cambiaron desde el último parte, no llama al modelo (no gasta).
--   · Cada persona ve los partes de las áreas de su rol. En Operaciones y Telemetría no se habla de plata.
--   · Iris NO cambia nada todavía y NO abre chats: eso es la etapa siguiente.
-- No carga datos de ejemplo, no activa RLS. Se puede correr más de una vez.
-- Resultado esperado: una fila «iris 25 aplicada | areas = 5 | tarea_programada = true | la_web_la_puede_usar = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('ia.fn_informe_recoger()') IS NULL OR to_regprocedure('ia.fn_api_enviar(jsonb)') IS NULL
       OR to_regprocedure('ia.fn_herramienta(text,jsonb)') IS NULL OR to_regprocedure('ops.fn_ia_informes(integer)') IS NULL THEN
        RAISE EXCEPTION 'Falta la base de Iris (informe semanal, IA-4): avisar antes de seguir';
    END IF;
END $do$;

-- 1) Parámetros ---------------------------------------------------------------------------
INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('ia.partes_activo', 'true', 'Iris 25 · «true» = Iris revisa sola cada área y deja su parte. «false» la frena (los partes ya hechos se siguen viendo).'),
    ('ia.partes_hora_desde', '7', 'Iris 25 · Desde qué hora (de Mendoza) Iris revisa sola las áreas.'),
    ('ia.partes_hora_hasta', '21', 'Iris 25 · Hasta qué hora (de Mendoza) Iris revisa sola las áreas.'),
    ('ia.partes_tope_usd_dia', '4', 'Iris 25 · Tope de gasto por día, en USD, de las revisiones automáticas de Iris. Al llegar, no revisa más hasta el día siguiente.')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

-- 2) Las áreas y los partes -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia.area (
    codigo     text PRIMARY KEY,
    nombre     text NOT NULL,
    orden      integer NOT NULL,
    experta    text NOT NULL,                 -- cómo piensa Iris en esta área
    lecturas   jsonb NOT NULL,                -- [{"herramienta": "...", "entrada": {...}}]; fechas: @hoy, @hace7, @hace30, @mes_desde
    roles      text[] NOT NULL,               -- quién ve el parte
    pantalla   text,                          -- adónde lleva
    con_plata  boolean NOT NULL DEFAULT false, -- false = en el parte no se habla de dinero
    cada_min   integer NOT NULL DEFAULT 30 CHECK (cada_min >= 5),
    activa     boolean NOT NULL DEFAULT true
);
COMMENT ON TABLE ia.area IS 'Iris 25 · Las áreas que Iris revisa sola: con qué mirada, qué lee y quién ve el parte.';

CREATE TABLE IF NOT EXISTS ia.parte (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    area           text NOT NULL REFERENCES ia.area (codigo),
    estado         text NOT NULL DEFAULT 'esperando' CHECK (estado IN ('esperando', 'lista', 'error')),
    origen         text NOT NULL CHECK (origen IN ('programado', 'manual')),
    usuario_id     bigint,
    request_id     bigint,
    huella         text NOT NULL,             -- de los datos leídos: si no cambia, no se llama al modelo
    semaforo       text CHECK (semaforo IN ('verde', 'amarillo', 'rojo')),
    titulo         text,
    hallazgos      jsonb NOT NULL DEFAULT '[]',
    preguntas      jsonb NOT NULL DEFAULT '[]',
    usadas         jsonb NOT NULL DEFAULT '[]',
    error          text,
    modelo         text,
    tokens_entrada integer NOT NULL DEFAULT 0,
    tokens_salida  integer NOT NULL DEFAULT 0,
    costo_usd      numeric(10,5) NOT NULL DEFAULT 0,
    creado_en      timestamptz NOT NULL DEFAULT now(),
    respondido_en  timestamptz,
    revisado_en    timestamptz NOT NULL DEFAULT now()   -- última vez que Iris miró y los datos seguían igual
);
CREATE INDEX IF NOT EXISTS ix_parte_area ON ia.parte (area, id DESC);
COMMENT ON TABLE ia.parte IS 'Iris 25 · El parte de Iris por área: semáforo, hallazgos y preguntas para el equipo.';

INSERT INTO ia.area (codigo, nombre, orden, experta, lecturas, roles, pantalla, con_plata)
SELECT x.codigo, x.nombre, x.orden, x.experta, x.lecturas::jsonb, x.roles, x.pantalla, x.con_plata
  FROM (VALUES
    ('operaciones', 'Operaciones', 1,
     'Mirás como una jefa de tráfico internacional con veinte años entre Chile y Argentina: un camión parado o que vuelve vacío es lo más caro que hay. '
     || 'Te adelantás: qué operación está sin datos, qué viaje viene atrasado, qué cierre falta, qué camión se queda sin carga de vuelta y a quién hay que preguntarle hoy para que no pase.',
     '[{"herramienta":"operaciones","entrada":{"desde":"@hace7","hasta":"@hoy"}},{"herramienta":"operaciones_incompletas","entrada":{}},{"herramienta":"cierres_por_hacer","entrada":{}},{"herramienta":"alertas","entrada":{}}]',
     ARRAY['operaciones', 'gerencia', 'ti'], '/analisis/tablero-operaciones', false),
    ('telemetria', 'Combustible y telemetría', 2,
     'Mirás como una ingeniera de flota obsesionada con el consumo: litros cada 100 km, ralentí, manejo y diferencias entre lo cargado y lo que midió el motor. '
     || 'Comparás siempre contra la semana anterior y contra el resto de la flota, separás lo medido de lo estimado y nombrás el camión que se aparta.',
     '[{"herramienta":"consumo_semanal","entrada":{"semanas":6}},{"herramienta":"consumo_camiones","entrada":{"desde":"@hace7","hasta":"@hoy"}},{"herramienta":"ralenti_mes","entrada":{"mes":"@hoy"}},{"herramienta":"alertas","entrada":{}},{"herramienta":"cierres_por_hacer","entrada":{}}]',
     ARRAY['operaciones', 'analista_control', 'gerencia', 'ti'], '/analisis/consumo/cargado-vs-motor', false),
    ('finanzas', 'Finanzas', 3,
     'Mirás la caja como una inversora de largo plazo, con la disciplina de Warren Buffett: primero no perder plata, la caja manda, margen de seguridad antes que apuro, la deuda cara se paga primero y nada se decide sin el número. '
     || 'Respetás las prioridades de la empresa: combustible y fondos de los choferes, sueldos, leasing y créditos (nunca tres cuotas atrasadas) y después lo demás.',
     '[{"herramienta":"situacion_financiera","entrada":{}},{"herramienta":"consejo_caja","entrada":{}},{"herramienta":"plan_caja","entrada":{}},{"herramienta":"deudas","entrada":{}},{"herramienta":"cobranzas","entrada":{}},{"herramienta":"tipo_cambio","entrada":{"dias":30}}]',
     ARRAY['finanzas', 'gerencia'], '/analisis/resultados', true),
    ('ventas', 'Ventas', 4,
     'Mirás como la mejor vendedora del rubro, con el método de venta en línea recta de Jordan Belfort —seguimiento sin soltar, urgencia y cierre— pero siempre con la verdad y con los números reales: nunca prometés lo que la flota no puede cumplir. '
     || 'Buscás qué cliente dejó de cargar, a quién hay que llamar hoy, qué viaje se vende por debajo del margen objetivo y qué quedó sin precio o sin facturar.',
     '[{"herramienta":"negocio_clientes","entrada":{}},{"herramienta":"proyeccion","entrada":{}},{"herramienta":"resumen_facturacion","entrada":{}},{"herramienta":"por_facturar","entrada":{}},{"herramienta":"operaciones_incompletas","entrada":{}},{"herramienta":"cobranzas","entrada":{}}]',
     ARRAY['ventas', 'comercial', 'facturacion', 'gerencia'], '/analisis/ventas', true),
    ('contabilidad', 'Contabilidad', 5,
     'Mirás los libros con el rigor de Luca Pacioli y el criterio de las normas internacionales (NIIF, del IASB): toda partida tiene su contrapartida, cada cosa va en su período (devengado) y un resultado que no cierra con la caja se explica. '
     || 'Marcás lo que falta registrar, lo que está en la cuenta equivocada y lo que distorsiona el resultado del mes. Lo que señales lo confirma el estudio contable: decilo cuando el tema sea de impuestos o de criterio.',
     '[{"herramienta":"estado_resultados","entrada":{"desde":"@mes_desde","hasta":"@hoy"}},{"herramienta":"tablero_finanzas","entrada":{}},{"herramienta":"flujo_caja","entrada":{"desde":"@mes_desde","hasta":"@hoy"}},{"herramienta":"por_pagar","entrada":{}},{"herramienta":"por_cobrar","entrada":{}}]',
     ARRAY['finanzas', 'contabilidad', 'gerencia'], '/analisis/resultados', true)
  ) x(codigo, nombre, orden, experta, lecturas, roles, pantalla, con_plata)
 WHERE NOT EXISTS (SELECT 1 FROM ia.area a WHERE a.codigo = x.codigo);

-- 3) Las instrucciones del parte ----------------------------------------------------------
CREATE OR REPLACE FUNCTION ia.fn_instrucciones_parte(p_area text)
RETURNS text
LANGUAGE sql STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT 'Sos Iris, la asistente inteligente de IronTrack, y trabajás como una persona más del equipo de una empresa de transporte internacional de cargas entre Chile y Argentina. '
        || 'Ahora son las ' || to_char(now() AT TIME ZONE 'America/Argentina/Mendoza', 'HH24:MI') || ' del ' || to_char(mae.fn_hoy(), 'DD/MM/YYYY') || ' (hora de Mendoza). '
        || 'Estás haciendo tu revisión de rutina del área ' || a.nombre || '. ' || a.experta || ' '
        || 'REGLAS: 1) Usá solo los datos de las lecturas que te paso; no inventes números, nombres ni causas. Si un dato no está, no lo supongas. '
        || '2) Castellano rioplatense, simple y corto, sin palabras técnicas: lo tiene que entender cualquiera del equipo en diez segundos. '
        || '3) Hasta 5 hallazgos, del más grave al más leve. Cada uno con el número que lo muestra, por qué importa y qué harías vos (una acción concreta y quién la hace). '
        || 'Lo que ya estaba bien no es un hallazgo. Si todo está en orden, decilo en el título, con estado «verde» y sin hallazgos. '
        || '4) Estado: «rojo» si hay algo que no puede esperar a mañana; «amarillo» si hay algo para mirar esta semana; «verde» si no hay nada que hacer. '
        || '5) En «preguntas» poné hasta 3 preguntas concretas que le harías HOY a alguien del equipo para destrabar algo (por ejemplo, con qué carga vuelve un camión que está por descargar). '
        || 'Cada una dice para qué área es. Si no hace falta preguntar nada, dejala vacía. '
        || '6) Nunca muestres sueldos, liquidaciones ni fondos por persona. '
        || CASE WHEN a.con_plata THEN '7) Los montos, redondeados y con la moneda en letras (pesos chilenos, pesos argentinos, dólares). '
                ELSE '7) En esta área NO se habla de plata: nada de montos, precios, costos ni ganancias. Hablá de operaciones, viajes, camiones, kilómetros, litros, horas y días. ' END
        || '8) Vos todavía no cambiás nada en el sistema: proponés. Si una lectura falló, no lo cuentes como hallazgo. '
        || 'Respondé SOLO con un JSON, sin texto antes ni después, con esta forma: '
        || '{"estado": "verde|amarillo|rojo", "titulo": "una frase con lo más importante", '
        || '"hallazgos": [{"gravedad": "alta|media|baja", "que": "qué pasa, con el número", "por_que": "por qué importa", "que_haria": "la acción concreta y quién"}], '
        || '"preguntas": [{"para": "operaciones|telemetria|finanzas|ventas|contabilidad|gerencia", "pregunta": "la pregunta"}]}'
      FROM ia.area a WHERE a.codigo = p_area
$function$;

-- 4) Las lecturas de un área (con los permisos de quien está puesto en app.usuario_id) --------
CREATE OR REPLACE FUNCTION ia.fn_parte_lecturas(p_area text)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l jsonb; r jsonb; v jsonb := '[]'; v_ent jsonb; v_hoy date := mae.fn_hoy();
BEGIN
    FOR l IN SELECT x FROM ia.area a, jsonb_array_elements(a.lecturas) x WHERE a.codigo = p_area LOOP
        v_ent := replace(replace(replace(replace(coalesce(l -> 'entrada', '{}'::jsonb)::text,
                    '@hoy', v_hoy::text), '@hace7', (v_hoy - 7)::text), '@hace30', (v_hoy - 30)::text),
                    '@mes_desde', date_trunc('month', v_hoy)::date::text)::jsonb;
        BEGIN
            r := ia.fn_herramienta(l ->> 'herramienta', v_ent);
        EXCEPTION WHEN OTHERS THEN
            r := jsonb_build_object('ok', false, 'error', SQLERRM);
        END;
        -- Un solo pedido con todo: cada lectura más corta que en una pregunta
        IF (r ->> 'ok')::boolean AND length(r::text) > 8000 THEN r := jsonb_set(r, '{datos}', ia.fn_limpiar(r -> 'datos', 8)); END IF;
        IF (r ->> 'ok')::boolean AND length(r::text) > 12000 THEN
            r := jsonb_build_object('ok', false, 'error', 'La lectura es demasiado grande para el parte');
        END IF;
        v := v || jsonb_build_array(jsonb_build_object('herramienta', l ->> 'herramienta', 'entrada', v_ent, 'resultado', r));
    END LOOP;
    RETURN v;
END $function$;

-- 5) Armar el parte: lee, compara con el anterior y, si cambió algo, le pide el parte al modelo ----
CREATE OR REPLACE FUNCTION ia.fn_parte_generar(p_area text DEFAULT NULL, p_forzar boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := aud.fn_usuario_actual(); v_programado boolean := aud.fn_usuario_actual() IS NULL;
    a ia.area%ROWTYPE; u ia.parte%ROWTYPE; v_lect jsonb; v_cont text; l jsonb; v_huella text; v_req bigint; v_modelo text;
    v_hora integer := extract(hour FROM now() AT TIME ZONE 'America/Argentina/Mendoza')::integer;
    v_dia timestamptz := (mae.fn_hoy()::timestamp AT TIME ZONE 'America/Argentina/Mendoza');
    n integer := 0;
BEGIN
    IF v_programado THEN
        -- Tarea automática: si Iris no está lista, fuera de horario o ya gastó lo del día, no hace nada
        IF ref.fn_parametro_texto('ia.asistente_activo', 'false') <> 'true' OR ref.fn_parametro_texto('ia.partes_activo', 'true') <> 'true'
           OR NOT ia.fn_hay_clave_anthropic() OR NOT ia.fn_hay_pg_net() THEN
            RETURN 0;
        END IF;
        IF v_hora < ref.fn_parametro_texto('ia.partes_hora_desde', '7')::integer OR v_hora >= ref.fn_parametro_texto('ia.partes_hora_hasta', '21')::integer THEN
            RETURN 0;
        END IF;
        IF (SELECT coalesce(sum(costo_usd), 0) FROM ia.parte WHERE creado_en >= v_dia AND origen = 'programado')
           >= ref.fn_parametro_texto('ia.partes_tope_usd_dia', '4')::numeric THEN
            RETURN 0;
        END IF;
        -- Las lecturas se hacen con los permisos de una persona de Gerencia (como el informe de los lunes)
        SELECT us.id INTO v_usr FROM seg.usuario us JOIN seg.usuario_rol r ON r.usuario_id = us.id AND r.rol_codigo = 'gerencia'
         WHERE us.activo ORDER BY us.id LIMIT 1;
        IF v_usr IS NULL THEN RETURN 0; END IF;
        PERFORM set_config('app.usuario_id', v_usr::text, true);
    ELSE
        IF NOT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr AND rol_codigo IN ('gerencia', 'ti')) THEN
            RAISE EXCEPTION 'Pedirle a Iris que revise ahora es para Gerencia o TI' USING ERRCODE = '42501';
        END IF;
        IF ref.fn_parametro_texto('ia.asistente_activo', 'false') <> 'true' THEN
            RAISE EXCEPTION 'Iris está apagada (parámetro ia.asistente_activo)' USING ERRCODE = '55000';
        END IF;
        IF NOT ia.fn_hay_pg_net() THEN RAISE EXCEPTION 'La base no tiene pg_net: Iris no puede llamar a la API' USING ERRCODE = '55000'; END IF;
        IF NOT ia.fn_hay_clave_anthropic() THEN RAISE EXCEPTION 'Falta la clave anthropic_api_key en Vault: pedísela a TI' USING ERRCODE = '55000'; END IF;
        IF p_area IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ia.area WHERE codigo = p_area AND activa) THEN
            RAISE EXCEPTION 'Esa área no está en la lista de Iris' USING ERRCODE = '22023';
        END IF;
    END IF;

    v_modelo := ref.fn_parametro_texto('ia.asistente_modelo', 'claude-sonnet-4-5');
    FOR a IN SELECT * FROM ia.area WHERE activa AND (p_area IS NULL OR codigo = p_area) ORDER BY orden LOOP
        -- Uno por vez por área
        CONTINUE WHEN EXISTS (SELECT 1 FROM ia.parte WHERE area = a.codigo AND estado = 'esperando' AND creado_en > now() - interval '10 minutes');
        SELECT * INTO u FROM ia.parte WHERE area = a.codigo AND estado = 'lista' ORDER BY id DESC LIMIT 1;
        -- La tarea automática respeta el intervalo del área (contado desde la última vez que miró)
        CONTINUE WHEN v_programado AND EXISTS (SELECT 1 FROM ia.parte WHERE area = a.codigo
                                                  AND greatest(creado_en, revisado_en) > now() - make_interval(mins => a.cada_min) + interval '1 minute');

        v_lect := ia.fn_parte_lecturas(a.codigo);
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_lect) x WHERE (x #>> '{resultado,ok}')::boolean);
        SELECT md5(string_agg(coalesce((x #> '{resultado,datos}')::text, ''), '|' ORDER BY i)) INTO v_huella
          FROM jsonb_array_elements(v_lect) WITH ORDINALITY t(x, i);
        IF u.id IS NOT NULL AND u.huella = v_huella AND NOT coalesce(p_forzar, false) THEN
            -- Nada cambió desde el último parte: no se llama al modelo
            UPDATE ia.parte SET revisado_en = now() WHERE id = u.id;
            CONTINUE;
        END IF;

        v_cont := 'Lecturas del área ' || a.nombre || ':';
        FOR l IN SELECT x FROM jsonb_array_elements(v_lect) x WHERE (x #>> '{resultado,ok}')::boolean LOOP
            v_cont := v_cont || E'\n<lectura nombre="' || (l ->> 'herramienta') || '" entrada=''' || (l -> 'entrada')::text || '''>'
                   || (l #> '{resultado,datos}')::text || '</lectura>';
        END LOOP;
        IF u.id IS NOT NULL THEN
            v_cont := v_cont || E'\n<parte_anterior hora="' || to_char(u.creado_en AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI') || '">'
                   || jsonb_build_object('estado', u.semaforo, 'titulo', u.titulo, 'hallazgos', u.hallazgos)::text
                   || '</parte_anterior>' || E'\nSi algo del parte anterior sigue igual, no lo repitas con otras palabras: decí que sigue y desde cuándo.';
        END IF;
        v_req := ia.fn_api_enviar(jsonb_build_object(
            'model', v_modelo, 'max_tokens', 1500, 'system', ia.fn_instrucciones_parte(a.codigo),
            'messages', jsonb_build_array(jsonb_build_object('role', 'user', 'content', v_cont))));
        INSERT INTO ia.parte (area, origen, usuario_id, request_id, huella, modelo, usadas)
        VALUES (a.codigo, CASE WHEN v_programado THEN 'programado' ELSE 'manual' END, v_usr, v_req, v_huella, v_modelo,
                (SELECT jsonb_agg(jsonb_build_object('herramienta', x ->> 'herramienta', 'ok', (x #>> '{resultado,ok}')::boolean, 'error', x #>> '{resultado,error}'))
                   FROM jsonb_array_elements(v_lect) x));
        n := n + 1;
    END LOOP;
    RETURN n;
END $function$;

-- 6) Recoger las respuestas del modelo --------------------------------------------------------
CREATE OR REPLACE FUNCTION ia.fn_parte_recoger()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE i ia.parte%ROWTYPE; r record; b jsonb; j jsonb; v_txt text; v_err text; v_sem text; v_antes text; v_dest bigint[]; n integer := 0;
        p jsonb := coalesce((SELECT valor FROM ref.parametro WHERE codigo = 'ia.asistente_precios' AND eliminado_en IS NULL), '{}');
BEGIN
    FOR i IN SELECT * FROM ia.parte WHERE estado = 'esperando' ORDER BY id FOR UPDATE SKIP LOCKED LOOP
        SELECT * INTO r FROM ia.fn_api_respuesta(i.request_id);
        v_err := NULL; b := NULL; j := NULL; v_txt := NULL; v_sem := NULL;
        IF NOT r.hay THEN
            CONTINUE WHEN i.creado_en > now() - interval '10 minutes';
            v_err := 'Iris no respondió a tiempo';
        ELSIF r.vencido OR r.error IS NOT NULL THEN
            v_err := 'No se pudo hablar con Iris: ' || coalesce(r.error, 'tardó demasiado');
        ELSIF r.status <> 200 THEN
            v_err := CASE WHEN r.status = 401 THEN 'La clave de Iris no es válida (revisá anthropic_api_key en Vault)'
                          WHEN r.status IN (429, 500, 503, 529) THEN 'Iris estaba saturada'
                          ELSE 'Iris respondió con un error (' || r.status || ')' END;
        ELSE
            BEGIN
                b := r.contenido::jsonb;
                SELECT string_agg(c ->> 'text', '') INTO v_txt FROM jsonb_array_elements(coalesce(b -> 'content', '[]'::jsonb)) c WHERE c ->> 'type' = 'text';
                j := ia.fn_json_de_texto(v_txt);
            EXCEPTION WHEN OTHERS THEN j := NULL;
            END;
            IF j IS NULL OR nullif(btrim(j ->> 'titulo'), '') IS NULL THEN
                v_err := 'No se entendió el parte de Iris';
            ELSE
                v_sem := CASE WHEN lower(j ->> 'estado') IN ('verde', 'amarillo', 'rojo') THEN lower(j ->> 'estado') ELSE 'amarillo' END;
            END IF;
        END IF;
        UPDATE ia.parte
           SET estado = CASE WHEN v_err IS NULL THEN 'lista' ELSE 'error' END, error = v_err, respondido_en = now(), revisado_en = now(),
               semaforo = v_sem, titulo = left(btrim(j ->> 'titulo'), 300),
               hallazgos = coalesce((SELECT jsonb_agg(jsonb_build_object(
                                         'gravedad', CASE WHEN lower(h ->> 'gravedad') IN ('alta', 'media', 'baja') THEN lower(h ->> 'gravedad') ELSE 'media' END,
                                         'que', left(h ->> 'que', 500), 'por_que', left(h ->> 'por_que', 500), 'que_haria', left(h ->> 'que_haria', 500)) ORDER BY o)
                                       FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j -> 'hallazgos') = 'array' THEN j -> 'hallazgos' ELSE '[]'::jsonb END)
                                            WITH ORDINALITY t(h, o)
                                      WHERE o <= 6 AND nullif(btrim(h ->> 'que'), '') IS NOT NULL), '[]'),
               preguntas = coalesce((SELECT jsonb_agg(jsonb_build_object('para', lower(q ->> 'para'), 'pregunta', left(q ->> 'pregunta', 400)) ORDER BY o)
                                       FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j -> 'preguntas') = 'array' THEN j -> 'preguntas' ELSE '[]'::jsonb END)
                                            WITH ORDINALITY t(q, o)
                                      WHERE o <= 4 AND nullif(btrim(q ->> 'pregunta'), '') IS NOT NULL), '[]'),
               tokens_entrada = coalesce((b #>> '{usage,input_tokens}')::integer, 0), tokens_salida = coalesce((b #>> '{usage,output_tokens}')::integer, 0),
               costo_usd = round(coalesce((b #>> '{usage,input_tokens}')::numeric, 0) * coalesce((p ->> 'entrada_usd_mtok')::numeric, 0) / 1000000
                                 + coalesce((b #>> '{usage,output_tokens}')::numeric, 0) * coalesce((p ->> 'salida_usd_mtok')::numeric, 0) / 1000000, 5)
         WHERE id = i.id;
        n := n + 1;

        -- Si el área pasó a rojo, se avisa (una vez por día y por área) a quienes la ven
        IF v_sem = 'rojo' THEN
            SELECT x.semaforo INTO v_antes FROM ia.parte x WHERE x.area = i.area AND x.estado = 'lista' AND x.id < i.id ORDER BY x.id DESC LIMIT 1;
            IF v_antes IS DISTINCT FROM 'rojo' AND to_regprocedure('ops.fn_avisar(bigint[],text,text,text,text,boolean)') IS NOT NULL THEN
                BEGIN
                    SELECT array_agg(DISTINCT ur.usuario_id) INTO v_dest
                      FROM ia.area a JOIN seg.usuario_rol ur ON ur.rol_codigo = ANY (a.roles) JOIN seg.usuario us ON us.id = ur.usuario_id AND us.activo
                     WHERE a.codigo = i.area;
                    IF v_dest IS NOT NULL THEN
                        PERFORM ops.fn_avisar(v_dest, 'iris-parte:' || i.area || ':' || mae.fn_hoy(),
                                              'Iris · ' || (SELECT nombre FROM ia.area WHERE codigo = i.area) || ': hay algo que no puede esperar',
                                              left(btrim(j ->> 'titulo'), 280), coalesce((SELECT pantalla FROM ia.area WHERE codigo = i.area), '/hoy'), false);
                    END IF;
                EXCEPTION WHEN OTHERS THEN NULL;   -- el aviso nunca frena el parte
                END;
            END IF;
        END IF;
    END LOOP;
    RETURN n;
END $function$;

-- 7) La tarea de cada 5 minutos: recoge lo pendiente y revisa las áreas a las que les toca ---------
CREATE OR REPLACE FUNCTION ia.fn_partes_ciclo()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE n integer := 0;
BEGIN
    BEGIN
        PERFORM ia.fn_parte_recoger();
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    BEGIN
        n := ia.fn_parte_generar(NULL, false);
    EXCEPTION WHEN OTHERS THEN n := 0;
    END;
    RETURN n;
END $function$;

-- 8) Para la web: los partes de las áreas que ve quien pregunta ---------------------------------
CREATE OR REPLACE FUNCTION ia.fn_partes()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual(); v_roles text[];
BEGIN
    SELECT array_agg(ur.rol_codigo) INTO v_roles
      FROM seg.usuario_rol ur JOIN seg.usuario us ON us.id = ur.usuario_id AND us.activo WHERE ur.usuario_id = v_usr;
    IF v_roles IS NULL THEN RETURN jsonb_build_object('areas', '[]'::jsonb, 'puede_revisar', false, 'activo', false); END IF;
    IF EXISTS (SELECT 1 FROM ia.parte WHERE estado = 'esperando') THEN PERFORM ia.fn_parte_recoger(); END IF;
    RETURN jsonb_build_object(
        'puede_revisar', v_roles && ARRAY['gerencia', 'ti'],
        'activo', ref.fn_parametro_texto('ia.asistente_activo', 'false') = 'true' AND ref.fn_parametro_texto('ia.partes_activo', 'true') = 'true',
        'areas', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'codigo', a.codigo, 'nombre', a.nombre, 'pantalla', a.pantalla,
                       'revisando', EXISTS (SELECT 1 FROM ia.parte e WHERE e.area = a.codigo AND e.estado = 'esperando'),
                       'error', (SELECT e.error FROM ia.parte e WHERE e.area = a.codigo ORDER BY e.id DESC LIMIT 1),
                       'parte', (SELECT jsonb_build_object('id', q.id, 'estado', q.semaforo, 'titulo', q.titulo, 'hallazgos', q.hallazgos,
                                                           'preguntas', q.preguntas, 'creado_en', q.creado_en, 'revisado_en', q.revisado_en)
                                   FROM ia.parte q WHERE q.area = a.codigo AND q.estado = 'lista' ORDER BY q.id DESC LIMIT 1)) ORDER BY a.orden)
              FROM ia.area a WHERE a.activa AND a.roles && v_roles), '[]'::jsonb));
END $function$;

CREATE OR REPLACE FUNCTION ops.fn_ia_partes()
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT ia.fn_partes() $function$;

CREATE OR REPLACE FUNCTION ops.fn_ia_parte_revisar(p_area text DEFAULT NULL)
RETURNS integer
LANGUAGE sql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT ia.fn_parte_generar(p_area, true) $function$;

-- 9) Permisos: copiados de los vecinos (el informe de los lunes) ------------------------------
DO $g$
DECLARE par text[]; r record;
BEGIN
    FOREACH par SLICE 1 IN ARRAY ARRAY[
        ['ia.fn_instrucciones_parte(text)', 'ia.fn_instrucciones_informe(date,date)'],
        ['ia.fn_parte_lecturas(text)', 'ia.fn_informe_lecturas(date,date)'],
        ['ia.fn_parte_generar(text,boolean)', 'ia.fn_informe_generar(date)'],
        ['ia.fn_parte_recoger()', 'ia.fn_informe_recoger()'],
        ['ia.fn_partes_ciclo()', 'ia.fn_informe_recoger()'],
        ['ia.fn_partes()', 'ia.fn_informes(integer)'],
        ['ops.fn_ia_partes()', 'ops.fn_ia_informes(integer)'],
        ['ops.fn_ia_parte_revisar(text)', 'ops.fn_ia_informe_generar(date)']] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', par[1]);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = par[2]::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', par[1], r.rol);
        END LOOP;
    END LOOP;
    -- Las tablas, como la de los informes
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol, x.privilege_type AS priv
               FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
              WHERE c.oid = 'ia.asistente_informe'::regclass LOOP
        EXECUTE format('GRANT %s ON ia.area, ia.parte TO %s', r.priv, r.rol);
    END LOOP;
END $g$;

-- 10) La tarea programada -------------------------------------------------------------------
DO $do$
BEGIN
    IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule('iris_partes', '*/5 * * * *', 'SELECT ia.fn_partes_ciclo()');
    END IF;
END $do$;

-- 11) Prueba: sin tocar datos (no llama al modelo) ------------------------------------------
DO $t$
DECLARE v jsonb; a record;
BEGIN
    FOR a IN SELECT codigo FROM ia.area LOOP
        IF ia.fn_instrucciones_parte(a.codigo) IS NULL OR position('"estado"' IN ia.fn_instrucciones_parte(a.codigo)) = 0 THEN
            RAISE EXCEPTION 'Iris 25: las instrucciones del área % no se arman', a.codigo;
        END IF;
    END LOOP;
    IF position('NO se habla de plata' IN ia.fn_instrucciones_parte('operaciones')) = 0 THEN
        RAISE EXCEPTION 'Iris 25: el parte de Operaciones tiene que ir sin plata';
    END IF;
    v := ia.fn_partes();   -- sin usuario: no muestra nada
    IF jsonb_array_length(v -> 'areas') <> 0 THEN RAISE EXCEPTION 'Iris 25: sin usuario no se tiene que ver ningún parte'; END IF;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'iris 25 aplicada' AS resultado,
       (SELECT count(*) FROM ia.area WHERE activa) AS areas,
       coalesce((SELECT true FROM pg_proc WHERE oid = to_regprocedure('cron.schedule(text,text,text)')), false) AS tarea_programada,
       has_function_privilege('authenticated', 'ops.fn_ia_partes()', 'EXECUTE') AS la_web_la_puede_usar;

COMMIT;
