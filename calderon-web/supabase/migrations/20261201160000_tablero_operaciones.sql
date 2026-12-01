-- =====================================================================================
-- Migración 399 · Tablero de Operaciones (Viajes › Tablero)
-- =====================================================================================
-- Pedido (01/12/2026): un tablero para Operaciones que diga si se trabaja de forma eficiente y ordenada, cuántas
-- operaciones se hacen, cuántas hacen falta para cubrir los gastos fijos y una meta. Maqueta aprobada el 01/12.
--
-- Decisión del usuario: «el objetivo debe ser alcanzable».
--   · Piso (equilibrio): las operaciones por mes que cubren los gastos fijos y las cuotas. Sale de la misma cuenta que
--     usa Iris (ia.fn_lectura_proyeccion): gastos fijos cargados, choferes, otros gastos, y lo que deja cada operación.
--   · Meta del mes: lo que se hizo en las últimas 4 semanas completas, llevado al mes, + ops.tablero_meta_mejora_pct
--     (10 %). Nunca menos que el piso ni más de lo que puede hacer la flota disponible.
--   · Lo máximo posible: camiones disponibles (sin taller y con chofer) × días del mes ÷ días por operación (medidos en
--     los viajes de chofer cerrados de los últimos 90 días) × ops.tablero_capacidad_pct (90 %).
--   · Referencia: las operaciones que harían falta para ganar ops.tablero_meta_margen_pct (12 %) de lo facturado.
--
-- Lo que trae ops.fn_tablero_operaciones() (jsonb):
--   meta · semanas (12) · flota hoy (estado de cada camión y los parados) · eficiencia (30 días contra los 30 anteriores)
--   · orden (pendientes con enlace) · clientes (30 días) · camiones (30 días) · avisos.
--
-- La proyección de Iris exige Gerencia; el tablero lo ven también Operaciones, Telemetría, RR. HH., Finanzas, TI,
-- Auditoría y Ventas. Por eso se copia como ops.fn_tablero_proyeccion_399 sin ese control (solo la llama el tablero).
-- Si una Iris posterior cambia ia.fn_lectura_proyeccion, se vuelve a correr esta migración para copiarla otra vez.
--
-- No cambia datos ni web.version_base. Se puede correr más de una vez. Antes de terminar arma el tablero con los datos
-- de la base: si falla, no deja nada aplicado.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regprocedure('ia.fn_lectura_proyeccion(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Falta la proyección de Iris (iris_11_proyeccion): no se aplicó nada';
    END IF;
    IF to_regprocedure('ops.fn_operaciones_incompletas_de(text)') IS NULL OR to_regprocedure('fue.fn_cierres_pendientes()') IS NULL
       OR to_regprocedure('ops.fn_rutas_de_chofer(bigint)') IS NULL OR to_regprocedure('tel.fn_chofer_en(bigint,timestamptz,text)') IS NULL
       OR to_regprocedure('ven.fn_precio_servicio(bigint)') IS NULL THEN
        RAISE EXCEPTION 'Faltan funciones de operaciones, cierres, rutas o precios: no se aplicó nada';
    END IF;
END $v$;

INSERT INTO ref.parametro (codigo, valor, descripcion)
SELECT x.c, x.v::jsonb, x.d FROM (VALUES
    ('ops.tablero_meta_mejora_pct', '10', 'Migración 399: la meta del mes es lo hecho en las últimas 4 semanas completas, llevado al mes, más este porcentaje.'),
    ('ops.tablero_meta_margen_pct', '12', 'Migración 399: ganancia sobre lo facturado que se muestra como referencia en el tablero de operaciones.'),
    ('ops.tablero_capacidad_pct', '90', 'Migración 399: qué parte de la capacidad teórica de la flota se toma como lo máximo posible en el mes.'),
    ('ops.tablero_dias_por_operacion', '7', 'Migración 399: días por operación cuando no hay viajes de chofer cerrados para medirlo.'),
    ('ops.tablero_km_dia_trabajo', '50', 'Migración 399: km en un día para contar que el camión trabajó (los demás días cuenta como parado).'),
    ('ops.tablero_horas_a_tiempo', '3', 'Migración 399: horas de margen sobre la entrega pactada para contar la entrega como a tiempo.')
) x(c, v, d)
WHERE NOT EXISTS (SELECT 1 FROM ref.parametro p WHERE p.codigo = x.c);

-- ------------------------------------------------------------------ la proyección de Iris, sin el control de Gerencia
DO $c$
DECLARE d text; d2 text;
BEGIN
    d := pg_get_functiondef('ia.fn_lectura_proyeccion(jsonb)'::regprocedure);
    d2 := regexp_replace(d, 'IF NOT \(ia\.fn_puede_asistente\(\)[^\n]*END IF;', '-- (migración 399: sin el control de Gerencia; solo la llama ops.fn_tablero_operaciones)');
    IF d2 = d THEN
        RAISE EXCEPTION 'No encontré el control de Gerencia en ia.fn_lectura_proyeccion: no se aplicó nada';
    END IF;
    d2 := regexp_replace(d2, 'FUNCTION ia\.fn_lectura_proyeccion\(', 'FUNCTION ops.fn_tablero_proyeccion_399(');
    IF d2 !~ 'FUNCTION ops\.fn_tablero_proyeccion_399\(' THEN
        RAISE EXCEPTION 'No pude copiar ia.fn_lectura_proyeccion: no se aplicó nada';
    END IF;
    EXECUTE d2;
END $c$;
REVOKE ALL ON FUNCTION ops.fn_tablero_proyeccion_399(jsonb) FROM PUBLIC;
COMMENT ON FUNCTION ops.fn_tablero_proyeccion_399(jsonb) IS
    'Migración 399: copia de ia.fn_lectura_proyeccion sin el control de Gerencia. Solo la usa ops.fn_tablero_operaciones.';

-- ------------------------------------------------------------------ el tablero
CREATE OR REPLACE FUNCTION ops.fn_tablero_operaciones()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER  -- usa tablas temporales para no repetir las cuentas (no cambia ningún dato)
SET search_path TO 'pg_catalog', 'public', 'extensions'
SET jit TO 'off'
AS $f$
DECLARE
    v_zona constant text := 'America/Argentina/Mendoza';
    v_hoy date := mae.fn_hoy();
    v_mes date; v_fin date; v_dias_mes integer; v_dia integer; v_lunes date; v_desde30 date; v_desde60 date;
    v_mejora numeric := ref.fn_parametro_num('ops.tablero_meta_mejora_pct', 10);
    v_margen numeric := ref.fn_parametro_num('ops.tablero_meta_margen_pct', 12);
    v_cap_pct numeric := ref.fn_parametro_num('ops.tablero_capacidad_pct', 90);
    v_dias_op_param numeric := ref.fn_parametro_num('ops.tablero_dias_por_operacion', 7);
    v_km_dia numeric := ref.fn_parametro_num('ops.tablero_km_dia_trabajo', 50);
    v_horas_tiempo numeric := ref.fn_parametro_num('ops.tablero_horas_a_tiempo', 3);
    p jsonb; v_avisos text[] := '{}';
    v_aporte numeric; v_ingreso numeric; v_gasto_op numeric; v_cubrir numeric; v_cubrir_gastos numeric;
    v_eq_gastos integer; v_piso integer; v_piso_con_cuotas boolean := false;
    v_ult4 integer; v_meta_bruta integer; v_meta integer; v_cap integer; v_ref integer;
    v_hechas integer; v_futuras integer; v_proy integer; v_mes_pasado integer; v_faltan integer; v_quedan integer;
    v_disp integer; v_total_cam integer; v_dias_op numeric; v_dias_op_ant numeric; v_dias_op_medido boolean;
    v_semanas jsonb; v_flota jsonb; v_parados jsonb; v_estados jsonb; v_trabajando integer;
    v_efic jsonb; v_orden jsonb := '[]'; v_clientes jsonb; v_camiones jsonb; v_ult30 integer;
    v_n integer; v_n2 integer; v_j jsonb; v_t text;
    v_kmv numeric; v_kmv_ant numeric; v_cons numeric; v_cons_ant numeric; v_tiempo numeric; v_tiempo_ant numeric; v_tiempo_n integer;
BEGIN
    IF NOT (session_user = 'postgres'
            OR EXISTS (SELECT 1 FROM seg.usuario_rol ur WHERE ur.usuario_id = aud.fn_usuario_actual()
                        AND ur.rol_codigo = ANY (ARRAY['gerencia', 'operaciones', 'analista_control', 'rrhh', 'finanzas', 'ti', 'auditor', 'comercial']))) THEN
        RAISE EXCEPTION 'El tablero de operaciones es para la oficina' USING ERRCODE = '42501';
    END IF;

    v_mes := date_trunc('month', v_hoy)::date;
    v_fin := (v_mes + interval '1 month' - interval '1 day')::date;
    v_dias_mes := extract(day FROM v_fin)::integer;
    v_dia := extract(day FROM v_hoy)::integer;
    v_quedan := v_dias_mes - v_dia + 1;
    v_lunes := date_trunc('week', v_hoy)::date;
    v_desde30 := v_hoy - 29;
    v_desde60 := v_hoy - 59;

    -- 1) La cuenta de Iris: lo que deja cada operación y lo que hay que cubrir
    BEGIN
        p := ops.fn_tablero_proyeccion_399('{}');
    EXCEPTION WHEN OTHERS THEN
        p := '{}';
        v_avisos := v_avisos || ('No se pudo hacer la cuenta del equilibrio: ' || SQLERRM);
    END;
    v_aporte := (p #>> '{por_operacion_usd,aporte}')::numeric;
    v_ingreso := (p #>> '{por_operacion_usd,ingreso_promedio}')::numeric;
    v_gasto_op := (p #>> '{por_operacion_usd,gasto_por_hacerla}')::numeric;
    v_cubrir_gastos := (p #>> '{a_cubrir_por_mes_usd,total}')::numeric;
    v_eq_gastos := (p #>> '{punto_de_equilibrio,operaciones_por_mes}')::integer;
    -- Fijos + cuotas (decisión del usuario): si la cuenta trae lo que se paga y no es gasto (cuotas de vehículos), el piso lo incluye
    IF p #> '{punto_de_equilibrio,contando_tambien_lo_que_se_paga_y_no_es_gasto,operaciones_por_mes}' IS NOT NULL THEN
        v_piso := (p #>> '{punto_de_equilibrio,contando_tambien_lo_que_se_paga_y_no_es_gasto,operaciones_por_mes}')::integer;
        v_cubrir := (p #>> '{punto_de_equilibrio,contando_tambien_lo_que_se_paga_y_no_es_gasto,usd_por_mes}')::numeric;
        v_piso_con_cuotas := true;
    ELSE
        v_piso := v_eq_gastos;
        v_cubrir := v_cubrir_gastos;
    END IF;
    v_mes_pasado := (p #>> '{operaciones_del_mes,mes_pasado_completo}')::integer;
    IF jsonb_typeof(p -> 'datos_que_faltan') = 'array' THEN
        v_avisos := v_avisos || ARRAY(SELECT x FROM jsonb_array_elements_text(p -> 'datos_que_faltan') x WHERE x !~* '^Van pocos días');
    END IF;

    -- 2) Las operaciones propias (mismo criterio que Iris: no canceladas, sin terceros, sin vacíos sin precio)
    CREATE TEMP TABLE IF NOT EXISTS t399_ops (id bigint, fecha date, cliente_id bigint, estado text, usd numeric) ON COMMIT DROP;
    TRUNCATE t399_ops;
    INSERT INTO t399_ops
    SELECT s.id, s.fecha_operacion, s.cliente_id, s.estado,
           coalesce(nullif(ven.fn_precio_servicio(s.id) ->> 'importe', '')::numeric,
                    (SELECT round(sum(ven.fn_a_usd(r.importe, fa.moneda::text, fa.fecha_emision)), 2)
                       FROM ven.factura_renglon r JOIN ven.factura fa ON fa.id = r.factura_id
                      WHERE r.servicio_id = s.id AND fa.estado IN ('emitida', 'cobrada') AND fa.eliminado_en IS NULL))
      FROM ops.servicio_comercial s
     WHERE s.eliminado_en IS NULL AND s.estado <> 'cancelado' AND s.transportista_id IS NULL
       AND s.fecha_operacion BETWEEN least(v_lunes - 84, v_desde60) AND v_fin;
    DELETE FROM t399_ops o USING ops.servicio_comercial s WHERE s.id = o.id AND coalesce(s.contenedor_vacio, false) AND o.usd IS NULL;

    SELECT (count(*) FILTER (WHERE fecha BETWEEN v_lunes - 28 AND v_lunes - 1))::integer,
           (count(*) FILTER (WHERE fecha BETWEEN v_mes AND v_hoy))::integer,
           (count(*) FILTER (WHERE fecha > v_hoy AND fecha <= v_fin))::integer,
           (count(*) FILTER (WHERE fecha BETWEEN v_desde30 AND v_hoy))::integer
      INTO v_ult4, v_hechas, v_futuras, v_ult30
      FROM t399_ops;

    -- 3) La flota: camiones activos o en taller, con su chofer y los días sin moverse
    CREATE TEMP TABLE IF NOT EXISTS t399_cam (id bigint, patente text, estado text, chofer_id bigint, chofer text, cargado boolean,
                                              ult_mov date, dias_parado integer, situacion text) ON COMMIT DROP;
    TRUNCATE t399_cam;
    INSERT INTO t399_cam (id, patente, estado, chofer_id, cargado, ult_mov)
    SELECT c.id, c.patente, c.estado, tel.fn_chofer_en(c.id, now()),
           (SELECT t.con_carga FROM ops.tramo_operativo t WHERE t.camion_id = c.id AND t.estado = 'en_curso' AND t.eliminado_en IS NULL
             ORDER BY t.inicio_real DESC NULLS LAST LIMIT 1),
           (SELECT max(a.fecha) FROM tel.agregado_diario_camion a WHERE a.camion_id = c.id AND a.km >= v_km_dia AND a.fecha <= v_hoy)
      FROM mae.camion c
     WHERE c.eliminado_en IS NULL AND c.fecha_baja IS NULL AND c.estado IN ('activo', 'taller');
    UPDATE t399_cam SET chofer = ops.fn_nombre_chofer(chofer_id) WHERE chofer_id IS NOT NULL;
    UPDATE t399_cam SET dias_parado = CASE WHEN ult_mov IS NULL THEN NULL ELSE v_hoy - ult_mov END;
    UPDATE t399_cam SET situacion = CASE
        WHEN estado = 'taller' THEN 'taller'
        WHEN chofer_id IS NULL THEN 'sin_chofer'
        WHEN dias_parado IS NOT NULL AND dias_parado <= 1 AND cargado THEN 'en_ruta_cargado'
        WHEN dias_parado IS NOT NULL AND dias_parado <= 1 THEN 'en_ruta'
        ELSE 'parado' END;

    SELECT count(*)::integer, (count(*) FILTER (WHERE situacion NOT IN ('taller', 'sin_chofer')))::integer,
           (count(*) FILTER (WHERE situacion IN ('en_ruta_cargado', 'en_ruta')))::integer
      INTO v_total_cam, v_disp, v_trabajando FROM t399_cam;

    SELECT coalesce(jsonb_agg(jsonb_build_object('situacion', x.s, 'cantidad', coalesce(n, 0)) ORDER BY x.o), '[]') INTO v_estados
      FROM (VALUES ('en_ruta_cargado', 1), ('en_ruta', 2), ('parado', 3), ('taller', 4), ('sin_chofer', 5)) x(s, o)
      LEFT JOIN (SELECT situacion, count(*)::integer n FROM t399_cam GROUP BY 1) y ON y.situacion = x.s;

    SELECT coalesce(jsonb_agg(jsonb_build_object('camion_id', c.id, 'patente', c.patente, 'situacion', c.situacion, 'chofer', c.chofer,
                                                 'dias_parado', c.dias_parado) ORDER BY c.dias_parado DESC NULLS FIRST, c.patente), '[]')
      INTO v_parados
      FROM t399_cam c WHERE c.situacion IN ('parado', 'sin_chofer', 'taller') AND (c.dias_parado IS NULL OR c.dias_parado >= 2);

    -- 4) Días por operación: viajes de chofer cerrados (días del viaje ÷ operaciones del viaje)
    SELECT round(sum(extract(epoch FROM (v.llegada_ts - v.salida_ts)) / 86400)::numeric / nullif(sum(q.n), 0), 1),
           count(*) >= 5
      INTO v_dias_op, v_dias_op_medido
      FROM ops.viaje_chofer v
      JOIN LATERAL (SELECT count(DISTINCT i.servicio_id) n FROM ops.viaje_chofer_item i
                     WHERE i.viaje_id = v.id AND i.eliminado_en IS NULL AND i.servicio_id IS NOT NULL) q ON q.n > 0
     WHERE v.eliminado_en IS NULL AND v.estado = 'cerrado' AND v.llegada_ts IS NOT NULL AND v.llegada_ts > v.salida_ts
       AND (v.llegada_ts AT TIME ZONE v_zona)::date BETWEEN v_hoy - 89 AND v_hoy;
    SELECT round(sum(extract(epoch FROM (v.llegada_ts - v.salida_ts)) / 86400)::numeric / nullif(sum(q.n), 0), 1)
      INTO v_dias_op_ant
      FROM ops.viaje_chofer v
      JOIN LATERAL (SELECT count(DISTINCT i.servicio_id) n FROM ops.viaje_chofer_item i
                     WHERE i.viaje_id = v.id AND i.eliminado_en IS NULL AND i.servicio_id IS NOT NULL) q ON q.n > 0
     WHERE v.eliminado_en IS NULL AND v.estado = 'cerrado' AND v.llegada_ts IS NOT NULL AND v.llegada_ts > v.salida_ts
       AND (v.llegada_ts AT TIME ZONE v_zona)::date BETWEEN v_hoy - 179 AND v_hoy - 90;
    IF NOT coalesce(v_dias_op_medido, false) OR v_dias_op IS NULL OR v_dias_op <= 0 THEN
        v_dias_op := v_dias_op_param;
        v_avisos := v_avisos || format('Todavía no hay suficientes viajes de chofer cerrados para medir los días por operación: se usan %s días.', v_dias_op_param);
    END IF;

    -- 5) La meta
    v_cap := floor(v_disp * v_dias_mes / v_dias_op * v_cap_pct / 100)::integer;
    v_meta_bruta := round(v_ult4::numeric / 28 * v_dias_mes * (1 + v_mejora / 100))::integer;
    v_meta := v_meta_bruta;
    IF v_piso IS NOT NULL THEN v_meta := greatest(v_meta, v_piso); END IF;
    v_meta := least(v_meta, greatest(v_cap, coalesce(v_piso, 0)));
    IF v_aporte IS NOT NULL AND v_ingreso IS NOT NULL AND v_aporte - v_margen / 100 * v_ingreso > 0 AND v_cubrir IS NOT NULL THEN
        v_ref := ceil(v_cubrir / (v_aporte - v_margen / 100 * v_ingreso))::integer;
    END IF;
    IF v_dia < 7 THEN
        v_proy := greatest(round(v_ult4::numeric / 28 * v_dias_mes)::integer, v_hechas + v_futuras);
    ELSE
        v_proy := greatest(round(v_hechas::numeric / v_dia * v_dias_mes)::integer, v_hechas + v_futuras);
    END IF;
    v_faltan := greatest(v_meta - v_hechas, 0);
    IF v_piso IS NOT NULL AND v_piso > v_cap THEN
        v_avisos := v_avisos || format('Con %s camiones disponibles la flota llega a unas %s operaciones y el equilibrio pide %s: hay que poner a trabajar más camiones, subir el precio o bajar los gastos.', v_disp, v_cap, v_piso);
    END IF;

    -- 6) Semana por semana (12 semanas, de lunes a domingo)
    SELECT jsonb_agg(jsonb_build_object('desde', w.d, 'operaciones', (SELECT count(*) FROM t399_ops o WHERE o.fecha BETWEEN w.d AND w.d + 6),
                                        'en_curso', w.d = v_lunes) ORDER BY w.d)
      INTO v_semanas
      FROM generate_series(v_lunes - 77, v_lunes, interval '7 days') g(x) CROSS JOIN LATERAL (SELECT g.x::date AS d) w;

    -- 7) Eficiencia: los últimos 30 días contra los 30 anteriores
    BEGIN
        SELECT round(100 * sum(coalesce(t.km_recorridos_telemetria, t.km_recorridos)) FILTER (WHERE NOT coalesce(t.con_carga, true) AND t.inicio_real >= v_desde30)
                     / nullif(sum(coalesce(t.km_recorridos_telemetria, t.km_recorridos)) FILTER (WHERE t.inicio_real >= v_desde30), 0), 1),
               round(100 * sum(coalesce(t.km_recorridos_telemetria, t.km_recorridos)) FILTER (WHERE NOT coalesce(t.con_carga, true) AND t.inicio_real < v_desde30)
                     / nullif(sum(coalesce(t.km_recorridos_telemetria, t.km_recorridos)) FILTER (WHERE t.inicio_real < v_desde30), 0), 1)
          INTO v_kmv, v_kmv_ant
          FROM ops.tramo_operativo t
         WHERE t.eliminado_en IS NULL AND coalesce(t.estado, '') <> 'anulado' AND t.inicio_real >= v_desde60;
    EXCEPTION WHEN OTHERS THEN v_kmv := NULL; v_kmv_ant := NULL;
    END;
    BEGIN
        SELECT round(100 * sum(k.litros) FILTER (WHERE k.fin >= v_desde30) / nullif(sum(k.km) FILTER (WHERE k.fin >= v_desde30), 0), 1),
               round(100 * sum(k.litros) FILTER (WHERE k.fin < v_desde30) / nullif(sum(k.km) FILTER (WHERE k.fin < v_desde30), 0), 1)
          INTO v_cons, v_cons_ant
          FROM fue.consumo_tramo k WHERE k.valido AND k.fin >= v_desde60 AND k.km > 0 AND k.litros > 0;
    EXCEPTION WHEN OTHERS THEN v_cons := NULL; v_cons_ant := NULL;
    END;
    SELECT round(100.0 * count(*) FILTER (WHERE s.fecha_real_fin <= s.fecha_pactada_entrega + make_interval(hours => v_horas_tiempo::integer) AND s.fecha_real_fin >= v_desde30)
                 / nullif(count(*) FILTER (WHERE s.fecha_real_fin >= v_desde30), 0), 0),
           round(100.0 * count(*) FILTER (WHERE s.fecha_real_fin <= s.fecha_pactada_entrega + make_interval(hours => v_horas_tiempo::integer) AND s.fecha_real_fin < v_desde30)
                 / nullif(count(*) FILTER (WHERE s.fecha_real_fin < v_desde30), 0), 0),
           (count(*) FILTER (WHERE s.fecha_real_fin >= v_desde30))::integer
      INTO v_tiempo, v_tiempo_ant, v_tiempo_n
      FROM ops.servicio_comercial s
     WHERE s.eliminado_en IS NULL AND s.estado <> 'cancelado' AND s.transportista_id IS NULL
       AND s.fecha_pactada_entrega IS NOT NULL AND s.fecha_real_fin >= v_desde60;
    v_efic := jsonb_build_object(
        'dias_por_operacion', v_dias_op, 'dias_por_operacion_antes', v_dias_op_ant, 'dias_por_operacion_medido', coalesce(v_dias_op_medido, false),
        'km_vacios_pct', v_kmv, 'km_vacios_pct_antes', v_kmv_ant,
        'consumo_l_100km', v_cons, 'consumo_l_100km_antes', v_cons_ant,
        'a_tiempo_pct', v_tiempo, 'a_tiempo_pct_antes', v_tiempo_ant, 'entregas_con_hora', v_tiempo_n,
        'operaciones_por_camion', CASE WHEN v_disp > 0 THEN round(v_ult30::numeric / v_disp, 1) END);

    -- 8) Orden: lo que está pendiente (cada cosa con su pantalla)
    BEGIN
        v_j := ops.fn_operaciones_incompletas_de('todas');
        v_orden := v_orden || jsonb_build_object('clave', 'incompletas', 'titulo', 'Operaciones con datos que faltan',
            'cantidad', coalesce((v_j ->> 'total')::integer, 0),
            'detalle', format('%s sin cliente · %s sin precio', coalesce(v_j ->> 'sin_cliente', '0'), coalesce(v_j ->> 'sin_precio', '0')),
            'grave', coalesce((v_j ->> 'vencidas')::integer, 0) > 0, 'href', '/analisis/operaciones');
    EXCEPTION WHEN OTHERS THEN v_avisos := v_avisos || ('No se pudieron leer las operaciones incompletas: ' || SQLERRM);
    END;
    SELECT count(*)::integer,
           max(v_hoy - coalesce((s.fecha_real_fin AT TIME ZONE v_zona)::date, (s.conforme_descarga_en AT TIME ZONE v_zona)::date, s.fecha_operacion))
      INTO v_n, v_n2
      FROM ops.servicio_comercial s
     WHERE s.eliminado_en IS NULL AND s.estado = 'entregado' AND s.transportista_id IS NULL;
    v_orden := v_orden || jsonb_build_object('clave', 'sin_facturar', 'titulo', 'Entregadas sin facturar', 'cantidad', v_n,
        'detalle', CASE WHEN v_n > 0 THEN format('la más vieja hace %s días', coalesce(v_n2, 0)) ELSE 'al día' END,
        'grave', coalesce(v_n2, 0) > 7, 'href', '/analisis/facturacion');
    BEGIN
        SELECT count(*) FILTER (WHERE q.vencido)::integer, count(*)::integer INTO v_n, v_n2 FROM fue.fn_cierres_pendientes() q;
        v_orden := v_orden || jsonb_build_object('clave', 'cierres', 'titulo', 'Cierres de viaje vencidos', 'cantidad', v_n,
            'detalle', format('%s cierres pendientes en total', v_n2), 'grave', v_n > 0, 'href', '/analisis/cierres/por-hacer');
    EXCEPTION WHEN OTHERS THEN v_avisos := v_avisos || ('No se pudieron leer los cierres pendientes: ' || SQLERRM);
    END;
    BEGIN
        SELECT count(*)::integer INTO v_n FROM t399_cam c
         WHERE c.situacion IN ('en_ruta_cargado', 'en_ruta') AND c.chofer_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ops.fn_rutas_de_chofer(c.chofer_id)) e WHERE e ->> 'estado' <> 'hecha');
        v_orden := v_orden || jsonb_build_object('clave', 'sin_ruta', 'titulo', 'Choferes en ruta sin ruta asignada', 'cantidad', v_n,
            'detalle', 'no reciben la parada segura de la noche', 'grave', false, 'href', '/pizarra/rutas');
    EXCEPTION WHEN OTHERS THEN v_avisos := v_avisos || ('No se pudieron leer las rutas de los choferes: ' || SQLERRM);
    END;
    SELECT count(*)::integer INTO v_n FROM fue.carga_combustible k
     WHERE k.eliminado_en IS NULL AND NOT k.tiene_documento AND coalesce(k.estado_validacion, '') <> 'anulada'
       AND k.fecha_hora BETWEEN now() - interval '14 days' AND now() - interval '3 hours';
    v_orden := v_orden || jsonb_build_object('clave', 'sin_ticket', 'titulo', 'Cargas de combustible sin ticket', 'cantidad', v_n,
        'detalle', 'de los últimos 14 días, con más de 3 horas', 'grave', false, 'href', '/analisis/cargas/sin-ticket');
    SELECT count(*)::integer INTO v_n FROM t399_ops o WHERE o.fecha BETWEEN v_desde30 AND v_hoy AND o.usd IS NULL;
    v_orden := v_orden || jsonb_build_object('clave', 'sin_precio', 'titulo', 'Operaciones sin precio ni factura', 'cantidad', v_n,
        'detalle', 'de los últimos 30 días: no entran en la cuenta del equilibrio', 'grave', false, 'href', '/analisis/operaciones');

    -- 9) Clientes de los últimos 30 días: operaciones, ingreso y lo que deja cada uno
    WITH c AS (
        SELECT o.cliente_id, count(*)::integer AS n, round(sum(o.usd)) AS ingreso, (count(*) FILTER (WHERE o.usd IS NULL))::integer AS sin_precio
          FROM t399_ops o WHERE o.fecha BETWEEN v_desde30 AND v_hoy GROUP BY 1),
    r AS (SELECT c.*, row_number() OVER (ORDER BY coalesce(c.ingreso, 0) DESC, c.n DESC) AS pos FROM c),
    g AS (SELECT CASE WHEN r.pos <= 6 THEN (SELECT m.razon_social FROM mae.cliente m WHERE m.id = r.cliente_id)
                      ELSE 'Otros' END AS cliente,
                 CASE WHEN r.pos <= 6 THEN r.cliente_id END AS cliente_id, min(r.pos) AS pos,
                 sum(r.n)::integer AS n, sum(r.ingreso) AS ingreso, sum(r.sin_precio)::integer AS sin_precio
            FROM r GROUP BY 1, 2)
    SELECT coalesce(jsonb_agg(jsonb_build_object('cliente_id', g.cliente_id, 'cliente', g.cliente, 'operaciones', g.n, 'ingreso_usd', g.ingreso,
                    'aporte_usd', CASE WHEN g.ingreso IS NOT NULL AND v_gasto_op IS NOT NULL THEN round(g.ingreso - g.n * v_gasto_op) END,
                    'sin_precio', g.sin_precio) ORDER BY g.pos), '[]')
      INTO v_clientes FROM g;

    -- 10) Camiones en los últimos 30 días
    SELECT coalesce(jsonb_agg(jsonb_build_object('camion_id', c.id, 'patente', c.patente, 'situacion', c.situacion, 'chofer', c.chofer,
                    'operaciones', q.ops, 'km', q.km, 'km_vacios_pct', q.kmv, 'dias_parado', c.dias_parado)
                    ORDER BY c.dias_parado DESC NULLS FIRST, q.ops, c.patente), '[]')
      INTO v_camiones
      FROM t399_cam c
      CROSS JOIN LATERAL (
          SELECT (SELECT count(DISTINCT i.servicio_id) FROM ops.viaje_chofer v JOIN ops.viaje_chofer_item i ON i.viaje_id = v.id AND i.eliminado_en IS NULL
                   WHERE v.camion_id = c.id AND v.eliminado_en IS NULL AND v.estado <> 'anulado' AND i.servicio_id IS NOT NULL
                     AND (v.salida_ts AT TIME ZONE v_zona)::date BETWEEN v_desde30 AND v_hoy)::integer AS ops,
                 (SELECT round(sum(a.km)) FROM tel.agregado_diario_camion a WHERE a.camion_id = c.id AND a.fecha BETWEEN v_desde30 AND v_hoy) AS km,
                 (SELECT round(100 * sum(coalesce(t.km_recorridos_telemetria, t.km_recorridos)) FILTER (WHERE NOT coalesce(t.con_carga, true))
                         / nullif(sum(coalesce(t.km_recorridos_telemetria, t.km_recorridos)), 0))
                    FROM ops.tramo_operativo t WHERE t.camion_id = c.id AND t.eliminado_en IS NULL AND coalesce(t.estado, '') <> 'anulado'
                     AND t.inicio_real >= v_desde30) AS kmv) q;

    RETURN jsonb_strip_nulls(jsonb_build_object(
        'hoy', v_hoy, 'mes', v_mes, 'dia', v_dia, 'dias_del_mes', v_dias_mes, 'dias_que_quedan', v_quedan,
        'meta', jsonb_build_object(
            'hechas', v_hechas, 'ya_cargadas_para_el_mes', v_futuras, 'proyeccion', v_proy,
            'piso', v_piso, 'piso_con_cuotas', v_piso_con_cuotas, 'equilibrio_solo_gastos', v_eq_gastos,
            'meta', v_meta, 'meta_sin_topes', v_meta_bruta, 'ultimas_4_semanas', v_ult4, 'por_semana_ultimas_4', round(v_ult4 / 4.0, 1),
            'mejora_pct', v_mejora, 'capacidad', v_cap, 'capacidad_pct', v_cap_pct,
            'referencia_margen_pct', v_margen, 'referencia', v_ref,
            'faltan', v_faltan, 'por_dia', CASE WHEN v_quedan > 0 THEN round(v_faltan::numeric / v_quedan, 1) END,
            'ritmo_por_dia', CASE WHEN v_dia >= 7 THEN round(v_hechas::numeric / v_dia, 1) ELSE round(v_ult4 / 28.0, 1) END,
            'meta_por_semana', round(v_meta::numeric / v_dias_mes * 7, 1),
            'piso_por_semana', CASE WHEN v_piso IS NOT NULL THEN round(v_piso::numeric / v_dias_mes * 7, 1) END,
            'meta_por_camion', CASE WHEN v_disp > 0 THEN round(v_meta::numeric / v_disp, 1) END,
            'hechas_por_camion', CASE WHEN v_disp > 0 THEN round(v_hechas::numeric / v_disp, 1) END,
            'mes_pasado', v_mes_pasado,
            'ingreso_por_operacion_usd', round(v_ingreso), 'gasto_por_operacion_usd', round(v_gasto_op), 'aporte_por_operacion_usd', round(v_aporte),
            'a_cubrir_usd', round(v_cubrir),
            'ganancia_con_la_meta_usd', CASE WHEN v_aporte IS NOT NULL AND v_cubrir IS NOT NULL THEN round(v_meta * v_aporte - v_cubrir) END,
            'margen_con_la_meta_pct', CASE WHEN v_aporte IS NOT NULL AND v_cubrir IS NOT NULL AND v_ingreso > 0
                                           THEN round(100 * (v_meta * v_aporte - v_cubrir) / (v_meta * v_ingreso), 1) END),
        'semanas', v_semanas,
        'flota', jsonb_build_object('total', v_total_cam, 'disponibles', v_disp, 'trabajando', v_trabajando, 'estados', v_estados, 'parados', v_parados),
        'eficiencia', v_efic,
        'orden', v_orden,
        'clientes', v_clientes,
        'camiones', v_camiones,
        'avisos', to_jsonb(v_avisos)));
END $f$;
COMMENT ON FUNCTION ops.fn_tablero_operaciones() IS
    'Migración 399: el tablero de Operaciones (meta del mes, semanas, flota, eficiencia, orden, clientes y camiones).';

-- Permisos: los mismos que las operaciones incompletas (la oficina); la base decide qué roles entran
REVOKE ALL ON FUNCTION ops.fn_tablero_operaciones() FROM PUBLIC;
DO $g$
DECLARE r record;
BEGIN
    FOR r IN SELECT DISTINCT a.grantee::regrole::text AS rol
               FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid = 'ops.fn_operaciones_incompletas()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> 0 LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION ops.fn_tablero_operaciones() TO %I', r.rol);
    END LOOP;
END $g$;

-- ------------------------------------------------------------------ prueba con los datos de la base
SELECT 'migración 399 aplicada' AS que,
       t #>> '{meta,hechas}' AS hechas_este_mes,
       t #>> '{meta,piso}' AS piso_equilibrio,
       t #>> '{meta,ultimas_4_semanas}' AS ultimas_4_semanas,
       t #>> '{meta,meta}' AS meta_del_mes,
       t #>> '{meta,capacidad}' AS lo_maximo_posible,
       t #>> '{meta,referencia}' AS para_ganar_12_pct,
       t #>> '{flota,disponibles}' AS camiones_disponibles,
       t #>> '{flota,trabajando}' AS camiones_trabajando,
       t #>> '{eficiencia,dias_por_operacion}' AS dias_por_operacion,
       jsonb_array_length(coalesce(t -> 'avisos', '[]')) AS avisos
  FROM (SELECT ops.fn_tablero_operaciones() AS t) x;

COMMIT;
