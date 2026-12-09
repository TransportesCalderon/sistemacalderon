-- Migración 443 · Bonos de sueldo del estudio contable: leerlos de un PDF (uno o todos juntos) y cruzarlos con el sistema
-- No cambia web.version_base. Necesita la 342 (liquidación en 3 pasos).
--
-- Pedido (09/12/2026): el estudio manda un solo PDF con el bono de sueldo de todos los choferes. Hay que poder subir
-- uno a uno o todos juntos, con Iris asistiendo, y que ayude a hacer coincidir lo que declara el bono con lo cargado en
-- el sistema (antes de los descuentos).
--
-- Qué hace:
--   · fin.fn_bono_leer_pagina(texto): lee los importes de una página del PDF (un bono). Solo lee texto: no usa el modelo,
--     así los números salen exactos. Controla que imponible + no imponible − descuentos = líquido.
--   · fin.fn_bonos_cruzar(páginas): por cada bono busca al chofer (por RUT; si no, por nombre), su liquidación del período
--     y compara ANTES de los descuentos, con la misma regla del paso 2: imponible sin gratificación contra las novedades
--     imponibles, y no imponible contra las novedades no imponibles. Devuelve el estado de cada uno y lo que ve Iris
--     (frases armadas con reglas fijas: dónde está la diferencia y de qué concepto puede venir).
--   · No guarda nada: cargar cada bono al paso 2 lo sigue haciendo fin.fn_guardar_bono_colaboradores (RRHH o TI).
-- No toca datos. Se puede correr más de una vez.
-- Resultado esperado: «migración 443 aplicada | lee_un_bono = true | la_web_la_puede_usar = true».

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_guardar_bono_colaboradores(bigint,jsonb)') IS NULL OR to_regprocedure('fin.fn_calculo_legal(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta la liquidación en 3 pasos (migración 342): avisar antes de seguir';
    END IF;
END $do$;

-- 1) Leer una página (un bono de sueldo) -------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_bono_leer_pagina(p_texto text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    t text := replace(coalesce(p_texto, ''), E'\r', '');
    m text[]; v_mes integer; v jsonb := '{}'; v_conceptos jsonb := '[]'; r record; v_seccion text := '';
    v_num constant text := '\(?(-?[0-9]{1,3}(?:\.[0-9]{3})*)\)?\s*$';
    v_calc numeric;
BEGIN
    m := regexp_match(t, 'Liquidaci[oó]n de Sueldo de ([A-Za-zñÑ]+) de ([0-9]{4})', 'i');
    IF m IS NULL THEN RETURN jsonb_build_object('leido', false, 'motivo', 'No parece un bono de sueldo (falta «Liquidación de Sueldo de … de …»)'); END IF;
    v_mes := array_position(ARRAY['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'], lower(m[1]));
    IF v_mes IS NULL AND lower(m[1]) = 'setiembre' THEN v_mes := 9; END IF;
    IF v_mes IS NULL THEN RETURN jsonb_build_object('leido', false, 'motivo', 'No entiendo el mes del bono'); END IF;
    v := jsonb_build_object('periodo', make_date(m[2]::integer, v_mes, 1), 'periodo_texto', lower(m[1]) || ' de ' || m[2]);

    m := regexp_match(t, '(?:Sr\.|Sra\.|Srta\.)\s+([^\n]+?)\s+RUT:\s*([0-9.]+-[0-9kK])', 'i');
    IF m IS NULL THEN RETURN v || jsonb_build_object('leido', false, 'motivo', 'No encuentro el nombre y el RUT de la persona'); END IF;
    v := v || jsonb_build_object('nombre', btrim(regexp_replace(m[1], '\s*,\s*', ', ')), 'rut', upper(m[2]));
    m := regexp_match(t, 'Cargo:\s*([^\n(]+)');
    v := v || jsonb_build_object('cargo', btrim(coalesce(m[1], '')));
    m := regexp_match(t, 'D[ií]as Trabajados:\s*([0-9]+)', 'i');
    v := v || jsonb_build_object('dias_trabajados', m[1]::integer);
    m := regexp_match(t, 'sin licen:\s*([0-9]+)', 'i');
    v := v || jsonb_build_object('dias_sin_licencia', m[1]::integer);

    -- Renglón por renglón: los totales por su etiqueta y, entre los haberes, cada concepto con su importe
    FOR r IN SELECT btrim(x) AS l FROM regexp_split_to_table(t, E'\n') x WHERE btrim(x) <> '' LOOP
        IF r.l ~* '^Haberes Tributables' THEN v_seccion := 'imponible'; CONTINUE;
        ELSIF r.l ~* '^Haberes No Imponibles' THEN v_seccion := 'no_imponible'; CONTINUE;
        ELSIF r.l ~* '^Descuentos Varios' THEN v_seccion := 'varios'; CONTINUE;
        ELSIF r.l ~* '^Descuentos Legales' THEN v_seccion := 'legales'; CONTINUE;
        END IF;
        m := regexp_match(r.l, v_num);
        CONTINUE WHEN m IS NULL;
        IF r.l ~* '^Total Haberes Tributables' THEN v := v || jsonb_build_object('imponible', replace(m[1], '.', '')::numeric); v_seccion := '';
        ELSIF r.l ~* '^Total Haberes No Imponibles' THEN v := v || jsonb_build_object('no_imponible', replace(m[1], '.', '')::numeric); v_seccion := '';
        ELSIF r.l ~* '^Total Descuentos Varios' THEN v := v || jsonb_build_object('otros_descuentos', replace(m[1], '.', '')::numeric); v_seccion := '';
        ELSIF r.l ~* '^Total Descuentos Legales' THEN v := v || jsonb_build_object('descuentos_legales', replace(m[1], '.', '')::numeric); v_seccion := '';
        ELSIF r.l ~* '^Total AFP' THEN v := v || jsonb_build_object('afp', replace(m[1], '.', '')::numeric);
        ELSIF r.l ~* '^Total Salud' THEN v := v || jsonb_build_object('salud', replace(m[1], '.', '')::numeric);
        ELSIF r.l ~* '^Seguro de Cesant' THEN v := v || jsonb_build_object('cesantia', replace(m[1], '.', '')::numeric);
        ELSIF r.l ~* '^Impuesto [UÚ]nico' THEN v := v || jsonb_build_object('impuesto', replace(m[1], '.', '')::numeric);
        ELSIF r.l ~* '^Total Haberes\s+\(?[0-9-]' THEN v := v || jsonb_build_object('total_haberes', replace(m[1], '.', '')::numeric);
        ELSIF r.l ~* '^Total Descuentos\s+\(?[0-9-]' THEN v := v || jsonb_build_object('total_descuentos', replace(m[1], '.', '')::numeric);
        ELSIF r.l ~* '^Total L[ií]quido' THEN v := v || jsonb_build_object('liquido', replace(m[1], '.', '')::numeric);
        ELSIF v_seccion IN ('imponible', 'no_imponible', 'varios') AND r.l ~ ':' THEN
            v_conceptos := v_conceptos || jsonb_build_array(jsonb_build_object(
                'seccion', v_seccion, 'nombre', btrim(split_part(r.l, ':', 1)),
                -- «Descto días no trabajados: (369.035)»: entre paréntesis dentro de los haberes, resta
                'importe', replace(m[1], '.', '')::numeric * CASE WHEN v_seccion = 'imponible' AND r.l ~ '\([0-9.]+\)\s*$' THEN -1 ELSE 1 END));
            IF v_seccion = 'imponible' AND r.l ~* '^Gratificaci' THEN v := v || jsonb_build_object('gratificacion', replace(m[1], '.', '')::numeric); END IF;
        END IF;
    END LOOP;

    IF NOT (v ? 'imponible') OR NOT (v ? 'liquido') THEN
        RETURN v || jsonb_build_object('leido', false, 'motivo', 'No encuentro el total imponible o el líquido');
    END IF;
    v := jsonb_build_object('no_imponible', 0, 'gratificacion', 0, 'afp', 0, 'salud', 0, 'cesantia', 0, 'impuesto', 0, 'otros_descuentos', 0) || v;
    -- Descuentos legales que no son AFP, salud, cesantía ni impuesto (por ejemplo, una Isapre con adicional): van con «otros»
    IF v ? 'descuentos_legales' THEN
        v_calc := (v ->> 'descuentos_legales')::numeric - (v ->> 'afp')::numeric - (v ->> 'salud')::numeric - (v ->> 'cesantia')::numeric - (v ->> 'impuesto')::numeric;
        IF v_calc > 0 THEN v := v || jsonb_build_object('otros_descuentos', (v ->> 'otros_descuentos')::numeric + v_calc, 'otros_legales', v_calc); END IF;
    END IF;
    v_calc := (v ->> 'imponible')::numeric + (v ->> 'no_imponible')::numeric
            - ((v ->> 'afp')::numeric + (v ->> 'salud')::numeric + (v ->> 'cesantia')::numeric + (v ->> 'impuesto')::numeric + (v ->> 'otros_descuentos')::numeric);
    RETURN v || jsonb_build_object('leido', true, 'conceptos', v_conceptos,
                                   'total_haberes', coalesce((v ->> 'total_haberes')::numeric, (v ->> 'imponible')::numeric + (v ->> 'no_imponible')::numeric),
                                   'cierra', abs(v_calc - (v ->> 'liquido')::numeric) <= 1, 'liquido_calculado', v_calc);
END $function$;

-- 2) Para comparar nombres: sin acentos, sin signos, en minúscula
CREATE OR REPLACE FUNCTION fin.fn_bono_nombre_llano(p text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou'), '[^a-z]+', ' ', 'g'))
$function$;

-- 3) El cruce de todos los bonos del PDF con las liquidaciones del sistema ------------------------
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
        v_nov_imp := NULL; v_nov_no := NULL; v_dif_i := NULL; v_dif_n := NULL; v_imp_sg := NULL;

        IF NOT coalesce((b ->> 'leido')::boolean, false) THEN
            v_otros := v_otros + 1;
            v_filas := v_filas || jsonb_build_array(jsonb_build_object('pagina', pg -> 'pagina', 'estado', 'no_leido', 'nombre', b -> 'nombre', 'rut', b -> 'rut',
                                 'iris', jsonb_build_array(coalesce(b ->> 'motivo', 'No pude leer esta página') || '. Si es un PDF escaneado (una foto), no tiene texto para leer: cargalo a mano en el paso 2.')));
            CONTINUE;
        END IF;
        v_per := coalesce(v_per, (b ->> 'periodo')::date); v_per_txt := coalesce(v_per_txt, b ->> 'periodo_texto');
        v_imp_sg := (b ->> 'imponible')::numeric - (b ->> 'gratificacion')::numeric;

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
                v_dif_i := v_imp_sg - v_nov_imp; v_dif_n := (b ->> 'no_imponible')::numeric - v_nov_no;
                v_tot_sis := v_tot_sis + v_nov_imp + v_nov_no;

                IF v_dif_i = 0 AND v_dif_n = 0 THEN
                    v_estado := 'coincide'; v_ok := v_ok + 1;
                    v_iris := v_iris || 'Coincide con las novedades del sistema, antes de los descuentos.'::text;
                ELSE
                    v_estado := 'diferencia'; v_dif := v_dif + 1;
                    IF v_dif_i <> 0 THEN
                        v_iris := v_iris || format('Imponible sin la gratificación: el bono dice %s y el sistema %s. El bono trae %s de %s.',
                            translate(to_char(v_imp_sg, fmt), ',', '.'), translate(to_char(v_nov_imp, fmt), ',', '.'),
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
                                                                         WHERE x ->> 'seccion' = 'imponible' AND x ->> 'nombre' !~* '^Gratificaci'), '—')
                                  || '. El sistema: ' || coalesce((SELECT string_agg(lower(coalesce(nullif(r.descripcion, ''), r.codigo)) || ' ' || translate(to_char(sum_i, fmt), ',', '.'), ', ')
                                                                     FROM (SELECT codigo, min(descripcion) AS descripcion, sum(importe) AS sum_i FROM fin.liquidacion_renglon
                                                                            WHERE liquidacion_id = l.id AND tipo = 'remunerativo' AND eliminado_en IS NULL GROUP BY codigo) r), '—') || '.');
                    END IF;
                    IF v_dif_n <> 0 THEN
                        v_iris := v_iris || format('No imponible (viáticos): el bono dice %s y el sistema %s. El bono trae %s de %s.',
                            translate(to_char((b ->> 'no_imponible')::numeric, fmt), ',', '.'), translate(to_char(v_nov_no, fmt), ',', '.'),
                            translate(to_char(abs(v_dif_n), fmt), ',', '.'), CASE WHEN v_dif_n > 0 THEN 'más' ELSE 'menos' END);
                    END IF;
                    -- Los días: suele ser el origen de la diferencia
                    BEGIN
                        v_dias := (fin.fn_calculo_legal(l.id) ->> 'dias_trabajados')::integer;
                    EXCEPTION WHEN OTHERS THEN v_dias := NULL;
                    END;
                    IF v_dias IS NOT NULL AND (b ->> 'dias_trabajados') IS NOT NULL AND v_dias <> (b ->> 'dias_trabajados')::integer THEN
                        v_iris := v_iris || format('Días trabajados: el bono paga %s y el sistema tiene %s. Puede venir de ahí.', b ->> 'dias_trabajados', v_dias);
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
            'total_haberes', b -> 'total_haberes', 'imponible_sin_gratificacion', v_imp_sg, 'no_imponible', b -> 'no_imponible', 'liquido', b -> 'liquido',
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
        v_general := v_general || 'La comparación es antes de los descuentos: el imponible del bono sin la gratificación contra las novedades imponibles, y el no imponible contra los viáticos y demás no imponibles. Mientras no coincidan, la liquidación no se puede aprobar.'::text;
    END IF;
    IF jsonb_array_length(v_faltan) > 0 THEN
        v_general := v_general || format('En el sistema hay %s %s de %s que no %s en el PDF.', jsonb_array_length(v_faltan),
            CASE WHEN jsonb_array_length(v_faltan) = 1 THEN 'liquidación' ELSE 'liquidaciones' END, coalesce(v_per_txt, 'ese período'),
            CASE WHEN jsonb_array_length(v_faltan) = 1 THEN 'vino' ELSE 'vinieron' END);
    END IF;

    RETURN jsonb_build_object('periodo', v_per, 'periodo_texto', v_per_txt, 'filas', v_filas, 'faltan_en_el_pdf', v_faltan, 'iris', to_jsonb(v_general),
                              'total_haberes_pdf', v_tot_pdf, 'total_novedades_sistema', v_tot_sis);
END $function$;

-- 4) Permisos: como guardar el bono del paso 2
DO $g$
DECLARE f text; r record;
BEGIN
    FOREACH f IN ARRAY ARRAY['fin.fn_bono_leer_pagina(text)', 'fin.fn_bono_nombre_llano(text)', 'fin.fn_bonos_cruzar(jsonb)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
                   FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                  WHERE p.oid = 'fin.fn_guardar_bono_colaboradores(bigint,jsonb)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', f, r.rol);
        END LOOP;
    END LOOP;
END $g$;

-- 5) Prueba: un bono ZZ (no guarda nada: solo lee texto)
DO $t$
DECLARE b jsonb;
BEGIN
    b := fin.fn_bono_leer_pagina(E'ZZ EMPRESA\nLiquidación de Sueldo de Noviembre de 2026\nSr. Zzapellido , Zznombre Dos RUT: 11.111.111-1\nCargo: Chofer de Cargas Internacionales (extranjero)\n'
        || E'Días no Trabajados: con licen: 0 - sin licen: 20 - vacac: 0/ 0\nDías Trabajados: 10\nHaberes Tributables e Imponibles\nSueldo Base: 553.553\nDescto días no trabajados: (369.035)\n'
        || E'Bono por Viaje: 70.944\nSemana Corrida: 20.270\nGratificación: 68.933\nTotal Haberes Tributables e Imponibles 344.665\nHaberes No Imponibles Ni Tributables\nBono por VIatico: 120.000\n'
        || E'Total Haberes No Imponibles Ni Tributables 120.000\nDescuentos Varios\nAnticipo Fondos por Rendir: 123.000\nTotal Descuentos Varios (123.000)\nDescuentos Legales\nImponible Previsional: $344.665\n'
        || E'Capitalización Individual: 10%: 34.467\nComisión AFP Uno 0,46%: 1.585\nTotal AFP (36.052)\nFonasa\nSalud 7% 24.127\nTotal Salud (24.127)\nSeguro de Cesantía 0,6% (Imponible: 344.665) (2.068)\n'
        || E'Impuesto Unico: (Base: $282.418) 0\nTotal Descuentos Legales (62.247)\nTotal Haberes 464.665\nTotal Descuentos (185.247)\nTotal Líquido 279.418\n');
    IF NOT (b ->> 'leido')::boolean OR NOT (b ->> 'cierra')::boolean OR (b ->> 'imponible')::numeric <> 344665 OR (b ->> 'gratificacion')::numeric <> 68933
       OR (b ->> 'no_imponible')::numeric <> 120000 OR (b ->> 'afp')::numeric <> 36052 OR (b ->> 'salud')::numeric <> 24127 OR (b ->> 'cesantia')::numeric <> 2068
       OR (b ->> 'impuesto')::numeric <> 0 OR (b ->> 'otros_descuentos')::numeric <> 123000 OR (b ->> 'liquido')::numeric <> 279418
       OR (b ->> 'periodo')::date <> DATE '2026-11-01' OR b ->> 'rut' <> '11.111.111-1' OR (b ->> 'dias_trabajados')::integer <> 10 THEN
        RAISE EXCEPTION 'Migración 443: el bono de prueba no se leyó bien: %', b;
    END IF;
    IF (fin.fn_bono_leer_pagina('ZZ una página cualquiera') ->> 'leido')::boolean THEN RAISE EXCEPTION 'Migración 443: una página que no es un bono se tomó como bono'; END IF;
END $t$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 443 aplicada' AS resultado,
       (fin.fn_bono_leer_pagina(E'Liquidación de Sueldo de Enero de 2027\nSr. Zz , Zz RUT: 1-9\nTotal Haberes Tributables e Imponibles 100\nTotal Líquido 100') ->> 'cierra')::boolean AS lee_un_bono,
       has_function_privilege('tc_app', 'fin.fn_bonos_cruzar(jsonb)', 'EXECUTE') AS la_web_la_puede_usar;

COMMIT;
