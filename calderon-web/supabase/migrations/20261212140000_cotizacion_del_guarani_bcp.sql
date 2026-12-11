-- Migración 466 · Tipos de cambio: la cotización del guaraní (Banco Central del Paraguay), sola
-- No cambia web.version_base. Usa lo que ya trae el dólar de Chile y de Argentina (fin.fn_actualizar_cotizaciones).
--
-- Pedido (11/12/2026): cargar la cotización del guaraní desde el Banco Central del Paraguay.
-- El BCP no publica una API: publica una planilla diaria en su página (cotización referencial), sin usuario ni clave.
--   https://www.bcp.gov.py/webapps/web/cotizacion/monedas
-- De ahí se lee la fecha de la planilla y cuántos guaraníes vale un dólar.
--
-- Qué hace:
--   1 · Agrega la moneda PYG (Guaraní, sin decimales) si no está.
--   2 · fin.fn_leer_bcp(página): saca de la planilla la fecha, los guaraníes por dólar y los pesos chilenos por dólar.
--       Si la planilla no se entiende o el número es raro (fuera de 3.000 a 20.000 ₲ por dólar), no devuelve nada.
--   3 · fin.fn_actualizar_guarani(): trae la planilla y guarda el tipo de cambio PYG del día, como «oficial»:
--         1 guaraní = (pesos chilenos por dólar) ÷ (guaraníes por dólar)
--       Con el dólar observado que ya tiene el sistema para ese día; si falta, con el que publica el mismo BCP.
--       No pisa un tipo de cambio que ya esté cargado para ese día.
--   4 · fin.fn_actualizar_cotizaciones (la de siempre: botón «Actualizar» y la tarea programada) ahora también trae el
--       guaraní. La anterior queda como fin.fn_actualizar_cotizaciones_sin_pyg. Si el BCP falla, lo demás se carga igual
--       y queda el aviso.
-- Trae solo la planilla del día: el historial se arma de acá en adelante (los días anteriores se cargan a mano).
-- No activa RLS. No usa claves. Se puede correr más de una vez.
-- Resultado: «migración 466 aplicada» y qué leyó del BCP en este momento (fecha, guaraníes por dólar, tipo de cambio).

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_http_get(text)') IS NULL OR to_regclass('fin.importacion_cotizacion') IS NULL
       OR (to_regprocedure('fin.fn_actualizar_cotizaciones(integer,text,jsonb)') IS NULL
           AND to_regprocedure('fin.fn_actualizar_cotizaciones_sin_pyg(integer,text,jsonb)') IS NULL) THEN
        RAISE EXCEPTION 'Falta la actualización automática de cotizaciones (fin.fn_actualizar_cotizaciones): avisar antes de seguir';
    END IF;
END $do$;

-- 1 · La moneda
INSERT INTO ref.moneda (codigo, nombre, simbolo, decimales, es_base)
SELECT 'PYG', 'Guaraní', '₲', 0, false
 WHERE NOT EXISTS (SELECT 1 FROM ref.moneda WHERE codigo = 'PYG');

-- «6.270,32» → 6270.32
CREATE OR REPLACE FUNCTION fin.fn_numero_es(p text)
RETURNS numeric
LANGUAGE sql IMMUTABLE
AS $function$
    SELECT CASE WHEN btrim(p) ~ '^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$' THEN replace(replace(btrim(p), '.', ''), ',', '.')::numeric END
$function$;

-- 2 · Leer la planilla del BCP
CREATE OR REPLACE FUNCTION fin.fn_leer_bcp(p_pagina text)
RETURNS TABLE (fecha date, pyg_por_usd numeric, clp_por_usd numeric)
LANGUAGE plpgsql IMMUTABLE
AS $function$
DECLARE t text; m text[]; v_mes integer; v_f date; v_pyg numeric; v_clp numeric;
BEGIN
    -- sin etiquetas, sin espacios raros, en mayúsculas
    t := regexp_replace(coalesce(p_pagina, ''), '<script[^>]*>.*?</script>|<style[^>]*>.*?</style>', ' ', 'gis');
    t := regexp_replace(t, '<[^>]+>', ' ', 'g');
    t := replace(replace(replace(t, '&nbsp;', ' '), '&#8370;', ' '), '₲', ' ');
    t := upper(regexp_replace(t, '\s+', ' ', 'g'));
    -- «PLANILLA DE COTIZACIONES AL JUEVES 10 DE DICIEMBRE DEL 2026»
    m := regexp_match(t, 'COTIZACIONES AL \S+ (\d{1,2}) DE ([A-ZÁÉÍÓÚ]+) DEL? (\d{4})');
    IF m IS NULL THEN RETURN; END IF;
    v_mes := array_position(ARRAY['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'],
                            CASE m[2] WHEN 'SETIEMBRE' THEN 'SEPTIEMBRE' ELSE m[2] END);
    IF v_mes IS NULL THEN RETURN; END IF;
    BEGIN
        v_f := make_date(m[3]::integer, v_mes, m[1]::integer);
    EXCEPTION WHEN OTHERS THEN RETURN;
    END;
    -- fila del dólar: «DÓLAR ESTADOUNIDENSE USD 1,0000 6.270,32»
    m := regexp_match(t, '\mUSD\M\s+1,0+\s+([\d.]+,\d+)');
    IF m IS NULL THEN RETURN; END IF;
    v_pyg := fin.fn_numero_es(m[1]);
    IF v_pyg IS NULL OR v_pyg < 3000 OR v_pyg > 20000 THEN RETURN; END IF;
    -- fila del peso chileno: «PESO CHILENO CLP 1.031,2200 6,08» (pesos chilenos por dólar)
    m := regexp_match(t, '\mCLP\M\s+([\d.]+,\d+)');
    v_clp := CASE WHEN m IS NOT NULL THEN fin.fn_numero_es(m[1]) END;
    IF v_clp IS NOT NULL AND (v_clp < 300 OR v_clp > 3000) THEN v_clp := NULL; END IF;
    fecha := v_f; pyg_por_usd := v_pyg; clp_por_usd := v_clp;
    RETURN NEXT;
END $function$;

-- 3 · Traer y guardar el guaraní del día
CREATE OR REPLACE FUNCTION fin.fn_actualizar_guarani(p_origen text DEFAULT 'manual', p_pagina text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_url constant text := 'https://www.bcp.gov.py/webapps/web/cotizacion/monedas';
    v_base text := ref.fn_moneda_base();
    v_estado integer; v_cuerpo text; v_fecha date; v_pyg numeric; v_clpusd numeric; v_usd numeric; v_tasa numeric; v_fuente text; v_n integer := 0;
    v_hoy date := (now() AT TIME ZONE 'America/Santiago')::date; v_aviso text; v_ok boolean := true;
BEGIN
    BEGIN
        IF p_pagina IS NOT NULL THEN
            v_cuerpo := p_pagina; v_estado := 200;
        ELSE
            SELECT h.status, h.content INTO v_estado, v_cuerpo FROM fin.fn_http_get(v_url) h;
        END IF;
        IF v_estado <> 200 THEN
            v_ok := false; v_aviso := format('Banco Central del Paraguay respondió %s', v_estado);
        ELSE
            SELECT x.fecha, x.pyg_por_usd, x.clp_por_usd INTO v_fecha, v_pyg, v_clpusd FROM fin.fn_leer_bcp(v_cuerpo) x;
            IF v_fecha IS NULL THEN
                v_ok := false;
                v_aviso := 'Banco Central del Paraguay: no se pudo leer la planilla (¿cambió la página?). Empieza así: '
                           || left(regexp_replace(regexp_replace(coalesce(v_cuerpo, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g'), 200);
            ELSIF v_fecha > v_hoy + 1 OR v_fecha < v_hoy - 15 THEN
                v_ok := false; v_aviso := format('Banco Central del Paraguay: la planilla es del %s, no se guarda', to_char(v_fecha, 'DD/MM/YYYY'));
            ELSIF v_base = 'USD' THEN
                v_tasa := 1 / v_pyg; v_fuente := 'Banco Central del Paraguay · cotización referencial';
            ELSIF v_base = 'CLP' THEN
                -- el dólar observado que ya tiene el sistema para ese día (último «oficial» hasta la fecha, no más de 7 días atrás)
                SELECT t.tasa INTO v_usd FROM fin.tipo_cambio t
                 WHERE t.moneda_origen = 'USD' AND t.moneda_destino = 'CLP' AND t.tipo = 'oficial' AND t.eliminado_en IS NULL
                   AND t.fecha <= v_fecha AND t.fecha >= v_fecha - 7
                 ORDER BY t.fecha DESC LIMIT 1;
                IF v_usd IS NOT NULL THEN
                    v_tasa := v_usd / v_pyg; v_fuente := 'Cruce: dólar observado (BCCh) ÷ referencial (BCP)';
                ELSIF v_clpusd IS NOT NULL THEN
                    v_tasa := v_clpusd / v_pyg; v_fuente := 'Banco Central del Paraguay · cotización referencial (peso chileno y guaraní por dólar)';
                ELSE
                    v_ok := false; v_aviso := 'Guaraní: falta el dólar del día para pasarlo a pesos chilenos';
                END IF;
            ELSE
                v_ok := false; v_aviso := format('Guaraní: la cotización automática cubre moneda base CLP o USD (hoy es %s)', v_base);
            END IF;
            IF v_tasa IS NOT NULL AND round(v_tasa, 8) > 0 THEN
                INSERT INTO fin.tipo_cambio (fecha, moneda_origen, moneda_destino, tasa, tipo, fuente)
                SELECT v_fecha, 'PYG', v_base, round(v_tasa, 8), 'oficial', v_fuente
                 WHERE NOT EXISTS (SELECT 1 FROM fin.tipo_cambio t
                                    WHERE t.fecha = v_fecha AND t.moneda_origen = 'PYG' AND t.moneda_destino = v_base
                                      AND t.tipo = 'oficial' AND t.eliminado_en IS NULL);
                GET DIAGNOSTICS v_n = ROW_COUNT;
            END IF;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_ok := false; v_aviso := 'Banco Central del Paraguay: ' || SQLERRM;
    END;
    INSERT INTO fin.importacion_cotizacion (origen, desde, hasta, ok, insertadas, detalle)
    VALUES (CASE WHEN p_origen = 'programada' THEN 'programada' ELSE 'manual' END, coalesce(v_fecha, v_hoy), coalesce(v_fecha, v_hoy), v_ok, v_n,
            coalesce(v_aviso, format('Guaraní (BCP): %s ₲ por dólar', v_pyg)));
    RETURN jsonb_build_object('ok', v_ok, 'insertadas', v_n, 'fecha', v_fecha, 'pyg_por_usd', v_pyg,
                              'tasa', round(v_tasa, 8), 'moneda_base', v_base, 'fuente', v_fuente, 'aviso', v_aviso);
END $function$;

-- 4 · La de siempre ahora también trae el guaraní
DO $do$
BEGIN
    IF to_regprocedure('fin.fn_actualizar_cotizaciones_sin_pyg(integer,text,jsonb)') IS NULL THEN
        ALTER FUNCTION fin.fn_actualizar_cotizaciones(integer, text, jsonb) RENAME TO fn_actualizar_cotizaciones_sin_pyg;
    END IF;
END $do$;

CREATE OR REPLACE FUNCTION fin.fn_actualizar_cotizaciones(p_dias integer DEFAULT 10, p_origen text DEFAULT 'manual', p_bcra jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v jsonb; g jsonb;
BEGIN
    v := fin.fn_actualizar_cotizaciones_sin_pyg(p_dias, p_origen, p_bcra);
    BEGIN
        g := fin.fn_actualizar_guarani(p_origen, NULL);
    EXCEPTION WHEN OTHERS THEN
        g := jsonb_build_object('ok', false, 'insertadas', 0, 'aviso', 'Banco Central del Paraguay: ' || SQLERRM);
    END;
    RETURN v || jsonb_build_object(
        'insertadas', coalesce((v ->> 'insertadas')::integer, 0) + coalesce((g ->> 'insertadas')::integer, 0),
        'avisos', coalesce(v -> 'avisos', '[]'::jsonb) || CASE WHEN g ->> 'aviso' IS NOT NULL THEN jsonb_build_array(g ->> 'aviso') ELSE '[]'::jsonb END,
        'guarani', g);
END $function$;

-- Permisos: la nueva, como la anterior; el resto es interno
DO $g$
DECLARE r record;
BEGIN
    REVOKE ALL ON FUNCTION fin.fn_actualizar_cotizaciones(integer, text, jsonb), fin.fn_actualizar_guarani(text, text),
                           fin.fn_leer_bcp(text), fin.fn_numero_es(text) FROM PUBLIC;
    FOR r IN SELECT DISTINCT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(x.grantee::regrole::text) END AS rol
               FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              WHERE p.oid = 'fin.fn_actualizar_cotizaciones_sin_pyg(integer,text,jsonb)'::regprocedure AND x.privilege_type = 'EXECUTE' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fin.fn_actualizar_cotizaciones(integer, text, jsonb) TO %s', r.rol);
    END LOOP;
END $g$;

NOTIFY pgrst, 'reload schema';

-- Probar ahora mismo contra el BCP (guarda el guaraní de hoy si lo puede leer)
CREATE TEMP TABLE _g466 ON COMMIT DROP AS SELECT fin.fn_actualizar_guarani('manual', NULL) AS g;

SELECT 'migración 466 aplicada' AS resultado,
       CASE WHEN (g ->> 'ok')::boolean THEN 'sí' ELSE 'NO' END AS leyo_el_bcp,
       g ->> 'fecha' AS fecha_de_la_planilla,
       g ->> 'pyg_por_usd' AS guaranies_por_dolar,
       g ->> 'tasa' AS un_guarani_en_moneda_base,
       g ->> 'moneda_base' AS moneda_base,
       g ->> 'insertadas' AS guardados,
       g ->> 'aviso' AS aviso
  FROM _g466;

COMMIT;
