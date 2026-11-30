-- =====================================================================================
-- Migración 393 · Corte por relevo: cerrar el combustible cuando cambia el chofer sin tanque lleno
-- =====================================================================================
-- Pedido (30/11/2026): Coria empezó un viaje con el SXXV29, renunció, y el 23/11 Peña tomó el camión en Mendoza para
-- llevar la carga a Chile. No había tanque lleno en el cambio: el viaje de Coria no se podía cerrar y el cierre
-- CV-000068 (12/11 → 27/11) quedó entero a nombre de Peña.
--
-- Decisiones del usuario:
--   · cortar en el relevo con el combustible estimado: el que deja el tractor cierra ahí; el que lo toma arranca de ese
--     número y cierra en el próximo tanque lleno;
--   · margen sin cargo: en el cierre que sale de un corte estimado, hasta el 5 % de lo estimado no se le cobra a nadie
--     (parámetro fue.relevo_margen_pct).
--
-- Qué agrega:
--   1 · fue.carga_combustible.relevo (y relevo_detalle): una «carga» de 0 L, marcada como corte (es_frontera y
--       tanque_lleno, con faltante = capacidad − lo que se estima que quedaba). Así todo el resto (viajes, cortes,
--       cierres, combustible actual) la trata como un corte más. ck_carga_litros admite 0 L solo si es relevo.
--   2 · fue.fn_corte_por_relevo(camión, momento, chofer que deja, chofer que toma (o NULL si queda parado), km, consumo, motivo):
--       estima lo que quedaba (salió con − lo que consumió + lo que cargó en el medio), anula el cierre borrador que
--       cruzaba el relevo, registra el corte, arma el cierre del que deja y, si ya hay un lleno después, abre el viaje
--       del que toma y arma su cierre. Sin el consumo, lo estima con los km × el consumo promedio de los cierres del
--       camión (o 35 L/100 km).
--   3 · Trigger tg_12b_relevo en fue.cierre_viaje (al crearse):
--       · cierre que termina en un corte por relevo: km y consumo = los estimados (la diferencia da 0 por construcción);
--       · cierre que sale de un corte por relevo: «no imputable» = el margen (5 % del consumo estimado), con motivo.
-- No cambia web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('ops.fn_preparar_cierre_combustible(bigint)') IS NULL OR to_regprocedure('fue.fn_anular_cierre(bigint,integer,text)') IS NULL
       OR to_regprocedure('fue.fn_capacidad_camion(bigint,timestamp with time zone)') IS NULL THEN
        RAISE EXCEPTION 'Faltan funciones del cierre de viaje: no se aplicó nada';
    END IF;
END $v$;

ALTER TABLE fue.carga_combustible ADD COLUMN IF NOT EXISTS relevo boolean NOT NULL DEFAULT false;
ALTER TABLE fue.carga_combustible ADD COLUMN IF NOT EXISTS relevo_detalle jsonb;
COMMENT ON COLUMN fue.carga_combustible.relevo IS
    'Migración 393: corte por relevo de chofer. No es una carga: 0 L, sin estación; el faltante es lo que se estima que faltaba para lleno en el cambio de chofer.';
ALTER TABLE fue.carga_combustible DROP CONSTRAINT IF EXISTS ck_carga_litros;
ALTER TABLE fue.carga_combustible ADD CONSTRAINT ck_carga_litros CHECK (litros > 0 OR (relevo AND litros = 0));

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT 'fue.relevo_margen_pct', '5'::jsonb,
       'Migración 393: en el cierre que sale de un corte por relevo (combustible estimado), este porcentaje del consumo estimado no se le cobra a nadie.'
 WHERE NOT EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fue.relevo_margen_pct');

-- ------------------------------------------------------------------ el corte por relevo
CREATE OR REPLACE FUNCTION fue.fn_corte_por_relevo(p_camion bigint, p_momento timestamptz, p_chofer_deja bigint, p_chofer_toma bigint,
                                                   p_km numeric, p_consumo_l numeric DEFAULT NULL, p_motivo text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE
    s fue.carga_combustible%ROWTYPE; l fue.carga_combustible%ROWTYPE; cv fue.cierre_viaje%ROWTYPE;
    v_cap numeric; v_cargas numeric; v_l100 numeric; v_fuente text; v_consumo numeric; v_queda numeric; v_falta numeric;
    v_id bigint; v_vc_deja bigint; v_vc_toma bigint; v_cv_deja bigint; v_cv_toma bigint; v_anulado text; v_motivo text;
BEGIN
    IF NOT (fue.fn_es_propietario() OR fue.fn_puedo_aprobar_cierres()) THEN
        RAISE EXCEPTION 'El corte por relevo lo hace quien aprueba cierres' USING ERRCODE = '42501';
    END IF;
    v_motivo := coalesce(nullif(btrim(p_motivo), ''), CASE WHEN p_chofer_toma IS NULL THEN 'Queda parado sin chofer' ELSE 'Relevo de chofer' END);
    IF p_km IS NULL OR p_km < 0 OR p_km > 20000 THEN RAISE EXCEPTION 'Escribí los km que hizo el chofer que deja el tractor' USING ERRCODE = '22023'; END IF;
    IF p_consumo_l IS NOT NULL AND (p_consumo_l < 0 OR p_consumo_l > 5000) THEN RAISE EXCEPTION 'Revisá el consumo' USING ERRCODE = '22023'; END IF;
    -- Sin chofer que lo toma: el tractor queda parado (por ejemplo, en la base). El viaje del próximo chofer sale de este corte
    -- cuando Operaciones lo inicie en Tractores y viajes.
    IF p_chofer_deja IS NULL THEN RAISE EXCEPTION 'Elegí el chofer que deja el tractor' USING ERRCODE = '22023'; END IF;
    IF p_chofer_deja = p_chofer_toma THEN RAISE EXCEPTION 'El chofer que deja y el que toma son el mismo' USING ERRCODE = '22023'; END IF;

    PERFORM fue.fn_bloquear(ARRAY[p_camion]);
    -- El lleno de antes (salida) y el de después (si ya está)
    SELECT * INTO s FROM fue.carga_combustible
     WHERE camion_id = p_camion AND es_frontera AND estado_validacion <> 'anulada' AND eliminado_en IS NULL AND fecha_hora < p_momento
     ORDER BY fecha_hora DESC LIMIT 1;
    IF s.id IS NULL THEN RAISE EXCEPTION 'El camión no tiene un tanque lleno antes del relevo' USING ERRCODE = '55000'; END IF;
    IF s.relevo AND p_momento - s.fecha_hora < interval '1 hour' THEN RAISE EXCEPTION 'Ya hay un corte por relevo en ese momento' USING ERRCODE = '23505'; END IF;
    SELECT * INTO l FROM fue.carga_combustible
     WHERE camion_id = p_camion AND es_frontera AND estado_validacion <> 'anulada' AND eliminado_en IS NULL AND fecha_hora > p_momento
     ORDER BY fecha_hora LIMIT 1;
    IF l.id IS NOT NULL AND l.fecha_hora - p_momento < interval '1 hour' THEN
        RAISE EXCEPTION 'Hay un tanque lleno a menos de una hora del relevo: usá ese como corte' USING ERRCODE = '55000';
    END IF;

    -- Cuánto quedaba: salió con (capacidad − faltante) + lo que cargó en el medio − lo que consumió
    v_cap := (fue.fn_capacidad_camion(p_camion, p_momento) ->> 'total_l')::numeric;
    IF v_cap IS NULL THEN RAISE EXCEPTION 'El camión no tiene cargada la capacidad de sus tanques' USING ERRCODE = '55000'; END IF;
    SELECT coalesce(sum(c.litros), 0) INTO v_cargas FROM fue.carga_combustible c
     WHERE c.camion_id = p_camion AND NOT c.es_frontera AND c.deposito_id IS NULL AND c.tanque_reefer_id IS NULL
       AND c.estado_validacion <> 'anulada' AND c.eliminado_en IS NULL AND c.fecha_hora > s.fecha_hora AND c.fecha_hora < p_momento;
    IF p_consumo_l IS NOT NULL THEN
        v_consumo := p_consumo_l; v_fuente := 'escrito';
        v_l100 := CASE WHEN p_km > 0 THEN round(p_consumo_l * 100 / p_km, 2) END;
    ELSE
        SELECT round(avg(x.consumo_l_100km), 2) INTO v_l100 FROM fue.cierre_viaje x
         WHERE x.camion_id = p_camion AND x.estado = 'aprobado' AND x.eliminado_en IS NULL AND x.consumo_l_100km BETWEEN 15 AND 80
           AND x.llegada_ts > p_momento - interval '180 days';
        v_fuente := CASE WHEN v_l100 IS NULL THEN 'consumo por defecto (35 L/100 km)' ELSE 'promedio de los cierres del camión' END;
        v_l100 := coalesce(v_l100, 35);
        v_consumo := round(p_km * v_l100 / 100, 2);
    END IF;
    v_queda := least(greatest(v_cap - s.faltante_lleno_l + v_cargas - v_consumo, 0), v_cap);
    v_falta := round(v_cap - v_queda, 2);

    -- El cierre que cruzaba el relevo (de lleno a lleno) se anula: se arman dos
    SELECT * INTO cv FROM fue.cierre_viaje WHERE carga_salida_id = s.id AND estado <> 'anulado' AND eliminado_en IS NULL;
    IF cv.id IS NOT NULL THEN
        IF cv.estado = 'aprobado' THEN
            RAISE EXCEPTION 'El cierre % ya está aprobado: anulalo primero si corresponde partirlo en el relevo', cv.numero USING ERRCODE = '55000';
        END IF;
        PERFORM fue.fn_anular_cierre(cv.id, cv.version_fila, 'Se parte en el relevo de chofer del ' || to_char(p_momento AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM HH24:MI'));
        v_anulado := cv.numero;
    END IF;

    INSERT INTO fue.carga_combustible (camion_id, chofer_id, fecha_hora, litros, moneda, precio_unitario, importe_original, importe_moneda_base,
                                       medio_pago, origen_dato, es_frontera, tanque_lleno, faltante_lleno_l, faltante_observacion,
                                       tiene_documento, tipo_combustible_id, relevo, relevo_detalle)
    SELECT p_camion, p_chofer_toma, p_momento, 0, ref.fn_moneda_base(), 0, 0, 0,
           'surtidor_propio', 'manual', true, true, v_falta,
           format('Corte por relevo (%s): quedaban unos %s L estimados (%s km × %s L/100 km, %s)', v_motivo,
                  round(v_queda), p_km, v_l100, v_fuente),
           false, m.tipo_combustible_id, true,
           jsonb_build_object('chofer_deja', p_chofer_deja, 'chofer_toma', p_chofer_toma, 'km', p_km, 'consumo_l', v_consumo,
                              'l_100km', v_l100, 'fuente', v_fuente, 'cargas_l', v_cargas, 'salida_id', s.id,
                              'capacidad_l', v_cap, 'queda_l', v_queda, 'motivo', v_motivo, 'cierre_anulado', v_anulado)
      FROM mae.camion m WHERE m.id = p_camion
    RETURNING id INTO v_id;

    -- El viaje del que deja: su cierre termina en el corte
    SELECT id INTO v_vc_deja FROM ops.viaje_chofer
     WHERE carga_salida_id = s.id AND estado <> 'anulado' AND eliminado_en IS NULL;
    IF v_vc_deja IS NOT NULL AND (SELECT chofer_id FROM ops.viaje_chofer WHERE id = v_vc_deja) <> p_chofer_deja THEN
        RAISE EXCEPTION 'El viaje % que sale del lleno anterior figura a nombre de otro chofer: corregí el chofer del viaje antes del corte',
            (SELECT numero FROM ops.viaje_chofer WHERE id = v_vc_deja) USING ERRCODE = '55000';
    END IF;
    IF v_vc_deja IS NOT NULL THEN
        v_cv_deja := ops.fn_preparar_cierre_combustible(v_vc_deja);
    END IF;

    -- El que toma: su viaje sale del corte (si el camión todavía no llenó, queda en viaje hasta el próximo lleno);
    -- si ya hay un lleno después, también su cierre. Sin chofer que lo toma, el tractor queda parado.
    SELECT id INTO v_vc_toma FROM ops.viaje_chofer WHERE carga_salida_id = v_id AND estado <> 'anulado' AND eliminado_en IS NULL;
    IF v_vc_toma IS NULL AND p_chofer_toma IS NOT NULL THEN
        PERFORM ops.fn_vc_permitir();
        INSERT INTO ops.viaje_chofer (camion_id, chofer_id, carga_salida_id, salida_ts, observacion)
        VALUES (p_camion, p_chofer_toma, v_id, p_momento, 'Desde el corte por relevo: ' || v_motivo)
        RETURNING id INTO v_vc_toma;
    END IF;
    IF l.id IS NOT NULL AND v_vc_toma IS NOT NULL THEN
        v_cv_toma := ops.fn_preparar_cierre_combustible(v_vc_toma);
    END IF;

    RETURN jsonb_build_object('corte_id', v_id, 'capacidad_l', v_cap, 'salio_con_l', v_cap - s.faltante_lleno_l, 'cargas_l', v_cargas,
                              'consumo_l', v_consumo, 'l_100km', v_l100, 'fuente', v_fuente, 'quedaba_l', v_queda, 'faltante_l', v_falta,
                              'cierre_anulado', v_anulado,
                              'viaje_deja', (SELECT numero FROM ops.viaje_chofer WHERE id = v_vc_deja),
                              'cierre_deja', (SELECT numero FROM fue.cierre_viaje WHERE id = v_cv_deja),
                              'viaje_toma', (SELECT numero FROM ops.viaje_chofer WHERE id = v_vc_toma),
                              'cierre_toma', (SELECT numero FROM fue.cierre_viaje WHERE id = v_cv_toma));
END $f$;
COMMENT ON FUNCTION fue.fn_corte_por_relevo(bigint, timestamptz, bigint, bigint, numeric, numeric, text) IS
    'Migración 393: corte por relevo de chofer (combustible estimado en el cambio). Cierra el viaje del que deja el tractor y abre el del que lo toma.';
REVOKE ALL ON FUNCTION fue.fn_corte_por_relevo(bigint, timestamptz, bigint, bigint, numeric, numeric, text) FROM PUBLIC;
DO $g$
DECLARE r record;
BEGIN
    -- Los mismos roles que pueden aprobar un cierre
    FOR r IN SELECT DISTINCT a.grantee FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'fue.fn_aprobar_cierre(bigint,integer)'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION fue.fn_corte_por_relevo(bigint, timestamptz, bigint, bigint, numeric, numeric, text) TO %I',
                       pg_get_userbyid(r.grantee));
    END LOOP;
END $g$;

-- ------------------------------------------------------------------ los cierres que tocan un corte por relevo
CREATE OR REPLACE FUNCTION fue.fn_cierre_relevo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $f$
DECLARE s fue.carga_combustible%ROWTYPE; l fue.carga_combustible%ROWTYPE; v_pct numeric;
BEGIN
    SELECT * INTO s FROM fue.carga_combustible WHERE id = NEW.carga_salida_id;
    SELECT * INTO l FROM fue.carga_combustible WHERE id = NEW.carga_llegada_id;
    -- Termina en el relevo: km y consumo son los estimados (con eso se calculó el faltante del corte)
    IF l.relevo AND NEW.km_manual IS NULL AND NEW.consumo_plataforma_manual_l IS NULL THEN
        NEW.km_manual := (l.relevo_detalle ->> 'km')::numeric;
        NEW.consumo_plataforma_manual_l := (l.relevo_detalle ->> 'consumo_l')::numeric;
        NEW.motivo_ajuste := 'Corte por relevo: km y consumo estimados hasta el cambio de chofer';
    END IF;
    -- Sale de un relevo: el margen de la estimación no se le cobra a nadie
    IF s.relevo AND coalesce(NEW.tractor_no_imputable_l, 0) = 0 THEN
        v_pct := ref.fn_parametro_num('fue.relevo_margen_pct', 5);
        NEW.tractor_no_imputable_l := round(coalesce((s.relevo_detalle ->> 'consumo_l')::numeric, 0) * v_pct / 100, 1);
        IF NEW.tractor_no_imputable_l > 0 THEN
            NEW.tractor_no_imputable_motivo := format('Margen del corte por relevo: %s %% de los %s L estimados al cambio de chofer',
                                                      v_pct, round((s.relevo_detalle ->> 'consumo_l')::numeric));
        END IF;
    END IF;
    RETURN NEW;
END $f$;
COMMENT ON FUNCTION fue.fn_cierre_relevo() IS 'Migración 393: km y consumo estimados del cierre que termina en un corte por relevo, y el margen del que sale de uno.';
DROP TRIGGER IF EXISTS tg_12b_relevo ON fue.cierre_viaje;
CREATE TRIGGER tg_12b_relevo BEFORE INSERT ON fue.cierre_viaje FOR EACH ROW EXECUTE FUNCTION fue.fn_cierre_relevo();

COMMIT;

SELECT 'Migración 393 aplicada: fue.fn_corte_por_relevo lista. Para el SXXV29 corré 393_relevo_sxxv29.sql (con simulación).' AS resultado;
