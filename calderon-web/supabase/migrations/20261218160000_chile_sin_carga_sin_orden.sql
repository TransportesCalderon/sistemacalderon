-- Migración 492: en Chile el chofer ya no puede informar una carga con la tarjeta de flota sin orden autorizada.
--
-- Pedido (18/12/2026, captura de Mi viaje): «no debería poder subir "Cargué en Chile" sin una autorización previa,
-- hay que eliminar esa opción».
--
-- * fue.fn_informar_carga_tarjeta (migración 304): sigue cerrando la orden de tarjeta autorizada del camión en esa
--   estación (también si venció hace menos de 7 días). Lo que se saca es el caso «sin orden»: antes creaba una
--   orden ya cargada; ahora frena con un mensaje para que pida la orden a la oficina.
-- * Se cambia solo ese tramo del texto de la función (se busca y se reemplaza); permisos sin cambios.
-- * La web saca el botón «Cargué en Chile con la tarjeta de flota» (orden-carga-chofer.tsx).
-- Se puede correr más de una vez.

SET LOCAL lock_timeout = '10s';

DO $$
DECLARE
  v_def text := pg_get_functiondef('fue.fn_informar_carga_tarjeta(bigint, bigint, boolean, jsonb, bigint[], numeric)'::regprocedure);
  i integer;
  j integer;
BEGIN
  IF position('sin orden autorizada no se informa' IN v_def) > 0 THEN
    RETURN; -- ya aplicada
  END IF;
  i := position('-- b) Sin orden' IN v_def);
  IF i = 0 THEN
    RAISE EXCEPTION 'No se encontró el tramo «sin orden» en fue.fn_informar_carga_tarjeta: no se cambió nada';
  END IF;
  j := position('$function$' IN substr(v_def, i));
  IF j = 0 THEN
    RAISE EXCEPTION 'No se encontró el final de fue.fn_informar_carga_tarjeta: no se cambió nada';
  END IF;
  EXECUTE substr(v_def, 1, i - 1)
    || E'-- b) Migración 492: sin orden autorizada no se informa la carga\n'
    || E'  RAISE EXCEPTION ''No tenés una orden de carga autorizada para el % en esa estación. En Chile se carga solo con una orden autorizada: pedila a la oficina antes de cargar.'', v_pat USING ERRCODE = ''42501'';\n'
    || E'END\n'
    || substr(v_def, i + j - 1);
END $$;

SELECT 'migración 492 aplicada' AS que,
       position('sin orden autorizada no se informa' IN pg_get_functiondef('fue.fn_informar_carga_tarjeta(bigint, bigint, boolean, jsonb, bigint[], numeric)'::regprocedure)) > 0 AS frena_sin_orden,
       (SELECT proacl::text FROM pg_proc WHERE oid = 'fue.fn_informar_carga_tarjeta(bigint, bigint, boolean, jsonb, bigint[], numeric)'::regprocedure) AS permisos;
