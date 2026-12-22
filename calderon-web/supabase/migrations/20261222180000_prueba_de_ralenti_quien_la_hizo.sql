-- =====================================================================================
-- Migración 504 · Prueba de ralentí por camión: queda registrado quién hizo la prueba
-- =====================================================================================
-- Pedido (22/12/2026): al registrar la diferencia de consumo en ralentí de un camión tiene que quedar la fecha de la
-- prueba y el nombre de quien la realizó. La pantalla y la fecha ya estaban (migración 455: Combustible › Consumo y
-- ralentí › Ralentí › «Pruebas por camión»); faltaba el nombre de quien hizo la prueba. Hasta ahora solo se guardaba
-- el usuario que la cargó en el sistema, que puede ser otra persona.
--
-- Qué cambia:
--   · fue.prueba_ralenti.realizada_por: el nombre de quien hizo la prueba (texto).
--   · fue.fn_guardar_prueba_ralenti: lo pide (obligatorio en las pruebas nuevas) y lo guarda.
--   · fue.fn_pruebas_ralenti: lo devuelve.
-- Son arreglos de una línea sobre las funciones como están hoy; si no están como se esperaba, frena sin cambiar nada.
-- Las pruebas ya cargadas quedan sin ese dato (se ven como «sin registrar»). No cambia ninguna cuenta.
-- Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $do$
BEGIN
    IF to_regclass('fue.prueba_ralenti') IS NULL OR to_regprocedure('fue.fn_guardar_prueba_ralenti(jsonb)') IS NULL
       OR to_regprocedure('fue.fn_pruebas_ralenti()') IS NULL THEN
        RAISE EXCEPTION 'Migración 504: falta la prueba de ralentí por camión (migración 455). No se cambió nada.';
    END IF;
END $do$;

ALTER TABLE fue.prueba_ralenti ADD COLUMN IF NOT EXISTS realizada_por text;
ALTER TABLE fue.prueba_ralenti DROP CONSTRAINT IF EXISTS ck_prueba_ralenti_realizada_por;
ALTER TABLE fue.prueba_ralenti ADD CONSTRAINT ck_prueba_ralenti_realizada_por CHECK (realizada_por IS NULL OR length(btrim(realizada_por)) BETWEEN 3 AND 120);
COMMENT ON COLUMN fue.prueba_ralenti.realizada_por IS 'Migración 504: nombre de quien hizo la prueba (no es el usuario que la cargó: ese es creado_por).';

DO $do$
DECLARE
    f text; v text; n integer;
    -- guardar: el control antes del alta, y el dato en el alta
    a1 constant text := $a$    INSERT INTO fue.prueba_ralenti (camion_id, fecha, minutos, litros_medidos, litros_telemetria, aplica_desde, instrumento, observacion, creado_por)$a$;
    n1 constant text := $n$    IF length(btrim(coalesce(p ->> 'realizada_por', ''))) < 3 THEN RAISE EXCEPTION 'Escribí el nombre de quien hizo la prueba' USING ERRCODE = '22023'; END IF;   -- Migración 504
    INSERT INTO fue.prueba_ralenti (camion_id, fecha, minutos, litros_medidos, litros_telemetria, aplica_desde, instrumento, observacion, creado_por, realizada_por)$n$;
    a2 constant text := $a$left(nullif(btrim(p ->> 'observacion'), ''), 500), v_usr)$a$;
    n2 constant text := $n$left(nullif(btrim(p ->> 'observacion'), ''), 500), v_usr, left(btrim(p ->> 'realizada_por'), 120))$n$;
    -- lista
    a3 constant text := $a$'motivo_anulacion', p.motivo_anulacion, 'cargada_por',$a$;
    n3 constant text := $n$'motivo_anulacion', p.motivo_anulacion, 'realizada_por', p.realizada_por, 'cargada_por',$n$;
BEGIN
    f := 'fue.fn_guardar_prueba_ralenti(jsonb)';
    v := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
    IF position('realizada_por' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a1, ''))) / length(a1) <> 1 OR (length(v) - length(replace(v, a2, ''))) / length(a2) <> 1 THEN
            RAISE EXCEPTION 'Migración 504: % no es la que esperaba. No se cambió nada: avisar.', f;
        END IF;
        EXECUTE replace(replace(v, a1, n1), a2, n2);
    END IF;

    f := 'fue.fn_pruebas_ralenti()';
    v := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
    IF position('realizada_por' IN v) = 0 THEN
        n := (length(v) - length(replace(v, a3, ''))) / length(a3);
        IF n <> 1 THEN
            RAISE EXCEPTION 'Migración 504: % no es la que esperaba. No se cambió nada: avisar.', f;
        END IF;
        EXECUTE replace(v, a3, n3);
    END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Resultado esperado: «migración 504 aplicada | true | true» y cuántas pruebas vigentes quedaron sin el nombre (las anteriores).
SELECT 'migración 504 aplicada' AS resultado,
       position('realizada_por' IN pg_get_functiondef('fue.fn_guardar_prueba_ralenti(jsonb)'::regprocedure)) > 0 AS guardar_pide_quien_la_hizo,
       position('realizada_por' IN pg_get_functiondef('fue.fn_pruebas_ralenti()'::regprocedure)) > 0 AS la_lista_lo_muestra,
       (SELECT count(*) FROM fue.prueba_ralenti WHERE estado = 'vigente' AND realizada_por IS NULL) AS pruebas_vigentes_sin_el_nombre;
