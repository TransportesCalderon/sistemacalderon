-- Migración 453 · Liquidación: el exceso de ralentí se descuenta en la liquidación de su mes
-- No cambia web.version_base. Necesita la 451 (liquidaciones en borrador al día).
--
-- Problema (10/12/2026): el cierre de ralentí de noviembre de un chofer (CR-000015, 2,8 L) no aparecía para descontar en
-- su liquidación de noviembre.
-- Causa: el ralentí entraba en la liquidación del período en que se HIZO el cierre. El ralentí de noviembre se cierra
-- cuando termina el mes (en diciembre), así que caía en la liquidación de diciembre, no en la de noviembre.
--
-- Qué cambia:
--   · El cierre de ralentí de un mes se descuenta en la liquidación de ESE mes (ralentí de noviembre → liquidación de
--     noviembre). Si esa liquidación ya estaba cerrada o pagada cuando se hizo el cierre, pasa a la del mes siguiente
--     (no se pierde).
--   · Vale para el ralentí de noviembre 2026 en adelante (parámetro fin.liq_ralenti_por_mes_desde). Lo anterior sigue
--     como estaba, para no mover lo ya liquidado.
--   · Las liquidaciones en borrador se ponen al día solas cuando se hace o se anula un cierre de ralentí.
-- El cierre de ralentí no se toca (litros, precio, importe). Al correrla pone al día los borradores de hoy (solo ese renglón).
-- No activa RLS. Se puede correr más de una vez.
-- Resultado esperado: «migración 453 aplicada | resumen_por_mes = true | borradores_puestos_al_dia = N».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_liq_poner_al_dia(bigint,date,boolean)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 451 (liquidaciones en borrador al día): correrla primero';
    END IF;
    IF to_regclass('fue.cierre_ralenti') IS NULL THEN RAISE EXCEPTION 'Faltan los cierres de ralentí: avisar antes de seguir'; END IF;
END $do$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fin.liq_ralenti_por_mes_desde', '"2026-11-01"'::jsonb,
       'Migración 453 · Desde qué mes el exceso de ralentí se descuenta en la liquidación de su mes (antes: en la del período en que se hizo el cierre).'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.liq_ralenti_por_mes_desde');

-- ¿Este cierre de ralentí se descuenta en este período?
CREATE OR REPLACE FUNCTION fin.fn_ralenti_en_periodo(p_chofer bigint, p_mes date, p_creado timestamptz, p_periodo date, p_desde timestamptz, p_hasta timestamptz)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT CASE
        WHEN date_trunc('month', p_mes)::date < coalesce((SELECT (valor #>> '{}')::date FROM ref.parametro WHERE codigo = 'fin.liq_ralenti_por_mes_desde' AND eliminado_en IS NULL), 'infinity'::date)
            THEN p_creado >= p_desde AND p_creado < p_hasta
        -- la liquidación de su mes; si ya estaba cerrada cuando se hizo el cierre, la siguiente
        WHEN EXISTS (SELECT 1 FROM fin.liquidacion_mensual l
                      WHERE l.chofer_id = p_chofer AND l.periodo = date_trunc('month', p_mes)::date AND l.estado IN ('aprobada', 'pagada')
                        AND l.eliminado_en IS NULL AND l.aprobada_en IS NOT NULL AND l.aprobada_en < p_creado)
            THEN p_periodo = (date_trunc('month', p_mes) + interval '1 month')::date
        ELSE p_periodo = date_trunc('month', p_mes)::date
    END
$function$;

-- El resumen para liquidar (parche con ancla de una línea)
DO $do$
DECLARE v text;
    a constant text := $a$AND k.creado_en >= v_desde AND k.creado_en < v_hasta$a$;
    n constant text := $n$AND fin.fn_ralenti_en_periodo(k.chofer_id, k.mes, k.creado_en, v_per, v_desde, v_hasta)$n$;
BEGIN
    v := replace(pg_get_functiondef('fin.fn_resumen_liquidacion(date)'::regprocedure), E'\r', '');
    IF position('fin.fn_ralenti_en_periodo(k.chofer_id' IN v) = 0 THEN
        IF (length(v) - length(replace(v, a, ''))) / length(a) <> 1 THEN
            RAISE EXCEPTION 'Migración 453: fin.fn_resumen_liquidacion no es la que esperaba (ralentí por fecha del cierre): avisar antes de seguir';
        END IF;
        EXECUTE replace(v, a, n);
    END IF;
END $do$;

-- El ralentí de UN chofer para un período (la misma cuenta que el resumen) y ponerlo al día en los borradores
CREATE OR REPLACE FUNCTION fin.fn_liq_ralenti_de(p_chofer bigint, p_periodo date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    WITH per AS (SELECT date_trunc('month', p_periodo)::date AS v_per),
    r AS (SELECT per.v_per, x.hasta, x.desde::timestamp AT TIME ZONE 'America/Argentina/Mendoza' AS v_desde,
                 (x.hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Mendoza' AS v_hasta
            FROM per, LATERAL fin.fn_rango_periodo(per.v_per) x)
    SELECT jsonb_build_object('litros', round(sum(k.exceso_l), 2),
                              'importe', round(sum(ops.fn_a_moneda_base(k.importe, k.moneda, r.hasta)), 2),
                              'cierres', string_agg(k.numero || ' (' || to_char(k.mes, 'MM/YYYY') || ')', ', '))
      FROM fue.cierre_ralenti k, r
     WHERE k.chofer_id = p_chofer AND k.estado = 'cerrado' AND k.eliminado_en IS NULL AND coalesce(k.importe, 0) > 0
       AND fin.fn_ralenti_en_periodo(k.chofer_id, k.mes, k.creado_en, r.v_per, r.v_desde, r.v_hasta)
$function$;

CREATE OR REPLACE FUNCTION fin.fn_liq_poner_al_dia_ralenti(p_chofer bigint, p_desde date)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE l record; c jsonb; v_imp numeric; v_hoy numeric; v_n integer := 0;
BEGIN
    FOR l IN SELECT x.id, x.periodo FROM fin.liquidacion_mensual x
              WHERE x.chofer_id = p_chofer AND x.estado = 'borrador' AND x.eliminado_en IS NULL
                AND x.periodo >= date_trunc('month', coalesce(p_desde, '-infinity'::date))::date
              ORDER BY x.periodo FOR UPDATE LOOP
        c := fin.fn_liq_ralenti_de(p_chofer, l.periodo);
        v_imp := coalesce((c ->> 'importe')::numeric, 0);
        SELECT coalesce(sum(g.importe), 0) INTO v_hoy FROM fin.liquidacion_renglon g
         WHERE g.liquidacion_id = l.id AND g.origen = 'sistema' AND g.codigo = 'RALENTI' AND g.eliminado_en IS NULL;
        CONTINUE WHEN round(v_imp, 2) = round(v_hoy, 2);
        PERFORM set_config('fin.liq_fn', '1', true);
        UPDATE fin.liquidacion_renglon SET eliminado_en = now()
         WHERE liquidacion_id = l.id AND origen = 'sistema' AND codigo = 'RALENTI' AND eliminado_en IS NULL;
        PERFORM fin.fn_liq_renglon(l.id, 'sistema', 'RALENTI',
            format('Exceso de ralentí (%s L · %s)', c ->> 'litros', coalesce(c ->> 'cierres', '')),
            'descuento', (c ->> 'litros')::numeric, NULL, v_imp, jsonb_build_object('cierres', c ->> 'cierres'), 61);
        PERFORM fin.fn_liq_totales(l.id);
        v_n := v_n + 1;
    END LOOP;
    RETURN v_n;
END $function$;

CREATE OR REPLACE FUNCTION fin.tg_ralenti_pone_al_dia_liquidacion()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    BEGIN
        PERFORM fin.fn_liq_poner_al_dia_ralenti(NEW.chofer_id, date_trunc('month', NEW.mes)::date);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'No se pudo poner al día el ralentí en la liquidación del chofer %: %', NEW.chofer_id, SQLERRM;
    END;
    RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS tg_95_liquidacion_al_dia ON fue.cierre_ralenti;
CREATE TRIGGER tg_95_liquidacion_al_dia AFTER INSERT OR UPDATE ON fue.cierre_ralenti
    FOR EACH ROW EXECUTE FUNCTION fin.tg_ralenti_pone_al_dia_liquidacion();

-- Permisos: la regla, como el resumen; lo demás es interno
DO $g$
DECLARE r record;
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_ralenti_en_periodo(bigint, date, timestamptz, date, timestamptz, timestamptz), fin.fn_liq_ralenti_de(bigint, date),
                           fin.fn_liq_poner_al_dia_ralenti(bigint, date), fin.tg_ralenti_pone_al_dia_liquidacion() FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
               FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.oid = 'fin.fn_resumen_liquidacion(date)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_ralenti_en_periodo(bigint, date, timestamptz, date, timestamptz, timestamptz) TO %s', r.rol);
    END LOOP;
END $g$;

-- Control y puesta al día de los borradores de hoy
CREATE TEMP TABLE _c453 (n integer) ON COMMIT DROP;
DO $t$
DECLARE p date; r record; v_dist integer; v_n integer := 0;
BEGIN
    FOR p IN SELECT DISTINCT l.periodo FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL LOOP
        SELECT count(*) INTO v_dist
          FROM jsonb_array_elements(fin.fn_resumen_liquidacion(p) -> 'choferes') x
         WHERE coalesce((x.value ->> 'ralenti_importe')::numeric, 0)
               <> coalesce((fin.fn_liq_ralenti_de((x.value ->> 'chofer_id')::bigint, p) ->> 'importe')::numeric, 0);
        IF v_dist > 0 THEN
            RAISE EXCEPTION 'Migración 453: la cuenta del ralentí por chofer no coincide con el resumen en % (% choferes): avisar antes de seguir', to_char(p, 'MM/YYYY'), v_dist;
        END IF;
        FOR r IN SELECT DISTINCT l.chofer_id FROM fin.liquidacion_mensual l WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL AND l.periodo = p LOOP
            v_n := v_n + fin.fn_liq_poner_al_dia_ralenti(r.chofer_id, p);
        END LOOP;
    END LOOP;
    INSERT INTO _c453 VALUES (v_n);
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 453 aplicada' AS resultado,
       position('fin.fn_ralenti_en_periodo(k.chofer_id' IN pg_get_functiondef('fin.fn_resumen_liquidacion(date)'::regprocedure)) > 0 AS resumen_por_mes,
       (SELECT n FROM _c453) AS borradores_puestos_al_dia;

COMMIT;
