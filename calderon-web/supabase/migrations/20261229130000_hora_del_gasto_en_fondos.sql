-- Fondos de choferes: la hora del gasto (hora y minuto), tomada del ticket por Iris.
-- No cambia web.version_base. Se puede correr más de una vez.
--
-- Pedido (29/12/2026): que en los gastos del fondo aparezca también la hora; la mayoría de los tickets la trae.
-- Iris ya la lee («hora», HH:MM) cuando el chofer sube el comprobante: quedaba en la lectura y no se guardaba en el gasto.
--
--   1. fin.movimiento_fondo_chofer.hora (time, puede estar vacía: tickets sin hora o gastos cargados por la oficina).
--   2. fin.fn_hora_ticket(texto): pasa «14:05» a hora; cualquier otra cosa queda vacía.
--   3. fin.fn_subir_gasto_verificado_sin_moneda (la que guarda el gasto) guarda la hora que leyó Iris.
--   4. fin.fn_fondo_chofer, fin.fn_mi_fondo y fin.fn_gastos_por_revisar devuelven «hora» (HH:MM).
--   5. Se completa la hora de los gastos ya cargados, con lo que Iris leyó en su momento.
-- Cada cambio de función va por una línea que tiene que aparecer una sola vez; si no la encuentra, ese cambio no se hace,
-- lo dice en el resultado y muestra las líneas parecidas (el resto se aplica igual).
-- Resultado esperado: columna «sí», 4 «puesto» y cuántos gastos quedaron con hora.

ALTER TABLE fin.movimiento_fondo_chofer ADD COLUMN IF NOT EXISTS hora time;
COMMENT ON COLUMN fin.movimiento_fondo_chofer.hora IS 'Hora del gasto (hora y minuto) según el ticket, leída por Iris. Vacía si el ticket no la trae.';

CREATE OR REPLACE FUNCTION fin.fn_hora_ticket(p_texto text)
RETURNS time
LANGUAGE sql IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE WHEN btrim(p_texto) ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' THEN btrim(p_texto)::time END
$function$;

-- Mismos permisos que la función vecina fin.fn_clave_nro
DO $permisos$
DECLARE a record;
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_hora_ticket(text) FROM PUBLIC;
    FOR a IN
        SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace CROSS JOIN LATERAL aclexplode(p.proacl) x
         WHERE n.nspname = 'fin' AND p.proname = 'fn_clave_nro' AND x.privilege_type = 'EXECUTE'
    LOOP
        EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_hora_ticket(text) TO ' || a.rol;
    END LOOP;
END $permisos$;

DROP TABLE IF EXISTS pg_temp.cambios_hora;
CREATE TEMP TABLE cambios_hora (orden integer, cambio text, resultado text);

DO $parches$
DECLARE
    c record; f record; v_def text; v_veces integer; v_hecho boolean; v_tabla regclass; v_n integer;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            (1, 'Al subir el gasto se guarda la hora que leyó Iris', 'fn_subir_gasto_verificado_sin_moneda', 'fn_hora_ticket',
                'patente_comprobante = v_pat, clave_patente_fecha = v_clave_pat',
                'patente_comprobante = v_pat, clave_patente_fecha = v_clave_pat, hora = fin.fn_hora_ticket(l.propuesta ->> ''hora'')'),
            (2, 'La cuenta del chofer (oficina) devuelve la hora', 'fn_fondo_chofer', '''hora'', to_char(m.hora',
                '''fecha'', m.fecha,', '''fecha'', m.fecha, ''hora'', to_char(m.hora, ''HH24:MI''),'),
            (3, 'El fondo que ve el chofer devuelve la hora', 'fn_mi_fondo', '''hora'', to_char(m.hora',
                '''fecha'', m.fecha,', '''fecha'', m.fecha, ''hora'', to_char(m.hora, ''HH24:MI''),'),
            (4, 'Los gastos por revisar devuelven la hora', 'fn_gastos_por_revisar', '''hora'', to_char(m.hora',
                '''verificacion'', m.verificacion,', '''verificacion'', m.verificacion, ''hora'', to_char(m.hora, ''HH24:MI''),')
        ) AS t(orden, cambio, fn, marca, ancla, nuevo)
        ORDER BY 1
    LOOP
        v_hecho := false;
        FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'fin' AND p.proname = c.fn AND p.prokind = 'f'
        LOOP
            v_hecho := true;
            v_def := replace(pg_get_functiondef(f.oid), E'\r', '');
            IF position(c.marca IN v_def) > 0 THEN
                INSERT INTO cambios_hora VALUES (c.orden, c.cambio, 'ya estaba');
                CONTINUE;
            END IF;
            v_veces := (length(v_def) - length(replace(v_def, c.ancla, ''))) / length(c.ancla);
            IF v_veces = 1 THEN
                EXECUTE replace(v_def, c.ancla, c.nuevo);
                INSERT INTO cambios_hora VALUES (c.orden, c.cambio, 'puesto');
            ELSE
                INSERT INTO cambios_hora VALUES (c.orden, c.cambio,
                    'NO PUESTO: la línea que busco aparece ' || v_veces || ' veces en ' || f.oid::regprocedure || E'. Líneas parecidas:\n'
                    || coalesce((SELECT string_agg(btrim(x), E'\n') FROM regexp_split_to_table(v_def, E'\n') x
                                  WHERE x ILIKE '%fecha%' OR x ILIKE '%verificacion%' OR x ILIKE '%patente_comprobante%'), '(ninguna)'));
            END IF;
        END LOOP;
        IF NOT v_hecho THEN INSERT INTO cambios_hora VALUES (c.orden, c.cambio, 'NO PUESTO: no existe fin.' || c.fn); END IF;
    END LOOP;

    -- 5) La hora de los gastos ya cargados, con la lectura de Iris de cada uno
    SELECT k.confrelid::regclass INTO v_tabla
      FROM pg_constraint k
     WHERE k.conrelid = 'fin.movimiento_fondo_chofer'::regclass AND k.contype = 'f'
       AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a
                              WHERE a.attrelid = 'fin.movimiento_fondo_chofer'::regclass AND a.attname = 'ia_lectura_id')]
     LIMIT 1;
    IF v_tabla IS NULL THEN
        SELECT format('%I.%I', c1.table_schema, c1.table_name)::regclass INTO v_tabla
          FROM information_schema.columns c1
         WHERE c1.table_schema = 'ia' AND c1.column_name = 'propuesta'
           AND EXISTS (SELECT 1 FROM information_schema.columns c2
                        WHERE c2.table_schema = c1.table_schema AND c2.table_name = c1.table_name AND c2.column_name = 'hash_imagen')
         LIMIT 1;
    END IF;
    IF v_tabla IS NULL THEN
        INSERT INTO cambios_hora VALUES (5, 'Hora de los gastos ya cargados', 'NO HECHO: no encontré la tabla de las lecturas de Iris');
    ELSE
        BEGIN
            EXECUTE format('UPDATE fin.movimiento_fondo_chofer g SET hora = fin.fn_hora_ticket(l.propuesta ->> ''hora'')
                              FROM %s l
                             WHERE l.id = g.ia_lectura_id AND g.hora IS NULL
                               AND fin.fn_hora_ticket(l.propuesta ->> ''hora'') IS NOT NULL', v_tabla);
            GET DIAGNOSTICS v_n = ROW_COUNT;
            INSERT INTO cambios_hora VALUES (5, 'Hora de los gastos ya cargados', v_n || ' gastos completados en esta corrida (lecturas en ' || v_tabla || ')');
        EXCEPTION WHEN OTHERS THEN
            INSERT INTO cambios_hora VALUES (5, 'Hora de los gastos ya cargados', 'NO HECHO, la base no dejó cambiarlos: ' || SQLERRM);
        END;
    END IF;
END $parches$;

SELECT 0 AS orden, 'Columna hora en los movimientos del fondo' AS cambio,
       CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_schema = 'fin' AND table_name = 'movimiento_fondo_chofer' AND column_name = 'hora') THEN 'sí' ELSE 'NO' END AS resultado
UNION ALL SELECT orden, cambio, resultado FROM cambios_hora
UNION ALL SELECT 6, 'Gastos con hora / gastos en total',
       (SELECT count(*) FILTER (WHERE hora IS NOT NULL) || ' / ' || count(*) FROM fin.movimiento_fondo_chofer WHERE tipo = 'gasto' AND eliminado_en IS NULL)
ORDER BY 1;
