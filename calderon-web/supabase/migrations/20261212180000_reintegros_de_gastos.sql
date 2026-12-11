-- Migración 468 · Reintegros: pedir que la empresa devuelva un gasto que alguien pagó de su bolsillo
-- No cambia web.version_base. No depende de migraciones de esta semana.
--
-- Pedido (11/12/2026): el jefe de taller o el de operaciones a veces pagan un gasto del transporte con su plata.
-- Hace falta que lo carguen fácil y que Gerencia les haga el reintegro.
--
-- Cómo funciona:
--   1 · Cualquier usuario de la oficina (no los choferes: ellos tienen su fondo) pide el reintegro desde «Hoy»:
--       foto del comprobante, tipo de gasto, camión (o «general»), fecha, importe y qué fue.
--   2 · Gerencia (o TI) lo aprueba o lo rechaza con motivo. Nunca lo resuelve quien lo pidió.
--   3 · Gerencia, Finanzas o TI registran la transferencia: de qué cuenta salió y cuándo. Ahí el sistema anota el
--       egreso del banco contra la cuenta de costo del tipo de gasto, con el camión, y el pedido queda «pagado».
-- Quien pide ve cómo va cada pedido. El mismo comprobante no se puede pedir dos veces.
--
-- Tablas: fin.reintegro_tipo (los tipos de gasto y a qué cuenta de costo van) y fin.reintegro (RI-000001).
-- No activa RLS. No carga datos de ejemplo (solo la lista de tipos). Se puede correr más de una vez.
-- Resultado: «migración 468 aplicada», los tipos con su cuenta de costo y si la web la puede usar.

BEGIN;

DO $do$
BEGIN
    IF to_regprocedure('fin.fn_registrar_movimiento_interno(jsonb)') IS NULL OR to_regclass('fin.cuenta_contable') IS NULL
       OR to_regclass('fin.cuenta_dinero') IS NULL OR to_regprocedure('aud.fn_usuario_actual()') IS NULL THEN
        RAISE EXCEPTION 'Migración 468: falta la parte de Finanzas (bancos y movimientos): avisar antes de seguir';
    END IF;
END $do$;

CREATE TABLE IF NOT EXISTS fin.reintegro_tipo (
    codigo     text PRIMARY KEY CHECK (codigo ~ '^[a-z_]{3,30}$'),
    nombre     text NOT NULL,
    cuenta_uso text NOT NULL,          -- el «uso» de la cuenta de costo (fin.cuenta_contable.uso)
    orden      smallint NOT NULL DEFAULT 100,
    activo     boolean NOT NULL DEFAULT true
);
COMMENT ON TABLE fin.reintegro_tipo IS 'Migración 468 · Tipos de gasto de un reintegro y a qué cuenta de costo va cada uno.';
INSERT INTO fin.reintegro_tipo (codigo, nombre, cuenta_uso, orden) VALUES
    ('repuestos',    'Repuestos',                       'MANTENIMIENTO', 10),
    ('gomeria',      'Gomería y neumáticos',            'MANTENIMIENTO', 20),
    ('taller',       'Taller, herramientas e insumos',  'MANTENIMIENTO', 30),
    ('peajes',       'Peajes y estacionamiento',        'OTROS_COSTOS',  40),
    ('tramites',     'Trámites, aduana y permisos',     'OTROS_COSTOS',  50),
    ('traslados',    'Traslados y pasajes',             'OTROS_COSTOS',  60),
    ('comida',       'Comida y alojamiento',            'VIATICOS',      70),
    ('otro',         'Otro gasto del transporte',       'OTROS_COSTOS',  90)
ON CONFLICT (codigo) DO NOTHING;

CREATE SEQUENCE IF NOT EXISTS fin.seq_reintegro;
CREATE TABLE IF NOT EXISTS fin.reintegro (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero           text NOT NULL UNIQUE DEFAULT 'RI-' || lpad(nextval('fin.seq_reintegro')::text, 6, '0'),
    solicitante_id   bigint NOT NULL REFERENCES seg.usuario (id),
    fecha            date NOT NULL,
    tipo_codigo      text NOT NULL REFERENCES fin.reintegro_tipo (codigo),
    camion_id        bigint REFERENCES mae.camion (id),
    moneda           char(3) NOT NULL REFERENCES ref.moneda (codigo),
    importe          numeric(14,2) NOT NULL CHECK (importe > 0),
    detalle          text NOT NULL CHECK (length(btrim(detalle)) BETWEEN 3 AND 300),
    comprobante_uri  text NOT NULL,
    comprobante_hash text,
    nombre_archivo   text,
    estado           text NOT NULL DEFAULT 'pedido' CHECK (estado IN ('pedido', 'aprobado', 'pagado', 'rechazado', 'anulado')),
    resuelto_por     bigint REFERENCES seg.usuario (id),
    resuelto_en      timestamptz,
    motivo           text,
    pagado_el        date,
    cuenta_dinero_id bigint REFERENCES fin.cuenta_dinero (id),
    monto_cuenta     numeric(16,2),
    movimiento_id    bigint REFERENCES fin.movimiento (id),
    pagado_por       bigint REFERENCES seg.usuario (id),
    pagado_en        timestamptz,
    creado_en        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_reintegro_estado ON fin.reintegro (estado, creado_en DESC);
CREATE INDEX IF NOT EXISTS ix_reintegro_solicitante ON fin.reintegro (solicitante_id, creado_en DESC);
COMMENT ON TABLE fin.reintegro IS 'Migración 468 · Pedidos de reintegro de gastos que alguien de la oficina pagó de su bolsillo. camion_id vacío = gasto general.';

-- Quién es quién
CREATE OR REPLACE FUNCTION fin.fn_reintegro_rol(p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$ SELECT EXISTS (SELECT 1 FROM seg.usuario_rol r WHERE r.usuario_id = aud.fn_usuario_actual() AND r.rol_codigo = ANY (p_roles)) $function$;

-- La cuenta de costo de un tipo (si la del tipo no está, «otros costos de viaje»)
CREATE OR REPLACE FUNCTION fin.fn_reintegro_cuenta(p_tipo text)
RETURNS smallint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT c.id FROM fin.cuenta_contable c
     WHERE c.eliminado_en IS NULL AND c.activa AND c.imputable
       AND c.uso IN ((SELECT t.cuenta_uso FROM fin.reintegro_tipo t WHERE t.codigo = p_tipo), 'OTROS_COSTOS')
     ORDER BY (c.uso = 'OTROS_COSTOS'), c.codigo LIMIT 1
$function$;

-- Avisar sin frenar nunca
CREATE OR REPLACE FUNCTION fin.fn_reintegro_avisar(p_usuarios bigint[], p_clave text, p_titulo text, p_cuerpo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    IF p_usuarios IS NULL OR cardinality(p_usuarios) = 0 OR to_regproc('ops.fn_avisar') IS NULL THEN RETURN; END IF;
    BEGIN
        EXECUTE 'SELECT ops.fn_avisar($1, $2, $3, $4, $5, false)' USING p_usuarios, p_clave, p_titulo, p_cuerpo, '/hoy';
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'No se pudo avisar del reintegro: %', SQLERRM;
    END;
END $function$;

-- 1 · Pedir
CREATE OR REPLACE FUNCTION fin.fn_pedir_reintegro(p_datos jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual(); r fin.reintegro%ROWTYPE; v_rep text; v_ger bigint[];
    v_fecha date := nullif(p_datos ->> 'fecha', '')::date; v_tipo text := nullif(btrim(p_datos ->> 'tipo'), '');
    v_camion bigint := nullif(p_datos ->> 'camion_id', '')::bigint; v_general boolean := coalesce((p_datos ->> 'general')::boolean, false);
    v_moneda text := upper(nullif(btrim(p_datos ->> 'moneda'), '')); v_importe numeric := nullif(p_datos ->> 'importe', '')::numeric;
    v_detalle text := btrim(coalesce(p_datos ->> 'detalle', '')); v_ruta text := nullif(btrim(p_datos ->> 'comprobante'), '');
    v_hash text := nullif(lower(btrim(p_datos ->> 'hash')), '');
BEGIN
    IF v_usr IS NULL OR NOT EXISTS (SELECT 1 FROM seg.usuario u WHERE u.id = v_usr AND u.activo) THEN
        RAISE EXCEPTION 'Iniciá sesión' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM seg.usuario_rol ur WHERE ur.usuario_id = v_usr AND ur.rol_codigo <> 'chofer') THEN
        RAISE EXCEPTION 'Los reintegros los pide la oficina. Los choferes cargan sus gastos en «Mis gastos»' USING ERRCODE = '42501';
    END IF;
    IF v_ruta IS NULL THEN RAISE EXCEPTION 'Subí la foto del comprobante' USING ERRCODE = '22023'; END IF;
    IF v_tipo IS NULL OR NOT EXISTS (SELECT 1 FROM fin.reintegro_tipo t WHERE t.codigo = v_tipo AND t.activo) THEN
        RAISE EXCEPTION 'Elegí qué tipo de gasto es' USING ERRCODE = '22023';
    END IF;
    IF v_camion IS NULL AND NOT v_general THEN
        RAISE EXCEPTION 'Elegí el camión, o marcá que es un gasto general' USING ERRCODE = '22023';
    END IF;
    IF v_camion IS NOT NULL AND NOT EXISTS (SELECT 1 FROM mae.camion c WHERE c.id = v_camion AND c.eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'El camión no existe' USING ERRCODE = 'P0002';
    END IF;
    IF v_fecha IS NULL OR v_fecha > mae.fn_hoy() THEN RAISE EXCEPTION 'Poné la fecha del comprobante (no futura)' USING ERRCODE = '22023'; END IF;
    IF v_fecha < mae.fn_hoy() - 90 THEN RAISE EXCEPTION 'El comprobante tiene más de 90 días: hablalo con Gerencia' USING ERRCODE = '22023'; END IF;
    IF v_moneda IS NULL OR NOT EXISTS (SELECT 1 FROM ref.moneda m WHERE m.codigo = v_moneda AND m.eliminado_en IS NULL) THEN
        RAISE EXCEPTION 'Elegí la moneda' USING ERRCODE = '22023';
    END IF;
    IF v_importe IS NULL OR v_importe <= 0 THEN RAISE EXCEPTION 'Escribí cuánto pagaste' USING ERRCODE = '22023'; END IF;
    IF length(v_detalle) < 3 THEN RAISE EXCEPTION 'Escribí qué fue el gasto' USING ERRCODE = '22023'; END IF;
    -- El mismo comprobante no se pide dos veces
    IF v_hash IS NOT NULL THEN
        SELECT x.numero INTO v_rep FROM fin.reintegro x WHERE x.comprobante_hash = v_hash AND x.estado NOT IN ('rechazado', 'anulado') LIMIT 1;
        IF v_rep IS NOT NULL THEN RAISE EXCEPTION 'Ese comprobante ya está pedido en el reintegro %', v_rep USING ERRCODE = '23505'; END IF;
    END IF;
    INSERT INTO fin.reintegro (solicitante_id, fecha, tipo_codigo, camion_id, moneda, importe, detalle, comprobante_uri, comprobante_hash, nombre_archivo)
    VALUES (v_usr, v_fecha, v_tipo, v_camion, v_moneda, round(v_importe, 2), left(v_detalle, 300), v_ruta, v_hash, left(nullif(btrim(p_datos ->> 'nombre_archivo'), ''), 200))
    RETURNING * INTO r;
    SELECT array_agg(DISTINCT ur.usuario_id) INTO v_ger FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id
     WHERE ur.rol_codigo = 'gerencia' AND u.activo AND u.id <> v_usr;
    PERFORM fin.fn_reintegro_avisar(v_ger, 'reintegro:' || r.id, 'Reintegro para aprobar · ' || r.numero,
        concat_ws(' · ', (SELECT u.nombre FROM seg.usuario u WHERE u.id = v_usr), r.moneda || ' ' || translate(to_char(r.importe, 'FM999G999G990D00'), ',.', '.,'), r.detalle));
    RETURN jsonb_build_object('id', r.id, 'numero', r.numero);
END $function$;

-- 2 · Aprobar o rechazar
CREATE OR REPLACE FUNCTION fin.fn_resolver_reintegro(p_id bigint, p_aprobar boolean, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual(); r fin.reintegro%ROWTYPE;
BEGIN
    IF NOT fin.fn_reintegro_rol(ARRAY['gerencia', 'ti']) THEN RAISE EXCEPTION 'Los reintegros los aprueba Gerencia' USING ERRCODE = '42501'; END IF;
    SELECT * INTO r FROM fin.reintegro WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El reintegro no existe' USING ERRCODE = 'P0002'; END IF;
    IF r.estado <> 'pedido' THEN RAISE EXCEPTION 'El reintegro % ya está %', r.numero, r.estado USING ERRCODE = '55000'; END IF;
    IF r.solicitante_id = v_usr THEN RAISE EXCEPTION 'No podés resolver un reintegro que pediste vos: lo tiene que ver otra persona de Gerencia' USING ERRCODE = '42501'; END IF;
    IF p_aprobar IS NULL THEN RAISE EXCEPTION 'Decí si se aprueba o se rechaza' USING ERRCODE = '22023'; END IF;
    IF NOT p_aprobar AND length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'Escribí por qué se rechaza' USING ERRCODE = '22023'; END IF;
    UPDATE fin.reintegro SET estado = CASE WHEN p_aprobar THEN 'aprobado' ELSE 'rechazado' END, resuelto_por = v_usr, resuelto_en = now(),
           motivo = nullif(left(btrim(coalesce(p_motivo, '')), 300), '')
     WHERE id = r.id;
    PERFORM fin.fn_reintegro_avisar(ARRAY[r.solicitante_id], 'reintegro:' || r.id,
        CASE WHEN p_aprobar THEN 'Tu reintegro ' || r.numero || ' está aprobado' ELSE 'Tu reintegro ' || r.numero || ' fue rechazado' END,
        CASE WHEN p_aprobar THEN 'Falta que te hagan la transferencia.' ELSE btrim(p_motivo) END);
    RETURN jsonb_build_object('numero', r.numero, 'estado', CASE WHEN p_aprobar THEN 'aprobado' ELSE 'rechazado' END);
END $function$;

-- 3 · Registrar la transferencia
CREATE OR REPLACE FUNCTION fin.fn_pagar_reintegro(p_id bigint, p_fecha date, p_cuenta bigint, p_monto_cuenta numeric)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual(); r fin.reintegro%ROWTYPE; cd fin.cuenta_dinero%ROWTYPE; v_monto numeric; v_cta smallint; v_mov bigint; v_quien text;
BEGIN
    IF NOT fin.fn_reintegro_rol(ARRAY['gerencia', 'finanzas', 'ti']) THEN RAISE EXCEPTION 'La transferencia del reintegro la registran Gerencia o Finanzas' USING ERRCODE = '42501'; END IF;
    SELECT * INTO r FROM fin.reintegro WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El reintegro no existe' USING ERRCODE = 'P0002'; END IF;
    -- si Finanzas anuló el movimiento del banco, el reintegro vuelve a estar por pagar
    IF r.estado = 'pagado' AND EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = r.movimiento_id AND (m.estado = 'anulado' OR m.eliminado_en IS NOT NULL)) THEN
        r.estado := 'aprobado';
    END IF;
    IF r.estado <> 'aprobado' THEN
        RAISE EXCEPTION '%', CASE r.estado WHEN 'pedido' THEN 'El reintegro ' || r.numero || ' todavía no está aprobado'
                                           ELSE 'El reintegro ' || r.numero || ' ya está ' || r.estado END USING ERRCODE = '55000';
    END IF;
    IF p_fecha IS NULL OR p_fecha > mae.fn_hoy() THEN RAISE EXCEPTION 'Poné la fecha de la transferencia (no futura)' USING ERRCODE = '22023'; END IF;
    IF p_fecha < r.fecha THEN RAISE EXCEPTION 'La transferencia no puede ser antes del gasto (%)', to_char(r.fecha, 'DD/MM/YYYY') USING ERRCODE = '22023'; END IF;
    SELECT * INTO cd FROM fin.cuenta_dinero WHERE id = p_cuenta AND eliminado_en IS NULL AND activa;
    IF NOT FOUND THEN RAISE EXCEPTION 'Elegí de qué cuenta salió la plata' USING ERRCODE = '22023'; END IF;
    IF cd.moneda::text = r.moneda::text THEN
        v_monto := r.importe;
    ELSE
        v_monto := p_monto_cuenta;
        IF v_monto IS NULL OR v_monto <= 0 THEN
            RAISE EXCEPTION 'El gasto está en % y la cuenta en %: escribí cuánto salió de la cuenta (en %)', r.moneda, cd.moneda, cd.moneda USING ERRCODE = '22023';
        END IF;
    END IF;
    v_cta := fin.fn_reintegro_cuenta(r.tipo_codigo);
    IF v_cta IS NULL THEN
        RAISE EXCEPTION 'No hay una cuenta de costo para «%»: que Finanzas revise el plan de cuentas', (SELECT t.nombre FROM fin.reintegro_tipo t WHERE t.codigo = r.tipo_codigo) USING ERRCODE = '55000';
    END IF;
    SELECT u.nombre INTO v_quien FROM seg.usuario u WHERE u.id = r.solicitante_id;
    v_mov := fin.fn_registrar_movimiento_interno(jsonb_build_object('tipo', 'egreso', 'fecha', p_fecha, 'cuenta_dinero_id', cd.id, 'monto', v_monto, 'cuenta_id', v_cta,
                 'descripcion', left(format('%s · Reintegro a %s · %s', r.numero, coalesce(v_quien, '—'), r.detalle), 200)));
    -- el movimiento lleva el camión (el reintegro guarda cuál es su movimiento)
    IF r.camion_id IS NOT NULL THEN
        PERFORM set_config('fin.cont_fn', '1', true);
        UPDATE fin.movimiento SET camion_id = r.camion_id WHERE id = v_mov;
    END IF;
    UPDATE fin.reintegro SET estado = 'pagado', pagado_el = p_fecha, cuenta_dinero_id = cd.id, monto_cuenta = v_monto, movimiento_id = v_mov, pagado_por = v_usr, pagado_en = now()
     WHERE id = r.id;
    PERFORM fin.fn_reintegro_avisar(ARRAY[r.solicitante_id], 'reintegro:' || r.id, 'Te transfirieron el reintegro ' || r.numero,
        r.moneda || ' ' || translate(to_char(r.importe, 'FM999G999G990D00'), ',.', '.,') || ' · ' || to_char(p_fecha, 'DD/MM/YYYY'));
    RETURN jsonb_build_object('numero', r.numero, 'estado', 'pagado', 'movimiento_id', v_mov);
END $function$;

-- Anular: quien lo pidió mientras nadie lo resolvió; Gerencia o TI mientras no esté pagado
CREATE OR REPLACE FUNCTION fin.fn_anular_reintegro(p_id bigint, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual(); r fin.reintegro%ROWTYPE; v_ger boolean := fin.fn_reintegro_rol(ARRAY['gerencia', 'ti']);
BEGIN
    SELECT * INTO r FROM fin.reintegro WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El reintegro no existe' USING ERRCODE = 'P0002'; END IF;
    IF v_usr IS NULL OR NOT (v_ger OR r.solicitante_id = v_usr) THEN RAISE EXCEPTION 'Ese reintegro no es tuyo' USING ERRCODE = '42501'; END IF;
    IF r.estado = 'pagado' THEN RAISE EXCEPTION 'El reintegro % ya está pagado: para deshacerlo, Finanzas anula el movimiento del banco', r.numero USING ERRCODE = '55000'; END IF;
    IF r.estado IN ('rechazado', 'anulado') THEN RAISE EXCEPTION 'El reintegro % ya está %', r.numero, r.estado USING ERRCODE = '55000'; END IF;
    IF r.estado = 'aprobado' AND NOT v_ger THEN RAISE EXCEPTION 'Ya está aprobado: pedile a Gerencia que lo anule' USING ERRCODE = '55000'; END IF;
    IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'Escribí por qué se anula' USING ERRCODE = '22023'; END IF;
    UPDATE fin.reintegro SET estado = 'anulado', motivo = left(btrim(p_motivo), 300), resuelto_por = coalesce(resuelto_por, v_usr), resuelto_en = coalesce(resuelto_en, now())
     WHERE id = r.id;
    RETURN jsonb_build_object('numero', r.numero, 'estado', 'anulado');
END $function$;

-- Para la pantalla
CREATE OR REPLACE FUNCTION fin.fn_reintegros()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual();
    v_resuelve boolean := fin.fn_reintegro_rol(ARRAY['gerencia', 'ti']);
    v_paga boolean := fin.fn_reintegro_rol(ARRAY['gerencia', 'finanzas', 'ti']);
    v_pide boolean;
BEGIN
    IF v_usr IS NULL THEN RAISE EXCEPTION 'Iniciá sesión' USING ERRCODE = '42501'; END IF;
    v_pide := EXISTS (SELECT 1 FROM seg.usuario_rol ur WHERE ur.usuario_id = v_usr AND ur.rol_codigo <> 'chofer');
    RETURN jsonb_build_object(
        'puedo_pedir', v_pide, 'puedo_resolver', v_resuelve, 'puedo_pagar', v_paga, 'moneda_base', ref.fn_moneda_base(),
        'tipos', (SELECT coalesce(jsonb_agg(jsonb_build_object('codigo', t.codigo, 'nombre', t.nombre) ORDER BY t.orden, t.nombre), '[]'::jsonb)
                    FROM fin.reintegro_tipo t WHERE t.activo),
        'monedas', (SELECT coalesce(jsonb_agg(m.codigo ORDER BY (m.codigo = ref.fn_moneda_base()) DESC, m.codigo), '[]'::jsonb) FROM ref.moneda m WHERE m.eliminado_en IS NULL),
        'camiones', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'patente', c.patente) ORDER BY c.patente), '[]'::jsonb)
                       FROM mae.camion c WHERE c.eliminado_en IS NULL AND v_pide),
        'reintegros', (
            SELECT coalesce(jsonb_agg(x.j ORDER BY x.orden, x.creado_en DESC), '[]'::jsonb)
              FROM (SELECT r.creado_en, array_position(ARRAY['pedido', 'aprobado', 'pagado', 'rechazado', 'anulado'], e.estado) AS orden,
                           jsonb_build_object('id', r.id, 'numero', r.numero, 'estado', e.estado, 'fecha', r.fecha, 'creado_en', r.creado_en,
                               'solicitante', u.nombre, 'mio', r.solicitante_id = v_usr,
                               'tipo', t.nombre, 'camion', c.patente, 'moneda', r.moneda, 'importe', r.importe, 'detalle', r.detalle,
                               'comprobante', r.comprobante_uri, 'motivo', r.motivo,
                               'resuelto_por', (SELECT z.nombre FROM seg.usuario z WHERE z.id = r.resuelto_por),
                               'pagado_el', CASE WHEN e.estado = 'pagado' THEN r.pagado_el END, 'cuenta', (SELECT cd.nombre FROM fin.cuenta_dinero cd WHERE cd.id = r.cuenta_dinero_id)) AS j
                      FROM fin.reintegro r
                      JOIN seg.usuario u ON u.id = r.solicitante_id
                      JOIN fin.reintegro_tipo t ON t.codigo = r.tipo_codigo
                      LEFT JOIN mae.camion c ON c.id = r.camion_id
                      -- si Finanzas anuló el movimiento del banco, vuelve a estar por pagar
                      CROSS JOIN LATERAL (SELECT CASE WHEN r.estado = 'pagado' AND EXISTS (SELECT 1 FROM fin.movimiento m WHERE m.id = r.movimiento_id
                                                              AND (m.estado = 'anulado' OR m.eliminado_en IS NOT NULL)) THEN 'aprobado' ELSE r.estado END AS estado) e
                     WHERE (r.solicitante_id = v_usr OR v_resuelve OR v_paga)
                       -- lo abierto siempre; lo terminado, los últimos 30 días
                       AND (e.estado IN ('pedido', 'aprobado') OR coalesce(r.pagado_en, r.resuelto_en, r.creado_en) > now() - interval '30 days')
                     ORDER BY r.creado_en DESC LIMIT 200) x));
END $function$;

-- Permisos: como lo que ya usa «Hoy» (cualquier usuario de la web); quién puede qué lo decide cada función
DO $g$
DECLARE f text; r record; v_de regprocedure := coalesce(to_regprocedure('seg.fn_lo_mio_de_hoy()'), 'aud.fn_usuario_actual()'::regprocedure);
BEGIN
    FOREACH f IN ARRAY ARRAY['fin.fn_pedir_reintegro(jsonb)', 'fin.fn_resolver_reintegro(bigint,boolean,text)', 'fin.fn_pagar_reintegro(bigint,date,bigint,numeric)',
                             'fin.fn_anular_reintegro(bigint,text)', 'fin.fn_reintegros()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        FOR r IN SELECT ro.rolname FROM pg_roles ro
                  WHERE ((ro.rolname LIKE 'tc\_%' AND ro.rolname NOT IN ('tc_cliente', 'tc_chofer')) OR ro.rolname = 'authenticated')
                    AND has_function_privilege(ro.rolname, v_de, 'EXECUTE') LOOP
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f, r.rolname);
        END LOOP;
    END LOOP;
    REVOKE ALL ON FUNCTION fin.fn_reintegro_rol(text[]), fin.fn_reintegro_cuenta(text), fin.fn_reintegro_avisar(bigint[], text, text, text) FROM PUBLIC;
END $g$;

NOTIFY pgrst, 'reload schema';

SELECT * FROM (
    SELECT 1 AS orden, 'tipo de gasto' AS que, t.nombre AS detalle,
           coalesce((SELECT c.codigo || ' ' || c.nombre FROM fin.cuenta_contable c WHERE c.id = fin.fn_reintegro_cuenta(t.codigo)), 'SIN CUENTA DE COSTO: avisar') AS cuenta_de_costo
      FROM fin.reintegro_tipo t WHERE t.activo
    UNION ALL
    SELECT 2, 'migración 468 aplicada',
           'la web la puede usar: ' || CASE WHEN to_regrole('tc_app') IS NULL THEN 'no existe el rol tc_app'
                WHEN has_function_privilege('tc_app', 'fin.fn_reintegros()', 'EXECUTE') AND has_function_privilege('tc_app', 'fin.fn_pedir_reintegro(jsonb)', 'EXECUTE')
                 AND has_function_privilege('tc_app', 'fin.fn_pagar_reintegro(bigint,date,bigint,numeric)', 'EXECUTE') THEN 'sí' ELSE 'NO: avisar' END,
           (SELECT count(*)::text || ' reintegros cargados' FROM fin.reintegro)
) x ORDER BY orden, detalle;

COMMIT;
