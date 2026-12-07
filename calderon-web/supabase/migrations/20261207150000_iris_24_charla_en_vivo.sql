-- Iris 24 · Charla en vivo: cómo responde Iris cuando le hablan de a uno, por voz, sin nombrarla
-- (numeración propia de Iris: NO cambia web.version_base). Necesita Iris 06 (modo reunión) aplicada.
-- Solo agrega una regla al final de las instrucciones. No toca datos. Se puede correr más de una vez.
-- Resultado esperado: una fila «iris 24 aplicada | regla_charla = true».

BEGIN;

DO $do$
DECLARE
    v_def text := replace(pg_get_functiondef('ia.fn_instrucciones_asistente()'::regprocedure), E'\r', '');
    v_fin constant text := '''\s*\$function\$\s*$';
    v_nuevo constant text := $t$'
        || ' CHARLA EN VIVO. Si la pregunta empieza con «[Charla]», una persona de Gerencia está conversando con vos por voz, como por teléfono, y TODA tu respuesta se lee en voz alta: '
        || 'contestá en una a tres frases cortas, con lo más importante primero y los números redondeados y dichos como se hablan («unos cuatro mil dólares», «casi 39 litros cada 100 kilómetros»). '
        || 'Nada de tablas, títulos, listas, negritas ni símbolos; sin saludar, sin repetir la pregunta y sin nombrar de qué pantalla sale el dato. '
        || 'Para contestar rápido pedí la menor cantidad de lecturas posible (una sola si alcanza). '
        || 'Si hay más para contar, cerrá ofreciéndolo en pocas palabras («¿Querés el detalle por camión?»); si después te dicen «sí», «dale» o «contame», seguí con lo que ofreciste. '
        || 'Si te piden algo largo (un informe, una tabla), decí el resumen en dos frases y que el detalle conviene pedirlo por escrito. '
        || 'La pregunta viene de un dictado y puede tener palabras mal escritas (patentes, apellidos, lugares): interpretá lo más probable. '
        || 'Si lo que escuchaste no es una pregunta ni un pedido, decí en una frase que no entendiste y que lo repitan.'
$function$
$t$;
BEGIN
    IF v_def LIKE '%«[Charla]»%' THEN RETURN; END IF;
    IF v_def NOT LIKE '%«[Reunión]»%' THEN
        RAISE EXCEPTION 'ia.fn_instrucciones_asistente no es la que esperaba esta migración (falta Iris 06, modo reunión): avisar antes de seguir';
    END IF;
    IF v_def !~ v_fin THEN
        RAISE EXCEPTION 'ia.fn_instrucciones_asistente no termina como esperaba esta migración: avisar antes de seguir';
    END IF;
    EXECUTE regexp_replace(v_def, v_fin, replace(v_nuevo, '\', '\\'));
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT 'iris 24 aplicada' AS resultado,
       ia.fn_instrucciones_asistente() LIKE '%«[Charla]»%' AS regla_charla;

COMMIT;
