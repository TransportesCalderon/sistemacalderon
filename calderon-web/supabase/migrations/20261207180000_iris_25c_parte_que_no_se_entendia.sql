-- Iris 25c · Los partes daban «No se entendió el parte de Iris» en las cinco áreas
-- Las lecturas andan todas; lo que fallaba era leer la respuesta del modelo. Lo más probable: la respuesta quedaba cortada
-- (tope de 1.500, el mismo problema que arregló la Iris 13 en el chat) o venía con comillas que rompen el formato.
-- Qué hace:
--   1) Sube el tope de largo al del chat (ia.asistente_max_tokens, mínimo 3.000).
--   2) Le pide a Iris frases más cortas y sin comillas dobles dentro de los textos.
--   3) Guarda qué respondió el modelo cuando no se entiende (columna ia.parte.diagnostico), para no adivinar.
--   4) Vuelve a leer las respuestas de los partes fallidos de las últimas horas (no vuelve a llamar al modelo).
-- No toca web.version_base ni datos de la empresa. Se puede correr más de una vez.
-- Resultado esperado: los últimos partes; si alguno sigue con error, la columna «diagnostico» dice por qué.

BEGIN;

ALTER TABLE ia.parte ADD COLUMN IF NOT EXISTS diagnostico jsonb;

DO $do$
DECLARE v text;
    -- 1) tope de largo
    a1 constant text := $a$'max_tokens', 1500,$a$;
    n1 constant text := $n$'max_tokens', greatest(ref.fn_parametro_texto('ia.asistente_max_tokens', '4000')::integer, 3000),$n$;
    -- 2) frases cortas y sin comillas
    a2 constant text := $a$|| 'Respondé SOLO con un JSON, sin texto antes ni después, con esta forma: '$a$;
    n2 constant text := $n$|| '9) Cada texto va en UNA frase de hasta 30 palabras, en una sola línea. Dentro de los textos nunca uses comillas dobles: si hace falta, usá « ». '
        || 'Respondé SOLO con un JSON válido, sin texto antes ni después y sin ```, con esta forma: '$n$;
    -- 3) diagnóstico
    a3 constant text := $a$v_err := 'No se entendió el parte de Iris';$a$;
    n3 constant text := $n$v_err := CASE WHEN b ->> 'stop_reason' = 'max_tokens' THEN 'El parte de Iris quedó cortado' ELSE 'No se entendió el parte de Iris' END;$n$;
    a4 constant text := $a$respondido_en = now(), revisado_en = now(),$a$;
    n4 constant text := $n$respondido_en = now(), revisado_en = now(),
               diagnostico = CASE WHEN v_err IS NULL THEN NULL ELSE jsonb_build_object(
                                 'status', r.status, 'corte', b ->> 'stop_reason', 'tokens_salida', b #>> '{usage,output_tokens}',
                                 'tipos', (SELECT jsonb_agg(c ->> 'type') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b -> 'content') = 'array' THEN b -> 'content' ELSE '[]'::jsonb END) c),
                                 'empieza', left(coalesce(v_txt, r.contenido), 700), 'termina', right(coalesce(v_txt, r.contenido), 300)) END,$n$;
BEGIN
    IF to_regprocedure('ia.fn_parte_generar(text,boolean)') IS NULL THEN RAISE EXCEPTION 'Falta la Iris 25: correrla antes'; END IF;

    v := replace(pg_get_functiondef('ia.fn_parte_generar(text,boolean)'::regprocedure), E'\r', '');
    IF position(n1 IN v) = 0 THEN
        IF (length(v) - length(replace(v, a1, ''))) / length(a1) <> 1 THEN RAISE EXCEPTION 'Iris 25c: ia.fn_parte_generar no es la que esperaba (tope de largo)'; END IF;
        EXECUTE replace(v, a1, n1);
    END IF;

    v := replace(pg_get_functiondef('ia.fn_instrucciones_parte(text)'::regprocedure), E'\r', '');
    IF position('9) Cada texto va en UNA frase' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a2, ''))) / length(a2) <> 1 THEN RAISE EXCEPTION 'Iris 25c: ia.fn_instrucciones_parte no es la que esperaba'; END IF;
        EXECUTE replace(v, a2, n2);
    END IF;

    v := replace(pg_get_functiondef('ia.fn_parte_recoger()'::regprocedure), E'\r', '');
    IF position('diagnostico = CASE' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a3, ''))) / length(a3) <> 1 OR (length(v) - length(replace(v, a4, ''))) / length(a4) <> 1 THEN
            RAISE EXCEPTION 'Iris 25c: ia.fn_parte_recoger no es la que esperaba';
        END IF;
        EXECUTE replace(replace(v, a3, n3), a4, n4);
    END IF;
END $do$;

-- 4) Releer lo que el modelo ya había respondido (si la respuesta sigue guardada)
UPDATE ia.parte SET estado = 'esperando', error = NULL
 WHERE estado = 'error' AND error = 'No se entendió el parte de Iris' AND creado_en > now() - interval '6 hours';
SELECT ia.fn_parte_recoger() AS partes_releidos;

NOTIFY pgrst, 'reload schema';

SELECT area, estado, semaforo, titulo, error, diagnostico
  FROM ia.parte ORDER BY id DESC LIMIT 5;

COMMIT;
