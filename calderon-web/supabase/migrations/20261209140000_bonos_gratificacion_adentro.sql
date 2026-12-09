-- Migración 445 · Bonos del estudio: comparar con el total imponible (la gratificación va adentro) y tolerar el redondeo
-- No cambia web.version_base. Necesita la 443.
--
-- Qué pasaba (09/12/2026, con el PDF real de noviembre): los bonos se leían bien, pero TODOS salían «con diferencia» por
-- un monto igual a la gratificación. La regla del paso 2 (migración 342) comparaba las novedades del sistema contra el
-- imponible del bono SIN la gratificación, suponiendo que el estudio la sumaba aparte. En la práctica el estudio reparte
-- lo acordado entre sueldo base, bono por viaje, semana corrida y gratificación: la gratificación queda ADENTRO del total
-- imponible (Agüero: bono 344.665, sistema 344.667; Alarcón: 867.801 y 867.800).
--
-- Qué cambia:
--   · El cruce (fin.fn_bonos_cruzar) y el control del paso 2 (fin.fn_calculo_legal) dan por bueno el bono si las novedades
--     imponibles coinciden con el total imponible del bono O con el imponible sin la gratificación.
--   · Tolerancia de redondeo: parámetro fin.liq_bono_tolerancia (10 pesos), también para el no imponible.
--   · Iris ya no compara los días con un dato que no era el de los días pagados.
-- No toca datos. Se puede correr más de una vez.
-- Resultado esperado: «migración 445 aplicada | paso_2_acepta_la_gratificacion_adentro = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_bonos_cruzar(jsonb)') IS NULL THEN RAISE EXCEPTION 'Falta la migración 443 (bonos del estudio en un PDF): correrla antes'; END IF;
END $do$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fin.liq_bono_tolerancia', '10'::jsonb,
       'Migración 445 · Bono de sueldo: diferencia en pesos que se toma como redondeo al comparar el bono del estudio con las novedades del sistema.'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.liq_bono_tolerancia');

-- 1) El cruce del PDF
CREATE OR REPLACE FUNCTION fin.fn_bonos_cruzar(p_paginas jsonb)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    pg jsonb; b jsonb; v_filas jsonb := '[]'; v_fila jsonb; v_iris text[]; v_per date; v_per_txt text;
    v_chofer bigint; v_chofer_txt text; v_por_nombre boolean; n integer;
    l fin.liquidacion_mensual%ROWTYPE; g fin.liquidacion_legal%ROWTYPE; v_reint numeric; v_nov_imp numeric; v_nov_no numeric;
    v_imp_sg numeric; v_dif_i numeric; v_dif_n numeric; v_estado text; v_dias integer; c jsonb; v_txt text;
    v_ok integer := 0; v_dif integer := 0; v_sin integer := 0; v_otros integer := 0; v_tot_pdf numeric := 0; v_tot_sis numeric := 0;
    v_vistos bigint[] := '{}'; v_faltan jsonb; v_general text[] := '{}';
    v_tol numeric := ref.fn_parametro_num('fin.liq_bono_tolerancia', 10); v_regla text; v_imp numeric; v_grat numeric;
    fmt constant text := 'FM999G999G999G990';
BEGIN
    PERFORM fin.fn_exigir_rol_liq(ARRAY['rrhh', 'ti', 'gerencia', 'finanzas'], 'Los bonos de sueldo los ven RRHH, Finanzas, Gerencia o TI');
    IF coalesce(jsonb_typeof(p_paginas), '') <> 'array' OR jsonb_array_length(p_paginas) = 0 THEN
        RAISE EXCEPTION 'No llegó ninguna página del PDF' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_paginas) > 200 THEN RAISE EXCEPTION 'El PDF tiene demasiadas páginas (hasta 200)' USING ERRCODE = '22023'; END IF;

    FOR pg IN SELECT x FROM jsonb_array_elements(p_paginas) x LOOP
        b := fin.fn_bono_leer_pagina(pg ->> 'texto');
        v_iris := '{}'; v_chofer := NULL; v_chofer_txt := NULL; v_por_nombre := false; l := NULL; g := NULL;
        v_nov_imp := NULL; v_nov_no := NULL; v_dif_i := NULL; v_dif_n := NULL; v_imp_sg := NULL; v_regla := NULL; v_imp := NULL; v_grat := NULL;

        IF NOT coalesce((b ->> 'leido')::boolean, false) THEN
            v_otros := v_otros + 1;
            v_filas := v_filas || jsonb_build_array(jsonb_build_object('pagina', pg -> 'pagina', 'estado', 'no_leido', 'nombre', b -> 'nombre', 'rut', b -> 'rut',
                                 'iris', jsonb_build_array(coalesce(b ->> 'motivo', 'No pude leer esta página') || '. Si es un PDF escaneado (una foto), no tiene texto para leer: cargalo a mano en el paso 2.')));
            CONTINUE;
        END IF;
        v_per := coalesce(v_per, (b ->> 'periodo')::date); v_per_txt := coalesce(v_per_txt, b ->> 'periodo_texto');
        v_imp := (b ->> 'imponible')::numeric; v_grat := (b ->> 'gratificacion')::numeric;
        v_imp_sg := v_imp - v_grat;

        -- ¿Quién es? Primero por el RUT de la ficha laboral; si no, por apellido y primer nombre
        SELECT f.chofer_id INTO v_chofer FROM fin.ficha_laboral f
         WHERE f.eliminado_en IS NULL AND upper(regexp_replace(coalesce(f.rut, ''), '[^0-9kK]', '', 'g')) = upper(regexp_replace(b ->> 'rut', '[^0-9kK]', '', 'g')) LIMIT 1;
        IF v_chofer IS NULL THEN
            SELECT count(*), min(ch.id) INTO n, v_chofer FROM mae.chofer ch
             WHERE fin.fn_bono_nombre_llano(ch.apellido) <> ''
               AND fin.fn_bono_nombre_llano(split_part(b ->> 'nombre', ',', 1)) = fin.fn_bono_nombre_llano(ch.apellido)
               AND split_part(fin.fn_bono_nombre_llano(split_part(b ->> 'nombre', ',', 2)), ' ', 1) = split_part(fin.fn_bono_nombre_llano(ch.nombre), ' ', 1);
            IF n <> 1 THEN v_chofer := NULL; ELSE v_por_nombre := true; END IF;
        END IF;

        IF NOT coalesce((b ->> 'cierra')::boolean, false) THEN
            v_iris := v_iris || format('Ojo: en este bono imponible + no imponible − descuentos da %s y el líquido dice %s. Revisalo antes de cargarlo.',
                                       translate(to_char((b ->> 'liquido_calculado')::numeric, fmt), ',', '.'), translate(to_char((b ->> 'liquido')::numeric, fmt), ',', '.'));
        END IF;

        IF v_chofer IS NULL THEN
            v_estado := 'sin_chofer'; v_otros := v_otros + 1;
            v_iris := v_iris || CASE WHEN coalesce(b ->> 'cargo', '') !~* 'chofer|conductor'
                                     THEN format('No es un chofer (cargo: %s): no tiene liquidación de chofer en el sistema.', coalesce(nullif(b ->> 'cargo', ''), 'sin cargo'))
                                     ELSE 'No encuentro a esta persona entre los choferes: ni por el RUT de la ficha laboral ni por el nombre. Revisá el RUT en su ficha.' END;
        ELSE
            SELECT btrim(coalesce(ch.apellido, '') || ', ' || coalesce(ch.nombre, '')) INTO v_chofer_txt FROM mae.chofer ch WHERE ch.id = v_chofer;
            IF v_por_nombre THEN v_iris := v_iris || 'Lo encontré por el nombre: el RUT del bono no está en su ficha laboral. Conviene cargarlo ahí.'::text; END IF;
            SELECT * INTO l FROM fin.liquidacion_mensual x
             WHERE x.chofer_id = v_chofer AND x.periodo = (b ->> 'periodo')::date AND x.eliminado_en IS NULL AND x.estado <> 'anulada' ORDER BY x.id DESC LIMIT 1;
            IF l.id IS NULL THEN
                v_estado := 'sin_liquidacion'; v_sin := v_sin + 1;
                v_iris := v_iris || format('No tiene liquidación de %s en el sistema: hay que prepararla (paso 1) antes de cargar el bono.', b ->> 'periodo_texto');
            ELSE
                v_vistos := v_vistos || l.id;
                SELECT * INTO g FROM fin.liquidacion_legal x WHERE x.liquidacion_id = l.id AND x.eliminado_en IS NULL;
                SELECT coalesce(sum(importe), 0) INTO v_reint FROM fin.liquidacion_renglon
                 WHERE liquidacion_id = l.id AND codigo = 'REINTEGRO' AND tipo <> 'descuento' AND eliminado_en IS NULL;
                v_nov_imp := l.remunerativo; v_nov_no := l.no_remunerativo - v_reint;
                -- El estudio a veces reparte lo acordado y la gratificación queda ADENTRO del total imponible; otras veces la suma
                -- aparte. Vale cualquiera de las dos, con unos pesos de redondeo.
                v_regla := CASE WHEN abs(v_imp - v_nov_imp) <= v_tol THEN 'total' WHEN abs(v_imp_sg - v_nov_imp) <= v_tol THEN 'sin_gratificacion'
                                WHEN abs(v_imp - v_nov_imp) <= abs(v_imp_sg - v_nov_imp) THEN 'total' ELSE 'sin_gratificacion' END;
                v_dif_i := CASE v_regla WHEN 'total' THEN v_imp ELSE v_imp_sg END - v_nov_imp;
                IF abs(v_dif_i) <= v_tol THEN v_dif_i := 0; END IF;
                v_dif_n := (b ->> 'no_imponible')::numeric - v_nov_no;
                IF abs(v_dif_n) <= v_tol THEN v_dif_n := 0; END IF;
                v_tot_sis := v_tot_sis + v_nov_imp + v_nov_no;

                IF v_dif_i = 0 AND v_dif_n = 0 THEN
                    v_estado := 'coincide'; v_ok := v_ok + 1;
                    v_iris := v_iris || CASE WHEN v_regla = 'total' AND v_grat > 0
                                             THEN 'Coincide con las novedades del sistema, antes de los descuentos (el estudio dejó la gratificación dentro del total imponible).'
                                             ELSE 'Coincide con las novedades del sistema, antes de los descuentos.' END;
                ELSE
                    v_estado := 'diferencia'; v_dif := v_dif + 1;
                    IF v_dif_i <> 0 THEN
                        v_iris := v_iris || format('Imponible%s: el bono dice %s y el sistema %s. El bono trae %s de %s.',
                            CASE WHEN v_regla = 'total' THEN '' ELSE ' sin la gratificación' END,
                            translate(to_char(CASE v_regla WHEN 'total' THEN v_imp ELSE v_imp_sg END, fmt), ',', '.'), translate(to_char(v_nov_imp, fmt), ',', '.'),
                            translate(to_char(abs(v_dif_i), fmt), ',', '.'), CASE WHEN v_dif_i > 0 THEN 'más' ELSE 'menos' END);
                        -- ¿La diferencia es justo un concepto del bono (o dos)?
                        SELECT string_agg(x ->> 'nombre', ' y ') INTO v_txt FROM (
                            SELECT x FROM jsonb_array_elements(b -> 'conceptos') x
                             WHERE x ->> 'seccion' = 'imponible' AND x ->> 'nombre' !~* '^Gratificaci' AND abs((x ->> 'importe')::numeric) = abs(v_dif_i) LIMIT 1) q;
                        IF v_txt IS NULL THEN
                            SELECT (a ->> 'nombre') || ' y ' || (d ->> 'nombre') INTO v_txt
                              FROM jsonb_array_elements(b -> 'conceptos') WITH ORDINALITY x(a, i), jsonb_array_elements(b -> 'conceptos') WITH ORDINALITY y(d, j)
                             WHERE i < j AND a ->> 'seccion' = 'imponible' AND d ->> 'seccion' = 'imponible'
                               AND a ->> 'nombre' !~* '^Gratificaci' AND d ->> 'nombre' !~* '^Gratificaci'
                               AND (a ->> 'importe')::numeric + (d ->> 'importe')::numeric = v_dif_i LIMIT 1;
                        END IF;
                        IF v_txt IS NOT NULL THEN
                            v_iris := v_iris || format('La diferencia es justo «%s» del bono: %s.', v_txt,
                                CASE WHEN v_dif_i > 0 THEN 'el estudio lo suma y en las novedades no está' ELSE 'el estudio lo resta y en las novedades no está descontado' END);
                        END IF;
                        v_iris := v_iris || ('El bono trae: ' || coalesce((SELECT string_agg(lower(x ->> 'nombre') || ' ' || translate(to_char((x ->> 'importe')::numeric, fmt), ',', '.'), ', ')
                                                                          FROM jsonb_array_elements(b -> 'conceptos') x
                                                                         WHERE x ->> 'seccion' = 'imponible'), '—')
                                  || '. El sistema: ' || coalesce((SELECT string_agg(lower(coalesce(nullif(r.descripcion, ''), r.codigo)) || ' ' || translate(to_char(sum_i, fmt), ',', '.'), ', ')
                                                                     FROM (SELECT codigo, min(descripcion) AS descripcion, sum(importe) AS sum_i FROM fin.liquidacion_renglon
                                                                            WHERE liquidacion_id = l.id AND tipo = 'remunerativo' AND eliminado_en IS NULL GROUP BY codigo) r), '—') || '.');
                    END IF;
                    IF v_dif_n <> 0 THEN
                        v_iris := v_iris || format('No imponible (viáticos): el bono dice %s y el sistema %s. El bono trae %s de %s.',
                            translate(to_char((b ->> 'no_imponible')::numeric, fmt), ',', '.'), translate(to_char(v_nov_no, fmt), ',', '.'),
                            translate(to_char(abs(v_dif_n), fmt), ',', '.'), CASE WHEN v_dif_n > 0 THEN 'más' ELSE 'menos' END);
                    END IF;
                    IF (b ->> 'dias_trabajados') IS NOT NULL AND (b ->> 'dias_trabajados')::integer < 30 THEN
                        v_iris := v_iris || format('El bono paga %s días trabajados: revisá que el sistema tenga los mismos días (paso 1).', b ->> 'dias_trabajados');
                    END IF;
                END IF;

                IF (b ->> 'otros_descuentos')::numeric > 0 THEN
                    v_iris := v_iris || format('El bono ya descuenta %s (%s). Revisá que no esté descontado otra vez en el paso 3.',
                        translate(to_char((b ->> 'otros_descuentos')::numeric, fmt), ',', '.'),
                        coalesce((SELECT string_agg(lower(x ->> 'nombre'), ', ') FROM jsonb_array_elements(b -> 'conceptos') x WHERE x ->> 'seccion' = 'varios'), 'descuentos varios'));
                END IF;
                IF l.moneda <> 'CLP' THEN v_iris := v_iris || format('La liquidación del sistema está en %s y el bono va en pesos chilenos.', l.moneda); END IF;
                IF l.estado <> 'borrador' THEN
                    v_estado := 'cerrada';
                    v_iris := v_iris || format('La liquidación %s ya está %s: para cambiar el bono hay que reabrirla.', l.numero, l.estado);
                ELSIF g.col_liquido IS NOT NULL THEN
                    v_iris := v_iris || CASE WHEN g.col_liquido = (b ->> 'liquido')::numeric AND g.col_imponible = (b ->> 'imponible')::numeric
                                             THEN 'Ya tenía este mismo bono cargado.' ELSE 'Ya tenía un bono cargado con otros números: si lo cargás, se reemplaza.' END;
                END IF;
            END IF;
        END IF;
        v_tot_pdf := v_tot_pdf + (b ->> 'total_haberes')::numeric;

        v_filas := v_filas || jsonb_build_array(jsonb_build_object(
            'pagina', pg -> 'pagina', 'estado', v_estado, 'nombre', b -> 'nombre', 'rut', b -> 'rut', 'cargo', b -> 'cargo',
            'chofer_id', v_chofer, 'chofer', v_chofer_txt, 'liquidacion_id', l.id, 'numero', l.numero, 'ya_cargado', g.col_liquido IS NOT NULL,
            'total_haberes', b -> 'total_haberes', 'imponible', v_imp, 'gratificacion', v_grat, 'regla', v_regla, 'imponible_sin_gratificacion', v_imp_sg, 'no_imponible', b -> 'no_imponible', 'liquido', b -> 'liquido',
            'dias_trabajados', b -> 'dias_trabajados',
            'novedades_imponible', v_nov_imp, 'novedades_no_imponible', v_nov_no, 'dif_imponible', v_dif_i, 'dif_no_imponible', v_dif_n,
            'iris', to_jsonb(v_iris),
            'datos', CASE WHEN (b ->> 'cierra')::boolean THEN jsonb_build_object(
                         'imponible', b -> 'imponible', 'no_imponible', b -> 'no_imponible', 'gratificacion', b -> 'gratificacion', 'afp', b -> 'afp',
                         'salud', b -> 'salud', 'cesantia', b -> 'cesantia', 'impuesto', b -> 'impuesto', 'otros_descuentos', b -> 'otros_descuentos',
                         'liquido', b -> 'liquido') END));
    END LOOP;

    -- Liquidaciones del período que no vinieron en el PDF
    SELECT coalesce(jsonb_agg(btrim(coalesce(ch.apellido, '') || ', ' || coalesce(ch.nombre, '')) || ' (' || x.numero || ')' ORDER BY ch.apellido, ch.nombre), '[]')
      INTO v_faltan
      FROM fin.liquidacion_mensual x JOIN mae.chofer ch ON ch.id = x.chofer_id
     WHERE v_per IS NOT NULL AND x.periodo = v_per AND x.eliminado_en IS NULL AND x.estado <> 'anulada' AND NOT (x.id = ANY (v_vistos));

    v_general := v_general || format('Leí %s %s de %s: %s con el sistema%s%s%s.',
        jsonb_array_length(p_paginas), CASE WHEN jsonb_array_length(p_paginas) = 1 THEN 'bono' ELSE 'bonos' END, coalesce(v_per_txt, 'un período que no pude leer'),
        CASE WHEN v_ok = 1 THEN '1 coincide' ELSE v_ok || ' coinciden' END,
        CASE WHEN v_dif > 0 THEN ', ' || v_dif || ' con diferencia' ELSE '' END,
        CASE WHEN v_sin > 0 THEN ', ' || v_sin || ' sin liquidación preparada' ELSE '' END,
        CASE WHEN v_otros > 0 THEN ', ' || v_otros || ' que no ' || CASE WHEN v_otros = 1 THEN 'es de un chofer del sistema o no pude leer' ELSE 'son de choferes del sistema o no pude leer' END ELSE '' END);
    IF v_dif > 0 THEN
        v_general := v_general || 'La comparación es antes de los descuentos: el total imponible del bono contra las novedades imponibles (vale con la gratificación adentro o aparte), y el no imponible contra los viáticos y demás no imponibles. Mientras no coincidan, la liquidación no se puede aprobar.'::text;
    END IF;
    IF jsonb_array_length(v_faltan) > 0 THEN
        v_general := v_general || format('En el sistema hay %s %s de %s que no %s en el PDF.', jsonb_array_length(v_faltan),
            CASE WHEN jsonb_array_length(v_faltan) = 1 THEN 'liquidación' ELSE 'liquidaciones' END, coalesce(v_per_txt, 'ese período'),
            CASE WHEN jsonb_array_length(v_faltan) = 1 THEN 'vino' ELSE 'vinieron' END);
    END IF;

    RETURN jsonb_build_object('periodo', v_per, 'periodo_texto', v_per_txt, 'filas', v_filas, 'faltan_en_el_pdf', v_faltan, 'iris', to_jsonb(v_general),
                              'total_haberes_pdf', v_tot_pdf, 'total_novedades_sistema', v_tot_sis);
END $function$;

-- 2) El control del paso 2 (lo que deja aprobar la liquidación): mismo criterio. Arreglo con ancla sobre la función viva.
--    Cada ancla es de un solo renglón y se le sacan los retornos de carro (al pegar en el editor pueden venir con ellos).
DO $do$
DECLARE v text; k integer; par text[];
    cambios constant text[] := ARRAY[
        -- la condición del imponible
        $a$IF g.col_imponible - g.col_gratificacion <> v_nov_imp THEN$a$,
        $n$IF abs(g.col_imponible - g.col_gratificacion - v_nov_imp) > ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) AND abs(g.col_imponible - v_nov_imp) > ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) THEN$n$,
        -- su mensaje
        $a$format('El imponible del bono sin la gratificación (%s) no coincide con las novedades (%s)',$a$,
        $n$format('El imponible del bono (%s) no coincide con las novedades (%s), ni con la gratificación adentro ni aparte',$n$,
        $a$translate(to_char(g.col_imponible - g.col_gratificacion, 'FM999G999G999'), ',', '.'), translate(to_char(v_nov_imp, 'FM999G999G999'), ',', '.')));$a$,
        $n$translate(to_char(g.col_imponible, 'FM999G999G999'), ',', '.'), translate(to_char(v_nov_imp, 'FM999G999G999'), ',', '.')));$n$,
        -- la condición del no imponible
        $a$IF g.col_no_imponible <> v_nov_noimp THEN$a$,
        $n$IF abs(g.col_no_imponible - v_nov_noimp) > ref.fn_parametro_num('fin.liq_bono_tolerancia', 10) THEN$n$];
BEGIN
    v := replace(pg_get_functiondef('fin.fn_calculo_legal(bigint)'::regprocedure), E'\r', '');
    IF position('fin.liq_bono_tolerancia' IN v) = 0 THEN
        FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
            par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
            IF (length(v) - length(replace(v, par[1], ''))) / length(par[1]) <> 1 THEN
                RAISE EXCEPTION 'Migración 445: fin.fn_calculo_legal no es la que esperaba (cambio % de 4: «%»): avisar antes de seguir', k, left(par[1], 60);
            END IF;
            v := replace(v, par[1], par[2]);
        END LOOP;
        EXECUTE v;
    END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 445 aplicada' AS resultado,
       position('fin.liq_bono_tolerancia' IN pg_get_functiondef('fin.fn_calculo_legal(bigint)'::regprocedure)) > 0
       AND position('v_regla' IN pg_get_functiondef('fin.fn_bonos_cruzar(jsonb)'::regprocedure)) > 0 AS paso_2_acepta_la_gratificacion_adentro;

COMMIT;
