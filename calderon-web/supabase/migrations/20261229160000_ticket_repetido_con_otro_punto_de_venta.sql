-- Gastos repetidos: el mismo ticket leído con otro punto de venta (o sin él).
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Caso (29/12/2026): FF-001121 y FF-001459 son el mismo ticket de peaje (Corredor Vial 5, 07/12, 21:56, ARS 14.296,78).
-- Iris leyó el número «00016-00007433» en una foto y «00018-00007433» en la otra: un dígito del punto de venta distinto.
-- El control compara el número entero, así que no lo vio. Lo mismo pasa cuando una foto trae el punto de venta y la otra
-- no («00009445» y «00016-00009445»).
--
-- Regla nueva en fin.fn_gasto_repetido (después de las que ya había): es repetido si coinciden
--   · los últimos 6 dígitos del número de comprobante (el número de ticket, sin el punto de venta),
--   · el CUIT/RUT del emisor, · la fecha exacta, · la moneda y el importe exacto.
-- Dos tickets seguidos de la misma cabina (camiones en caravana) tienen el final distinto: no se confunden.
-- Resultado esperado: «puesto» y la lista de los gastos vigentes que hoy coinciden entre sí (para revisar y anular a mano).

DROP TABLE IF EXISTS pg_temp.cambios_rep;
CREATE TEMP TABLE cambios_rep (resultado text);

DO $parche$
DECLARE
    v_fn regprocedure := 'fin.fn_gasto_repetido(bigint,text,text,text,text,numeric,text[],date)'::regprocedure;
    v_def text := replace(pg_get_functiondef(v_fn), E'\r', '');
    v_ancla constant text := '    END LOOP;';
    v_veces integer;
BEGIN
    IF position('con otro punto de venta' IN v_def) > 0 THEN
        INSERT INTO cambios_rep VALUES ('Regla del mismo número de ticket: ya estaba');
        RETURN;
    END IF;
    v_veces := (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla);
    IF v_veces <> 1 THEN
        RAISE EXCEPTION 'La línea «END LOOP;» aparece % veces en fin.fn_gasto_repetido y tiene que aparecer una sola. No se cambió nada.', v_veces;
    END IF;
    EXECUTE replace(v_def, v_ancla, v_ancla || $regla$

    -- 3 · (29/12/2026) El mismo número de ticket leído con otro punto de venta, o sin él: mismos últimos 6 dígitos,
    --     mismo emisor, misma fecha y mismo importe
    IF p_clave_comp IS NOT NULL AND v_fiscal IS NOT NULL AND v_fecha IS NOT NULL THEN
        SELECT o.id INTO gasto_id FROM fin.movimiento_fondo_chofer o
         WHERE o.tipo = 'gasto' AND o.estado <> 'anulado' AND o.eliminado_en IS NULL AND o.id IS DISTINCT FROM p_excluir
           AND o.moneda = p_moneda AND o.importe = p_importe AND o.fecha = v_fecha
           AND regexp_replace(coalesce(o.emisor_fiscal, ''), '[^0-9kK]', '', 'g') = v_fiscal
           AND right('000000' || o.clave_comprobante, 6) = right('000000' || p_clave_comp, 6)
         ORDER BY o.id LIMIT 1;
        IF gasto_id IS NOT NULL THEN
            regla := 'el mismo número de ticket (con otro punto de venta), el mismo emisor, la misma fecha y el mismo importe';
            RETURN;
        END IF;
    END IF;$regla$);
    INSERT INTO cambios_rep VALUES ('Regla del mismo número de ticket: puesto');
END $parche$;

-- Lo que hoy está cargado dos veces según el control (con la regla nueva incluida): para revisar y anular a mano
SELECT resultado AS texto FROM cambios_rep
UNION ALL
SELECT q.texto FROM (
    SELECT a.numero || ' (' || a.estado || ', ' || ops.fn_nombre_chofer(a.chofer_id) || ', comprobante ' || coalesce(a.comprobante_nro, '—') || ')  =  '
           || b.numero || ' (' || b.estado || ', ' || ops.fn_nombre_chofer(b.chofer_id) || ', comprobante ' || coalesce(b.comprobante_nro, '—') || ') · '
           || a.fecha || ' · ' || a.moneda || ' ' || a.importe || ' · ' || r.regla AS texto
      FROM fin.movimiento_fondo_chofer b
      CROSS JOIN LATERAL fin.fn_gasto_repetido(b.id, b.clave_comprobante, b.clave_operacion, b.emisor_fiscal, b.moneda::text, b.importe,
                                               ARRAY[b.hash_comprobante, b.hash_imagen_ia], b.fecha) r
      JOIN fin.movimiento_fondo_chofer a ON a.id = r.gasto_id
     WHERE b.tipo = 'gasto' AND b.eliminado_en IS NULL AND b.estado NOT IN ('anulado', 'rechazado')
       AND a.estado NOT IN ('anulado', 'rechazado') AND a.id < b.id
     ORDER BY a.fecha, a.id
) q;
