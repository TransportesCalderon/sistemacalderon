-- Migración 457 · Partir en Mendoza: la segunda parte según el recorrido de la operación (por ejemplo, vía Mar del Plata)
-- No cambia web.version_base. Necesita la 456.
--
-- Pedido (10/12/2026): la operación 6319 quedó partida en San Antonio → Mendoza y Mendoza → Buenos Aires (1.085 km),
-- pero el viaje fue Mendoza → Mar del Plata → Buenos Aires (la operación está cargada con la línea SAI-MP-BSAS, 2.220 km).
-- Por qué: al haber más de una línea de Mendoza a Buenos Aires, la 456 elegía el camino más corto.
--
-- Qué cambia: entre los caminos por Mendoza que hay, se elige el que más se parece en kilómetros a la línea de la
-- operación. Con SAI-MP-BSAS (2.220 km) busca una segunda parte de unos 1.743 km (2.220 − 477); con SAI-BSAS (1.495)
-- sigue eligiendo Mendoza → Buenos Aires directo (1.085).
-- OJO: solo puede elegir entre líneas que existan y tengan bono de chofer. Si no hay una línea Mendoza → Mar del Plata →
-- Buenos Aires con bono, va a seguir saliendo la directa: hay que crearla en Datos › Líneas (el resultado lista las que hay).
-- No toca datos. Se puede correr más de una vez.
-- Resultado: las líneas con bono que salen de Mendoza hacia Buenos Aires y cómo queda la operación 6319.

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_lineas_camino_por_base(bigint,bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 456: correrla primero';
    END IF;
END $do$;

CREATE OR REPLACE FUNCTION fin.fn_lineas_camino_por_base(p_origen bigint, p_destino bigint, p_km numeric)
RETURNS TABLE (parte integer, partes integer, linea_id bigint, codigo text, origen text, destino text, km numeric, canon numeric, canon_moneda text, km_antes numeric, km_total numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH b AS (SELECT nullif(ref.fn_parametro_num('ops.base_ciudad_id', 0), 0)::bigint AS id),
    ln AS (
        SELECT l.id, fin.fn_lugar_de_linea(l.lugar_retiro_id) AS o, fin.fn_lugar_de_linea(l.lugar_entrega_id) AS d,
               coalesce(l.distancia_km, 0) AS km, l.activa
          FROM mae.linea l
         WHERE l.eliminado_en IS NULL AND l.canon_chofer IS NOT NULL AND l.lugar_retiro_id <> l.lugar_entrega_id),
    mejor AS (
        SELECT a.id AS l1, z.id AS l2, a.km + z.km AS km
          FROM ln a JOIN ln z ON z.o = a.d CROSS JOIN b
         WHERE b.id IS NOT NULL AND p_origen IS NOT NULL AND p_destino IS NOT NULL AND p_origen <> p_destino
           AND p_origen <> b.id AND p_destino <> b.id
           AND a.o = fin.fn_lugar_de_linea(p_origen) AND a.d = b.id AND z.d = fin.fn_lugar_de_linea(p_destino)
         -- activas primero; después, el camino que más se parece en km a la línea de la operación; si no se sabe, el más corto
         ORDER BY (a.activa AND z.activa) DESC, CASE WHEN coalesce(p_km, 0) > 0 THEN abs(a.km + z.km - p_km) ELSE a.km + z.km END, a.km + z.km, a.id, z.id
         LIMIT 1)
    SELECT u.k::int, 2, l.id, l.codigo, uo.nombre, ud.nombre, coalesce(l.distancia_km, 0), l.canon_chofer, l.canon_moneda::text,
           coalesce(sum(coalesce(l.distancia_km, 0)) OVER (ORDER BY u.k ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0), m.km
      FROM mejor m
     CROSS JOIN LATERAL unnest(ARRAY[m.l1, m.l2]) WITH ORDINALITY u(id, k)
      JOIN mae.linea l ON l.id = u.id
      LEFT JOIN mae.ubicacion uo ON uo.id = l.lugar_retiro_id
      LEFT JOIN mae.ubicacion ud ON ud.id = l.lugar_entrega_id
     ORDER BY u.k
$function$;

DO $g$
DECLARE r record;
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_lineas_camino_por_base(bigint, bigint, numeric) FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
               FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.oid = 'fin.fn_lineas_camino_por_base(bigint,bigint)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_lineas_camino_por_base(bigint, bigint, numeric) TO %s', r.rol);
    END LOOP;
END $g$;

-- La liquidación por tramo le pasa los km de la línea de la operación (dos llamadas que puso la 456)
DO $do$
DECLARE v text; k integer; par text[];
    cambios constant text[] := ARRAY[
        $a$fin.fn_lineas_camino_por_base(mv0.origen_id, mv0.destino_id) q$a$,
        $n$fin.fn_lineas_camino_por_base(mv0.origen_id, mv0.destino_id, mv0.lkm) q$n$,
        $a$fin.fn_lineas_camino_por_base(mv.origen_id, mv.destino_id) q WHERE mv.por_mza$a$,
        $n$fin.fn_lineas_camino_por_base(mv.origen_id, mv.destino_id, mv.lkm) q WHERE mv.por_mza$n$];
BEGIN
    v := replace(pg_get_functiondef('fin.fn_tramos_liquidacion(bigint)'::regprocedure), E'\r', '');
    IF position('fin.fn_lineas_camino_por_base(mv0.origen_id, mv0.destino_id, mv0.lkm)' IN v) = 0 THEN
        FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
            par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
            IF (length(v) - length(replace(v, par[1], ''))) / length(par[1]) <> 1 THEN
                RAISE EXCEPTION 'Migración 457: fin.fn_tramos_liquidacion no es la que dejó la 456 (cambio % de 2): avisar antes de seguir', k;
            END IF;
            v := replace(v, par[1], par[2]);
        END LOOP;
        EXECUTE v;
    END IF;
END $do$;

-- Control: se tienen que poder armar los tramos de todos los borradores
DO $t$
DECLARE r record; n integer;
BEGIN
    FOR r IN SELECT l.id FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL LOOP
        SELECT count(*) INTO n FROM fin.fn_tramos_liquidacion(r.id);
    END LOOP;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT '1 · línea que sale de Mendoza' AS que, l.codigo AS linea,
       (SELECT u.nombre FROM mae.ubicacion u WHERE u.id = l.lugar_retiro_id) || ' → ' || (SELECT u.nombre FROM mae.ubicacion u WHERE u.id = l.lugar_entrega_id) AS recorrido,
       l.distancia_km AS km, l.canon_chofer AS bono, CASE WHEN l.activa THEN 'activa' ELSE 'inactiva' END AS estado,
       CASE WHEN l.canon_chofer IS NULL THEN 'sin bono: no se puede usar para partir' ELSE '' END AS detalle
  FROM mae.linea l
 WHERE l.eliminado_en IS NULL AND fin.fn_lugar_de_linea(l.lugar_retiro_id) = nullif(ref.fn_parametro_num('ops.base_ciudad_id', 0), 0)::bigint
   AND (fin.fn_lugar_de_linea(l.lugar_entrega_id) = 24 OR l.codigo ~* '(MP|MDP|MDQ|PLATA)')
UNION ALL
SELECT '2 · operación 6319 en ' || l.numero, t.linea, t.recorrido, t.km, t.canon, t.estado, t.detalle
  FROM fin.liquidacion_mensual l CROSS JOIN LATERAL fin.fn_tramos_liquidacion(l.id) t
 WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL AND t.viaje LIKE 'Op. 6319%'
ORDER BY 1, 4;

COMMIT;
