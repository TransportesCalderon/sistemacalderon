-- Viáticos · Los días del mes que todavía no pasaron se dan por trabajados (28/12/2026)
--
-- Pedido: la liquidación se cierra antes de fin de mes (el 25, el 26, el 28…). «Si cierro hoy, de acá a fin de mes
-- debo darlos por trabajados»: no se sabe si el chofer va a trabajar, pero se liquida igual.
--
-- Regla nueva, en el cálculo de días trabajados (fin.fn_dias_chofer):
--   · un día de HOY en adelante, dentro del mes en curso, cuenta como trabajado;
--   · los días que ya pasaron siguen saliendo de lo que pasó (viaje, operación o manejo);
--   · manda igual la baja del chofer (después de la baja no cobra) y lo que se corrija a mano.
-- Y en la corrección a mano (fin.fn_guardar_dia_trabajado): ahora deja corregir días que faltan del mes en curso,
-- para poder marcar de antemano un descanso o una licencia que ya se conoce.
--
-- Qué se ve: en el borrador del mes en curso, los días que faltan aparecen en verde con la nota «Todavía no pasó».
-- A medida que pasan, valen lo que pasó de verdad: por eso conviene «Preparar todas» el día que se cierra.
-- Una liquidación aprobada o pagada no cambia.
--
-- No toca datos. Se puede correr más de una vez. No cambia web.version_base.

CREATE OR REPLACE FUNCTION fin.fn_dia_por_venir(p_fecha date)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    -- De hoy al último día de este mes (hora de Mendoza, como el resto de los días trabajados)
    SELECT p_fecha >= (now() AT TIME ZONE 'America/Argentina/Mendoza')::date
       AND p_fecha <= (date_trunc('month', (now() AT TIME ZONE 'America/Argentina/Mendoza')::date) + interval '1 month - 1 day')::date
$function$;

DROP TABLE IF EXISTS _mig_dias;
CREATE TEMP TABLE _mig_dias (orden int, cambio text, resultado text);

DO $mig$
DECLARE
    f record; c record; v_def text; v_n int; v_puestos int;
BEGIN
    IF to_regprocedure('fin.fn_dias_chofer(bigint,date,date)') IS NULL OR to_regprocedure('fin.fn_guardar_dia_trabajado(bigint,date,boolean,text)') IS NULL THEN
        RAISE EXCEPTION 'Faltan fin.fn_dias_chofer o fin.fn_guardar_dia_trabajado. No se cambió nada.';
    END IF;
    -- Cada función se cambia entera o no se cambia: primero se controlan todos sus renglones, después se aplica.
    FOR f IN SELECT * FROM (VALUES
                 (1, 'fin.fn_dias_chofer(bigint,date,date)', 'fn_dia_por_venir', 'los días que faltan del mes cuentan como trabajados'),
                 (2, 'fin.fn_guardar_dia_trabajado(bigint,date,boolean,text)', 'Elegí un día de este mes', 'se pueden corregir a mano los días que faltan del mes')
             ) AS t(orden, fn, marca, cambio) ORDER BY 1
    LOOP
        v_def := replace(pg_get_functiondef(to_regprocedure(f.fn)), E'\r', '');
        IF position(f.marca IN v_def) > 0 THEN
            INSERT INTO _mig_dias VALUES (f.orden, f.cambio, 'ya estaba');
            CONTINUE;
        END IF;
        v_puestos := 0;
        FOR c IN SELECT * FROM (VALUES
                     (1, 1, $a$                ELSE coalesce(a.trabajado, via.fecha IS NOT NULL OR ope.fecha IS NOT NULL OR gps.fecha IS NOT NULL) END,$a$,
                            $n$                ELSE coalesce(a.trabajado, via.fecha IS NOT NULL OR ope.fecha IS NOT NULL OR gps.fecha IS NOT NULL OR fin.fn_dia_por_venir(d.fecha)) END,$n$),
                     (1, 2, $a$           (ch.fecha_egreso IS NULL OR d.fecha <= ch.fecha_egreso) AND (via.fecha IS NOT NULL OR ope.fecha IS NOT NULL OR gps.fecha IS NOT NULL),$a$,
                            $n$           (ch.fecha_egreso IS NULL OR d.fecha <= ch.fecha_egreso) AND (via.fecha IS NOT NULL OR ope.fecha IS NOT NULL OR gps.fecha IS NOT NULL OR fin.fn_dia_por_venir(d.fecha)),$n$),
                     (1, 3, $a$                               CASE WHEN gps.fecha IS NOT NULL THEN 'Manejó ' || round(gps.km) || ' km' END) END,$a$,
                            $n$                               CASE WHEN gps.fecha IS NOT NULL THEN 'Manejó ' || round(gps.km) || ' km' END, CASE WHEN fin.fn_dia_por_venir(d.fecha) THEN 'Todavía no pasó: se da por trabajado' END) END,$n$),
                     (2, 1, $a$    IF p_fecha IS NULL OR p_fecha > (now() AT TIME ZONE 'America/Argentina/Mendoza')::date THEN$a$,
                            $n$    IF p_fecha IS NULL OR p_fecha > (date_trunc('month', (now() AT TIME ZONE 'America/Argentina/Mendoza')::date) + interval '1 month - 1 day')::date THEN$n$),
                     (2, 2, $a$        RAISE EXCEPTION 'Elegí un día que ya pasó' USING ERRCODE = '22023';$a$,
                            $n$        RAISE EXCEPTION 'Elegí un día de este mes o de uno anterior' USING ERRCODE = '22023';$n$)
                 ) AS t(fn_orden, paso, ancla, nuevo) WHERE t.fn_orden = f.orden ORDER BY 2
        LOOP
            v_n := (length(v_def) - length(replace(v_def, c.ancla, ''))) / length(c.ancla);
            IF v_n <> 1 THEN
                RAISE EXCEPTION 'Cambio % (%), renglón %: el renglón esperado de % aparece % veces (tenía que ser 1). No se cambió nada.',
                    f.orden, f.cambio, c.paso, f.fn, v_n;
            END IF;
            v_def := replace(v_def, c.ancla, c.nuevo);
            v_puestos := v_puestos + 1;
        END LOOP;
        EXECUTE v_def;
        INSERT INTO _mig_dias VALUES (f.orden, f.cambio, 'puesto (' || v_puestos || ' renglones)');
    END LOOP;
END $mig$;

-- Permisos: es una función interna (la usan las otras); no hace falta que la web la llame.
REVOKE ALL ON FUNCTION fin.fn_dia_por_venir(date) FROM PUBLIC;
DO $mig$
DECLARE a record;
BEGIN
    FOR a IN SELECT DISTINCT x.grantee::regrole::text AS rol
               FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) x
              WHERE p.oid = 'fin.fn_dias_chofer(bigint,date,date)'::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> 0
    LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_dia_por_venir(date) TO %s', a.rol);
    END LOOP;
END $mig$;

NOTIFY pgrst, 'reload schema';

-- Resultado esperado: 2 renglones «puesto» (o «ya estaba») y «aplicada · hoy cuenta: true · ayer cuenta: false».
SELECT orden, cambio, resultado FROM _mig_dias
UNION ALL
SELECT 99, 'días que faltan del mes: aplicada',
       'hoy cuenta: ' || fin.fn_dia_por_venir((now() AT TIME ZONE 'America/Argentina/Mendoza')::date)
       || ' · ayer cuenta: ' || fin.fn_dia_por_venir((now() AT TIME ZONE 'America/Argentina/Mendoza')::date - 1)
ORDER BY 1;
