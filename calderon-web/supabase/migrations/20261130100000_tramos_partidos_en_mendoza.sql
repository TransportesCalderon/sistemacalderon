-- =====================================================================================
-- Migración 391 · Liquidación: el movimiento que pasa por Mendoza sin cortarse se parte en dos
-- =====================================================================================
-- Pedido (30/11/2026): «sigue sin aparecer por tramos». Op. 6192 (Entre Ríos → Santiago) salía como un solo tramo
-- ERIOS-STGO de 160.000: no se podía tildar ER-MZA (ya pagado, o de otro mes) por separado de MZA-STGO.
-- Era el punto abierto de la 384: si Operaciones no corta la operación en Mendoza, queda un solo movimiento.
--
-- Decisión del usuario: partir sola toda operación que pasa por Mendoza, y cada parte entra en el mes que le toca, con la
-- fecha del paso por la aduana que registra Logística o, si no está, estimada por km.
--
-- Qué cambia (solo fin.fn_tramos_liquidacion):
--   1 · Un movimiento cargado cuya línea directa tiene bono, que no empieza ni termina en Mendoza, y que se arma con dos
--       líneas con bono que se juntan en Mendoza (ER-MZA + MZA-STGO; SAI-MZA + MZA-BSAS), sale en dos filas
--       («Parte 1 de 2 …» y «Parte 2 de 2 …»), cada una con su bono y sus km de línea. Se pueden tildar por separado.
--       No se parte: si RRHH ya decidió sobre el movimiento entero, si quedó entero en una liquidación aprobada o pagada,
--       si hubo relevo de chofer, si el rodeo es de más de 1,5 veces los km de la directa, o si el renglón del viaje del
--       chofer para esa operación se ajustó a mano (tiene motivo).
--   2 · Fecha del paso por Mendoza: hitos de la operación «Entró a aduana» (llega) y «Liberó aduana» (sale), dentro del
--       movimiento. Si no hay, se reparte por km entre la salida y la llegada del movimiento («estimada por km»).
--       La parte hasta Mendoza queda terminada cuando Logística registra la aduana, aunque el camión siga viaje.
--   3 · Si la parte desde Mendoza sale después del día de corte, queda «siguiente» en esta liquidación (no se paga acá)
--       y entra en la del mes que viene. La parte hasta Mendoza que ya entró en una liquidación se ve ahí «en otra».
--   4 · Si la parte desde Mendoza empieza después de la baja del chofer, queda «después de la baja».
-- Ojo con los km: se pagan los de cada línea. ERIOS-STGO tiene 1.273 km y ER-MZA + MZA-STGO suman 1.580; SAI-BSAS
-- 1.495 contra 477 + 1.085. El informe muestra cuánto cambia cada liquidación.
--
-- Rehace el bono por tramo y los km de las liquidaciones en borrador. Frena sin aplicar nada si algo que RRHH sacó o
-- ajustó a mano cambiara, si algo que está en otra liquidación quedara para pagar, o si cambiara el bono de una
-- liquidación aprobada o pagada. No cambia web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL statement_timeout = '10min';

DO $v$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.liq_por_movimiento')
       OR to_regprocedure('fin.fn_lineas_camino_partes_sin(bigint,bigint,bigint)') IS NULL
       OR to_regprocedure('fin.fn_lugar_de_linea(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 384 (20261127120000_liquidacion_por_movimiento.sql): no se aplicó nada';
    END IF;
    IF to_regclass('ops.servicio_hito') IS NULL THEN
        RAISE EXCEPTION 'No está la tabla ops.servicio_hito: no se aplicó nada';
    END IF;
    IF position('decidido_entero' IN pg_get_functiondef('fin.fn_tramos_liquidacion(bigint)'::regprocedure)) = 0 THEN
        RAISE EXCEPTION 'fin.fn_tramos_liquidacion no es la de la migración 384: avisá antes de seguir (no se aplicó nada)';
    END IF;
END $v$;

DROP TABLE IF EXISTS pg_temp._l391_foto;
CREATE TEMP TABLE _l391_foto (cuando text, liq bigint, item_id bigint, clave bigint, estado text, canon_base numeric, km numeric,
                              viaje text, recorrido text, linea text, salida date, llegada date, detalle text, ajustado boolean, fuente text);
DROP TABLE IF EXISTS pg_temp._l391_informe;
CREATE TEMP TABLE _l391_informe (orden int, informe text);

DO $m$
DECLARE r record; v_piso date; n_liq int := 0; v_mal text; v_frena text;
BEGIN
    v_piso := (ref.fn_parametro_texto('fin.liq_tramos_desde', '2026-10-27'))::date;
    DELETE FROM _l391_foto; DELETE FROM _l391_informe;
    -- Foto de antes
    FOR r IN SELECT lm.id FROM fin.liquidacion_mensual lm
              WHERE lm.estado <> 'anulada' AND lm.eliminado_en IS NULL AND lm.hasta >= v_piso LOOP
        INSERT INTO _l391_foto
        SELECT 'antes', r.id, x.item_id, CASE WHEN x.item_id < 0 THEN (-x.item_id) / 10 ELSE x.item_id END, x.estado, x.canon_base, x.km,
               x.viaje, x.recorrido, x.linea, x.salida, x.llegada, x.detalle, x.ajustado, x.fuente_fecha
          FROM fin.fn_tramos_liquidacion(r.id) x;
    END LOOP;

    -- La función nueva
    EXECUTE $ddl$
CREATE OR REPLACE FUNCTION fin.fn_tramos_liquidacion(p_liq bigint)
RETURNS TABLE (item_id bigint, viaje text, salida date, llegada date, linea text, recorrido text,
               km numeric, canon numeric, canon_moneda text, canon_base numeric, estado text, detalle text, ajustado boolean, motivo text,
               fuente_fecha text, viaje_salida date, viaje_llegada date)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
SET jit TO 'off'
AS $f$
    WITH l AS (
        SELECT lm.id, lm.chofer_id, ch.fecha_egreso, lm.hasta AS corte,
               -- aprobada o pagada: lo que quedó en su renglón de bono por tramo
               CASE WHEN lm.estado <> 'borrador' THEN (SELECT r.referencia FROM fin.liquidacion_renglon r
                                                        WHERE r.liquidacion_id = lm.id AND r.codigo = 'CANON' AND r.eliminado_en IS NULL
                                                          AND jsonb_typeof(r.referencia -> 'tramos') = 'array' ORDER BY r.id DESC LIMIT 1) END AS propia
          FROM fin.liquidacion_mensual lm JOIN mae.chofer ch ON ch.id = lm.chofer_id WHERE lm.id = p_liq),
    b AS (SELECT nullif(ref.fn_parametro_num('ops.base_ciudad_id', 0), 0)::bigint AS id),
    mv0 AS (
        SELECT x.*, ln.codigo AS linea_op, ln.canon_chofer AS lcanon, ln.canon_moneda::text AS lmoneda, ln.distancia_km AS lkm,
               -- La forma del tramo la fija lo que ya se decidió sobre él: RRHH decidió sobre el tramo entero o sobre una parte;
               -- y en una liquidación aprobada o pagada, cómo quedó en su renglón (entero o por partes).
               (a0.tramo_id IS NOT NULL OR coalesce((l.propia -> 'tramos') @> to_jsonb(x.clave), false)) AS decidido_entero,
               greatest(coalesce((SELECT max(a.parte) FROM fin.movimiento_liquidacion a
                                   WHERE a.tramo_id = x.clave AND a.chofer_id = l.chofer_id AND a.parte > 0), 0),
                        coalesce((SELECT max((-(e #>> '{}')::bigint) % 10)
                                    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(l.propia -> 'partes') = 'array' THEN l.propia -> 'partes' ELSE '[]'::jsonb END) e
                                   WHERE (-(e #>> '{}')::bigint) / 10 = x.clave), 0))::int AS partes_min0
          FROM l
          CROSS JOIN LATERAL fin.fn_movimientos_liquidacion(l.id) x
          LEFT JOIN mae.linea ln ON ln.id = x.linea_id
          LEFT JOIN fin.movimiento_liquidacion a0 ON a0.tramo_id = x.clave AND a0.chofer_id = l.chofer_id AND a0.parte = 0),
    -- Migración 391: un movimiento cargado que pasa por Mendoza sin cortarse (Entre Ríos → Santiago, San Antonio → Buenos Aires)
    -- se parte en las dos líneas con bono que lo arman (ER-MZA + MZA-STGO), aunque la línea directa tenga bono.
    -- No se parte si RRHH ya decidió sobre el movimiento entero, si quedó entero en una liquidación aprobada, si hubo relevo
    -- de chofer o si el renglón del viaje del chofer para esa operación se ajustó a mano (tiene motivo).
    mv AS (
        SELECT mv0.*, (mz.si IS TRUE) AS por_mza,
               CASE WHEN mz.si THEN greatest(mv0.partes_min0, 2) ELSE mv0.partes_min0 END AS partes_min
          FROM mv0 CROSS JOIN l CROSS JOIN b
          LEFT JOIN LATERAL (
              SELECT true AS si
               WHERE mv0.linea_id IS NOT NULL AND mv0.lcanon IS NOT NULL AND mv0.con_carga AND NOT mv0.local
                 AND NOT mv0.decidido_entero AND mv0.choferes = 1 AND b.id IS NOT NULL
                 AND mv0.origen_id IS DISTINCT FROM b.id AND mv0.destino_id IS DISTINCT FROM b.id
                 AND EXISTS (SELECT 1 FROM fin.fn_lineas_camino_partes_sin(mv0.origen_id, mv0.destino_id, mv0.linea_id) q
                               JOIN mae.linea l2 ON l2.id = q.linea_id
                              WHERE q.partes = 2 AND q.parte = 2 AND fin.fn_lugar_de_linea(l2.lugar_retiro_id) = b.id
                                AND q.km_total <= coalesce(mv0.lkm, 0) * 1.5)
                 AND NOT EXISTS (SELECT 1 FROM ops.viaje_chofer_item i
                                   JOIN ops.viaje_chofer vc ON vc.id = i.viaje_id AND vc.chofer_id = l.chofer_id
                                                           AND vc.estado <> 'anulado' AND vc.eliminado_en IS NULL
                                  WHERE i.servicio_id = mv0.servicio_id AND i.eliminado_en IS NULL
                                    AND nullif(btrim(i.motivo_ajuste), '') IS NOT NULL)) mz ON true),
    -- 1 · Las líneas que quedaron en el viaje del chofer para esa operación (como en el cierre), con su bono y sus km
    it0 AS (
        SELECT mv.clave, mv.origen_id AS mo, mv.destino_id AS md, mv.choferes, i.id AS item,
               ln.codigo, ln.id AS lin, uo.nombre AS origen, ud.nombre AS destino,
               -- una línea cargada hasta la base o una aduana cuenta como una línea hasta la ciudad de la base
               fin.fn_lugar_de_linea(ln.lugar_retiro_id) AS o, fin.fn_lugar_de_linea(ln.lugar_entrega_id) AS d,
               -- El renglón del viaje manda si lo ajustaron a mano (tiene motivo). Si no, vale lo que dice la línea hoy:
               -- el bono que quedó copiado en el viaje puede ser viejo (por ejemplo, 160.000 ARS de cuando la línea estaba en pesos).
               CASE WHEN aj.si THEN coalesce(i.km, ln.distancia_km, 0) ELSE coalesce(ln.distancia_km, i.km, 0) END AS km,
               CASE WHEN aj.si AND i.canon IS NOT NULL THEN i.canon WHEN ln.canon_chofer IS NOT NULL THEN ln.canon_chofer ELSE i.canon END AS canon,
               CASE WHEN aj.si AND i.canon IS NOT NULL THEN i.canon_moneda::text WHEN ln.canon_chofer IS NOT NULL THEN ln.canon_moneda::text
                    ELSE i.canon_moneda::text END AS canon_moneda,
               CASE WHEN aj.si THEN btrim(i.motivo_ajuste) END AS motivo_ajuste
          FROM mv
          JOIN ops.viaje_chofer_item i ON i.servicio_id = mv.servicio_id AND i.eliminado_en IS NULL
          JOIN ops.viaje_chofer vc ON vc.id = i.viaje_id AND vc.chofer_id = (SELECT chofer_id FROM l) AND vc.estado <> 'anulado' AND vc.eliminado_en IS NULL
          JOIN mae.linea ln ON ln.id = i.linea_id
          LEFT JOIN mae.ubicacion uo ON uo.id = ln.lugar_retiro_id
          LEFT JOIN mae.ubicacion ud ON ud.id = ln.lugar_entrega_id
          CROSS JOIN LATERAL (SELECT nullif(btrim(i.motivo_ajuste), '') IS NOT NULL AS si) aj
         WHERE mv.servicio_id IS NOT NULL AND mv.con_carga AND NOT mv.local AND NOT mv.decidido_entero),
    it1 AS (
        SELECT it0.*, (row_number() OVER w)::int AS k, lag(it0.d) OVER w AS d_ant, (count(*) OVER (PARTITION BY it0.clave))::int AS n
          FROM it0 WINDOW w AS (PARTITION BY it0.clave ORDER BY it0.item)),
    it AS (
        SELECT it1.*, sum(CASE WHEN it1.k > 1 AND it1.d_ant IS DISTINCT FROM it1.o THEN 1 ELSE 0 END) OVER (PARTITION BY it1.clave ORDER BY it1.k) AS corte
          FROM it1),
    -- Las que van seguidas del origen al destino del movimiento. Si hay más de una forma (la operación cargada entera en un
    -- viaje y por tramos en otro, o dos veces), vale la que tiene más tramos y, si empatan, la última que se cargó.
    ini AS (SELECT it.clave, it.k, it.corte FROM it WHERE it.choferes = 1 AND it.o = it.mo),
    cand AS (
        SELECT ini.clave, ini.k AS k1,
               (SELECT min(f.k) FROM it f WHERE f.clave = ini.clave AND f.corte = ini.corte AND f.k >= ini.k AND f.d = f.md) AS k2
          FROM ini),
    run AS (
        (SELECT DISTINCT ON (c.clave) c.clave, c.k1, c.k2
           FROM cand c
          WHERE c.k2 IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM ini i2 WHERE i2.clave = c.clave AND i2.k > c.k1 AND i2.k <= c.k2)
          ORDER BY c.clave, (c.k2 - c.k1) DESC, c.k1 DESC)
        UNION ALL
        -- con relevo: las del chofer, si van todas seguidas (dicen qué parte hizo)
        SELECT a.clave, a.k, b.k
          FROM it a JOIN it b ON b.clave = a.clave AND b.corte = a.corte AND b.k = a.n
         WHERE a.choferes > 1 AND a.k = 1),
    -- 2 · Las líneas con bono que arman el recorrido, cuando:
    --       · no hay una línea con bono para ese recorrido (como siempre); o
    --       · la línea directa tiene bono, pero el tramo tiene que verse por partes: RRHH ya decidió sobre una parte
    --         (o así quedó en la liquidación aprobada), o hubo relevo de chofer. Ahí se arma sin usar la línea directa.
    --     Con relevo solo sirve si las partes son tantas como choferes: a cada uno le toca la suya, por orden.
    run_ok AS (SELECT run.clave FROM run JOIN mv ON mv.clave = run.clave WHERE (run.k2 - run.k1 + 1) >= mv.partes_min),
    cad AS (
        SELECT mv.clave, p.parte, p.partes, p.codigo, p.origen, p.destino, p.km, p.canon, p.canon_moneda, p.linea_id AS lin,
               CASE WHEN mv.choferes > 1 THEN 'la parte que le toca por el relevo' ELSE 'armado con las líneas con bono' END AS de_donde
          FROM mv CROSS JOIN LATERAL (
                  SELECT q.parte, q.partes, q.codigo, q.origen, q.destino, q.km, q.canon, q.canon_moneda, q.linea_id, false AS forzada
                    FROM fin.fn_lineas_camino_partes(mv.origen_id, mv.destino_id) q
                   WHERE mv.linea_id IS NULL OR mv.lcanon IS NULL
                  UNION ALL
                  SELECT q.parte, q.partes, q.codigo, q.origen, q.destino, q.km, q.canon, q.canon_moneda, q.linea_id, true
                    FROM fin.fn_lineas_camino_partes_sin(mv.origen_id, mv.destino_id, mv.linea_id) q
                   WHERE mv.linea_id IS NOT NULL AND mv.lcanon IS NOT NULL AND (mv.partes_min > 0 OR mv.choferes > 1)
                     -- solo si es el mismo recorrido partido (no un rodeo por otra ciudad): no mucho más largo que la línea directa
                     AND q.km_total <= mv.lkm * 1.5) p
         WHERE mv.con_carga AND NOT mv.local AND NOT mv.decidido_entero
           AND mv.clave NOT IN (SELECT run_ok.clave FROM run_ok)
           AND (mv.choferes = 1 OR (p.partes = mv.choferes AND p.parte = mv.orden))
           AND (NOT p.forzada OR mv.choferes > 1 OR p.partes >= mv.partes_min)),
    pt AS (
        -- la del viaje: si alcanza para lo ya decidido, o si no hay otra forma de armarlo
        SELECT it.clave, (it.k - run.k1 + 1)::int AS parte, (run.k2 - run.k1 + 1)::int AS partes, it.codigo, it.origen, it.destino, it.km, it.canon,
               it.canon_moneda, 'del viaje del chofer'::text AS de_donde, it.motivo_ajuste, it.lin
          FROM it JOIN run ON run.clave = it.clave AND it.k BETWEEN run.k1 AND run.k2
         WHERE run.clave IN (SELECT run_ok.clave FROM run_ok) OR run.clave NOT IN (SELECT cad.clave FROM cad)
        UNION ALL
        SELECT cad.clave, cad.parte, cad.partes, cad.codigo, cad.origen, cad.destino, cad.km, cad.canon, cad.canon_moneda, cad.de_donde, NULL, cad.lin
          FROM cad),
    ptk AS (
        SELECT pt.*, coalesce(sum(pt.km) OVER (PARTITION BY pt.clave ORDER BY pt.parte ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS km_antes,
               sum(pt.km) OVER (PARTITION BY pt.clave) AS km_total, (count(*) OVER (PARTITION BY pt.clave))::int AS filas
          FROM pt),
    -- Migración 391: movimientos partidos en dos en Mendoza. El paso por Mendoza sale de la aduana que registra Logística
    -- (hitos «Entró a aduana» y «Liberó aduana» de la operación, dentro del movimiento); si no hay, se estima por km.
    pz AS (
        SELECT ptk.clave, least(h.entra, h.sale) AS llega, greatest(h.entra, h.sale) AS sale,
               mv.desde + (mv.hasta - mv.desde) * (ptk.km_antes / nullif(ptk.km_total, 0))::float8 AS est
          FROM ptk JOIN mv ON mv.clave = ptk.clave
          JOIN mae.linea l2 ON l2.id = ptk.lin
          CROSS JOIN b
          CROSS JOIN LATERAL (
              SELECT min(hh.ts) FILTER (WHERE hh.tipo = 'entrada_aduana') AS entra, max(hh.ts) FILTER (WHERE hh.tipo = 'liberacion_aduana') AS sale
                FROM ops.servicio_hito hh
               WHERE hh.servicio_id = mv.servicio_id AND hh.eliminado_en IS NULL AND hh.tipo IN ('entrada_aduana', 'liberacion_aduana')
                 AND hh.ts BETWEEN mv.desde - interval '12 hours' AND coalesce(mv.hasta, now()) + interval '12 hours') h
         WHERE ptk.partes = 2 AND ptk.parte = 2 AND mv.choferes = 1 AND mv.servicio_id IS NOT NULL
           AND fin.fn_lugar_de_linea(l2.lugar_retiro_id) = b.id),
    u AS (
        -- el movimiento entero
        SELECT mv.clave AS clave_item, mv.clave, 0 AS parte, 0 AS partes, mv.tramos, mv.operacion, mv.tractor, mv.recorrido,
               mv.desde, mv.hasta, mv.terminado, mv.con_carga, mv.local, mv.linea_op AS linea, mv.lcanon AS canon_l, mv.lmoneda AS moneda_l,
               coalesce(mv.lkm, mv.km_movimiento) AS km_l, (mv.linea_id IS NOT NULL) AS con_linea,
               (mv.choferes > 1 AND NOT mv.decidido_entero) AS relevo, NULL::text AS armado, false AS estimada, mv.asignado, mv.sin_salida,
               false AS siguiente
          FROM mv WHERE NOT EXISTS (SELECT 1 FROM ptk WHERE ptk.clave = mv.clave)
        UNION ALL
        -- una fila por línea
        SELECT -(ptk.clave * 10 + ptk.parte), ptk.clave, ptk.parte, ptk.partes, mv.tramos, mv.operacion, mv.tractor,
               CASE WHEN ptk.partes = 1 AND cardinality(mv.tramos) = 1 AND mv.choferes = 1 THEN mv.recorrido ELSE ptk.origen || ' → ' || ptk.destino END,
               CASE WHEN pz.clave IS NULL THEN coalesce(mv.desde + (mv.hasta - mv.desde) * (ptk.km_antes / nullif(ptk.km_total, 0))::float8, mv.desde)
                    WHEN ptk.parte = 1 THEN mv.desde
                    ELSE coalesce(pz.sale, pz.est) END,
               CASE WHEN pz.clave IS NULL THEN coalesce(mv.desde + (mv.hasta - mv.desde) * ((ptk.km_antes + ptk.km) / nullif(ptk.km_total, 0))::float8, mv.hasta)
                    WHEN ptk.parte = 1 THEN coalesce(pz.llega, pz.est)
                    ELSE mv.hasta END,
               -- la parte hasta Mendoza termina cuando Logística registra la aduana, aunque el movimiento siga
               CASE WHEN pz.clave IS NOT NULL AND ptk.parte = 1 THEN mv.terminado OR pz.llega IS NOT NULL ELSE mv.terminado END,
               mv.con_carga, false, ptk.codigo, ptk.canon, ptk.canon_moneda, ptk.km, true, false,
               CASE WHEN ptk.partes = 1 THEN 'Línea ' || ptk.de_donde ELSE format('Parte %s de %s de %s (%s)', ptk.parte, ptk.partes, mv.recorrido, ptk.de_donde) END
               || coalesce(' · ajuste del viaje: ' || ptk.motivo_ajuste, '')
               || CASE WHEN pz.clave IS NULL THEN ''
                       WHEN pz.llega IS NOT NULL THEN ' · paso por Mendoza: aduana el ' || to_char(pz.llega AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM')
                       WHEN pz.est IS NOT NULL THEN ' · paso por Mendoza estimado por km (Logística no registró la aduana)'
                       ELSE '' END,
               CASE WHEN pz.clave IS NULL THEN (ptk.filas > 1 AND mv.terminado) ELSE pz.llega IS NULL AND pz.est IS NOT NULL END,
               mv.asignado, mv.sin_salida,
               -- la parte desde Mendoza empieza después del corte: va en la liquidación siguiente
               (pz.clave IS NOT NULL AND ptk.parte = 2
                AND coalesce(pz.sale, pz.est) >= (l.corte + 1)::timestamp AT TIME ZONE 'America/Argentina/Mendoza')
          FROM ptk JOIN mv ON mv.clave = ptk.clave CROSS JOIN l
          LEFT JOIN pz ON pz.clave = ptk.clave),
    m AS (
        SELECT u.*, a.liquidar, a.canon AS a_canon, a.canon_moneda::text AS a_moneda, a.km AS a_km, a.motivo,
               (a.liquidar IS TRUE AND (a.canon IS NOT NULL OR a.km IS NOT NULL)) AS ajustado,
               l.fecha_egreso, l.corte, (l.propia IS NOT NULL) AS cerrada,
               (l.propia IS NOT NULL AND CASE WHEN u.parte = 0 THEN (l.propia -> 'tramos') @> to_jsonb(u.clave)
                                              ELSE coalesce((l.propia -> 'partes') @> to_jsonb(u.clave_item), false) END) AS propio,
               (SELECT lm2.numero || ' (' || to_char(lm2.periodo, 'MM/YYYY') || ')'
                  FROM fin.liquidacion_renglon r2 JOIN fin.liquidacion_mensual lm2 ON lm2.id = r2.liquidacion_id
                 WHERE r2.codigo = 'CANON' AND r2.eliminado_en IS NULL AND lm2.id <> l.id AND lm2.chofer_id = l.chofer_id
                   AND lm2.estado <> 'anulada' AND lm2.eliminado_en IS NULL
                   AND ((jsonb_typeof(r2.referencia -> 'tramos') = 'array'
                         AND EXISTS (SELECT 1 FROM unnest(u.tramos) x WHERE (r2.referencia -> 'tramos') @> to_jsonb(x)))
                        OR (jsonb_typeof(r2.referencia -> 'movimientos') = 'array'
                            AND EXISTS (SELECT 1 FROM unnest(CASE WHEN u.parte = 0 OR cardinality(u.tramos) = 1 THEN u.tramos
                                                                  WHEN u.partes = cardinality(u.tramos) THEN ARRAY[u.tramos[u.parte]]
                                                                  ELSE u.tramos END) x
                                         WHERE (r2.referencia -> 'movimientos') @> to_jsonb(x)))
                        OR (jsonb_typeof(r2.referencia -> 'partes') = 'array'
                            AND (CASE WHEN u.parte = 0
                                      THEN EXISTS (SELECT 1 FROM jsonb_array_elements(r2.referencia -> 'partes') e WHERE (-(e #>> '{}')::bigint) / 10 = u.clave)
                                      ELSE (r2.referencia -> 'partes') @> to_jsonb(u.clave_item) END)))
                 LIMIT 1) AS en_otra
          FROM u CROSS JOIN l
          LEFT JOIN fin.movimiento_liquidacion a ON a.tramo_id = u.clave AND a.chofer_id = l.chofer_id AND a.parte = u.parte),
    v AS (
        SELECT m.*,
               (m.desde AT TIME ZONE 'America/Argentina/Mendoza')::date AS f_desde,
               (m.asignado AT TIME ZONE 'America/Argentina/Mendoza')::date AS f_asignado,
               CASE WHEN m.terminado THEN (m.hasta AT TIME ZONE 'America/Argentina/Mendoza')::date END AS f_hasta,
               CASE WHEN m.ajustado AND m.a_km IS NOT NULL THEN m.a_km ELSE m.km_l END AS v_km,
               CASE WHEN m.ajustado AND m.a_canon IS NOT NULL THEN m.a_canon ELSE m.canon_l END AS v_canon,
               CASE WHEN m.ajustado AND m.a_canon IS NOT NULL THEN m.a_moneda ELSE m.moneda_l END AS v_moneda
          FROM m),
    w AS (
        SELECT v.*,
               CASE WHEN v.liquidar IS FALSE THEN 'no_se_liquida'
                    WHEN v.en_otra IS NOT NULL THEN 'en_otra'
                    WHEN v.fecha_egreso IS NOT NULL AND v.f_desde > v.fecha_egreso THEN 'despues_baja'
                    WHEN v.ajustado THEN 'incluido'
                    WHEN v.siguiente THEN 'siguiente'
                    WHEN NOT v.con_carga THEN 'vacio'
                    WHEN v.local THEN 'local'
                    WHEN NOT v.terminado THEN 'en_curso'
                    WHEN v.relevo OR NOT v.con_linea THEN 'sin_linea'
                    ELSE 'incluido' END AS e
          FROM v)
    SELECT v.clave_item, 'Op. ' || coalesce(v.operacion::text, '—') || coalesce(' · ' || v.tractor, ''),
           v.f_desde, v.f_hasta, v.linea, v.recorrido, v.v_km, v.v_canon, v.v_moneda,
           CASE WHEN v.v_canon IS NULL THEN NULL WHEN v.v_moneda = ref.fn_moneda_base() THEN v.v_canon
                ELSE ops.fn_a_moneda_base(v.v_canon, v.v_moneda, coalesce(v.f_hasta, mae.fn_hoy())) END,
           -- aprobada o pagada: «se liquida» es lo que quedó en su renglón; lo que terminó después entra en la siguiente
           CASE WHEN v.cerrada AND v.propio THEN 'incluido'
                WHEN v.cerrada AND v.e IN ('incluido', 'en_curso') THEN 'fuera'
                ELSE v.e END,
           CASE WHEN v.cerrada AND v.propio AND v.e <> 'incluido' THEN v.armado
                WHEN v.cerrada AND NOT v.propio AND v.e = 'incluido' THEN 'No estaba cuando se aprobó esta liquidación: entra en la siguiente'
                WHEN v.cerrada AND NOT v.propio AND v.e = 'en_curso' THEN 'Sigue en curso: entra en la liquidación siguiente cuando llegue'
                WHEN v.liquidar IS FALSE THEN v.motivo
                WHEN v.en_otra IS NOT NULL THEN 'Ya está en la liquidación ' || v.en_otra
                WHEN v.fecha_egreso IS NOT NULL AND v.f_desde > v.fecha_egreso THEN 'Empezó después de la baja del chofer (' || to_char(v.fecha_egreso, 'DD/MM/YYYY') || ')'
                WHEN v.ajustado THEN 'Ajustado: ' || v.motivo || CASE WHEN NOT v.terminado THEN ' · todavía está en curso' ELSE '' END
                WHEN v.siguiente THEN 'Sale de Mendoza el ' || to_char(v.f_desde, 'DD/MM') || ', después del corte (' || to_char(v.corte, 'DD/MM')
                                      || '): entra en la liquidación siguiente' || coalesce(' · ' || v.armado, '')
                WHEN NOT v.con_carga THEN 'Vacío: no se paga'
                WHEN v.local THEN 'Movimiento dentro de la misma ciudad (base, aduanas): no lleva bono'
                WHEN v.sin_salida THEN 'Asignado el ' || to_char(v.f_asignado, 'DD/MM') || ': Operaciones todavía no registró la salida' || coalesce(' · ' || v.armado, '')
                WHEN NOT v.terminado THEN 'En curso' || CASE WHEN v.f_asignado < v.f_desde THEN ' (asignado el ' || to_char(v.f_asignado, 'DD/MM') || ')' ELSE '' END
                                          || ': entra cuando Operaciones registre la llegada' || coalesce(' · ' || v.armado, '')
                WHEN v.relevo THEN 'Hubo relevo de chofer en este movimiento: poné el bono y los km de la parte que hizo'
                WHEN NOT v.con_linea THEN 'No hay una línea con este recorrido: si corresponde, poné el bono y los km'
                WHEN v.canon_l IS NULL THEN 'La línea ' || v.linea || ' no tiene bono y no hay líneas con bono que la armen: cargalo en la línea o ajustalo acá'
                WHEN v.fecha_egreso IS NOT NULL AND v.f_hasta > v.fecha_egreso THEN 'Terminó después de la baja: revisá que lo haya hecho él'
                -- salió después del día de corte, pero el chofer ya lo tenía asignado: por eso está en esta liquidación
                ELSE nullif(concat_ws(' · ', v.armado, CASE WHEN NOT v.cerrada AND v.f_desde > v.corte AND v.f_asignado <= v.corte
                                                             THEN 'Asignado el ' || to_char(v.f_asignado, 'DD/MM') || ', antes del corte' END), '') END,
           coalesce(v.ajustado, false), v.motivo, CASE WHEN v.estimada THEN 'estimada' ELSE 'operacion' END, v.f_desde, v.f_hasta
      FROM w v
     ORDER BY v.desde, v.clave, v.parte
$f$;
$ddl$;
    COMMENT ON FUNCTION fin.fn_tramos_liquidacion(bigint) IS
        'Migración 391: los tramos de la liquidación (uno por movimiento de Operaciones y por chofer). Un movimiento que pasa por Mendoza sin cortarse se parte en las dos líneas con bono que lo arman; el paso por Mendoza sale de los hitos de aduana de la operación o se estima por km, y la parte que sale de Mendoza después del corte queda «siguiente».';

    -- Los borradores quedan al día (del período más viejo al más nuevo)
    FOR r IN SELECT lm.id FROM fin.liquidacion_mensual lm
              WHERE lm.estado = 'borrador' AND lm.eliminado_en IS NULL AND lm.hasta >= v_piso ORDER BY lm.periodo, lm.id LOOP
        PERFORM fin.fn_liq_tramos(r.id);
        n_liq := n_liq + 1;
    END LOOP;
    IF to_regclass('fin.estimado_choferes') IS NOT NULL THEN
        DELETE FROM fin.estimado_choferes;
    END IF;

    -- Foto de después
    FOR r IN SELECT lm.id FROM fin.liquidacion_mensual lm
              WHERE lm.estado <> 'anulada' AND lm.eliminado_en IS NULL AND lm.hasta >= v_piso LOOP
        INSERT INTO _l391_foto
        SELECT 'despues', r.id, x.item_id, CASE WHEN x.item_id < 0 THEN (-x.item_id) / 10 ELSE x.item_id END, x.estado, x.canon_base, x.km,
               x.viaje, x.recorrido, x.linea, x.salida, x.llegada, x.detalle, x.ajustado, x.fuente_fecha
          FROM fin.fn_tramos_liquidacion(r.id) x;
    END LOOP;

    -- Controles
    -- 1 · lo que RRHH sacó sigue sacado
    SELECT string_agg(DISTINCT format('%s · %s %s', lm.numero, a.viaje, a.recorrido), ' | ') INTO v_mal
      FROM _l391_foto a JOIN fin.liquidacion_mensual lm ON lm.id = a.liq
     WHERE a.cuando = 'antes' AND a.estado = 'no_se_liquida'
       AND NOT EXISTS (SELECT 1 FROM _l391_foto d WHERE d.cuando = 'despues' AND d.liq = a.liq AND d.item_id = a.item_id AND d.estado = 'no_se_liquida');
    IF v_mal IS NOT NULL THEN v_frena := concat_ws(E'\n', v_frena, 'Algo que RRHH sacó cambió: ' || v_mal); END IF;
    -- 2 · lo ajustado a mano sigue igual
    SELECT string_agg(DISTINCT format('%s · %s %s', lm.numero, a.viaje, a.recorrido), ' | ') INTO v_mal
      FROM _l391_foto a JOIN fin.liquidacion_mensual lm ON lm.id = a.liq
     WHERE a.cuando = 'antes' AND a.ajustado
       AND NOT EXISTS (SELECT 1 FROM _l391_foto d WHERE d.cuando = 'despues' AND d.liq = a.liq AND d.item_id = a.item_id AND d.ajustado
                          AND d.canon_base IS NOT DISTINCT FROM a.canon_base AND d.km IS NOT DISTINCT FROM a.km);
    IF v_mal IS NOT NULL THEN v_frena := concat_ws(E'\n', v_frena, 'Un ajuste a mano cambió: ' || v_mal); END IF;
    -- 3 · nada queda para pagar dos veces: la misma fila, o el movimiento entero y una parte, en dos liquidaciones del chofer
    SELECT string_agg(DISTINCT format('%s y %s · %s %s', l1.numero, l2.numero, a.viaje, a.recorrido), ' | ') INTO v_mal
      FROM _l391_foto a JOIN fin.liquidacion_mensual l1 ON l1.id = a.liq
      JOIN _l391_foto d ON d.cuando = 'despues' AND d.liq <> a.liq AND d.clave = a.clave AND d.estado = 'incluido'
                       AND (d.item_id = a.item_id OR d.item_id > 0 OR a.item_id > 0)
      JOIN fin.liquidacion_mensual l2 ON l2.id = d.liq AND l2.chofer_id = l1.chofer_id
     WHERE a.cuando = 'despues' AND a.estado = 'incluido';
    IF v_mal IS NOT NULL THEN v_frena := concat_ws(E'\n', v_frena, 'Quedaría pagado dos veces: ' || v_mal); END IF;
    -- 4 · las aprobadas o pagadas no cambian
    SELECT string_agg(lm.numero, ', ') INTO v_mal
      FROM fin.liquidacion_mensual lm
     WHERE lm.estado IN ('aprobada', 'pagada') AND lm.eliminado_en IS NULL AND lm.hasta >= v_piso
       AND (SELECT coalesce(sum(round(a.canon_base)), 0) FROM _l391_foto a WHERE a.cuando = 'antes' AND a.liq = lm.id AND a.estado = 'incluido')
        <> (SELECT coalesce(sum(round(d.canon_base)), 0) FROM _l391_foto d WHERE d.cuando = 'despues' AND d.liq = lm.id AND d.estado = 'incluido');
    IF v_mal IS NOT NULL THEN v_frena := concat_ws(E'\n', v_frena, 'Cambiaría el bono de liquidaciones aprobadas o pagadas: ' || v_mal); END IF;

    -- Informe
    INSERT INTO _l391_informe
    SELECT 1, format('Liquidaciones en borrador rehechas: %s · movimientos partidos en Mendoza: %s (paso por la aduana registrado por Logística: %s, estimado por km: %s) · partes que quedan para el mes siguiente: %s',
                     n_liq,
                     (SELECT count(DISTINCT d.clave) FROM _l391_foto d WHERE d.cuando = 'despues' AND d.detalle LIKE '%paso por Mendoza%'),
                     (SELECT count(DISTINCT d.clave) FROM _l391_foto d WHERE d.cuando = 'despues' AND d.detalle LIKE '%paso por Mendoza: aduana%'),
                     (SELECT count(DISTINCT d.clave) FROM _l391_foto d WHERE d.cuando = 'despues' AND d.detalle LIKE '%paso por Mendoza estimado%'),
                     (SELECT count(*) FROM _l391_foto d WHERE d.cuando = 'despues' AND d.estado = 'siguiente'));
    INSERT INTO _l391_informe
    SELECT 2, format('%s · bono %s → %s · km %s → %s · filas %s → %s', lm.numero,
                     to_char(q.b0, 'FM999G999G999'), to_char(q.b1, 'FM999G999G999'), to_char(q.k0, 'FM999G999G999'), to_char(q.k1, 'FM999G999G999'), q.f0, q.f1)
      FROM (SELECT f.liq,
                   coalesce(sum(round(f.canon_base)) FILTER (WHERE f.cuando = 'antes' AND f.estado = 'incluido'), 0) AS b0,
                   coalesce(sum(round(f.canon_base)) FILTER (WHERE f.cuando = 'despues' AND f.estado = 'incluido'), 0) AS b1,
                   coalesce(sum(round(f.km)) FILTER (WHERE f.cuando = 'antes' AND f.estado = 'incluido'), 0) AS k0,
                   coalesce(sum(round(f.km)) FILTER (WHERE f.cuando = 'despues' AND f.estado = 'incluido'), 0) AS k1,
                   count(*) FILTER (WHERE f.cuando = 'antes') AS f0, count(*) FILTER (WHERE f.cuando = 'despues') AS f1
              FROM _l391_foto f GROUP BY f.liq) q
      JOIN fin.liquidacion_mensual lm ON lm.id = q.liq
     WHERE q.b0 <> q.b1 OR q.k0 <> q.k1 OR q.f0 <> q.f1
     ORDER BY lm.numero;
    INSERT INTO _l391_informe
    SELECT 3, format('   %s · %s: %s  →  %s', lm.numero, q.viaje, q.antes, q.ahora)
      FROM (SELECT f.liq, f.clave, min(f.viaje) AS viaje, min(f.salida) AS desde,
                   string_agg(format('%s %s %s', coalesce(f.linea, f.recorrido), CASE WHEN f.estado = 'incluido' THEN to_char(f.canon_base, 'FM999G999G999') ELSE '' END, f.estado), ' + ' ORDER BY f.item_id DESC)
                       FILTER (WHERE f.cuando = 'antes') AS antes,
                   string_agg(format('%s %s (%s–%s%s) %s', coalesce(f.linea, f.recorrido), CASE WHEN f.estado = 'incluido' THEN to_char(f.canon_base, 'FM999G999G999') ELSE '' END,
                                     coalesce(to_char(f.salida, 'DD/MM'), '?'), coalesce(to_char(f.llegada, 'DD/MM'), '?'),
                                     CASE WHEN f.fuente = 'estimada' THEN ', estimada' ELSE '' END, f.estado), ' + ' ORDER BY f.item_id DESC)
                       FILTER (WHERE f.cuando = 'despues') AS ahora,
                   count(*) FILTER (WHERE f.cuando = 'antes') AS n0, count(*) FILTER (WHERE f.cuando = 'despues') AS n1
              FROM _l391_foto f GROUP BY f.liq, f.clave) q
      JOIN fin.liquidacion_mensual lm ON lm.id = q.liq
     WHERE q.n0 <> q.n1 OR q.antes IS DISTINCT FROM (SELECT string_agg(format('%s %s %s', coalesce(f.linea, f.recorrido), CASE WHEN f.estado = 'incluido' THEN to_char(f.canon_base, 'FM999G999G999') ELSE '' END, f.estado), ' + ' ORDER BY f.item_id DESC)
                                                       FROM _l391_foto f WHERE f.cuando = 'despues' AND f.liq = q.liq AND f.clave = q.clave);
    IF v_frena IS NOT NULL THEN
        INSERT INTO _l391_informe VALUES (0, 'FRENA: ' || v_frena);
    END IF;
    IF v_frena IS NOT NULL THEN
        RAISE EXCEPTION 'No se aplicó nada: %', v_frena;
    END IF;
END $m$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fin.liq_partido_mendoza', to_jsonb(to_char(now() AT TIME ZONE 'America/Argentina/Mendoza', 'YYYY-MM-DD HH24:MI')),
       'Migración 391: los movimientos que pasan por Mendoza sin cortarse se parten en dos en la liquidación.'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.liq_partido_mendoza');

COMMIT;

SELECT informe AS "Migración 391 aplicada" FROM _l391_informe ORDER BY orden, informe;
