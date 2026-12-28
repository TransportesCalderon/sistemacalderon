-- =====================================================================================
-- Migración 500 · La bomba del transporte se elige como cualquier estación
-- 22/12/2026 · Va después de la 496.
--   · En «Nueva orden de carga» y en «Solicitar carga» (Seguimiento) se puede elegir la bomba del transporte.
--     fn_crear_orden_carga, con la bomba, crea la orden de la bomba (fue.orden_bomba: sin QR, sin mail, sin palabra)
--     en lugar de rechazarla. Tanques/mochila llenos → «hasta llenar»; todo en litros → la suma de los litros.
--   · Aprobar una solicitud con la bomba guarda la orden en tel.pedido_carga.orden_bomba_id.
--   · La solicitud y el seguimiento muestran el número OB-… de la orden de la bomba.
-- Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1) La solicitud aprobada puede quedar con una orden de la bomba
ALTER TABLE tel.pedido_carga ADD COLUMN IF NOT EXISTS orden_bomba_id bigint REFERENCES fue.orden_bomba (id) ON DELETE RESTRICT;
ALTER TABLE tel.pedido_carga DROP CONSTRAINT IF EXISTS ck_pedido_carga_resuelto;
ALTER TABLE tel.pedido_carga ADD CONSTRAINT ck_pedido_carga_resuelto CHECK (
  CASE coalesce(estado, '')
    WHEN 'aprobada' THEN resuelto_en IS NOT NULL AND num_nonnulls(orden_id, orden_bomba_id) = 1
    WHEN 'rechazada' THEN resuelto_en IS NOT NULL AND nullif(btrim(motivo_rechazo), '') IS NOT NULL
    ELSE resuelto_en IS NULL AND orden_id IS NULL AND orden_bomba_id IS NULL
  END);

-- 2) De la orden común a la orden de la bomba
CREATE OR REPLACE FUNCTION fue.fn_orden_bomba_desde_carga(p_camion bigint, p_modo text, p_litros numeric, p_importe numeric,
                                                          p_chofer bigint, p_observacion text, p_detalle jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  v_lleno boolean;
  v_litros numeric;
  v_texto text;
  r jsonb;
BEGIN
  IF p_detalle IS NOT NULL THEN
    v_lleno := p_detalle #>> '{tanques,modo}' = 'lleno'
               OR (p_detalle ->> 'destino' = 'tanques_mochila' AND p_detalle #>> '{mochila,modo}' = 'llena');
    v_litros := coalesce(nullif(p_detalle #>> '{tanques,litros}', '')::numeric, 0)
              + CASE WHEN p_detalle ->> 'destino' = 'tanques_mochila' THEN coalesce(nullif(p_detalle #>> '{mochila,litros}', '')::numeric, 0) ELSE 0 END;
    BEGIN v_texto := fue.fn_texto_detalle_carga(p_detalle); EXCEPTION WHEN OTHERS THEN v_texto := NULL; END;
  ELSE
    IF p_modo = 'importe' OR p_importe IS NOT NULL THEN
      RAISE EXCEPTION 'En la bomba del transporte se carga hasta llenar o por litros (no por importe)' USING ERRCODE = '23514';
    END IF;
    v_lleno := coalesce(p_modo, 'llenar') = 'llenar';
    v_litros := p_litros;
  END IF;
  r := fue.fn_crear_orden_bomba(p_camion, 'carga', CASE WHEN v_lleno THEN 'llenar' ELSE 'litros' END,
                                CASE WHEN v_lleno THEN NULL ELSE v_litros END, p_chofer,
                                nullif(concat_ws(' · ', v_texto, nullif(btrim(p_observacion), '')), ''));
  RETURN r || jsonb_build_object('bomba', true, 'mail', 'bomba', 'palabra', NULL, 'tarjeta', false,
                                 'autorizado', r ->> 'texto', 'litros_calculados', r -> 'litros_estimados');
END $$;
REVOKE ALL ON FUNCTION fue.fn_orden_bomba_desde_carga(bigint, text, numeric, numeric, bigint, text, jsonb) FROM PUBLIC;

DO $do$
DECLARE
  v_def text;
  v_viejo text := 'RAISE EXCEPTION ''Para la bomba del transporte usá «Bomba del transporte» (sin QR)'' USING ERRCODE = ''23514'';';
BEGIN
  -- fn_crear_orden_carga: con la bomba, la orden de la bomba (antes: error)
  v_def := pg_get_functiondef('fue.fn_crear_orden_carga(bigint,bigint,text,numeric,numeric,text,bigint,text,jsonb)'::regprocedure);
  IF position(v_viejo IN v_def) > 0 THEN
    EXECUTE replace(v_def, v_viejo,
      'RETURN fue.fn_orden_bomba_desde_carga(p_camion, p_modo, p_litros, p_importe, p_chofer, p_observacion, p_detalle); -- Migración 500');
  ELSIF position('fn_orden_bomba_desde_carga' IN v_def) = 0 THEN
    RAISE EXCEPTION 'Migración 500: falta la 496 (no encontré el cambio de la bomba en fn_crear_orden_carga)';
  END IF;

  -- fn_aprobar_solicitud_carga: la orden de la bomba va en orden_bomba_id
  v_def := pg_get_functiondef('fue.fn_aprobar_solicitud_carga(bigint,bigint,jsonb,bigint,text)'::regprocedure);
  IF position('orden_bomba_id' IN v_def) = 0 THEN
    IF position('orden_id = (r ->> ''id'')::bigint,' IN v_def) = 0 THEN
      RAISE EXCEPTION 'Migración 500: no encontré dónde cambiar fn_aprobar_solicitud_carga';
    END IF;
    EXECUTE replace(v_def, 'orden_id = (r ->> ''id'')::bigint,',
      'orden_id = CASE WHEN coalesce((r ->> ''bomba'')::boolean, false) THEN NULL ELSE (r ->> ''id'')::bigint END, '
      || 'orden_bomba_id = CASE WHEN coalesce((r ->> ''bomba'')::boolean, false) THEN (r ->> ''id'')::bigint END, -- Migración 500' || chr(10));
  END IF;

  -- Seguimiento: el número de la orden de la bomba
  v_def := pg_get_functiondef('tel.fn_seguimiento_viajes'::regproc);
  IF position('orden_bomba_id' IN v_def) = 0 AND position('''orden'', o.numero, ''motivo_rechazo''' IN v_def) > 0 THEN
    EXECUTE replace(v_def, '''orden'', o.numero, ''motivo_rechazo''',
      '''orden'', coalesce(o.numero, (SELECT ob.numero FROM fue.orden_bomba ob WHERE ob.id = p.orden_bomba_id)), ''motivo_rechazo''');
  END IF;
END $do$;

-- 3) Los pedidos del viaje, también con la orden de la bomba
CREATE OR REPLACE FUNCTION tel.fn_pedidos_carga_viaje(p_viaje bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'en', p.creado_en, 'por', u.nombre, 'estacion', e.nombre,
           'litros', p.litros, 'importe', p.importe, 'moneda', p.moneda, 'mensaje', p.mensaje,
           -- Migración 259: vía, estado y la orden (o el motivo del rechazo)
           'via', p.via, 'estado', p.estado,
           'a_cargar', fue.fn_texto_detalle_carga(p.detalle),
           'orden', coalesce(o.numero, ob.numero),
           'orden_estado', CASE WHEN o.id IS NOT NULL THEN CASE WHEN o.estado = 'emitida' AND o.vence_en <= now() THEN 'vencida' ELSE o.estado END
                                WHEN ob.id IS NOT NULL THEN CASE WHEN ob.estado = 'autorizada' AND ob.vence_en <= now() THEN 'vencida'
                                                                 WHEN ob.estado = 'hecha' THEN 'cargada' ELSE ob.estado END END,
           'motivo_rechazo', p.motivo_rechazo, 'resuelto_en', p.resuelto_en, 'resuelto_por', r.nombre,
           -- Migración 263: recomendación del sistema y decisión de la orden
           'recomendado_l', nullif(p.datos ->> 'litros_sugeridos', '')::numeric,
           'orden_a_cargar', CASE WHEN o.id IS NOT NULL THEN fue.fn_texto_autorizado(o) WHEN ob.id IS NOT NULL THEN fue.fn_texto_orden_bomba(ob) END,
           'orden_litros', coalesce(o.litros_calculados, ob.litros_estimados),
           'orden_con_cambios', CASE WHEN o.id IS NOT NULL THEN o.estacion_id IS DISTINCT FROM p.estacion_id
                                       OR fue.fn_texto_autorizado(o) IS DISTINCT FROM fue.fn_texto_detalle_carga(p.detalle)
                                     WHEN ob.id IS NOT NULL THEN ob.estacion_id IS DISTINCT FROM p.estacion_id END)
         ORDER BY p.creado_en DESC, p.id DESC), '[]'::jsonb)
    FROM tel.pedido_carga p
    LEFT JOIN seg.usuario u ON u.id = p.creado_por
    LEFT JOIN mae.estacion_servicio e ON e.id = p.estacion_id
    LEFT JOIN fue.orden_carga o ON o.id = p.orden_id
    LEFT JOIN fue.orden_bomba ob ON ob.id = p.orden_bomba_id
    LEFT JOIN seg.usuario r ON r.id = p.resuelto_por
   WHERE p.viaje_id = p_viaje
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 500 aplicada' AS que,
       position('fn_orden_bomba_desde_carga' IN pg_get_functiondef('fue.fn_crear_orden_carga(bigint,bigint,text,numeric,numeric,text,bigint,text,jsonb)'::regprocedure)) > 0 AS orden_comun_va_a_la_bomba;
