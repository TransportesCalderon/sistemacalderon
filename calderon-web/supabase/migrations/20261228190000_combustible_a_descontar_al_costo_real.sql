-- Liquidación · El combustible a descontar se valoriza al costo real de las cargas del viaje (28/12/2026)
--
-- Pedido: «por una cuestión legal no podemos descontar el precio del combustible que la Gerencia quiera, debe ser el
-- del costo real […] cada faltante tome el costo que efectivamente pagó la empresa (carga del cierre de viaje)».
-- Deja sin efecto, para el combustible por viaje, el precio fijo de la migración 449 (CLP 1.520 por litro).
--
-- Costo real de un cierre de viaje = lo que la empresa pagó por las cargas de ese viaje (las posteriores a la carga
-- de salida, hasta la de llegada inclusive), dividido los litros de esas cargas: promedio ponderado, en moneda base.
--   · No cuentan las cargas anuladas, las del equipo de frío ni las que no tienen importe.
--   · Si el viaje no tiene ninguna carga con importe, se usa el promedio de lo pagado en el mes de la llegada
--     (fue.fn_precio_promedio_mes). Si tampoco hay, el cierre queda «sin precio» y la liquidación lo avisa.
--   · Descuento de cada cierre = litros a cargo × ese precio, redondeado a 2 decimales.
--
-- Qué cambia: las tres cuentas que valorizaban con el precio de Gerencia (resumen de la liquidación, puesta al día de
-- los borradores y la lista «Combustible a descontar, por viaje»). Al correrla, pone al día los borradores.
-- Qué NO cambia: los litros de cada cierre, las liquidaciones aprobadas o pagadas, y el exceso de ralentí (que sigue
-- con el precio de su cierre; ver la nota al pie). No cambia web.version_base. Se puede correr más de una vez.

-- 1 · El costo real de un cierre
CREATE OR REPLACE FUNCTION fin.fn_cierre_costo_real(p_cierre bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE cv record; v_l numeric; v_i numeric; v_n integer; v_cargas jsonb; v_precio numeric; v_mes date;
BEGIN
    SELECT c.id, c.camion_id, c.carga_salida_id, c.carga_llegada_id, c.salida_ts, c.llegada_ts INTO cv FROM fue.cierre_viaje c WHERE c.id = p_cierre;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT sum(k.litros), sum(k.importe_moneda_base), count(*)::integer,
           jsonb_agg(jsonb_build_object('id', k.id, 'fecha', (k.fecha_hora AT TIME ZONE 'America/Argentina/Mendoza')::date,
                                        'litros', k.litros, 'importe', k.importe_moneda_base,
                                        'precio', round(k.importe_moneda_base / k.litros, 2)) ORDER BY k.fecha_hora)
      INTO v_l, v_i, v_n, v_cargas
      FROM fue.carga_combustible k
     WHERE k.camion_id = cv.camion_id AND k.eliminado_en IS NULL AND k.estado_validacion <> 'anulada'
       AND k.tanque_reefer_id IS NULL AND k.litros > 0 AND k.importe_moneda_base > 0
       AND k.id IS DISTINCT FROM cv.carga_salida_id
       AND ((k.fecha_hora > cv.salida_ts AND k.fecha_hora <= cv.llegada_ts) OR k.id = cv.carga_llegada_id);
    IF coalesce(v_l, 0) > 0 THEN
        v_precio := round(v_i / v_l, 2);
        RETURN jsonb_build_object('precio', v_precio, 'fuente', 'cargas', 'litros', v_l, 'importe', v_i, 'cargas', v_cargas,
            'texto', format('Costo real: %s por litro · %s carga%s del viaje (%s L por %s)',
                            translate(to_char(v_precio, 'FM999,999,990.00'), ',.', '.,'), v_n, CASE WHEN v_n = 1 THEN '' ELSE 's' END,
                            translate(to_char(v_l, 'FM999,999,990.00'), ',.', '.,'), translate(to_char(round(v_i), 'FM999,999,999,990'), ',', '.')));
    END IF;
    -- Sin cargas con importe en el viaje: el promedio de lo pagado ese mes
    v_mes := date_trunc('month', (cv.llegada_ts AT TIME ZONE 'America/Argentina/Mendoza')::date)::date;
    v_precio := round(fue.fn_precio_promedio_mes(v_mes), 2);
    IF coalesce(v_precio, 0) > 0 THEN
        RETURN jsonb_build_object('precio', v_precio, 'fuente', 'promedio_mes', 'cargas', '[]'::jsonb,
            'texto', format('Costo real: %s por litro · promedio de las cargas de %s (el viaje no tiene cargas con importe)',
                            translate(to_char(v_precio, 'FM999,999,990.00'), ',.', '.,'), to_char(v_mes, 'MM/YYYY')));
    END IF;
    RETURN jsonb_build_object('precio', NULL, 'fuente', NULL, 'cargas', '[]'::jsonb,
                              'texto', 'Sin costo: el viaje no tiene cargas con importe y no hay promedio del mes');
END $function$;

CREATE OR REPLACE FUNCTION fin.fn_cierre_precio_litro(p_cierre bigint)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT (fin.fn_cierre_costo_real(p_cierre) ->> 'precio')::numeric
$function$;

REVOKE ALL ON FUNCTION fin.fn_cierre_costo_real(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION fin.fn_cierre_precio_litro(bigint) FROM PUBLIC;

-- 2 · Cómo están hoy los borradores (para mostrar el antes y el después)
DROP TABLE IF EXISTS _mig_costo;
CREATE TEMP TABLE _mig_costo AS
SELECT l.id, l.numero, l.chofer_id, l.periodo,
       (SELECT sum(g.importe) FROM fin.liquidacion_renglon g
         WHERE g.liquidacion_id = l.id AND g.origen = 'sistema' AND g.codigo = 'COMBUSTIBLE' AND g.eliminado_en IS NULL) AS antes
  FROM fin.liquidacion_mensual l
 WHERE l.estado = 'borrador' AND l.eliminado_en IS NULL;

DROP TABLE IF EXISTS _mig_costo_cambios;
CREATE TEMP TABLE _mig_costo_cambios (orden int, cambio text, resultado text);

-- 3 · Las tres cuentas pasan del precio de Gerencia al costo real del cierre
DO $mig$
DECLARE
    f record; c record; v_def text; v_n int; v_puestos int;
BEGIN
    FOR f IN SELECT * FROM (VALUES
                 (1, 'fin.fn_resumen_liquidacion(date)', 'el resumen de la liquidación', true),
                 (2, 'fin.fn_liq_combustible_de(bigint,date)', 'la puesta al día de los borradores', true),
                 (3, 'fin.fn_combustible_de_liquidacion(bigint)', 'la lista por viaje (con el precio de cada cierre)', true),
                 (4, 'fin.fn_liq_poner_al_dia(bigint,date,boolean)', 'el aviso de cierre sin precio', false)
             ) AS t(orden, fn, cambio, obligatorio) ORDER BY 1
    LOOP
        IF to_regprocedure(f.fn) IS NULL THEN
            IF f.obligatorio THEN RAISE EXCEPTION 'Falta %. No se cambió nada.', f.fn; END IF;
            INSERT INTO _mig_costo_cambios VALUES (f.orden, f.cambio, 'NO se pudo poner (falta la función)');
            CONTINUE;
        END IF;
        v_def := replace(pg_get_functiondef(to_regprocedure(f.fn)), E'\r', '');
        IF position(CASE WHEN f.orden = 4 THEN 'no tiene cargas con importe' ELSE 'fn_cierre_precio_litro' END IN v_def) > 0 THEN
            INSERT INTO _mig_costo_cambios VALUES (f.orden, f.cambio, 'ya estaba');
            CONTINUE;
        END IF;
        v_puestos := 0;
        FOR c IN SELECT * FROM (VALUES
                     (1, 1, $a$               round(sum(c.imputable_total_l * fin.fn_liq_precio_combustible(v_per)), 2) AS importe,$a$,
                            $n$               round(sum(round(c.imputable_total_l * fin.fn_cierre_precio_litro(c.id), 2)), 2) AS importe,$n$),
                     (1, 2, $a$               bool_or(fin.fn_liq_precio_combustible(v_per) IS NULL) AS sin_precio,$a$,
                            $n$               bool_or(fin.fn_cierre_precio_litro(c.id) IS NULL) AS sin_precio,$n$),
                     (2, 1, $a$                              'importe', round(sum(c.imputable_total_l * fin.fn_liq_precio_combustible(r.v_per)), 2),$a$,
                            $n$                              'importe', round(sum(round(c.imputable_total_l * fin.fn_cierre_precio_litro(c.id), 2)), 2),$n$),
                     (2, 2, $a$                              'sin_precio', coalesce(bool_or(fin.fn_liq_precio_combustible(r.v_per) IS NULL), false),$a$,
                            $n$                              'sin_precio', coalesce(bool_or(fin.fn_cierre_precio_litro(c.id) IS NULL), false),$n$),
                     (3, 1, $a$               'importe', round(c.imputable_total_l * fin.fn_liq_precio_combustible(l.periodo), 2),$a$,
                            $n$               'importe', round(c.imputable_total_l * fin.fn_cierre_precio_litro(c.id), 2), 'precio', fin.fn_cierre_precio_litro(c.id), 'costo', fin.fn_cierre_costo_real(c.id),$n$),
                     (4, 1, $a$                v_avisos := v_avisos || to_jsonb('Falta el precio del combustible a descontar: lo carga Gerencia en Administración › Liquidaciones'::text);$a$,
                            $n$                v_avisos := v_avisos || to_jsonb('Combustible a descontar sin precio: algún cierre de viaje no tiene cargas con importe y no hay promedio del mes para saber el costo real'::text);$n$)
                 ) AS t(fn_orden, paso, ancla, nuevo) WHERE t.fn_orden = f.orden ORDER BY 2
        LOOP
            v_n := (length(v_def) - length(replace(v_def, c.ancla, ''))) / length(c.ancla);
            IF v_n <> 1 THEN
                IF f.obligatorio THEN
                    RAISE EXCEPTION 'Cambio % (%), renglón %: el renglón esperado de % aparece % veces (tenía que ser 1). No se cambió nada.',
                        f.orden, f.cambio, c.paso, f.fn, v_n;
                END IF;
                v_puestos := -1; EXIT;
            END IF;
            v_def := replace(v_def, c.ancla, c.nuevo);
            v_puestos := v_puestos + 1;
        END LOOP;
        IF v_puestos < 0 THEN
            INSERT INTO _mig_costo_cambios VALUES (f.orden, f.cambio, 'NO se pudo poner (lo demás funciona igual)');
        ELSE
            EXECUTE v_def;
            INSERT INTO _mig_costo_cambios VALUES (f.orden, f.cambio, 'puesto (' || v_puestos || ' renglones)');
        END IF;
    END LOOP;
END $mig$;

-- 4 · Los borradores quedan al día con el costo real
DO $mig$
DECLARE c record;
BEGIN
    FOR c IN SELECT m.chofer_id, min(m.periodo) AS desde FROM _mig_costo m GROUP BY m.chofer_id LOOP
        PERFORM fin.fn_liq_poner_al_dia(c.chofer_id, c.desde, true);
    END LOOP;
END $mig$;

NOTIFY pgrst, 'reload schema';

-- Resultado: primero los cambios (3 «puesto» obligatorios y 1 opcional), después cada liquidación en borrador que tiene
-- combustible a descontar, con el importe de antes (precio de Gerencia) y el de ahora (costo real).
SELECT * FROM (
    SELECT 0 AS orden, 'cambio ' || orden || ' · ' || cambio AS que, resultado AS detalle, NULL::numeric AS antes, NULL::numeric AS ahora, NULL::numeric AS diferencia
      FROM _mig_costo_cambios
    UNION ALL
    SELECT 1, m.numero || ' · ' || ops.fn_nombre_chofer(m.chofer_id),
           (SELECT g.descripcion FROM fin.liquidacion_renglon g WHERE g.liquidacion_id = m.id AND g.origen = 'sistema' AND g.codigo = 'COMBUSTIBLE' AND g.eliminado_en IS NULL LIMIT 1),
           m.antes, x.ahora, coalesce(x.ahora, 0) - coalesce(m.antes, 0)
      FROM _mig_costo m
      CROSS JOIN LATERAL (SELECT sum(g.importe) AS ahora FROM fin.liquidacion_renglon g
                           WHERE g.liquidacion_id = m.id AND g.origen = 'sistema' AND g.codigo = 'COMBUSTIBLE' AND g.eliminado_en IS NULL) x
     WHERE m.antes IS NOT NULL OR x.ahora IS NOT NULL
    UNION ALL
    SELECT 2, 'TOTAL de los borradores', NULL, sum(m.antes),
           (SELECT sum(g.importe) FROM fin.liquidacion_renglon g JOIN _mig_costo z ON z.id = g.liquidacion_id
             WHERE g.origen = 'sistema' AND g.codigo = 'COMBUSTIBLE' AND g.eliminado_en IS NULL), NULL
      FROM _mig_costo m
) t ORDER BY orden, que;

-- Nota · El exceso de ralentí sigue valorizado con el precio que quedó en su cierre. Desde la migración 471 (15/12) ese
-- precio es el que fija Gerencia. Si la misma razón legal vale para el ralentí, hay que volverlo al promedio de lo
-- pagado en el mes: se hace aparte, cuando lo confirmen.
