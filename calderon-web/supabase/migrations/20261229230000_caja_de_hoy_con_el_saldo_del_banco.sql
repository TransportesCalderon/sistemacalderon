-- Tablero financiero y planificador de caja: «Caja hoy» con el saldo real del banco.
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Pedido (29/12/2026): «Caja hoy» mostraba $ 158,8 millones y en los bancos había unos $ 19,5 millones. Sumaba el saldo
-- según el sistema de todas las cuentas, y el sistema todavía tenía US$ 164.800 que ya se habían cambiado a pesos y gastado
-- (faltan registrar los cambios de moneda y los pases entre cuentas de diciembre).
--
-- Cómo queda: fin.fn_saldo_real_cuenta(cuenta) = la plata que hay de verdad en la cuenta:
--   · banco con cartola cargada: saldo inicial + líneas de la cartola (el saldo del banco a la fecha de la última línea)
--     + los movimientos registrados con fecha posterior a esa última línea (lo que el banco todavía no informó);
--   · cuenta interna de ajustes (cobros y pagos agrupados, pagos sin banco, etc.): 0. No es plata: es por dónde pasan
--     los movimientos que el banco ya tiene dentro de su saldo;
--   · caja, o banco sin cartola: el saldo según el sistema, como hasta ahora.
-- La usan el tablero financiero (lista de cuentas y «Caja hoy») y el planificador de caja («Podés usar hoy» y las 13 semanas).
-- El saldo según el sistema no cambia: Bancos lo sigue mostrando al lado para comparar.
-- Resultado esperado: «hecho» o «ya estaba» en cada cambio y, por cuenta, sistema y real, con el total en pesos.

CREATE OR REPLACE FUNCTION fin.fn_saldo_real_cuenta(p_cuenta bigint)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE
        WHEN c.de_ajuste THEN 0
        WHEN c.tipo = 'banco' AND k.hasta IS NOT NULL THEN
            c.saldo_inicial + k.suma
            + coalesce((SELECT sum(fin.fn_monto_con_signo(m, c.id)) FROM fin.movimiento m
                         WHERE (m.cuenta_dinero_id = c.id OR m.destino_id = c.id) AND m.estado = 'vigente' AND m.eliminado_en IS NULL
                           AND m.fecha > k.hasta), 0)
        ELSE fin.fn_saldo_cuenta_dinero(c.id, NULL) END
      FROM fin.cuenta_dinero c
      LEFT JOIN LATERAL (SELECT max(l.fecha) AS hasta, sum(l.monto) AS suma FROM fin.cartola_linea l WHERE l.cuenta_dinero_id = c.id) k ON true
     WHERE c.id = p_cuenta
$function$;

DROP TABLE IF EXISTS pg_temp.res_caja;
CREATE TEMP TABLE res_caja (orden integer, texto text);

DO $mig$
DECLARE p record; a record; f record; v_def text; v_veces integer; v_otras integer; v_hecho boolean := false;
        v_ancla constant text := 'fin.fn_saldo_cuenta_dinero(c.id) AS saldo';
BEGIN
    -- Permisos de la función nueva: los de fin.fn_saldo_cuenta_dinero
    SELECT pr.proacl INTO p FROM pg_proc pr WHERE pr.oid = 'fin.fn_saldo_cuenta_dinero(bigint,date)'::regprocedure;
    REVOKE ALL ON FUNCTION fin.fn_saldo_real_cuenta(bigint) FROM PUBLIC;
    IF p.proacl IS NULL THEN GRANT EXECUTE ON FUNCTION fin.fn_saldo_real_cuenta(bigint) TO PUBLIC; END IF;
    FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
               FROM aclexplode(p.proacl) x WHERE x.privilege_type = 'EXECUTE' LOOP
        EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_saldo_real_cuenta(bigint) TO ' || a.rol;
    END LOOP;

    -- 1) Tablero financiero: la función actual queda como «_sin_saldo_banco» y la nueva rehace la lista de cuentas y el total
    IF to_regprocedure('fin.fn_tablero_finanzas_sin_saldo_banco()') IS NULL THEN
        IF (SELECT pr.prorettype::regtype::text FROM pg_proc pr WHERE pr.oid = 'fin.fn_tablero_finanzas()'::regprocedure) <> 'jsonb' THEN
            RAISE EXCEPTION 'fin.fn_tablero_finanzas no devuelve jsonb: no se cambió nada';
        END IF;
        ALTER FUNCTION fin.fn_tablero_finanzas() RENAME TO fn_tablero_finanzas_sin_saldo_banco;
        INSERT INTO res_caja VALUES (1, 'Tablero financiero con el saldo real: hecho');
    ELSE
        INSERT INTO res_caja VALUES (1, 'Tablero financiero con el saldo real: ya estaba');
    END IF;
    SELECT pr.prosecdef, pr.provolatile, pr.proacl INTO p FROM pg_proc pr WHERE pr.oid = 'fin.fn_tablero_finanzas_sin_saldo_banco()'::regprocedure;
    EXECUTE format($f$
        CREATE OR REPLACE FUNCTION fin.fn_tablero_finanzas()
         RETURNS jsonb
         LANGUAGE plpgsql
         %1$s %2$s
         SET search_path TO 'pg_catalog', 'public', 'extensions'
        AS $function$
        DECLARE t jsonb := fin.fn_tablero_finanzas_sin_saldo_banco(); v_hoy date := mae.fn_hoy(); v_b jsonb; v_tot numeric;
        BEGIN
            IF t IS NULL OR jsonb_typeof(t) <> 'object' OR NOT (t ? 'bancos') THEN RETURN t; END IF;
            -- 29/12/2026: la plata que hay de verdad (saldo del banco donde hay cartola); sin las cuentas internas de ajustes
            SELECT coalesce(jsonb_agg(jsonb_build_object('nombre', c.nombre, 'moneda', c.moneda, 'saldo', s.saldo,
                                                         'saldo_clp', CASE WHEN s.tc IS NULL THEN NULL ELSE round(s.saldo * s.tc) END)
                                      ORDER BY c.tipo, c.nombre), '[]'::jsonb),
                   coalesce(sum(round(s.saldo * s.tc)), 0)
              INTO v_b, v_tot
              FROM fin.cuenta_dinero c
             CROSS JOIN LATERAL (SELECT fin.fn_saldo_real_cuenta(c.id) AS saldo, fin.fn_tc_clp_o_null(c.moneda::text, v_hoy) AS tc) s
             WHERE c.activa AND c.eliminado_en IS NULL AND NOT c.de_ajuste;
            RETURN t || jsonb_build_object('bancos', v_b, 'disponible_clp', v_tot);
        END $function$
    $f$, CASE p.provolatile WHEN 'v' THEN 'VOLATILE' ELSE 'STABLE' END, CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END);
    REVOKE ALL ON FUNCTION fin.fn_tablero_finanzas() FROM PUBLIC;
    IF p.proacl IS NULL THEN GRANT EXECUTE ON FUNCTION fin.fn_tablero_finanzas() TO PUBLIC; END IF;
    FOR a IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
               FROM aclexplode(p.proacl) x WHERE x.privilege_type = 'EXECUTE' LOOP
        EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_tablero_finanzas() TO ' || a.rol;
    END LOOP;

    -- 2) Planificador de caja: donde toma el saldo de cada cuenta, pasa a tomar el real
    FOR f IN SELECT pr.oid FROM pg_proc pr JOIN pg_namespace n ON n.oid = pr.pronamespace
              WHERE n.nspname = 'fin' AND pr.prokind = 'f' AND pr.proname LIKE 'fn\_plan\_caja%' AND pr.prosrc LIKE '%fn_saldo_cuenta_dinero%' LOOP
        v_def := replace(pg_get_functiondef(f.oid), E'\r', '');
        v_veces := (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla);
        IF v_veces = 1 THEN
            EXECUTE replace(v_def, v_ancla, 'fin.fn_saldo_real_cuenta(c.id) AS saldo');
            INSERT INTO res_caja VALUES (2, 'Planificador de caja con el saldo real (' || f.oid::regprocedure || '): hecho');
            v_hecho := true;
        ELSE
            INSERT INTO res_caja VALUES (2, 'Planificador de caja: NO CAMBIADO en ' || f.oid::regprocedure || ' (la línea que busco aparece ' || v_veces || E' veces). Líneas con el saldo:\n'
                || coalesce((SELECT string_agg(btrim(x), E'\n') FROM regexp_split_to_table(v_def, E'\n') x WHERE x LIKE '%fn_saldo_cuenta_dinero%'), '(ninguna)'));
        END IF;
    END LOOP;
    IF NOT v_hecho AND NOT EXISTS (SELECT 1 FROM res_caja WHERE orden = 2) THEN
        IF EXISTS (SELECT 1 FROM pg_proc pr JOIN pg_namespace n ON n.oid = pr.pronamespace
                    WHERE n.nspname = 'fin' AND pr.proname LIKE 'fn\_plan\_caja%' AND pr.prosrc LIKE '%fn_saldo_real_cuenta%') THEN
            INSERT INTO res_caja VALUES (2, 'Planificador de caja con el saldo real: ya estaba');
        ELSE
            INSERT INTO res_caja VALUES (2, 'Planificador de caja: NO CAMBIADO, no encontré dónde toma el saldo de las cuentas');
        END IF;
    END IF;
END $mig$;

SELECT texto FROM (
    SELECT orden, 0 AS sub, texto FROM res_caja
    UNION ALL
    SELECT 3, row_number() OVER (ORDER BY c.tipo, c.nombre)::int,
           c.nombre || ' (' || c.moneda || CASE WHEN c.de_ajuste THEN ', de ajuste' ELSE '' END || '): sistema ' || fin.fn_saldo_cuenta_dinero(c.id, NULL)
           || ' · real ' || fin.fn_saldo_real_cuenta(c.id)
      FROM fin.cuenta_dinero c WHERE c.activa AND c.eliminado_en IS NULL
    UNION ALL
    SELECT 4, 0, 'CAJA HOY en pesos · antes (sistema, todas las cuentas): '
           || round(sum(fin.fn_saldo_cuenta_dinero(c.id, NULL) * fin.fn_tc_clp_o_null(c.moneda::text, mae.fn_hoy())))
           || ' · ahora (real): ' || round(sum(fin.fn_saldo_real_cuenta(c.id) * fin.fn_tc_clp_o_null(c.moneda::text, mae.fn_hoy())))
      FROM fin.cuenta_dinero c WHERE c.activa AND c.eliminado_en IS NULL
) q ORDER BY orden, sub;
