-- Bancos: mostrar el saldo real del banco según la cartola cargada.
-- No cambia web.version_base ni datos. Se puede correr más de una vez.
--
-- Pedido (29/12/2026): con las cartolas cargadas, la pantalla Bancos seguía diciendo «Sin cartola importada» y mostraba
-- solo el saldo según el sistema. La pantalla tomaba el saldo del banco de la columna «saldo» de la última línea, y la
-- cartola provisoria de Santander (y la de Vita) no trae saldo por línea.
--
-- Cómo queda: cuando la última línea no trae saldo, el saldo del banco es saldo inicial de la cuenta + todas las líneas
-- de cartola cargadas, a la fecha de la última línea. (Es la misma cuenta que se controló al cargar las cartolas del 29/12:
-- en las diez cuentas dio el saldo final del banco.)
--
-- Se hace sin tocar la función actual: fin.fn_cuentas_dinero pasa a llamarse fin.fn_cuentas_dinero_sin_saldo_banco y la
-- nueva fin.fn_cuentas_dinero la llama y completa cartola_saldo y cartola_fecha. Mismos permisos, mismo tipo de resultado.
-- Resultado esperado: «hecho» (o «ya estaba») y, por cuenta de banco, el saldo del banco que va a mostrar la pantalla.

DROP TABLE IF EXISTS pg_temp.res_bancos;
CREATE TEMP TABLE res_bancos (texto text);

DO $mig$
DECLARE p record; a record; v_tipo text; v_sec text; v_vol text; v_cfg text;
BEGIN
    IF to_regprocedure('fin.fn_cuentas_dinero_sin_saldo_banco()') IS NULL THEN
        SELECT pr.prorettype::regtype::text AS tipo, pr.prosecdef, pr.provolatile, pr.proconfig INTO p
          FROM pg_proc pr WHERE pr.oid = 'fin.fn_cuentas_dinero()'::regprocedure;
        IF p.tipo NOT IN ('json', 'jsonb') THEN
            RAISE EXCEPTION 'fin.fn_cuentas_dinero devuelve % y esperaba json o jsonb: no se cambió nada', p.tipo;
        END IF;
        ALTER FUNCTION fin.fn_cuentas_dinero() RENAME TO fn_cuentas_dinero_sin_saldo_banco;
        INSERT INTO res_bancos VALUES ('Función nueva sobre la anterior: hecho');
    ELSE
        INSERT INTO res_bancos VALUES ('Función nueva sobre la anterior: ya estaba');
    END IF;

    SELECT pr.prorettype::regtype::text AS tipo, pr.prosecdef, pr.provolatile, pr.proacl INTO p
      FROM pg_proc pr WHERE pr.oid = 'fin.fn_cuentas_dinero_sin_saldo_banco()'::regprocedure;
    v_tipo := p.tipo;
    v_sec := CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END;
    v_vol := CASE p.provolatile WHEN 'i' THEN 'STABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END;

    EXECUTE format($f$
        CREATE OR REPLACE FUNCTION fin.fn_cuentas_dinero()
         RETURNS %1$s
         LANGUAGE plpgsql
         %2$s %3$s
         SET search_path TO 'pg_catalog', 'public', 'extensions'
        AS $function$
        DECLARE v jsonb := fin.fn_cuentas_dinero_sin_saldo_banco()::jsonb;
        BEGIN
            IF jsonb_typeof(v) <> 'array' THEN RETURN v::%1$s; END IF;
            -- 29/12/2026: si la última línea de la cartola no trae saldo, el saldo del banco es saldo inicial + líneas cargadas
            RETURN (
                SELECT coalesce(jsonb_agg(
                           CASE WHEN x.c ->> 'tipo' = 'banco' AND x.c ->> 'cartola_saldo' IS NULL AND b.hasta IS NOT NULL
                                THEN x.c || jsonb_build_object('cartola_saldo', b.saldo, 'cartola_fecha', b.hasta)
                                ELSE x.c END ORDER BY x.ord), '[]'::jsonb)
                  FROM jsonb_array_elements(v) WITH ORDINALITY x(c, ord)
                  LEFT JOIN LATERAL (
                      SELECT max(l.fecha) AS hasta, cd.saldo_inicial + coalesce(sum(l.monto), 0) AS saldo
                        FROM fin.cuenta_dinero cd LEFT JOIN fin.cartola_linea l ON l.cuenta_dinero_id = cd.id
                       WHERE cd.id = (x.c ->> 'id')::bigint
                       GROUP BY cd.id, cd.saldo_inicial) b ON true
            )::%1$s;
        END $function$
    $f$, v_tipo, v_vol, v_sec);

    -- Mismos permisos que la función anterior
    REVOKE ALL ON FUNCTION fin.fn_cuentas_dinero() FROM PUBLIC;
    FOR a IN
        SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(x.grantee)) END AS rol
          FROM aclexplode(p.proacl) x WHERE x.privilege_type = 'EXECUTE'
    LOOP
        EXECUTE 'GRANT EXECUTE ON FUNCTION fin.fn_cuentas_dinero() TO ' || a.rol;
    END LOOP;
    IF p.proacl IS NULL THEN GRANT EXECUTE ON FUNCTION fin.fn_cuentas_dinero() TO PUBLIC; END IF;
END $mig$;

SELECT texto FROM res_bancos
UNION ALL
SELECT q.texto FROM (
    SELECT cd.nombre || ': banco ' || (cd.saldo_inicial + coalesce(sum(l.monto), 0)) || ' al ' || to_char(max(l.fecha), 'DD/MM/YYYY')
           || ' · sistema ' || fin.fn_saldo_cuenta_dinero(cd.id, NULL) AS texto
      FROM fin.cuenta_dinero cd JOIN fin.cartola_linea l ON l.cuenta_dinero_id = cd.id
     WHERE cd.eliminado_en IS NULL AND cd.tipo = 'banco'
     GROUP BY cd.id, cd.nombre, cd.saldo_inicial ORDER BY cd.nombre) q;
