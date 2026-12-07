-- Iris 25d · El parte quedaba cortado porque el modelo gastaba todo el largo en pensar
-- El diagnóstico de la 25c lo mostró: las cinco respuestas traían solo «thinking» (1.500 de 1.500) y nada de texto.
-- El modelo de Iris (claude-sonnet-5-5) piensa antes de escribir, y con el tope de 1.500 no llegaba a escribir el parte.
-- Qué hace:
--   1) Tope de largo propio para los partes: parámetro ia.partes_max_tokens (8.000): alcanza para pensar y escribir.
--   2) Le dice a Iris que es una revisión de rutina y que vaya directo al parte (para que piense menos y cueste menos).
--   3) Parámetro ia.partes_api_extra ({}): opciones extra del pedido al modelo, para poder ajustar cuánto piensa sin otra migración.
-- Necesita la 25c. No toca web.version_base ni datos de la empresa. Se puede correr más de una vez.
-- Resultado esperado: «iris 25d aplicada | tope_de_largo = 8000 | con_lugar_para_pensar = true».

BEGIN;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor::jsonb, x.descripcion
  FROM (VALUES
    ('ia.partes_max_tokens', '8000', 'Iris 25d · Largo máximo de la respuesta del modelo en cada parte (incluye lo que piensa antes de escribir). Entre 2.000 y 16.000.'),
    ('ia.partes_api_extra', '{}', 'Iris 25d · Opciones extra que se suman al pedido al modelo en los partes (por ejemplo, para que piense menos). Solo TI. Vacío = nada.')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo);

DO $do$
DECLARE v text;
    a1 constant text := $a$'max_tokens', greatest(ref.fn_parametro_texto('ia.asistente_max_tokens', '4000')::integer, 3000),$a$;
    n1 constant text := $n$'max_tokens', least(greatest(ref.fn_parametro_texto('ia.partes_max_tokens', '8000')::integer, 2000), 16000),$n$;
    a2 constant text := $a$'messages', jsonb_build_array(jsonb_build_object('role', 'user', 'content', v_cont))));$a$;
    n2 constant text := $n$'messages', jsonb_build_array(jsonb_build_object('role', 'user', 'content', v_cont)))
            || coalesce((SELECT pe.valor FROM ref.parametro pe WHERE pe.codigo = 'ia.partes_api_extra' AND pe.eliminado_en IS NULL AND jsonb_typeof(pe.valor) = 'object'), '{}'::jsonb));$n$;
    a3 constant text := $a$|| '9) Cada texto va en UNA frase$a$;
    n3 constant text := $n$|| 'Es una revisión de rutina: no le des vueltas, mirá los datos y andá directo al parte. '
        || '9) Cada texto va en UNA frase$n$;
BEGIN
    IF to_regprocedure('ia.fn_parte_generar(text,boolean)') IS NULL THEN RAISE EXCEPTION 'Falta la Iris 25: correrla antes'; END IF;

    v := replace(pg_get_functiondef('ia.fn_parte_generar(text,boolean)'::regprocedure), E'\r', '');
    IF position(n1 IN v) = 0 THEN
        IF (length(v) - length(replace(v, a1, ''))) / length(a1) <> 1 THEN RAISE EXCEPTION 'Iris 25d: falta la 25c (o ia.fn_parte_generar no es la que esperaba): avisar antes de seguir'; END IF;
        v := replace(v, a1, n1);
    END IF;
    IF position('ia.partes_api_extra' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a2, ''))) / length(a2) <> 1 THEN RAISE EXCEPTION 'Iris 25d: ia.fn_parte_generar no es la que esperaba (pedido al modelo)'; END IF;
        v := replace(v, a2, n2);
    END IF;
    EXECUTE v;

    v := replace(pg_get_functiondef('ia.fn_instrucciones_parte(text)'::regprocedure), E'\r', '');
    IF position('Es una revisión de rutina: no le des vueltas' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a3, ''))) / length(a3) <> 1 THEN RAISE EXCEPTION 'Iris 25d: falta la 25c (o ia.fn_instrucciones_parte no es la que esperaba)'; END IF;
        EXECUTE replace(v, a3, n3);
    END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT 'iris 25d aplicada' AS resultado,
       ref.fn_parametro_texto('ia.partes_max_tokens', '8000') AS tope_de_largo,
       position('ia.partes_max_tokens' IN pg_get_functiondef('ia.fn_parte_generar(text,boolean)'::regprocedure)) > 0
       AND position('no le des vueltas' IN ia.fn_instrucciones_parte('operaciones')) > 0 AS con_lugar_para_pensar;

COMMIT;
