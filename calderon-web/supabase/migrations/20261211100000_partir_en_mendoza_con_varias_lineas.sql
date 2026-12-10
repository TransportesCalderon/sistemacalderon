-- Migración 456 · Liquidación por tramo: partir en Mendoza también cuando hay varias líneas directas o la línea no tiene bono
-- No cambia web.version_base. Necesita la 391 (partir en Mendoza).
--
-- Pedido (10/12/2026): la operación 6319 (San Antonio → Buenos Aires, Garay) aparece entera en la liquidación; debería
-- estar partida en San Antonio → Mendoza y Mendoza → Buenos Aires.
-- Por qué no se partía (visto en la base real):
--   1) La operación está cargada con la línea 33 «SAI-MP-BSAS», que no tiene bono de chofer: la regla de la 391 solo
--      partía cuando la línea directa tenía bono.
--   2) Para armar las dos partes buscaba el camino «sin la línea de la operación». Pero entre San Antonio y Buenos Aires
--      hay cuatro líneas directas (7, 10, 32 y 33): al sacar una sola, encontraba otra directa y nunca llegaba al camino
--      por Mendoza. Por eso tampoco se partía con la línea 32.
--
-- Qué cambia:
--   · fin.fn_lineas_camino_por_base(origen, destino): las dos líneas con bono que pasan por la base (Mendoza):
--     origen → Mendoza y Mendoza → destino. Activas primero; si hay varias, el camino más corto.
--   · La regla de partir en Mendoza usa ese camino y ya no exige que la línea de la operación tenga bono.
--   · No se parte si la línea de la operación tiene su aduana en otro lado (por ejemplo las que van por Bariloche).
--   · Todo lo demás de la 391 sigue igual: no se parte si RRHH ya decidió sobre el movimiento entero, si quedó entero en
--     una liquidación aprobada, si hubo relevo o si el renglón del viaje se ajustó a mano.
-- Efecto: en las liquidaciones en BORRADOR, los movimientos cargados enteros que pasan por la aduana de Mendoza pasan a
-- verse en dos partes (bono y km de cada línea; la parte que sale de Mendoza después del corte va a la liquidación
-- siguiente). Las aprobadas y pagadas no cambian. Después de correrla: «Volver a preparar» / «Preparar todas».
-- No toca datos. Se puede correr más de una vez. Si la función no es la esperada, no cambia nada y avisa.
-- Resultado esperado: una fila por cada parte de la operación 6319 en las liquidaciones en borrador (dos partes).

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_tramos_liquidacion(bigint)') IS NULL OR to_regprocedure('fin.fn_lineas_camino_partes_sin(bigint,bigint,bigint)') IS NULL
       OR to_regprocedure('fin.fn_lugar_de_linea(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 391 (partir en Mendoza): avisar antes de seguir';
    END IF;
END $do$;

CREATE OR REPLACE FUNCTION fin.fn_lineas_camino_por_base(p_origen bigint, p_destino bigint)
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
         ORDER BY (a.activa AND z.activa) DESC, a.km + z.km, a.id, z.id LIMIT 1)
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
    REVOKE ALL ON FUNCTION fin.fn_lineas_camino_por_base(bigint, bigint) FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
               FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.oid = 'fin.fn_lineas_camino_partes_sin(bigint,bigint,bigint)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_lineas_camino_por_base(bigint, bigint) TO %s', r.rol);
    END LOOP;
END $g$;

-- La regla de la liquidación por tramo (parche con anclas de una línea)
DO $do$
DECLARE v text; k integer; par text[];
    cambios constant text[] := ARRAY[
        -- 1) ya no exige bono en la línea de la operación; sí que su aduana no esté en otro lado
        $a$WHERE mv0.linea_id IS NOT NULL AND mv0.lcanon IS NOT NULL AND mv0.con_carga AND NOT mv0.local$a$,
        $n$WHERE mv0.linea_id IS NOT NULL AND mv0.con_carga AND NOT mv0.local AND EXISTS (SELECT 1 FROM mae.linea la WHERE la.id = mv0.linea_id AND coalesce(fin.fn_lugar_de_linea(la.lugar_aduana_id), b.id) = b.id)$n$,
        -- 2) el camino por la base, aunque haya otras líneas directas
        $a$AND EXISTS (SELECT 1 FROM fin.fn_lineas_camino_partes_sin(mv0.origen_id, mv0.destino_id, mv0.linea_id) q$a$,
        $n$AND EXISTS (SELECT 1 FROM fin.fn_lineas_camino_por_base(mv0.origen_id, mv0.destino_id) q$n$,
        -- 3) las partes de un movimiento que se parte en Mendoza salen de ese mismo camino
        $a$WHERE mv.linea_id IS NULL OR mv.lcanon IS NULL$a$,
        $n$WHERE (mv.linea_id IS NULL OR mv.lcanon IS NULL) AND NOT mv.por_mza UNION ALL SELECT q.parte, q.partes, q.codigo, q.origen, q.destino, q.km, q.canon, q.canon_moneda, q.linea_id, true FROM fin.fn_lineas_camino_por_base(mv.origen_id, mv.destino_id) q WHERE mv.por_mza$n$,
        $a$WHERE mv.linea_id IS NOT NULL AND mv.lcanon IS NOT NULL AND (mv.partes_min > 0 OR mv.choferes > 1)$a$,
        $n$WHERE mv.linea_id IS NOT NULL AND mv.lcanon IS NOT NULL AND NOT mv.por_mza AND (mv.partes_min > 0 OR mv.choferes > 1)$n$];
BEGIN
    v := replace(pg_get_functiondef('fin.fn_tramos_liquidacion(bigint)'::regprocedure), E'\r', '');
    IF position('fin.fn_lineas_camino_por_base(' IN v) = 0 THEN
        FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
            par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
            IF (length(v) - length(replace(v, par[1], ''))) / length(par[1]) <> 1 THEN
                RAISE EXCEPTION 'Migración 456: fin.fn_tramos_liquidacion no es la que esperaba (cambio % de 4: «%»): avisar antes de seguir', k, left(par[1], 70);
            END IF;
            v := replace(v, par[1], par[2]);
        END LOOP;
        EXECUTE v;
    END IF;
END $do$;

-- Control: los tramos de todas las liquidaciones en borrador se tienen que poder armar (si falla, no queda nada cambiado)
DO $t$
DECLARE r record; n integer;
BEGIN
    FOR r IN SELECT l.id, l.numero FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL LOOP
        SELECT count(*) INTO n FROM fin.fn_tramos_liquidacion(r.id);
    END LOOP;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 456 aplicada' AS resultado, l.numero AS liquidacion, ops.fn_nombre_chofer(l.chofer_id) AS chofer,
       t.viaje, t.recorrido, t.linea, t.km, t.canon AS bono, t.estado, t.detalle
  FROM fin.liquidacion_mensual l CROSS JOIN LATERAL fin.fn_tramos_liquidacion(l.id) t
 WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL AND t.viaje LIKE 'Op. 6319%'
UNION ALL
SELECT 'migración 456 aplicada', NULL, NULL, NULL, 'la 6319 no está en ninguna liquidación en borrador', NULL, NULL, NULL, NULL, NULL
 WHERE NOT EXISTS (SELECT 1 FROM fin.liquidacion_mensual l CROSS JOIN LATERAL fin.fn_tramos_liquidacion(l.id) t
                    WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL AND t.viaje LIKE 'Op. 6319%');

COMMIT;
