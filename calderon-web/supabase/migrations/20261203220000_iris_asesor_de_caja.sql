-- =====================================================================================
-- Migración 418 · Iris, asesora de caja: qué pagar primero, con las prioridades de la empresa y en palabras simples
-- =====================================================================================
-- Pedido (03/12/2026): «El planificador financiero debe actuar como asesor financiero… necesito que Iris cobre vida
-- dentro del sistema y recomiende qué pagar». Las prioridades, en este orden:
--   1 · Operar: tener caja para combustible y fondos fijos de los choferes (tasas, peajes, aduana). Sin eso no se opera.
--   2 · Sueldos: pagados el 4.º día hábil de cada mes (calendario de Chile). Siempre tiene que haber caja para esa fecha.
--   3 · Leasing y créditos: que ningún contrato llegue a 3 cuotas atrasadas (la justicia chilena puede secuestrar el
--       vehículo y se cae el plan). Con 2 atrasadas es urgente: pagar hasta dejarlo en 1.
--   4 · Lo demás: primero lo que cobra interés (el orden de la 368/369).
-- Decisiones del usuario: días hábiles de Chile; leasing urgente desde 2 atrasadas.
--
-- Qué agrega (no cambia el reparto de la 368/416 ni sus reglas, salvo el orden guardado si sigue siendo el de fábrica):
--   · fin.feriado (feriados de Chile; se pueden agregar) y fin.fn_dia_habil(mes, n): el n.º día hábil del mes.
--   · fin.fn_iris_caja(opciones): el consejo de Iris para la pantalla (lo ven Finanzas, Gerencia, TI y Auditoría).
--     Opciones: entra (plata que entra), entra_moneda. Usa el reparto con: reserva mínima para operar = gasto de operar
--     por día × fin.iris_operar_dias (7) (o lo ya anotado para esos días, si es más), después los sueldos que se pagan
--     hasta el fin del mes del próximo 4.º día hábil, y arma el plan de leasing en riesgo con lo que queda.
--   · Iris 22: lectura «consejo_caja» para el chat y el bloque de instrucciones «CONSEJO DE CAJA».
--   · fin.plan_caja_orden pasa a operar → sueldos → cuotas → deudas solo si todavía era el de fábrica.
-- Nunca muestra sueldos por persona. Solo propone: los pagos se registran en Por pagar. No cambia web.version_base.
-- Se puede correr más de una vez. No se pudo probar con los datos reales.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('fin.fn_plan_caja_reparto_calcular(jsonb)') IS NULL OR to_regprocedure('fin.fn_plan_caja_gasto_operativo(integer)') IS NULL
       OR to_regprocedure('fin.fn_plan_caja_reparto(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Faltan el planificador de caja y el reparto (367 y 368): avisar antes de seguir';
    END IF;
    IF to_regclass('ia.asistente_herramienta') IS NULL OR to_regprocedure('ia.fn_herramienta(text, jsonb)') IS NULL
       OR to_regprocedure('ia.fn_instrucciones_asistente()') IS NULL OR to_regprocedure('ia.fn_lectura_reparto_plata(jsonb)') IS NULL
       OR to_regprocedure('ia.fn_fin_grupo(text, bigint)') IS NULL THEN
        RAISE EXCEPTION 'Falta Iris con las lecturas de finanzas (iris_19): avisar antes de seguir';
    END IF;
END $v$;

-- =====================================================================================
-- Días hábiles de Chile
-- =====================================================================================
CREATE TABLE IF NOT EXISTS fin.feriado (
    fecha  date PRIMARY KEY,
    nombre text NOT NULL,
    pais   char(2) NOT NULL DEFAULT 'CL'
);
COMMENT ON TABLE fin.feriado IS 'Migración 418: feriados para contar días hábiles (el pago de sueldos es el 4.º día hábil de Chile). Revisar contra el calendario oficial y agregar los que falten.';
REVOKE ALL ON fin.feriado FROM PUBLIC;
DO $p$ DECLARE g text; BEGIN
    FOR g IN SELECT r.rolname FROM pg_roles r WHERE r.rolname LIKE 'tc\_%' OR r.rolname IN ('authenticated', 'anon') LOOP
        EXECUTE format('REVOKE ALL ON fin.feriado FROM %I', g);
    END LOOP;
END $p$;
INSERT INTO fin.feriado (fecha, nombre) VALUES
    ('2026-01-01', 'Año Nuevo'), ('2026-04-03', 'Viernes Santo'), ('2026-04-04', 'Sábado Santo'), ('2026-05-01', 'Día del Trabajo'),
    ('2026-05-21', 'Glorias Navales'), ('2026-07-16', 'Virgen del Carmen'), ('2026-08-15', 'Asunción de la Virgen'),
    ('2026-09-18', 'Independencia Nacional'), ('2026-09-19', 'Glorias del Ejército'), ('2026-11-01', 'Todos los Santos'),
    ('2026-12-08', 'Inmaculada Concepción'), ('2026-12-25', 'Navidad'),
    ('2027-01-01', 'Año Nuevo'), ('2027-03-26', 'Viernes Santo'), ('2027-03-27', 'Sábado Santo'), ('2027-05-01', 'Día del Trabajo'),
    ('2027-05-21', 'Glorias Navales'), ('2027-07-16', 'Virgen del Carmen'), ('2027-08-15', 'Asunción de la Virgen'),
    ('2027-09-18', 'Independencia Nacional'), ('2027-09-19', 'Glorias del Ejército'), ('2027-11-01', 'Todos los Santos'),
    ('2027-12-08', 'Inmaculada Concepción'), ('2027-12-25', 'Navidad')
ON CONFLICT (fecha) DO NOTHING;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.codigo, x.valor, x.descripcion
  FROM (VALUES
    ('fin.sueldos_dia_habil', '4'::jsonb, 'Migración 418: los sueldos se pagan el N.º día hábil de cada mes (días hábiles de Chile, fin.feriado).'),
    ('fin.iris_operar_dias', '7'::jsonb, 'Migración 418: días de combustible y fondos fijos de los choferes que Iris aparta antes que todo (al ritmo de los últimos 30 días).'),
    ('fin.iris_leasing_urgente', '2'::jsonb, 'Migración 418: desde cuántas cuotas atrasadas un leasing o crédito es urgente (con 3 se puede pedir el secuestro del vehículo).')
  ) x(codigo, valor, descripcion)
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.codigo AND p.eliminado_en IS NULL);

CREATE OR REPLACE FUNCTION fin.fn_dia_habil(p_mes date, p_n integer)
 RETURNS date
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE d date := date_trunc('month', p_mes)::date; n integer := 0;
BEGIN
    LOOP
        IF extract(isodow FROM d) < 6 AND NOT EXISTS (SELECT 1 FROM fin.feriado f WHERE f.fecha = d AND f.pais = 'CL') THEN
            n := n + 1;
            IF n >= greatest(p_n, 1) THEN RETURN d; END IF;
        END IF;
        d := d + 1;
    END LOOP;
END $f$;
COMMENT ON FUNCTION fin.fn_dia_habil(date, integer) IS 'Migración 418: el N.º día hábil (lunes a viernes sin feriados de Chile) del mes de la fecha.';

-- Montos y fechas como se leen: «$ 4,8 millones», «$ 950.000», «viernes 4/12»
CREATE OR REPLACE FUNCTION fin.fn_texto_plata(p numeric)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $f$
    SELECT CASE WHEN p IS NULL THEN '—'
                WHEN abs(p) >= 1000000 THEN '$ ' || regexp_replace(translate(to_char(round(p / 1000000.0, 1), 'FM999G990D0'), ',.', '.,'), ',0$', '') || ' millones'
                ELSE '$ ' || translate(to_char(round(p), 'FM999G999G990'), ',', '.') END
$f$;
CREATE OR REPLACE FUNCTION fin.fn_texto_dia(p date)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $f$
    SELECT (ARRAY['lunes','martes','miércoles','jueves','viernes','sábado','domingo'])[extract(isodow FROM p)::int] || ' ' || extract(day FROM p)::int || '/' || extract(month FROM p)::int
$f$;

-- =====================================================================================
-- El consejo
-- =====================================================================================
CREATE OR REPLACE FUNCTION fin.fn_iris_caja_calcular(p_opciones jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
 SET jit TO 'off'
AS $f$
DECLARE
    o jsonb := coalesce(p_opciones, '{}'::jsonb);
    v_hoy date := mae.fn_hoy();
    v_n integer := greatest(ref.fn_parametro_num('fin.sueldos_dia_habil', 4)::int, 1);
    v_dias_op integer := greatest(ref.fn_parametro_num('fin.iris_operar_dias', 7)::int, 1);
    v_urg integer := greatest(ref.fn_parametro_num('fin.iris_leasing_urgente', 2)::int, 1);
    v_pago date; v_fin_mes date; v_op jsonb; v_por_dia numeric; v_operar numeric; v_espalda numeric;
    r jsonb; p_op jsonb; p_su jsonb; p_cu jsonb; p_de jsonb;
    v_plata numeric; v_queda numeric; v_estado text := 'verde'; v_titulo text;
    v_prior jsonb := '[]'::jsonb; v_contratos jsonb := '[]'::jsonb; v_pagos jsonb := '[]'::jsonb; v_faltan jsonb := '[]'::jsonb;
    c record; d record; v_nec numeric; v_falta_leasing numeric := 0; v_riesgo integer := 0; v_secuestro integer := 0; v_txt text; v_est text;
    v_resto numeric; v_tras_leasing numeric; v_su_nec numeric; v_su_falta numeric; v_op_falta numeric; v_sobra numeric;
BEGIN
    -- 2 · Cuándo se pagan los sueldos: el próximo N.º día hábil (hoy cuenta)
    v_pago := fin.fn_dia_habil(v_hoy, v_n);
    IF v_hoy > v_pago THEN v_pago := fin.fn_dia_habil((date_trunc('month', v_hoy) + interval '1 month')::date, v_n); END IF;
    v_fin_mes := ((date_trunc('month', v_pago) + interval '1 month')::date - 1);

    -- 1 · Lo mínimo para operar: N días de combustible + fondos + aduana al ritmo de los últimos 30 días
    v_op := fin.fn_plan_caja_gasto_operativo(30);
    v_por_dia := coalesce((v_op ->> 'por_dia')::numeric, 0);
    v_espalda := ref.fn_parametro_num('fin.plan_caja_espalda_clp', 60000000);
    v_operar := CASE WHEN v_por_dia > 0 THEN round(v_por_dia * v_dias_op) ELSE v_espalda END;

    -- El reparto con las prioridades de la empresa (no guarda nada)
    r := fin.fn_plan_caja_reparto_calcular(jsonb_strip_nulls(jsonb_build_object(
            'entra', o -> 'entra', 'entra_moneda', o -> 'entra_moneda', 'usar_caja', true,
            'orden', '["espalda","sueldos","cuotas","deudas"]'::jsonb, 'espalda', v_operar,
            'reserva_sueldos_dias', greatest(v_fin_mes - v_hoy, 0))));
    SELECT x INTO p_op FROM jsonb_array_elements(r -> 'pasos') x WHERE x ->> 'codigo' = 'espalda';
    SELECT x INTO p_su FROM jsonb_array_elements(r -> 'pasos') x WHERE x ->> 'codigo' = 'sueldos';
    SELECT x INTO p_cu FROM jsonb_array_elements(r -> 'pasos') x WHERE x ->> 'codigo' = 'cuotas';
    SELECT x INTO p_de FROM jsonb_array_elements(r -> 'pasos') x WHERE x ->> 'codigo' = 'deudas';
    v_plata := coalesce((r #>> '{dinero,total}')::numeric, 0);
    -- Lo ya anotado para operar estos días manda si es más que el ritmo
    v_operar := greatest(v_operar, coalesce((p_op ->> 'comprometido')::numeric, 0));
    v_op_falta := greatest(v_operar - v_plata, 0);
    v_su_nec := coalesce((p_su ->> 'necesita')::numeric, 0);
    v_su_falta := greatest(v_su_nec - greatest(v_plata - v_operar, 0), 0);
    v_queda := greatest(v_plata - v_operar - v_su_nec, 0);

    -- ---- 1 · Operar
    v_est := CASE WHEN v_op_falta > 0 THEN 'rojo' ELSE 'verde' END;
    v_prior := v_prior || jsonb_build_object(
        'orden', 1, 'codigo', 'operar', 'estado', v_est,
        'titulo', 'Combustible y fondos de los choferes',
        'texto', CASE WHEN v_op_falta > 0
            THEN format('Hoy hay %s y para los próximos %s días de combustible, tasas, peajes y aduana hacen falta %s. Faltan %s: no pagues nada más hasta cubrir esto.',
                        fin.fn_texto_plata(v_plata), v_dias_op, fin.fn_texto_plata(v_operar), fin.fn_texto_plata(v_op_falta))
            ELSE format('Cubierto: se apartan %s para los próximos %s días de combustible, tasas, peajes y aduana (se gastan unos %s por día).',
                        fin.fn_texto_plata(v_operar), v_dias_op, fin.fn_texto_plata(v_por_dia)) END,
        'por_que', 'Es lo primero siempre: sin combustible ni fondos para tasas, peajes y aduana, los camiones se paran y deja de entrar plata.',
        'necesita', v_operar, 'cubierto', least(v_plata, v_operar), 'falta', v_op_falta, 'por_dia', v_por_dia, 'dias', v_dias_op);

    -- ---- 2 · Sueldos
    v_est := CASE WHEN v_su_nec = 0 THEN 'verde' WHEN v_su_falta > 0 AND v_pago - v_hoy <= 3 THEN 'rojo' WHEN v_su_falta > 0 THEN 'ambar' ELSE 'verde' END;
    v_prior := v_prior || jsonb_build_object(
        'orden', 2, 'codigo', 'sueldos', 'estado', v_est,
        'titulo', 'Sueldos del ' || fin.fn_texto_dia(v_pago),
        'fecha', v_pago,
        'texto', CASE
            WHEN v_su_nec = 0 THEN format('No hay sueldos cargados para pagar hasta el %s. Si falta preparar liquidaciones, el monto no aparece: revisalo.', fin.fn_texto_dia(v_pago))
            WHEN v_su_falta > 0 THEN format('Los sueldos se pagan el %s (%s.º día hábil) y hacen falta %s. %s %s',
                        fin.fn_texto_dia(v_pago), v_n, fin.fn_texto_plata(v_su_nec),
                        CASE WHEN v_su_falta >= v_su_nec THEN 'Después de apartar lo de operar no queda nada para eso.'
                             ELSE 'Después de apartar lo de operar faltan ' || fin.fn_texto_plata(v_su_falta) || '.' END,
                        CASE WHEN v_pago - v_hoy <= 3 THEN 'Es urgente: hay que conseguir esa plata antes de esa fecha.' ELSE 'Hay que asegurar esa plata antes de esa fecha: no la uses para otra cosa.' END)
            ELSE format('Cubiertos: se apartan %s para pagarlos el %s (%s.º día hábil). Esa plata no se toca.',
                        fin.fn_texto_plata(v_su_nec), fin.fn_texto_dia(v_pago), v_n) END,
        'por_que', 'Los sueldos se pagan el ' || v_n || '.º día hábil de cada mes. Después de operar, es lo que no puede fallar.',
        'necesita', v_su_nec, 'cubierto', v_su_nec - v_su_falta, 'falta', v_su_falta);

    -- ---- 3 · Leasing y créditos: ninguno en 3 cuotas atrasadas
    v_resto := v_queda;
    FOR c IN
        SELECT regexp_replace(coalesce(nullif(i ->> 'titulo', ''), i ->> 'acreedor'), ' · \d{2}/\d{4}.*$', '') AS nombre,
               (CASE WHEN (i ->> 'dias_atraso')::int > 0 THEN 1 ELSE 0 END) + coalesce((i ->> 'mas_vencidas')::int, 0) AS vencidas,
               (i ->> 'clp')::numeric AS cuota,
               CASE WHEN coalesce((i ->> 'mas_vencidas')::int, 0) > 0 THEN (i ->> 'mas_vencidas_clp')::numeric / (i ->> 'mas_vencidas')::int END AS otra,
               (i ->> 'vence')::date AS vence, (i ->> 'dias_atraso')::int AS atraso
          FROM jsonb_array_elements(coalesce(p_cu -> 'items', '[]'::jsonb)) i
         WHERE i ->> 'clase' = 'cuota'
         ORDER BY 2 DESC, (i ->> 'dias_atraso')::int DESC
    LOOP
        CONTINUE WHEN c.vencidas = 0;
        -- Para dejarlo en 1 atrasada: pagar vencidas − 1 cuotas (con 1, pagar esa antes de que se junte otra)
        v_nec := round(CASE WHEN c.vencidas >= v_urg THEN c.cuota + coalesce(c.otra, c.cuota) * greatest(c.vencidas - 2, 0) ELSE c.cuota END);
        v_est := CASE WHEN c.vencidas >= 3 THEN 'rojo' WHEN c.vencidas >= v_urg THEN 'rojo' ELSE 'ambar' END;
        IF c.vencidas >= v_urg THEN v_riesgo := v_riesgo + 1; END IF;
        IF c.vencidas >= 3 THEN v_secuestro := v_secuestro + 1; END IF;
        v_txt := CASE
            WHEN c.vencidas >= 3 THEN format('%s cuotas atrasadas: ya pueden pedir el secuestro del vehículo. Pagá %s cuota%s (%s) para dejarlo en 1.',
                                             c.vencidas, c.vencidas - 1, CASE WHEN c.vencidas - 1 = 1 THEN '' ELSE 's' END, fin.fn_texto_plata(v_nec))
            WHEN c.vencidas >= v_urg THEN format('%s cuotas atrasadas: con una más pueden pedir el secuestro del vehículo. Pagá %s cuota%s (%s) para dejarlo en 1.',
                                                 c.vencidas, c.vencidas - 1, CASE WHEN c.vencidas - 1 = 1 THEN '' ELSE 's' END, fin.fn_texto_plata(v_nec))
            ELSE format('1 cuota atrasada (%s, venció el %s): pagala antes de que se junte otra.', fin.fn_texto_plata(c.cuota), to_char(c.vence, 'DD/MM')) END;
        v_contratos := v_contratos || jsonb_build_object(
            'contrato', c.nombre, 'vencidas', c.vencidas, 'estado', v_est, 'texto', v_txt, 'para_dejarlo_en_1', v_nec,
            'alcanza', v_resto >= v_nec);
        -- Los urgentes primero (vienen ordenados por cuotas atrasadas); los de 1 atrasada, si queda plata
        IF v_resto >= v_nec THEN v_resto := v_resto - v_nec;
        ELSIF c.vencidas >= v_urg THEN v_falta_leasing := v_falta_leasing + (v_nec - v_resto); v_resto := 0;
        END IF;
    END LOOP;
    v_est := CASE WHEN v_secuestro > 0 OR v_falta_leasing > 0 THEN 'rojo' WHEN v_riesgo > 0 OR jsonb_array_length(v_contratos) > 0 THEN 'ambar' ELSE 'verde' END;
    v_prior := v_prior || jsonb_build_object(
        'orden', 3, 'codigo', 'leasing', 'estado', v_est,
        'titulo', 'Leasing y créditos',
        'texto', CASE
            WHEN jsonb_array_length(v_contratos) = 0 THEN 'Ningún leasing ni crédito tiene cuotas atrasadas.'
            WHEN v_riesgo = 0 THEN 'Ningún contrato está en riesgo de secuestro, pero hay cuotas atrasadas: pagalas antes de que se junten.'
            WHEN v_falta_leasing > 0 THEN format('%s contrato%s en riesgo de secuestro. Después de operar y de los sueldos, para dejarlos en 1 cuota atrasada faltan %s.',
                                                 v_riesgo, CASE WHEN v_riesgo = 1 THEN '' ELSE 's' END, fin.fn_texto_plata(v_falta_leasing))
            ELSE format('%s contrato%s en riesgo de secuestro: con la plata de hoy se pueden dejar en 1 cuota atrasada. Hacelo antes de pagar cualquier otra deuda.',
                        v_riesgo, CASE WHEN v_riesgo = 1 THEN '' ELSE 's' END) END,
        'por_que', 'Con 3 cuotas atrasadas de un leasing, la justicia chilena puede secuestrar el vehículo y se cae el plan de trabajo. Desde '
                   || v_urg || ' atrasadas es urgente.',
        'contratos', v_contratos, 'en_riesgo', v_riesgo, 'falta', v_falta_leasing);

    v_tras_leasing := v_resto;

    -- ---- 4 · Lo demás, con lo que sobra: lo que cobra interés primero (orden del reparto)
    FOR d IN
        SELECT CASE WHEN i ->> 'clase' = 'sueldo' OR i ->> 'origen' IN ('liquidacion', 'fondo') THEN coalesce(ia.fn_fin_grupo(i ->> 'origen', (i ->> 'id')::bigint), 'Sueldos')
                    ELSE coalesce(nullif(i ->> 'acreedor', ''), regexp_replace(i ->> 'titulo', ' · \d{2}/\d{4}.*$', '')) END AS a_quien,
               (i ->> 'clp')::numeric AS clp, (i ->> 'tasa')::numeric AS tasa, (i ->> 'critico')::boolean AS critico, (i ->> 'primero')::boolean AS primero,
               (i ->> 'dias_atraso')::int AS atraso
          FROM jsonb_array_elements(coalesce(p_de -> 'items', '[]'::jsonb)) WITH ORDINALITY t(i, pos)
         WHERE i ->> 'clase' <> 'cuota' AND NOT coalesce((i ->> 'quitado')::boolean, false)
         ORDER BY pos
    LOOP
        EXIT WHEN jsonb_array_length(v_pagos) >= 5;
        CONTINUE WHEN d.clp > v_resto;
        v_resto := v_resto - d.clp;
        v_pagos := v_pagos || jsonb_build_object('a_quien', d.a_quien, 'monto', d.clp,
            'por_que', CASE WHEN d.primero THEN 'Gerencia lo marcó «pagar primero».'
                            WHEN d.tasa IS NOT NULL THEN format('Cobra %s %% de interés por mes.', replace(d.tasa::text, '.', ','))
                            WHEN d.critico THEN 'Es un proveedor de combustible.'
                            ELSE format('Vencido hace %s días.', d.atraso) END);
    END LOOP;
    v_sobra := v_resto;
    v_prior := v_prior || jsonb_build_object(
        'orden', 4, 'codigo', 'resto', 'estado', CASE WHEN jsonb_array_length(v_pagos) > 0 THEN 'verde' ELSE 'gris' END,
        'titulo', 'Con lo que sobra',
        'texto', CASE
            WHEN v_tras_leasing <= 0 THEN 'No sobra plata para otras deudas: primero hay que cubrir lo de arriba.'
            WHEN jsonb_array_length(v_pagos) = 0 THEN 'No hay otras deudas vencidas que entren con lo que sobra.'
            ELSE format('Después de lo de arriba quedan %s. Pagá en este orden:', fin.fn_texto_plata(v_tras_leasing)) END,
        'por_que', 'Primero lo que cobra interés (la deuda más cara), después los proveedores de combustible y después lo más viejo.',
        'pagos', v_pagos, 'sobra', v_sobra,
        'despues', CASE WHEN v_sobra > 0 THEN format('Después de esos pagos quedan %s: conviene dejarlos como reserva para operar (la reserva completa que fijó Gerencia es de %s).',
                                                    fin.fn_texto_plata(v_sobra), fin.fn_texto_plata(v_espalda)) END);

    -- Lo que hace dudar de los números
    SELECT coalesce(jsonb_agg(a), '[]'::jsonb) INTO v_faltan
      FROM jsonb_array_elements_text(coalesce(r -> 'avisos', '[]'::jsonb)) a
     WHERE a ~* 'cartola|sin conciliar|sin liquidación preparada|todavía no están en el plan';

    -- El semáforo y la frase de arriba
    v_estado := CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_prior) x WHERE x ->> 'estado' = 'rojo') THEN 'rojo'
                     WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_prior) x WHERE x ->> 'estado' = 'ambar') THEN 'ambar' ELSE 'verde' END;
    v_titulo := CASE
        WHEN v_op_falta > 0 THEN format('Hoy la plata no alcanza ni para operar: faltan %s para combustible y fondos. Conseguir esa plata es lo primero.', fin.fn_texto_plata(v_op_falta))
        WHEN v_su_falta > 0 THEN format('Operar está cubierto, pero para los sueldos del %s faltan %s. No pagues otras deudas hasta cubrirlos.', fin.fn_texto_dia(v_pago), fin.fn_texto_plata(v_su_falta))
        WHEN v_falta_leasing > 0 THEN format('Operar y sueldos están cubiertos. Hay leasing en riesgo de secuestro y faltan %s para dejarlos en 1 cuota atrasada.', fin.fn_texto_plata(v_falta_leasing))
        WHEN v_riesgo > 0 THEN 'Operar y sueldos están cubiertos. Hoy lo más importante es pagar los leasing en riesgo de secuestro.'
        WHEN jsonb_array_length(v_pagos) > 0 THEN 'Operar, sueldos y leasing están en orden. Con lo que sobra, conviene bajar las deudas que cobran interés.'
        ELSE 'Operar, sueldos y leasing están en orden.' END;

    RETURN jsonb_build_object(
        'hoy', v_hoy, 'estado', v_estado, 'titulo', v_titulo,
        'plata', v_plata, 'entra', coalesce((r #>> '{dinero,entra_clp}')::numeric, 0), 'caja_hoy', coalesce((r #>> '{dinero,en_caja}')::numeric, 0),
        'fecha_sueldos', v_pago,
        'prioridades', v_prior,
        'datos_que_faltan', v_faltan,
        'reglas', jsonb_build_object('operar_dias', v_dias_op, 'sueldos_dia_habil', v_n, 'leasing_urgente_desde', v_urg, 'leasing_secuestro', 3,
                                     'reserva_completa_para_operar', v_espalda,
                                     'texto', format('Iris ordena así: 1) combustible y fondos de los choferes para %s días, 2) sueldos del %s.º día hábil, 3) que ningún leasing llegue a 3 cuotas atrasadas (urgente desde %s), 4) lo demás, primero lo que cobra interés.',
                                                     v_dias_op, v_n, v_urg)),
        'calculado_en', now());
END $f$;
COMMENT ON FUNCTION fin.fn_iris_caja_calcular(jsonb) IS 'Migración 418: el consejo de Iris sobre qué pagar (operar → sueldos del 4.º día hábil → leasing sin 3 cuotas atrasadas → lo demás). Interna.';
REVOKE ALL ON FUNCTION fin.fn_iris_caja_calcular(jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION fin.fn_iris_caja(p_opciones jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
BEGIN
    PERFORM fin.fn_exigir_lectura_finanzas();
    RETURN fin.fn_iris_caja_calcular(p_opciones);
END $f$;
COMMENT ON FUNCTION fin.fn_iris_caja(jsonb) IS 'Migración 418: «Iris recomienda» del planificador de caja.';

-- Permisos: la pública como el reparto; las internas, sin permisos
DO $p$
DECLARE g text;
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_iris_caja(jsonb) FROM PUBLIC;
    FOR g IN SELECT r.rolname FROM pg_roles r WHERE r.rolname LIKE 'tc\_%' OR r.rolname IN ('authenticated', 'anon') LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION fin.fn_iris_caja_calcular(jsonb) FROM %I', g);
        IF has_function_privilege(g, 'fin.fn_plan_caja_reparto(jsonb)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_iris_caja(jsonb) TO %I', g);
        ELSE
            EXECUTE format('REVOKE ALL ON FUNCTION fin.fn_iris_caja(jsonb) FROM %I', g);
        END IF;
    END LOOP;
END $p$;

-- El orden guardado del reparto pasa a las prioridades de la empresa, solo si nadie lo cambió
UPDATE ref.parametro SET valor = '["espalda","sueldos","cuotas","deudas"]'::jsonb
 WHERE codigo = 'fin.plan_caja_orden' AND eliminado_en IS NULL AND valor = '["cuotas","sueldos","espalda","deudas"]'::jsonb;

-- =====================================================================================
-- Iris 22 · la lectura del chat y las instrucciones
-- =====================================================================================
CREATE OR REPLACE FUNCTION ia.fn_lectura_consejo_caja(p_entrada jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
 SET jit TO 'off'
AS $f$
DECLARE e jsonb := coalesce(p_entrada, '{}'::jsonb);
BEGIN
    IF NOT (ia.fn_puede_asistente() OR session_user = 'postgres') THEN RAISE EXCEPTION 'Iris es para Gerencia' USING ERRCODE = '42501'; END IF;
    IF e ? 'entra' AND jsonb_typeof(e -> 'entra') <> 'null' AND ia.fn_monto(e -> 'entra') IS NULL THEN
        RAISE EXCEPTION 'No entendí cuánta plata entra: mandá el número completo, por ejemplo 150000000' USING ERRCODE = '22023';
    END IF;
    RETURN fin.fn_iris_caja_calcular(jsonb_strip_nulls(jsonb_build_object(
        'entra', ia.fn_monto(e -> 'entra'), 'entra_moneda', upper(ia.fn_texto(e -> 'entra_moneda', 3)))));
END $f$;
COMMENT ON FUNCTION ia.fn_lectura_consejo_caja(jsonb) IS 'Iris 22: qué pagar primero según las prioridades de la empresa (operar, sueldos, leasing, lo demás).';

DO $p$
DECLARE g text; f constant text := 'ia.fn_lectura_consejo_caja(jsonb)';
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOR g IN SELECT r.rolname FROM pg_roles r WHERE (r.rolname LIKE 'tc\_%' AND r.rolname <> 'tc_cliente') OR r.rolname = 'authenticated' LOOP
        IF has_function_privilege(g, 'ia.fn_lectura_reparto_plata(jsonb)', 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f, g);
        ELSE
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, g);
        END IF;
    END LOOP;
END $p$;

INSERT INTO ia.asistente_herramienta (codigo, orden, descripcion, etiqueta, leyendo, pantalla, entrada, activa)
VALUES ('consejo_caja', 39,
        'El consejo de qué pagar primero, con las prioridades de la empresa: 1) combustible y fondos de los choferes, 2) sueldos del 4.º día hábil, '
        || '3) ningún leasing con 3 cuotas atrasadas (riesgo de secuestro), 4) lo demás, primero lo que cobra interés. Ya trae el texto claro para Gerencia. '
        || 'Usala ante «¿qué pagamos?», «¿qué pago primero?», «¿alcanza para los sueldos?», «¿hay leasing en riesgo?», «entran X, ¿qué hacemos?».',
        'Consejo de caja', 'Mirando qué conviene pagar…', '/finanzas/cobros-pagos?ver=plan',
        '{"type": "object", "properties": {"entra": {"type": "number", "description": "Plata que entra, en números (por ejemplo 150000000)"}, "entra_moneda": {"type": "string", "enum": ["CLP", "USD", "ARS"]}}}'::jsonb,
        true)
ON CONFLICT (codigo) DO UPDATE
   SET descripcion = EXCLUDED.descripcion, etiqueta = EXCLUDED.etiqueta, leyendo = EXCLUDED.leyendo, pantalla = EXCLUDED.pantalla,
       entrada = EXCLUDED.entrada, activa = true;

DO $do$
DECLARE v_def text := replace(pg_get_functiondef('ia.fn_herramienta(text, jsonb)'::regprocedure), E'\r', '');
        v_a2 constant text := 'ELSE ia.fn_lectura_tipo_cambio(p_entrada) END);';
BEGIN
    IF v_def LIKE '%''consejo_caja''%' THEN RETURN; END IF;
    IF v_def !~ 'p_codigo IN \(''viento_en_ruta''[^)]*\)' OR position(v_a2 IN v_def) = 0 THEN
        RAISE EXCEPTION 'ia.fn_herramienta no es la que esperaba esta migración: avisar antes de seguir';
    END IF;
    v_def := regexp_replace(v_def, '(p_codigo IN \(''viento_en_ruta''[^)]*)\)', '\1, ''consejo_caja'')');
    v_def := replace(v_def, v_a2, 'WHEN ''consejo_caja'' THEN ia.fn_lectura_consejo_caja(p_entrada)
                    ' || v_a2);
    EXECUTE v_def;
END $do$;

DO $do$
DECLARE
    v_def text := replace(pg_get_functiondef('ia.fn_instrucciones_asistente()'::regprocedure), E'\r', '');
    v_nuevo constant text := $t$
        || ' CONSEJO DE CAJA (las prioridades de la empresa, valen por encima de cualquier otro orden). Ante «¿qué pagamos?», «¿qué pago primero?», '
        || '«¿alcanza para los sueldos?» o «entran X, ¿qué hacemos?», usá «consejo_caja» y respondé como asesora financiera, en palabras simples, '
        || 'con números redondos («4,8 millones») y sin palabras técnicas. Siempre en este orden: '
        || '1) Combustible y fondos fijos de los choferes (tasas, peajes, aduana): es la prioridad total, sin eso no se opera. '
        || '2) Sueldos: se pagan el 4.º día hábil de cada mes y siempre tiene que haber caja para esa fecha; decí la fecha y cuánto falta. '
        || '3) Leasing y créditos: ningún contrato puede llegar a 3 cuotas atrasadas, porque la justicia chilena puede secuestrar el vehículo y se cae el plan; '
        || 'con 2 atrasadas es urgente: decí cuántas cuotas pagar para dejarlo en 1. '
        || '4) Lo demás, primero lo que cobra interés. '
        || 'Empezá por la frase de «titulo», después cada prioridad con su estado (en orden), y al final «datos_que_faltan» si hay. '
        || 'No inventes montos: todos salen de la lectura. No muestres sueldos por persona. Es una propuesta: los pagos se registran en Por pagar.'$t$;
BEGIN
    IF v_def LIKE '%«consejo_caja»%' THEN RETURN; END IF;
    IF v_def !~ '\$function\$\s*$' THEN
        RAISE EXCEPTION 'ia.fn_instrucciones_asistente no es la que esperaba esta migración: avisar antes de seguir';
    END IF;
    BEGIN
        EXECUTE regexp_replace(v_def, ';?\s*\$function\$\s*$', v_nuevo || E'\n$function$\n');
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'No se pudo agregar el bloque de consejo de caja a las instrucciones de Iris (%). No se aplicó nada: avisar antes de seguir.', SQLERRM;
    END;
END $do$;

-- La pregunta sugerida, junto a las de finanzas
INSERT INTO ia.asistente_sugerida (codigo, orden, pregunta, herramientas, activa)
SELECT 'finanzas_que_pagar', least(coalesce((SELECT min(s.orden) FROM ia.asistente_sugerida s WHERE s.codigo = 'finanzas_que_hacer'), 1), 32000),
       '¿Qué pagamos primero esta semana?', '[{"herramienta": "consejo_caja", "entrada": {}}]'::jsonb, true
ON CONFLICT (codigo) DO UPDATE SET pregunta = EXCLUDED.pregunta, herramientas = EXCLUDED.herramientas, activa = true;

-- Prueba con los datos de la base (no guarda nada)
DO $t$
DECLARE r jsonb; d date;
BEGIN
    d := fin.fn_dia_habil('2026-12-01', 4);
    IF d <> '2026-12-04' THEN RAISE EXCEPTION 'el 4.º día hábil de diciembre de 2026 debería ser el viernes 4/12 y dio %', d; END IF;
    d := fin.fn_dia_habil('2027-01-01', 4);
    IF d <> '2027-01-07' THEN RAISE EXCEPTION 'el 4.º día hábil de enero de 2027 debería ser el jueves 7/1 y dio %', d; END IF;
    r := fin.fn_iris_caja_calcular('{}'::jsonb);
    IF r ->> 'titulo' IS NULL OR jsonb_array_length(r -> 'prioridades') <> 4 THEN RAISE EXCEPTION 'el consejo salió incompleto'; END IF;
    r := ia.fn_herramienta('consejo_caja', '{"entra": 150000000}'::jsonb);
    IF NOT coalesce((r ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'la lectura de Iris no anduvo: %', coalesce(r ->> 'error', 'sin respuesta'); END IF;
    IF ia.fn_instrucciones_asistente() NOT LIKE '%«consejo_caja»%' THEN RAISE EXCEPTION 'las instrucciones quedaron sin el bloque'; END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'La migración 418 no pasó su prueba (%). No se aplicó nada: avisar antes de seguir.', SQLERRM;
END $t$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 418 aplicada' AS que,
       x ->> 'estado' AS semaforo_de_hoy,
       x ->> 'titulo' AS lo_que_dice_iris,
       x ->> 'fecha_sueldos' AS proximo_pago_de_sueldos,
       (SELECT valor FROM ref.parametro WHERE codigo = 'fin.plan_caja_orden' AND eliminado_en IS NULL) AS orden_guardado_del_reparto
  FROM (SELECT fin.fn_iris_caja_calcular('{}'::jsonb) AS x) z;
