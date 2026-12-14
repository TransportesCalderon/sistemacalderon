-- Migración 469 · Liquidación: cuando el bono de Colaboradores ya descontó los fondos por rendir
-- No cambia web.version_base. Usa lo que ya hay del bono de sueldo (paso 2) y de la transferencia (paso 3).
--
-- Pedido (14/12/2026): a veces (por ejemplo en un finiquito) el estudio descuenta en el bono de sueldo los fondos por
-- rendir del chofer. El líquido del bono ya viene con ese descuento, y después el sistema volvía a restar el
-- «Fondo fijo sin rendir»: el fondo se descontaba dos veces.
-- Caso: líquido del bono 279.418 (ya con 123.000 de fondos por rendir) − fondo del sistema 123.098 = 156.320.
-- Lo correcto: 279.418 + 123.000 − 123.098 = 279.320.
--
-- Qué cambia:
--   · El bono guarda un dato más: «de los otros descuentos, cuánto es fondos por rendir» (col_fondo_descontado).
--   · «A transferir» = líquido del bono + ese monto − descuentos del sistema + reintegros. Así el fondo se descuenta una
--     sola vez, por el número del sistema. Vale en la liquidación, en la lista, en «Sueldos a pagar» y en el plan de caja.
--   · Se carga a mano en «Corregir» del bono, o solo al cargar el PDF del estudio (lee los renglones que dicen «fondo»).
--   · Si el estudio descontó más que el fondo que tiene el sistema, avisa (la diferencia se le devuelve).
--   · No puede ser más que los «otros descuentos» del bono. Si se quita el bono, se borra.
-- Las liquidaciones cerradas o pagadas no cambian. No toca datos. No activa RLS. Se puede correr más de una vez.
-- Resultado: «migración 469 aplicada» y qué parches quedaron puestos (los dos últimos son opcionales).

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_calculo_legal(bigint)') IS NULL OR to_regprocedure('fin.fn_guardar_bono_colaboradores(bigint,jsonb)') IS NULL
       OR to_regprocedure('fin.fn_liquidaciones(date)') IS NULL OR to_regprocedure('fin.fn_liquidacion_json(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Migración 469: faltan las funciones del bono de sueldo (fn_calculo_legal, fn_guardar_bono_colaboradores, fn_liquidaciones, fn_liquidacion_json): avisar antes de seguir';
    END IF;
END $do$;

ALTER TABLE fin.liquidacion_legal ADD COLUMN IF NOT EXISTS col_fondo_descontado numeric;
COMMENT ON COLUMN fin.liquidacion_legal.col_fondo_descontado IS 'Migración 469 · De los otros descuentos del bono de Colaboradores, cuánto es fondos por rendir del chofer (ya descontado en el líquido del bono).';

-- La regla del dato: sin bono no hay nada; nunca más que los otros descuentos
CREATE OR REPLACE FUNCTION fin.tg_bono_fondo_descontado()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    IF NEW.col_liquido IS NULL OR coalesce(NEW.col_fondo_descontado, 0) = 0 THEN
        NEW.col_fondo_descontado := NULL;
    ELSIF NEW.col_fondo_descontado < 0 OR NEW.col_fondo_descontado > coalesce(NEW.col_otros_descuentos, 0) THEN
        RAISE EXCEPTION 'Los fondos por rendir que descontó el bono (%) no pueden ser más que los otros descuentos del bono (%)',
            translate(to_char(NEW.col_fondo_descontado, 'FM999G999G990'), ',', '.'), translate(to_char(coalesce(NEW.col_otros_descuentos, 0), 'FM999G999G990'), ',', '.')
            USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS tg_09_fondo_descontado ON fin.liquidacion_legal;
CREATE TRIGGER tg_09_fondo_descontado BEFORE INSERT OR UPDATE ON fin.liquidacion_legal
    FOR EACH ROW EXECUTE FUNCTION fin.tg_bono_fondo_descontado();

-- Del bono leído del PDF: los descuentos varios que dicen «fondo» (nunca más que el total de otros descuentos)
CREATE OR REPLACE FUNCTION fin.fn_bono_fondo_de(b jsonb)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE
AS $function$
DECLARE v numeric;
BEGIN
    SELECT coalesce(sum(abs((x ->> 'importe')::numeric)), 0) INTO v
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b -> 'conceptos') = 'array' THEN b -> 'conceptos' ELSE '[]'::jsonb END) x
     WHERE x ->> 'seccion' = 'varios' AND x ->> 'nombre' ~* 'fondo' AND (x ->> 'importe') ~ '^-?[0-9]+(\.[0-9]+)?$';
    RETURN least(v, greatest(coalesce(nullif(b ->> 'otros_descuentos', '')::numeric, 0), 0));
EXCEPTION WHEN OTHERS THEN
    RETURN 0;
END $function$;
REVOKE ALL ON FUNCTION fin.fn_bono_fondo_de(jsonb), fin.tg_bono_fondo_descontado() FROM PUBLIC;

-- Los parches: cada uno cambia una sola línea de una función que ya existe
CREATE TEMP TABLE _p469 (orden integer, funcion text, que text, puesto boolean) ON COMMIT DROP;
DO $do$
DECLARE r record; v text; n integer;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        (1, 'fin.fn_calculo_legal(bigint)', 'a transferir suma lo que el bono ya descontó del fondo', true, 'col_fondo_descontado, 0); IF',
         $a$v_pagar := g.col_liquido - l.descuentos + v_reint;$a$,
         $n$v_pagar := g.col_liquido - l.descuentos + v_reint + coalesce(g.col_fondo_descontado, 0); IF coalesce(g.col_fondo_descontado, 0) > coalesce((SELECT sum(r9.importe) FROM fin.liquidacion_renglon r9 WHERE r9.liquidacion_id = p_liq AND r9.codigo = 'FONDO' AND r9.tipo = 'descuento' AND r9.eliminado_en IS NULL), 0) + ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) THEN v_avisos := v_avisos || to_jsonb(format('El bono ya descontó %s de fondos por rendir y el fondo del sistema es %s: la diferencia se le devuelve en la transferencia. Revisalo', translate(to_char(g.col_fondo_descontado, 'FM999G999G990'), ',', '.'), translate(to_char(coalesce((SELECT sum(r9.importe) FROM fin.liquidacion_renglon r9 WHERE r9.liquidacion_id = p_liq AND r9.codigo = 'FONDO' AND r9.tipo = 'descuento' AND r9.eliminado_en IS NULL), 0), 'FM999G999G990'), ',', '.'))); END IF;$n$),
        (2, 'fin.fn_calculo_legal(bigint)', 'la liquidación dice cuánto descontó el bono', true, $m$'fondo_ya_descontado'$m$,
         $a$'otros_descuentos', l.descuentos, 'a_pagar', v_pagar, 'a_pagar_letras', fin.fn_monto_en_letras(v_pagar),$a$,
         $n$'fondo_ya_descontado', coalesce(g.col_fondo_descontado, 0), 'otros_descuentos', l.descuentos, 'a_pagar', v_pagar, 'a_pagar_letras', fin.fn_monto_en_letras(v_pagar),$n$),
        (3, 'fin.fn_liquidaciones(date)', 'la lista y «Sueldos a pagar»', true, 'g.col_fondo_descontado',
         $a$WHEN g.col_liquido IS NOT NULL THEN g.col_liquido - l.descuentos + coalesce(ri.importe, 0) END)$a$,
         $n$WHEN g.col_liquido IS NOT NULL THEN g.col_liquido + coalesce(g.col_fondo_descontado, 0) - l.descuentos + coalesce(ri.importe, 0) END)$n$),
        (4, 'fin.fn_liquidacion_json(bigint)', 'el bono muestra el dato', true, $m$'fondo_descontado'$m$,
         $a$'otros_descuentos', g.col_otros_descuentos, 'liquido', g.col_liquido,$a$,
         $n$'otros_descuentos', g.col_otros_descuentos, 'fondo_descontado', g.col_fondo_descontado, 'liquido', g.col_liquido,$n$),
        (5, 'fin.fn_guardar_bono_colaboradores(bigint,jsonb)', 'el bono guarda el dato', true, 'col_fondo_descontado',
         $a$col_pdf_ruta = coalesce(v_ruta, col_pdf_ruta), col_cargado_en = now(), calculo = NULL$a$,
         $n$col_pdf_ruta = coalesce(v_ruta, col_pdf_ruta), col_cargado_en = now(), calculo = NULL, col_fondo_descontado = CASE WHEN p_datos ? 'fondo_descontado' THEN nullif(round(nullif(regexp_replace(coalesce(p_datos ->> 'fondo_descontado', ''), '[^0-9.]', '', 'g'), '')::numeric), 0) ELSE col_fondo_descontado END$n$),
        (6, 'fin.fn_bonos_cruzar(jsonb)', 'opcional: el PDF del estudio lo completa solo', false, 'fin.fn_bono_fondo_de(b)',
         $a$'salud', b -> 'salud', 'cesantia', b -> 'cesantia', 'impuesto', b -> 'impuesto', 'otros_descuentos', b -> 'otros_descuentos',$a$,
         $n$'salud', b -> 'salud', 'cesantia', b -> 'cesantia', 'impuesto', b -> 'impuesto', 'otros_descuentos', b -> 'otros_descuentos', 'fondo_descontado', fin.fn_bono_fondo_de(b),$n$),
        (7, 'fin.fn_plan_caja_calcular(jsonb)', 'opcional: el plan de caja', false, 'col_fondo_descontado',
         $a$THEN (to_jsonb(g) ->> 'col_liquido')::numeric - l.descuentos$a$,
         $n$THEN (to_jsonb(g) ->> 'col_liquido')::numeric + coalesce((to_jsonb(g) ->> 'col_fondo_descontado')::numeric, 0) - l.descuentos$n$)
      ) AS t(orden, funcion, que, obligatorio, marca, ancla, nuevo) ORDER BY 1 LOOP
        IF to_regprocedure(r.funcion) IS NULL THEN
            IF r.obligatorio THEN RAISE EXCEPTION 'Migración 469: no existe % (cambio %: %): avisar antes de seguir', r.funcion, r.orden, r.que; END IF;
            INSERT INTO _p469 VALUES (r.orden, r.funcion, r.que, false); CONTINUE;
        END IF;
        v := replace(pg_get_functiondef(to_regprocedure(r.funcion)), E'\r', '');
        IF position(r.marca IN v) > 0 THEN
            INSERT INTO _p469 VALUES (r.orden, r.funcion, r.que, true); CONTINUE;   -- ya estaba puesto
        END IF;
        n := (length(v) - length(replace(v, r.ancla, ''))) / length(r.ancla);
        IF n <> 1 THEN
            IF r.obligatorio THEN
                RAISE EXCEPTION 'Migración 469: % no es la que esperaba (cambio % de 7: %; la línea aparece % veces): avisar antes de seguir', r.funcion, r.orden, r.que, n;
            END IF;
            INSERT INTO _p469 VALUES (r.orden, r.funcion, r.que, false); CONTINUE;
        END IF;
        EXECUTE replace(v, r.ancla, r.nuevo);
        INSERT INTO _p469 VALUES (r.orden, r.funcion, r.que, true);
    END LOOP;
END $do$;

-- Control (no guarda nada): las liquidaciones en borrador se siguen pudiendo leer
DO $t$
DECLARE r record;
BEGIN
    FOR r IN SELECT id, periodo FROM fin.liquidacion_mensual WHERE estado = 'borrador' AND eliminado_en IS NULL ORDER BY id DESC LIMIT 5 LOOP
        PERFORM fin.fn_calculo_legal(r.id);
        PERFORM fin.fn_liquidacion_json(r.id);
        PERFORM fin.fn_liquidaciones(r.periodo);
    END LOOP;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT * FROM (
    SELECT orden, CASE WHEN puesto THEN 'puesto' ELSE 'NO se pudo poner (es opcional): avisar' END AS resultado, que, funcion FROM _p469
    UNION ALL
    SELECT 99, 'migración 469 aplicada', (SELECT count(*) || ' de 7 cambios puestos' FROM _p469 WHERE puesto), NULL
) x ORDER BY orden;

COMMIT;
