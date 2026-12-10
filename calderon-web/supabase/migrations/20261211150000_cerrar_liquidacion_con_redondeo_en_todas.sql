-- Migración 458b · El control «haberes contra planilla» con margen de redondeo, en TODAS las funciones que lo tengan
-- No cambia web.version_base.
--
-- Después de la 458 seguía saliendo «Los haberes de la liquidación de sueldo suman 1.907.951 y la planilla 1.907.950:
-- tienen que dar lo mismo». Ese control puede estar en más de una función (la que cierra la liquidación llama a otras
-- por dentro). Esta migración busca todas las que comparan la diferencia contra 0 exacto y les pone el mismo margen de
-- redondeo del bono (fin.liq_bono_tolerancia, hoy 500).
-- No toca datos. Se puede correr más de una vez.
-- Resultado: una fila por función que tiene ese control, con «con_margen = true» en todas.

BEGIN;

CREATE TEMP TABLE _r458 (funcion text, que text) ON COMMIT DROP;

DO $do$
DECLARE f record; v text; v2 text;
BEGIN
    FOR f IN SELECT p.oid, p.oid::regprocedure::text AS nombre
               FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname IN ('fin', 'ops', 'web') AND p.prokind = 'f' AND p.prosrc LIKE '%tienen que dar lo mismo%' LOOP
        v := replace(pg_get_functiondef(f.oid), E'\r', '');
        -- la comparación exacta, con los espacios que tenga
        v2 := regexp_replace(v, $re$\(c\s*->>\s*'diferencia'\)::numeric\s*<>\s*0$re$,
                             $rp$abs((c ->> 'diferencia')::numeric) > ref.fn_parametro_num('fin.liq_bono_tolerancia', 10)$rp$, 'g');
        IF v2 <> v THEN
            EXECUTE v2;
            INSERT INTO _r458 VALUES (f.nombre, 'corregida ahora');
        ELSIF position('fin.liq_bono_tolerancia' IN v) > 0 THEN
            INSERT INTO _r458 VALUES (f.nombre, 'ya tenía el margen');
        ELSE
            INSERT INTO _r458 VALUES (f.nombre, 'NO se pudo corregir: compara de otra forma');
        END IF;
    END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT r.funcion, r.que,
       position('fin.liq_bono_tolerancia' IN pg_get_functiondef(r.funcion::regprocedure)) > 0 AS con_margen,
       ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) AS margen,
       (SELECT string_agg(btrim(x), ' ⏎ ') FROM regexp_split_to_table(pg_get_functiondef(r.funcion::regprocedure), E'\n') x WHERE x LIKE '%diferencia%') AS como_compara
  FROM _r458 r
UNION ALL
SELECT 'ninguna función tiene ese mensaje', NULL, NULL, NULL, NULL WHERE NOT EXISTS (SELECT 1 FROM _r458);

COMMIT;
