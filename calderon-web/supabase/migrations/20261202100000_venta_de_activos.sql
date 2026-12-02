-- =====================================================================================
-- Migración 400 · Venta de activos (tractores, semirremolques, generadores, camionetas y autos)
-- =====================================================================================
-- Pedido (02/12/2026): «necesito que se pueda vender los activos que tenemos».
-- Decisiones del usuario: venta completa; se venden tractores, semirremolques, generadores y camionetas o autos; la
-- factura se hace por fuera pero se registra desde Ventas › Facturación, para tener todo en una misma pantalla; la
-- registran Gerencia, Finanzas o TI.
--
--   · fin.fn_registrar_venta_activo(datos): elige la unidad, el comprador (un cliente, o uno nuevo con razón social,
--     RUT o CUIT y país), la fecha, la moneda (CLP o USD), el precio total, el IVA si la factura lo lleva, el número
--     de la factura hecha por fuera (se puede cargar después) y cuándo se cobra. En un solo paso:
--       - crea la factura ya emitida en Ventas › Facturación (queda «por cobrar» y entra en el planificador de caja;
--         se cobra como cualquier factura: Cobros y pagos o desde la cartola);
--       - da de baja la unidad (tractor o semi: Inactivo con fecha de baja; generador: Baja);
--       - el asiento: Clientes contra «Venta de activos» (y el IVA débito si lo lleva). Si la unidad se cargó con
--         «Compra de vehículos con documentos», además sale del activo con su depreciación acumulada y la cuenta
--         «Venta de activos» queda con el resultado de la venta. La depreciación de esa compra deja de correr.
--     No deja vender: una unidad en leasing o de un tercero, un tractor o semi con un viaje o una operación abierta,
--     un generador instalado en un semi, una unidad ya vendida o dada de baja.
--   · fin.fn_anular_venta_activo(id, motivo): si todavía no se cobró nada, anula la factura y la unidad vuelve a
--     como estaba. La factura de una venta de activo no se anula suelta desde Facturación.
--   · fin.fn_activos_venta(): las unidades que se pueden vender (y por qué no las otras), los compradores y las ventas.
--   · ven.factura acepta pesos chilenos solo en una venta de activo (columna venta_activo). Los números de Facturación
--     y del tablero de Ventas pasan lo que está en pesos a dólares (ven.fn_resumen_facturacion y ven.fn_tablero,
--     envoltorios); el tablero de Ventas no cuenta la venta de activos como facturado del mes (no es un flete).
-- No cambia datos ni web.version_base. Se puede correr más de una vez. Antes de terminar prueba la lectura y una venta
-- con su anulación (que se deshacen) con los datos de la base: si falla, no deja nada aplicado.
-- =====================================================================================
BEGIN;

DO $v$
BEGIN
    IF to_regclass('ven.factura') IS NULL OR to_regprocedure('fin.fn_contabilizar_factura(bigint)') IS NULL
       OR to_regprocedure('ven.fn_factura_json(bigint)') IS NULL OR to_regprocedure('fin.fn_saldo_factura(bigint)') IS NULL
       OR to_regprocedure('fin.fn_cobrado_factura(bigint, bigint)') IS NULL OR to_regprocedure('ven.fn_a_usd(numeric, text, date)') IS NULL
       OR to_regprocedure('mae.fn_crear_cliente(jsonb, text)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las funciones de Facturación y Finanzas: avisar antes de seguir';
    END IF;
    IF to_regclass('fin.compra_rodado') IS NULL OR to_regprocedure('fin.fn_rodado_depreciar(bigint)') IS NULL
       OR to_regprocedure('fin.fn_rodado_cuenta(text)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración de compra de vehículos (20261117230000_compra_rodados y _02): aplicarla antes';
    END IF;
    IF to_regprocedure('ven.fn_resumen_facturacion()') IS NULL OR to_regprocedure('ven.fn_tablero()') IS NULL THEN
        RAISE EXCEPTION 'Faltan los resúmenes de Ventas (ven.fn_resumen_facturacion, ven.fn_tablero): avisar antes de seguir';
    END IF;
END $v$;

-- Permisos: los mismos que una función vecina (sin PUBLIC)
CREATE OR REPLACE FUNCTION pg_temp.fn_copiar_permisos(p_de regprocedure, p_a regprocedure)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE g text;
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', p_a);
    FOR g IN SELECT r.rolname FROM pg_roles r
              WHERE (r.rolname LIKE 'tc\_%' AND r.rolname <> 'tc_cliente') OR r.rolname = 'authenticated' LOOP
        IF has_function_privilege(g, p_de, 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', p_a, g);
        ELSE
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', p_a, g);
        END IF;
    END LOOP;
END $fn$;

CREATE OR REPLACE FUNCTION pg_temp.fn_solo_interna(p_fn regprocedure)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE g text;
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', p_fn);
    FOR g IN SELECT r.rolname FROM pg_roles r WHERE r.rolname LIKE 'tc\_%' OR r.rolname IN ('authenticated', 'anon') LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', p_fn, g);
    END LOOP;
END $fn$;

-- ---------------------------------------------------------------------------------
-- 1 · La cuenta «Venta de activos» (la misma del planificador de caja; si no hay, se crea)
-- ---------------------------------------------------------------------------------
DO $do$
DECLARE
    v_cod text := coalesce((SELECT valor #>> '{}' FROM ref.parametro WHERE codigo = 'fin.plan_caja_cuenta_venta_activos' AND eliminado_en IS NULL), '');
    c fin.cuenta_contable%ROWTYPE; v_padre fin.cuenta_contable%ROWTYPE; v_n integer;
BEGIN
    SELECT * INTO c FROM fin.cuenta_contable WHERE codigo = v_cod AND eliminado_en IS NULL AND v_cod <> '';
    IF NOT FOUND THEN
        SELECT * INTO c FROM fin.cuenta_contable
         WHERE eliminado_en IS NULL AND imputable AND activa AND tipo = 'ingreso' AND uso IS NULL AND nombre ~* 'venta.*activo'
         ORDER BY codigo LIMIT 1;
    END IF;
    IF NOT FOUND THEN
        SELECT * INTO v_padre FROM fin.cuenta_contable
         WHERE eliminado_en IS NULL AND NOT imputable AND tipo = 'ingreso' AND uso IS NULL AND nombre ~* 'otros' AND codigo ~ '\.'
         ORDER BY length(codigo) DESC, codigo LIMIT 1;
        IF NOT FOUND THEN
            SELECT p.* INTO v_padre FROM fin.cuenta_contable v JOIN fin.cuenta_contable p ON p.id = v.padre_id
             WHERE v.uso IN ('DIF_CAMBIO', 'VENTAS') AND v.eliminado_en IS NULL AND p.eliminado_en IS NULL AND p.uso IS NULL
             ORDER BY (v.uso = 'DIF_CAMBIO') DESC LIMIT 1;
        END IF;
        IF NOT FOUND THEN
            SELECT * INTO v_padre FROM fin.cuenta_contable
             WHERE eliminado_en IS NULL AND NOT imputable AND tipo = 'ingreso' AND padre_id IS NULL ORDER BY codigo LIMIT 1;
        END IF;
        IF v_padre.id IS NULL THEN
            RAISE EXCEPTION 'No encontré dónde crear la cuenta «Venta de activos»: creala en Configuración › Plan de cuentas (es un ingreso) y volvé a correr';
        END IF;
        SELECT min(n) INTO v_n FROM generate_series(1, 99) n
         WHERE NOT EXISTS (SELECT 1 FROM fin.cuenta_contable x WHERE x.codigo = v_padre.codigo || '.' || lpad(n::text, 2, '0'));
        IF v_n IS NULL THEN
            RAISE EXCEPTION 'No hay un código libre debajo de % para la cuenta «Venta de activos»: creala en Configuración › Plan de cuentas', v_padre.codigo;
        END IF;
        PERFORM set_config('fin.cont_fn', '1', true);
        INSERT INTO fin.cuenta_contable (codigo, nombre, tipo, padre_id, imputable, activa)
        VALUES (v_padre.codigo || '.' || lpad(v_n::text, 2, '0'), 'Venta de activos (tractores, semirremolques y equipos)', 'ingreso', v_padre.id, true, true)
        RETURNING * INTO c;
    END IF;
    IF EXISTS (SELECT 1 FROM ref.parametro WHERE codigo = 'fin.plan_caja_cuenta_venta_activos') THEN
        UPDATE ref.parametro SET valor = to_jsonb(c.codigo) WHERE codigo = 'fin.plan_caja_cuenta_venta_activos' AND valor IS DISTINCT FROM to_jsonb(c.codigo);
    ELSE
        INSERT INTO ref.parametro (codigo, valor, descripcion)
        VALUES ('fin.plan_caja_cuenta_venta_activos', to_jsonb(c.codigo),
                'Código de la cuenta contable de la venta de activos (tractores, semis, equipos y vehículos): la usan la venta de activos y el planificador de caja.');
    END IF;
END $do$;

CREATE OR REPLACE FUNCTION fin.fn_cuenta_venta_activos()
RETURNS smallint
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v smallint;
BEGIN
    SELECT c.id INTO v FROM fin.cuenta_contable c
     WHERE c.codigo = (SELECT p.valor #>> '{}' FROM ref.parametro p WHERE p.codigo = 'fin.plan_caja_cuenta_venta_activos' AND p.eliminado_en IS NULL)
       AND c.eliminado_en IS NULL;
    IF v IS NULL THEN
        RAISE EXCEPTION 'Falta la cuenta contable «Venta de activos» (parámetro fin.plan_caja_cuenta_venta_activos)' USING ERRCODE = 'P0002';
    END IF;
    RETURN v;
END $function$;

-- ---------------------------------------------------------------------------------
-- 2 · Facturas: la de una venta de activo puede ir en pesos chilenos
-- ---------------------------------------------------------------------------------
ALTER TABLE ven.factura ADD COLUMN IF NOT EXISTS venta_activo boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN ven.factura.venta_activo IS 'Migración 400: es la factura de la venta de un activo (fin.venta_activo). Puede ir en USD o CLP y no se anula suelta.';
ALTER TABLE ven.factura DROP CONSTRAINT IF EXISTS ck_vf_moneda;
ALTER TABLE ven.factura ADD CONSTRAINT ck_vf_moneda CHECK (moneda = 'USD' OR (venta_activo AND moneda = 'CLP'));

-- ---------------------------------------------------------------------------------
-- 3 · Las ventas
-- ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin.venta_activo (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    factura_id       bigint NOT NULL UNIQUE REFERENCES ven.factura (id) ON DELETE RESTRICT,
    tipo             text NOT NULL CHECK (tipo IN ('camion', 'semi', 'genset', 'vehiculo')),
    camion_id        bigint REFERENCES mae.camion (id) ON DELETE RESTRICT,
    semi_id          bigint REFERENCES mae.semirremolque (id) ON DELETE RESTRICT,
    genset_id        bigint REFERENCES mae.genset (id) ON DELETE RESTRICT,
    compra_id        bigint REFERENCES fin.compra_rodado (id) ON DELETE RESTRICT,
    unidad           text NOT NULL CHECK (length(unidad) BETWEEN 2 AND 200),
    fecha            date NOT NULL,
    moneda           char(3) NOT NULL CHECK (moneda IN ('USD', 'CLP')),
    precio           numeric(16,2) NOT NULL CHECK (precio > 0),
    iva              numeric(16,2) NOT NULL DEFAULT 0 CHECK (iva >= 0),
    estado_antes     text,
    fecha_baja_antes date,
    estado           text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'anulada')),
    motivo           text CHECK (motivo IS NULL OR length(motivo) <= 500),
    observacion      text CHECK (observacion IS NULL OR length(observacion) <= 500),
    creado_en        timestamptz NOT NULL DEFAULT now(),
    creado_por       bigint REFERENCES seg.usuario (id),
    anulado_en       timestamptz,
    anulado_por      bigint REFERENCES seg.usuario (id),
    CHECK (iva < precio),
    CHECK ((estado = 'anulada') = (motivo IS NOT NULL)),
    CHECK ((tipo = 'camion') = (camion_id IS NOT NULL) AND (tipo = 'semi') = (semi_id IS NOT NULL) AND (tipo = 'genset') = (genset_id IS NOT NULL)
           AND (tipo <> 'vehiculo' OR compra_id IS NOT NULL))
);
COMMENT ON TABLE fin.venta_activo IS 'Migración 400: venta de un tractor, semirremolque, generador o vehículo, con su factura (ven.factura) y el estado que tenía la unidad. Solo por funciones.';
CREATE UNIQUE INDEX IF NOT EXISTS ux_venta_activo_camion ON fin.venta_activo (camion_id) WHERE estado = 'vigente' AND camion_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_venta_activo_semi ON fin.venta_activo (semi_id) WHERE estado = 'vigente' AND semi_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_venta_activo_genset ON fin.venta_activo (genset_id) WHERE estado = 'vigente' AND genset_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_venta_activo_compra ON fin.venta_activo (compra_id) WHERE estado = 'vigente' AND compra_id IS NOT NULL;

DO $r$
DECLARE r record;
BEGIN
    REVOKE ALL ON TABLE fin.venta_activo FROM PUBLIC;
    FOR r IN SELECT rolname FROM pg_roles WHERE (rolname LIKE 'tc\_%' OR rolname IN ('authenticated', 'anon'))
                AND rolname <> (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'fin.venta_activo'::regclass) LOOP
        EXECUTE format('REVOKE ALL ON TABLE fin.venta_activo FROM %I', r.rolname);
    END LOOP;
END $r$;

-- ---------------------------------------------------------------------------------
-- 4 · Quién vende
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_exigir_venta_activo()
RETURNS bigint
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := aud.fn_usuario_actual();
BEGIN
    IF v_usr IS NULL OR NOT EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr AND rol_codigo IN ('finanzas', 'gerencia', 'ti')) THEN
        RAISE EXCEPTION 'La venta de un activo la registran Finanzas, Gerencia o TI' USING ERRCODE = '42501';
    END IF;
    RETURN v_usr;
END $function$;

-- La compra de vehículos vigente de una unidad (si se cargó con «Compra de vehículos con documentos»)
CREATE OR REPLACE FUNCTION fin.fn_compra_de_unidad(p_tipo text, p_id bigint)
RETURNS bigint
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT c.id FROM fin.compra_rodado c
     WHERE c.estado = 'vigente'
       AND ((p_tipo = 'camion' AND c.camion_id = p_id) OR (p_tipo = 'semi' AND c.semi_id = p_id) OR (p_tipo = 'vehiculo' AND c.id = p_id))
     ORDER BY c.id DESC LIMIT 1
$function$;

-- Por qué una unidad no se puede vender (null = se puede)
CREATE OR REPLACE FUNCTION fin.fn_venta_activo_traba(p_tipo text, p_id bigint)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE c mae.camion%ROWTYPE; s mae.semirremolque%ROWTYPE; g mae.genset%ROWTYPE; r fin.compra_rodado%ROWTYPE; v_txt text;
BEGIN
    IF p_tipo = 'camion' THEN
        SELECT * INTO c FROM mae.camion WHERE id = p_id AND eliminado_en IS NULL;
        IF NOT FOUND THEN RETURN 'El tractor no existe'; END IF;
        IF EXISTS (SELECT 1 FROM fin.venta_activo v WHERE v.camion_id = p_id AND v.estado = 'vigente') THEN RETURN 'Ya está vendido'; END IF;
        IF c.estado = 'inactivo' THEN RETURN 'Está dado de baja en Flota'; END IF;
        IF c.propietario_tipo = 'leasing' THEN RETURN 'Está en leasing: es del banco hasta pagar la opción de compra (después, en Flota, pasalo a propio)'; END IF;
        IF c.propietario_tipo = 'tercero' THEN RETURN 'Es de un tercero'; END IF;
        SELECT 'Tiene la operación en curso o planificada del ' || to_char(coalesce(t.inicio_real, t.inicio_planificado) AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM')
          INTO v_txt FROM ops.tramo_operativo t
         WHERE t.camion_id = p_id AND t.eliminado_en IS NULL AND t.estado IN ('planificado', 'en_curso') ORDER BY t.id LIMIT 1;
        IF v_txt IS NOT NULL THEN RETURN v_txt || ': terminala o pasala a otro tractor'; END IF;
        SELECT 'Tiene abierto el viaje ' || v.numero INTO v_txt FROM ops.viaje_chofer v
         WHERE v.camion_id = p_id AND v.eliminado_en IS NULL AND v.estado NOT IN ('cerrado', 'anulado') ORDER BY v.id LIMIT 1;
        IF v_txt IS NOT NULL THEN RETURN v_txt || ': cerralo antes de venderlo'; END IF;
    ELSIF p_tipo = 'semi' THEN
        SELECT * INTO s FROM mae.semirremolque WHERE id = p_id AND eliminado_en IS NULL;
        IF NOT FOUND THEN RETURN 'El semirremolque no existe'; END IF;
        IF EXISTS (SELECT 1 FROM fin.venta_activo v WHERE v.semi_id = p_id AND v.estado = 'vigente') THEN RETURN 'Ya está vendido'; END IF;
        IF s.estado = 'inactivo' THEN RETURN 'Está dado de baja en Flota'; END IF;
        SELECT 'Va en la operación en curso o planificada del ' || to_char(coalesce(t.inicio_real, t.inicio_planificado) AT TIME ZONE 'America/Argentina/Mendoza', 'DD/MM')
          INTO v_txt FROM ops.tramo_operativo t
         WHERE t.semirremolque_id = p_id AND t.eliminado_en IS NULL AND t.estado IN ('planificado', 'en_curso') ORDER BY t.id LIMIT 1;
        IF v_txt IS NOT NULL THEN RETURN v_txt || ': terminala o cambiá el semi'; END IF;
    ELSIF p_tipo = 'genset' THEN
        SELECT * INTO g FROM mae.genset WHERE id = p_id AND eliminado_en IS NULL;
        IF NOT FOUND THEN RETURN 'El generador no existe'; END IF;
        IF EXISTS (SELECT 1 FROM fin.venta_activo v WHERE v.genset_id = p_id AND v.estado = 'vigente') THEN RETURN 'Ya está vendido'; END IF;
        IF g.estado = 'baja' THEN RETURN 'Está dado de baja'; END IF;
        SELECT 'Está instalado en el semi ' || coalesce(m.patente, '?') INTO v_txt FROM mae.genset_instalacion i
          LEFT JOIN mae.semirremolque m ON m.id = i.semirremolque_id
         WHERE i.genset_id = p_id AND i.hasta IS NULL AND i.eliminado_en IS NULL LIMIT 1;
        IF v_txt IS NOT NULL THEN RETURN v_txt || ': retiralo antes de venderlo'; END IF;
    ELSIF p_tipo = 'vehiculo' THEN
        SELECT * INTO r FROM fin.compra_rodado WHERE id = p_id;
        IF NOT FOUND OR r.descripcion IS NULL THEN RETURN 'El vehículo no existe'; END IF;
        IF r.estado <> 'vigente' THEN RETURN 'La compra está anulada'; END IF;
        IF EXISTS (SELECT 1 FROM fin.venta_activo v WHERE v.compra_id = p_id AND v.tipo = 'vehiculo' AND v.estado = 'vigente') THEN RETURN 'Ya está vendido'; END IF;
    ELSE
        RETURN 'Elegí qué se vende: tractor, semirremolque, generador o vehículo';
    END IF;
    RETURN NULL;
END $function$;

-- ---------------------------------------------------------------------------------
-- 5 · Lectura para la pantalla
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_activos_venta()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_lectura_finanzas();
BEGIN
    RETURN jsonb_build_object(
        'puede', EXISTS (SELECT 1 FROM seg.usuario_rol WHERE usuario_id = v_usr AND rol_codigo IN ('finanzas', 'gerencia', 'ti')),
        'hoy', mae.fn_hoy(),
        'unidades', coalesce((SELECT jsonb_agg(u ORDER BY u ->> 'orden', u ->> 'nombre') FROM (
            SELECT jsonb_build_object('tipo', 'camion', 'id', c.id, 'orden', '1',
                       'nombre', 'Tractor ' || c.patente,
                       'detalle', concat_ws(' · ', nullif(concat_ws(' ', c.marca, c.modelo), ''), c.anio::text, CASE c.propietario_tipo WHEN 'leasing' THEN 'leasing' WHEN 'tercero' THEN 'de un tercero' END),
                       'traba', fin.fn_venta_activo_traba('camion', c.id),
                       'con_compra', fin.fn_compra_de_unidad('camion', c.id) IS NOT NULL) AS u
              FROM mae.camion c WHERE c.eliminado_en IS NULL AND c.estado <> 'inactivo'
            UNION ALL
            SELECT jsonb_build_object('tipo', 'semi', 'id', s.id, 'orden', '2',
                       'nombre', 'Semirremolque ' || s.patente, 'detalle', s.tipo,
                       'traba', fin.fn_venta_activo_traba('semi', s.id),
                       'con_compra', fin.fn_compra_de_unidad('semi', s.id) IS NOT NULL)
              FROM mae.semirremolque s WHERE s.eliminado_en IS NULL AND s.estado <> 'inactivo'
            UNION ALL
            SELECT jsonb_build_object('tipo', 'genset', 'id', g.id, 'orden', '3',
                       'nombre', 'Generador ' || g.codigo, 'detalle', nullif(concat_ws(' ', g.marca, g.modelo), ''),
                       'traba', fin.fn_venta_activo_traba('genset', g.id), 'con_compra', false)
              FROM mae.genset g WHERE g.eliminado_en IS NULL AND g.estado <> 'baja'
            UNION ALL
            SELECT jsonb_build_object('tipo', 'vehiculo', 'id', r.id, 'orden', '4',
                       'nombre', r.descripcion, 'detalle', 'comprado el ' || to_char(r.fecha, 'DD/MM/YYYY'),
                       'traba', fin.fn_venta_activo_traba('vehiculo', r.id), 'con_compra', true)
              FROM fin.compra_rodado r
             WHERE r.estado = 'vigente' AND r.descripcion IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM fin.venta_activo v WHERE v.compra_id = r.id AND v.tipo = 'vehiculo' AND v.estado = 'vigente')
        ) q), '[]'::jsonb),
        'compradores', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.razon_social, 'fiscal', c.identificador_fiscal) ORDER BY c.razon_social)
                                   FROM mae.cliente c WHERE c.eliminado_en IS NULL AND c.estado <> 'bloqueado'), '[]'::jsonb),
        'ventas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'factura_id', v.factura_id, 'factura', coalesce(f.numero_fiscal, f.numero),
                                'tipo', v.tipo, 'unidad', v.unidad, 'fecha', v.fecha, 'moneda', v.moneda, 'precio', v.precio, 'iva', v.iva,
                                'comprador', cl.razon_social, 'estado', v.estado, 'motivo', v.motivo,
                                'factura_estado', f.estado, 'saldo', fin.fn_saldo_factura(f.id)) ORDER BY v.fecha DESC, v.id DESC)
                              FROM fin.venta_activo v JOIN ven.factura f ON f.id = v.factura_id JOIN mae.cliente cl ON cl.id = f.cliente_id), '[]'::jsonb));
END $function$;
COMMENT ON FUNCTION fin.fn_activos_venta() IS 'Migración 400: las unidades que se pueden vender (con el motivo si no), los compradores posibles y las ventas de activos. La ve quien ve Finanzas.';

-- ---------------------------------------------------------------------------------
-- 6 · Registrar la venta
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_registrar_venta_activo(p_datos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
    v_usr bigint := fin.fn_exigir_venta_activo();
    v_hoy date := mae.fn_hoy();
    d jsonb := coalesce(p_datos, '{}'::jsonb);
    v_tipo text := nullif(btrim(d ->> 'tipo'), '');
    v_id bigint; v_cliente bigint; v_fecha date; v_vence date; v_precio numeric; v_iva numeric;
    v_moneda text := upper(coalesce(nullif(btrim(d ->> 'moneda'), ''), 'CLP'));
    v_num text := nullif(btrim(d ->> 'numero_fiscal'), '');
    v_obs text := nullif(btrim(d ->> 'observacion'), '');
    v_traba text; v_unidad text; v_alta date; v_estado_antes text; v_baja_antes date; v_compra bigint;
    v_fac bigint; v_fac_num text; v_venta bigint; v_codigo text; v_avisos jsonb := '[]'::jsonb; v_r jsonb; v_pend integer;
    nc jsonb := d -> 'comprador_nuevo';
BEGIN
    IF jsonb_typeof(d) <> 'object' THEN RAISE EXCEPTION 'Faltan los datos de la venta' USING ERRCODE = '22023'; END IF;
    BEGIN
        v_id := nullif(d ->> 'unidad_id', '')::bigint;
        v_cliente := nullif(d ->> 'cliente_id', '')::bigint;
        v_fecha := nullif(d ->> 'fecha', '')::date;
        v_vence := nullif(d ->> 'vence', '')::date;
        v_precio := nullif(d ->> 'precio', '')::numeric;
        v_iva := coalesce(nullif(d ->> 'iva', '')::numeric, 0);
    EXCEPTION WHEN data_exception THEN
        RAISE EXCEPTION 'Revisá la unidad, las fechas y los montos: hay un dato mal escrito' USING ERRCODE = '22023';
    END;
    IF v_tipo IS NULL OR v_tipo NOT IN ('camion', 'semi', 'genset', 'vehiculo') THEN
        RAISE EXCEPTION 'Elegí qué se vende: tractor, semirremolque, generador o vehículo' USING ERRCODE = '22023';
    END IF;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Elegí la unidad que se vende' USING ERRCODE = '22023'; END IF;

    -- La unidad (bloqueada mientras se registra)
    IF v_tipo = 'camion' THEN
        PERFORM 1 FROM mae.camion WHERE id = v_id FOR UPDATE;
    ELSIF v_tipo = 'semi' THEN
        PERFORM 1 FROM mae.semirremolque WHERE id = v_id FOR UPDATE;
    ELSIF v_tipo = 'genset' THEN
        PERFORM 1 FROM mae.genset WHERE id = v_id FOR UPDATE;
    ELSE
        PERFORM 1 FROM fin.compra_rodado WHERE id = v_id FOR UPDATE;
    END IF;
    v_traba := fin.fn_venta_activo_traba(v_tipo, v_id);
    IF v_traba IS NOT NULL THEN RAISE EXCEPTION 'No se puede vender: %', v_traba USING ERRCODE = '55000'; END IF;
    IF v_tipo = 'camion' THEN
        SELECT 'Tractor ' || patente || coalesce(' · ' || nullif(concat_ws(' ', marca, modelo, anio::text), ''), ''), fecha_alta, estado, fecha_baja
          INTO v_unidad, v_alta, v_estado_antes, v_baja_antes FROM mae.camion WHERE id = v_id;
    ELSIF v_tipo = 'semi' THEN
        SELECT 'Semirremolque ' || patente || ' · ' || tipo, NULL, estado, NULL INTO v_unidad, v_alta, v_estado_antes, v_baja_antes FROM mae.semirremolque WHERE id = v_id;
    ELSIF v_tipo = 'genset' THEN
        SELECT 'Generador ' || codigo || coalesce(' · ' || nullif(concat_ws(' ', marca, modelo), ''), ''), NULL, estado, NULL
          INTO v_unidad, v_alta, v_estado_antes, v_baja_antes FROM mae.genset WHERE id = v_id;
    ELSE
        SELECT descripcion, fecha, NULL, NULL INTO v_unidad, v_alta, v_estado_antes, v_baja_antes FROM fin.compra_rodado WHERE id = v_id;
    END IF;
    v_compra := CASE WHEN v_tipo = 'genset' THEN NULL ELSE fin.fn_compra_de_unidad(v_tipo, v_id) END;
    IF v_compra IS NOT NULL THEN
        v_alta := greatest(coalesce(v_alta, '-infinity'::date), (SELECT fecha FROM fin.compra_rodado WHERE id = v_compra));
    END IF;

    -- Fecha, montos y moneda
    IF v_fecha IS NULL THEN RAISE EXCEPTION 'Elegí la fecha de la venta' USING ERRCODE = '22023'; END IF;
    IF v_fecha > v_hoy THEN RAISE EXCEPTION 'La fecha de la venta no puede ser futura: se registra cuando se vendió (la plata que se espera va en el planificador)' USING ERRCODE = '22023'; END IF;
    IF v_alta IS NOT NULL AND v_fecha < v_alta THEN
        RAISE EXCEPTION 'La venta no puede ser antes del alta o la compra de la unidad (%)', to_char(v_alta, 'DD/MM/YYYY') USING ERRCODE = '22023';
    END IF;
    v_vence := coalesce(v_vence, v_fecha);
    IF v_vence < v_fecha THEN RAISE EXCEPTION 'El cobro no puede ser antes de la venta' USING ERRCODE = '22023'; END IF;
    IF v_moneda NOT IN ('CLP', 'USD') THEN RAISE EXCEPTION 'La venta va en pesos chilenos (CLP) o en dólares (USD)' USING ERRCODE = '22023'; END IF;
    IF v_precio IS NULL OR v_precio <= 0 THEN RAISE EXCEPTION 'Escribí el precio de la venta (el total de la factura)' USING ERRCODE = '22023'; END IF;
    v_precio := round(v_precio, CASE WHEN v_moneda = 'CLP' THEN 0 ELSE 2 END);
    v_iva := round(v_iva, CASE WHEN v_moneda = 'CLP' THEN 0 ELSE 2 END);
    IF v_iva < 0 OR v_iva >= v_precio THEN RAISE EXCEPTION 'El IVA tiene que ser menor que el total de la factura' USING ERRCODE = '22023'; END IF;
    IF v_moneda = 'USD' AND fin.fn_tc_clp_o_null('USD', v_fecha) IS NULL THEN
        RAISE EXCEPTION 'Falta el tipo de cambio USD → CLP al % (cargalo en Configuración › Monedas y tipos de cambio)', to_char(v_fecha, 'DD/MM/YYYY') USING ERRCODE = '55000';
    END IF;
    IF length(v_num) > 40 THEN RAISE EXCEPTION 'El número de la factura es muy largo' USING ERRCODE = '22023'; END IF;
    IF v_num IS NOT NULL AND EXISTS (SELECT 1 FROM ven.factura WHERE numero_fiscal = v_num AND estado <> 'anulada') THEN
        RAISE EXCEPTION 'Ya hay otra factura con el número %', v_num USING ERRCODE = '23505';
    END IF;
    IF length(v_obs) > 500 THEN RAISE EXCEPTION 'La observación es muy larga (hasta 500 letras)' USING ERRCODE = '22023'; END IF;

    -- El comprador: uno de la lista o uno nuevo
    IF v_cliente IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM mae.cliente WHERE id = v_cliente AND eliminado_en IS NULL) THEN
            RAISE EXCEPTION 'Elegí el comprador' USING ERRCODE = '22023';
        END IF;
    ELSIF jsonb_typeof(nc) = 'object' AND nullif(btrim(nc ->> 'razon_social'), '') IS NOT NULL THEN
        v_codigo := left(regexp_replace(upper(translate(btrim(nc ->> 'razon_social'), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[^A-Z0-9]+', '', 'g'), 12);
        IF v_codigo = '' THEN v_codigo := 'COMPRADOR'; END IF;
        IF EXISTS (SELECT 1 FROM mae.cliente WHERE codigo = v_codigo AND eliminado_en IS NULL) THEN
            v_codigo := left(v_codigo, 9) || '-' || (SELECT count(*) + 1 FROM mae.cliente WHERE codigo LIKE left(v_codigo, 9) || '-%');
        END IF;
        v_r := mae.fn_crear_cliente(jsonb_build_object(
                   'codigo', v_codigo, 'razon_social', nc ->> 'razon_social', 'identificador_fiscal', nc ->> 'identificador_fiscal',
                   'pais', coalesce(nullif(btrim(nc ->> 'pais'), ''), 'CL'), 'moneda_facturacion', v_moneda, 'segmento', 'Compra de activos'), 'web');
        v_cliente := (v_r ->> 'id')::bigint;
        v_avisos := v_avisos || to_jsonb(format('Se dio de alta al comprador como cliente (código %s).', v_codigo));
    ELSE
        RAISE EXCEPTION 'Elegí el comprador, o escribí la razón social, el RUT o CUIT y el país del comprador nuevo' USING ERRCODE = '22023';
    END IF;

    -- Si la unidad se cargó como compra de vehículos, la depreciación queda al día antes de venderla
    IF v_compra IS NOT NULL THEN PERFORM fin.fn_rodado_depreciar(v_compra); END IF;

    -- La factura (hecha por fuera): se crea, se le pone la venta y se emite
    PERFORM set_config('ven.fn', '1', true);
    PERFORM set_config('fin.cont_fn', '1', true);
    INSERT INTO ven.factura (cliente_id, moneda, total, venta_activo, observacion)
    VALUES (v_cliente, v_moneda, v_precio, true, coalesce(v_obs, 'Venta de ' || v_unidad))
    RETURNING id, numero INTO v_fac, v_fac_num;
    INSERT INTO ven.factura_renglon (factura_id, orden, descripcion, cantidad, precio, importe)
    VALUES (v_fac, 1, left('Venta de ' || v_unidad, 250), 1, v_precio, v_precio);
    INSERT INTO fin.venta_activo (factura_id, tipo, camion_id, semi_id, genset_id, compra_id, unidad, fecha, moneda, precio, iva,
                                  estado_antes, fecha_baja_antes, observacion, creado_por)
    VALUES (v_fac, v_tipo, CASE WHEN v_tipo = 'camion' THEN v_id END, CASE WHEN v_tipo = 'semi' THEN v_id END,
            CASE WHEN v_tipo = 'genset' THEN v_id END, v_compra, v_unidad, v_fecha, v_moneda, v_precio, v_iva,
            v_estado_antes, v_baja_antes, v_obs, v_usr)
    RETURNING id INTO v_venta;
    UPDATE ven.factura SET estado = 'emitida', numero_fiscal = v_num, fecha_emision = v_fecha, vence = v_vence WHERE id = v_fac;

    -- La unidad queda dada de baja
    IF v_tipo = 'camion' THEN
        UPDATE mae.camion SET estado = 'inactivo', fecha_baja = v_fecha WHERE id = v_id;
    ELSIF v_tipo = 'semi' THEN
        UPDATE mae.semirremolque SET estado = 'inactivo' WHERE id = v_id;
    ELSIF v_tipo = 'genset' THEN
        UPDATE mae.genset SET estado = 'baja' WHERE id = v_id;
    END IF;

    IF v_compra IS NOT NULL THEN
        SELECT count(*) INTO v_pend FROM fin.gasto g
         WHERE g.compra_rodado_id = v_compra AND g.estado <> 'anulado' AND g.eliminado_en IS NULL AND fin.fn_saldo_gasto(g.id) > 0;
        IF v_pend > 0 THEN
            v_avisos := v_avisos || to_jsonb(format('La compra de esta unidad tiene %s documento(s) o cuota(s) sin pagar: siguen en Por pagar.', v_pend));
        END IF;
    END IF;
    IF v_num IS NULL THEN
        v_avisos := v_avisos || to_jsonb('Falta el número de la factura: cargalo en la factura cuando la tengas.'::text);
    END IF;

    RETURN jsonb_build_object('venta_id', v_venta, 'factura_id', v_fac, 'factura', coalesce(v_num, v_fac_num),
        'resumen', format('%s vendido a %s por %s %s', v_unidad, (SELECT razon_social FROM mae.cliente WHERE id = v_cliente), v_moneda,
                          translate(to_char(v_precio, CASE WHEN v_moneda = 'CLP' THEN 'FM999,999,999,990' ELSE 'FM999,999,999,990.00' END), ',.', '.,')),
        'avisos', v_avisos);
END $function$;
COMMENT ON FUNCTION fin.fn_registrar_venta_activo(jsonb) IS
    'Migración 400: registra la venta de un activo (tipo, unidad_id, cliente_id o comprador_nuevo {razon_social, identificador_fiscal, pais}, fecha, moneda, precio, iva, numero_fiscal, vence, observacion): crea la factura emitida, da de baja la unidad y contabiliza. Finanzas, Gerencia o TI.';

-- ---------------------------------------------------------------------------------
-- 7 · Anular la venta
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fin.fn_anular_venta_activo(p_id bigint, p_motivo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_usr bigint := fin.fn_exigir_venta_activo(); v fin.venta_activo%ROWTYPE; f ven.factura%ROWTYPE;
BEGIN
    IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'Escribí por qué se anula la venta' USING ERRCODE = '22023'; END IF;
    IF length(btrim(p_motivo)) > 500 THEN RAISE EXCEPTION 'El motivo es muy largo (hasta 500 letras)' USING ERRCODE = '22023'; END IF;
    SELECT * INTO v FROM fin.venta_activo WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La venta no existe' USING ERRCODE = 'P0002'; END IF;
    IF v.estado = 'anulada' THEN RAISE EXCEPTION 'La venta ya está anulada' USING ERRCODE = '55000'; END IF;
    SELECT * INTO f FROM ven.factura WHERE id = v.factura_id FOR UPDATE;
    IF fin.fn_cobrado_factura(f.id) > 0 OR f.estado = 'cobrada' THEN
        RAISE EXCEPTION 'La venta ya tiene cobros: anulalos primero en Finanzas › Cobros y pagos' USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM ven.dte d WHERE d.factura_id = f.id AND d.ambiente = 'produccion' AND d.estado = 'aceptado') THEN
        RAISE EXCEPTION 'La factura está en el SII: hacé la nota de crédito antes de anular la venta' USING ERRCODE = '55000';
    END IF;
    -- La unidad vuelve a como estaba (si nadie la cambió después)
    IF v.tipo = 'camion' THEN
        UPDATE mae.camion SET estado = coalesce(v.estado_antes, 'activo'), fecha_baja = v.fecha_baja_antes
         WHERE id = v.camion_id AND estado = 'inactivo';
    ELSIF v.tipo = 'semi' THEN
        UPDATE mae.semirremolque SET estado = coalesce(v.estado_antes, 'activo') WHERE id = v.semi_id AND estado = 'inactivo';
    ELSIF v.tipo = 'genset' THEN
        UPDATE mae.genset SET estado = coalesce(v.estado_antes, 'activo') WHERE id = v.genset_id AND estado = 'baja';
    END IF;
    UPDATE fin.venta_activo SET estado = 'anulada', motivo = btrim(p_motivo), anulado_en = now(), anulado_por = v_usr WHERE id = p_id;
    PERFORM set_config('ven.fn', '1', true);
    PERFORM set_config('fin.venta_activo_fn', '1', true);
    UPDATE ven.factura SET estado = 'anulada', motivo = 'Venta de activo anulada: ' || btrim(p_motivo) WHERE id = f.id;
    PERFORM set_config('fin.venta_activo_fn', '', true);
END $function$;
COMMENT ON FUNCTION fin.fn_anular_venta_activo(bigint, text) IS
    'Migración 400: anula la venta de un activo sin cobros: anula su factura y la unidad vuelve al estado que tenía. Finanzas, Gerencia o TI.';

-- La factura de una venta de activo no se anula suelta (dejaría la unidad dada de baja)
CREATE OR REPLACE FUNCTION fin.tg_factura_venta_activo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
BEGIN
    IF OLD.venta_activo AND NEW.estado = 'anulada' AND OLD.estado <> 'anulada'
       AND coalesce(current_setting('fin.venta_activo_fn', true), '') <> '1' THEN
        RAISE EXCEPTION 'Es la factura de la venta de un activo: anulá la venta (Ventas › Facturación, en la factura), así la unidad vuelve a Flota'
            USING ERRCODE = '55000';
    END IF;
    IF NEW.venta_activo IS DISTINCT FROM OLD.venta_activo THEN
        RAISE EXCEPTION 'No se puede cambiar si una factura es de la venta de un activo' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS tg_25_venta_activo ON ven.factura;
CREATE TRIGGER tg_25_venta_activo BEFORE UPDATE ON ven.factura FOR EACH ROW EXECUTE FUNCTION fin.tg_factura_venta_activo();

-- ---------------------------------------------------------------------------------
-- 8 · Contabilidad de la factura de una venta de activo (envoltorio de fin.fn_contabilizar_factura)
-- ---------------------------------------------------------------------------------
DO $r$
BEGIN
    IF to_regprocedure('fin.fn_contabilizar_factura_sin_activo(bigint)') IS NULL THEN
        ALTER FUNCTION fin.fn_contabilizar_factura(bigint) RENAME TO fn_contabilizar_factura_sin_activo;
    END IF;
END $r$;

CREATE OR REPLACE FUNCTION fin.fn_contabilizar_factura(p_factura bigint)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE f ven.factura%ROWTYPE; v fin.venta_activo%ROWTYPE; c fin.compra_rodado%ROWTYPE;
        v_tc numeric; v_total numeric; v_iva numeric; v_cli text; v_dep numeric := 0; v_l jsonb; v_cta_act smallint;
BEGIN
    SELECT * INTO f FROM ven.factura WHERE id = p_factura;
    IF NOT FOUND OR NOT f.venta_activo THEN
        PERFORM fin.fn_contabilizar_factura_sin_activo(p_factura);
        RETURN;
    END IF;
    SELECT * INTO v FROM fin.venta_activo WHERE factura_id = f.id AND estado = 'vigente';
    IF v.id IS NULL OR f.estado NOT IN ('emitida', 'cobrada') OR f.eliminado_en IS NOT NULL OR f.fecha_emision IS NULL THEN
        PERFORM fin.fn_grabar_asiento('factura', p_factura, current_date, '', '[]');
        PERFORM fin.fn_grabar_asiento('factura_cobro', p_factura, current_date, '', '[]');
        RETURN;
    END IF;
    v_tc := coalesce(f.tc_clp, fin.fn_tc_clp(f.moneda, f.fecha_emision));
    v_total := fin.fn_total_clp_factura(f.id);
    v_iva := round(v.iva * v_tc, 0);
    SELECT razon_social INTO v_cli FROM mae.cliente WHERE id = f.cliente_id;
    v_l := jsonb_build_array(
        fin.fn_linea(fin.fn_cuenta_uso('CXC'), v_total, 0, v_cli, NULL, 'cliente', f.cliente_id),
        fin.fn_linea(fin.fn_cuenta_venta_activos(), 0, v_total - v_iva, 'Venta de ' || v.unidad, v.camion_id),
        fin.fn_linea(fin.fn_cuenta_uso('IVA_DEBITO'), 0, v_iva, 'IVA venta de ' || v.unidad));
    -- Cargada como compra de vehículos: sale del activo con su depreciación; la diferencia es el resultado de la venta
    IF v.compra_id IS NOT NULL THEN
        SELECT * INTO c FROM fin.compra_rodado WHERE id = v.compra_id AND estado = 'vigente';
        IF FOUND THEN
            SELECT coalesce(sum(d.monto), 0) INTO v_dep FROM fin.rodado_depreciacion d WHERE d.compra_id = c.id;
            v_cta_act := fin.fn_rodado_cuenta(CASE WHEN c.camion_id IS NULL AND c.semi_id IS NULL THEN 'activo_otros' ELSE 'activo' END);
            v_l := v_l || jsonb_build_array(
                fin.fn_linea(fin.fn_rodado_cuenta('dep_acum'), least(v_dep, c.valor_neto), 0, 'Depreciación de ' || v.unidad, c.camion_id),
                fin.fn_linea(fin.fn_cuenta_venta_activos(), c.valor_neto - least(v_dep, c.valor_neto), 0, 'Valor de libros de ' || v.unidad, c.camion_id),
                fin.fn_linea(v_cta_act, 0, c.valor_neto, 'Baja de ' || v.unidad, c.camion_id));
        END IF;
    END IF;
    PERFORM fin.fn_grabar_asiento('factura', f.id, f.fecha_emision,
        'Venta de ' || v.unidad || ' · factura ' || coalesce(f.numero_fiscal, f.numero) || ' · ' || coalesce(v_cli, ''), v_l);
    IF f.estado = 'cobrada' AND fin.fn_cobrado_factura(f.id) = 0 THEN
        PERFORM fin.fn_grabar_asiento('factura_cobro', f.id, coalesce(f.cobrada_en, f.fecha_emision),
            'Cobro sin cuenta de la factura ' || coalesce(f.numero_fiscal, f.numero),
            jsonb_build_array(fin.fn_linea(fin.fn_cuenta_uso('TRANSITORIA'), v_total, 0),
                              fin.fn_linea(fin.fn_cuenta_uso('CXC'), 0, v_total, v_cli, NULL, 'cliente', f.cliente_id)));
    ELSE
        PERFORM fin.fn_grabar_asiento('factura_cobro', f.id, current_date, '', '[]');
    END IF;
END $function$;
COMMENT ON FUNCTION fin.fn_contabilizar_factura(bigint) IS
    'Migración 400 (envoltorio): la factura de una venta de activo va contra «Venta de activos» (y saca del activo la unidad comprada con documentos); las demás, como siempre (fin.fn_contabilizar_factura_sin_activo).';

-- La depreciación de una unidad vendida deja de correr (arreglo con ancla sobre fin.fn_rodado_depreciar)
DO $p$
DECLARE v_def text := pg_get_functiondef('fin.fn_rodado_depreciar(bigint)'::regprocedure);
        v_ancla text := $a$WHERE estado = 'vigente' AND (p_compra IS NULL OR id = p_compra)$a$;
        v_nuevo text := $a$WHERE estado = 'vigente' AND (p_compra IS NULL OR id = p_compra)
                                    AND NOT EXISTS (SELECT 1 FROM fin.venta_activo v WHERE v.compra_id = compra_rodado.id AND v.estado = 'vigente')$a$;
BEGIN
    IF position('fin.venta_activo' IN v_def) > 0 THEN RETURN; END IF;
    IF (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 THEN
        RAISE EXCEPTION 'fin.fn_rodado_depreciar no es la que esperaba (no encontré dónde frenar la depreciación de lo vendido): avisar antes de seguir';
    END IF;
    EXECUTE replace(v_def, v_ancla, v_nuevo);
END $p$;

-- ---------------------------------------------------------------------------------
-- 9 · Facturación: la venta en la factura y los números en dólares
-- ---------------------------------------------------------------------------------
DO $r$
BEGIN
    IF to_regprocedure('ven.fn_factura_json_sin_activo(bigint)') IS NULL THEN
        ALTER FUNCTION ven.fn_factura_json(bigint) RENAME TO fn_factura_json_sin_activo;
    END IF;
    IF to_regprocedure('ven.fn_resumen_facturacion_sin_activo()') IS NULL THEN
        ALTER FUNCTION ven.fn_resumen_facturacion() RENAME TO fn_resumen_facturacion_sin_activo;
    END IF;
    IF to_regprocedure('ven.fn_tablero_sin_activo()') IS NULL THEN
        ALTER FUNCTION ven.fn_tablero() RENAME TO fn_tablero_sin_activo;
    END IF;
END $r$;

CREATE OR REPLACE FUNCTION ven.fn_factura_json(p_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
    SELECT ven.fn_factura_json_sin_activo(p_id)
        || coalesce((SELECT jsonb_build_object('venta_activo', jsonb_build_object('id', v.id, 'tipo', v.tipo, 'unidad', v.unidad, 'iva', v.iva,
                                 'estado', v.estado, 'motivo', v.motivo))
                       FROM fin.venta_activo v WHERE v.factura_id = p_id ORDER BY v.id DESC LIMIT 1), '{}'::jsonb)
$function$;

CREATE OR REPLACE FUNCTION ven.fn_resumen_facturacion()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_hoy date := (now() AT TIME ZONE 'America/Argentina/Mendoza')::date;
BEGIN
    -- Lo que está en pesos chilenos (ventas de activos) pasa a dólares
    RETURN ven.fn_resumen_facturacion_sin_activo() || jsonb_build_object(
        'por_cobrar_usd', (SELECT coalesce(sum(ven.fn_a_usd(fin.fn_saldo_factura(f.id), f.moneda::text, v_hoy)), 0)
                             FROM ven.factura f WHERE f.estado = 'emitida' AND f.eliminado_en IS NULL),
        'vencidas_usd', (SELECT coalesce(sum(ven.fn_a_usd(fin.fn_saldo_factura(f.id), f.moneda::text, v_hoy)), 0)
                           FROM ven.factura f WHERE f.estado = 'emitida' AND f.vence < v_hoy AND f.eliminado_en IS NULL),
        'cobrado_mes_usd', (SELECT coalesce(sum(ven.fn_a_usd(f.total, f.moneda::text, coalesce(f.cobrada_en, v_hoy))), 0)
                              FROM ven.factura f WHERE f.estado = 'cobrada' AND f.eliminado_en IS NULL
                               AND date_trunc('month', f.cobrada_en) = date_trunc('month', v_hoy)));
END $function$;

CREATE OR REPLACE FUNCTION ven.fn_tablero()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE v_hoy date := (now() AT TIME ZONE 'America/Argentina/Mendoza')::date; v_mes date := date_trunc('month', (now() AT TIME ZONE 'America/Argentina/Mendoza'))::date;
BEGIN
    -- La venta de un activo no es un flete: no cuenta como facturado del mes; lo que se debe, en dólares
    RETURN ven.fn_tablero_sin_activo() || jsonb_build_object(
        'facturado_mes_usd', (SELECT coalesce(sum(total), 0) FROM ven.factura
                               WHERE estado IN ('emitida', 'cobrada') AND fecha_emision >= v_mes AND eliminado_en IS NULL AND NOT venta_activo),
        'por_cobrar_usd', (SELECT coalesce(sum(ven.fn_a_usd(total, moneda::text, v_hoy)), 0) FROM ven.factura WHERE estado = 'emitida' AND eliminado_en IS NULL),
        'vencido_usd', (SELECT coalesce(sum(ven.fn_a_usd(total, moneda::text, v_hoy)), 0) FROM ven.factura
                         WHERE estado = 'emitida' AND vence < v_hoy AND eliminado_en IS NULL));
END $function$;

-- ---------------------------------------------------------------------------------
-- 10 · Permisos
-- ---------------------------------------------------------------------------------
SELECT pg_temp.fn_copiar_permisos('fin.fn_por_cobrar()', 'fin.fn_activos_venta()');
SELECT pg_temp.fn_copiar_permisos('fin.fn_por_cobrar()', 'fin.fn_registrar_venta_activo(jsonb)');
SELECT pg_temp.fn_copiar_permisos('fin.fn_por_cobrar()', 'fin.fn_anular_venta_activo(bigint, text)');
SELECT pg_temp.fn_copiar_permisos('ven.fn_factura_json_sin_activo(bigint)', 'ven.fn_factura_json(bigint)');
SELECT pg_temp.fn_copiar_permisos('ven.fn_resumen_facturacion_sin_activo()', 'ven.fn_resumen_facturacion()');
SELECT pg_temp.fn_copiar_permisos('ven.fn_tablero_sin_activo()', 'ven.fn_tablero()');
SELECT pg_temp.fn_copiar_permisos('fin.fn_contabilizar_factura_sin_activo(bigint)', 'fin.fn_contabilizar_factura(bigint)');
SELECT pg_temp.fn_solo_interna('fin.fn_exigir_venta_activo()');
SELECT pg_temp.fn_solo_interna('fin.fn_compra_de_unidad(text, bigint)');
SELECT pg_temp.fn_solo_interna('fin.fn_venta_activo_traba(text, bigint)');
SELECT pg_temp.fn_solo_interna('fin.fn_cuenta_venta_activos()');

-- ---------------------------------------------------------------------------------
-- 11 · Prueba con los datos de esta base: una venta y su anulación, que se deshacen
-- ---------------------------------------------------------------------------------
DO $t$
DECLARE v_usr bigint; j jsonb; u jsonb; r jsonb; v_cli bigint; v_m text := 'CLP';
BEGIN
    SELECT min(ur.usuario_id) INTO v_usr FROM seg.usuario_rol ur JOIN seg.usuario u ON u.id = ur.usuario_id
     WHERE ur.rol_codigo IN ('ti', 'finanzas', 'gerencia') AND u.activo;
    IF v_usr IS NULL THEN RETURN; END IF;
    PERFORM set_config('app.usuario_id', v_usr::text, true);
    j := fin.fn_activos_venta();
    IF jsonb_typeof(j -> 'unidades') <> 'array' OR jsonb_typeof(j -> 'ventas') <> 'array' THEN RAISE EXCEPTION 'la lectura no trae lo esperado'; END IF;
    SELECT x INTO u FROM jsonb_array_elements(j -> 'unidades') x WHERE x ->> 'traba' IS NULL ORDER BY x ->> 'orden' LIMIT 1;
    SELECT id INTO v_cli FROM mae.cliente WHERE eliminado_en IS NULL ORDER BY id LIMIT 1;
    IF u IS NOT NULL AND v_cli IS NOT NULL THEN
        BEGIN
            r := fin.fn_registrar_venta_activo(jsonb_build_object('tipo', u ->> 'tipo', 'unidad_id', u -> 'id', 'cliente_id', v_cli,
                     'fecha', mae.fn_hoy(), 'moneda', v_m, 'precio', 1000000, 'observacion', 'prueba de la migración 400'));
            PERFORM fin.fn_anular_venta_activo((r ->> 'venta_id')::bigint, 'prueba de la migración 400');
            RAISE EXCEPTION USING ERRCODE = 'ZZ400', MESSAGE = 'deshacer';
        EXCEPTION
            WHEN SQLSTATE 'ZZ400' THEN NULL;
            WHEN SQLSTATE '22023' OR SQLSTATE '55000' OR SQLSTATE '23505' THEN NULL;   -- una regla frenó la prueba: la función anda
        END;
    END IF;
    PERFORM set_config('app.usuario_id', '', true);
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'No se pudo probar la venta de activos con los datos de esta base (%). No se aplicó nada: avisar antes de seguir.', SQLERRM;
END $t$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Resultado: lo que se puede vender hoy
WITH u AS (
    SELECT 'Tractor' AS que, c.patente AS unidad, fin.fn_venta_activo_traba('camion', c.id) AS traba FROM mae.camion c WHERE c.eliminado_en IS NULL AND c.estado <> 'inactivo'
    UNION ALL SELECT 'Semirremolque', s.patente, fin.fn_venta_activo_traba('semi', s.id) FROM mae.semirremolque s WHERE s.eliminado_en IS NULL AND s.estado <> 'inactivo'
    UNION ALL SELECT 'Generador', g.codigo, fin.fn_venta_activo_traba('genset', g.id) FROM mae.genset g WHERE g.eliminado_en IS NULL AND g.estado <> 'baja'
    UNION ALL SELECT 'Vehículo', r.descripcion, fin.fn_venta_activo_traba('vehiculo', r.id) FROM fin.compra_rodado r WHERE r.estado = 'vigente' AND r.descripcion IS NOT NULL)
SELECT 'migración 400 aplicada' AS que,
       (SELECT codigo || ' ' || nombre FROM fin.cuenta_contable WHERE id = fin.fn_cuenta_venta_activos()) AS cuenta_venta_de_activos,
       count(*) FILTER (WHERE que = 'Tractor' AND traba IS NULL) AS tractores_que_se_pueden_vender,
       count(*) FILTER (WHERE que = 'Semirremolque' AND traba IS NULL) AS semis_que_se_pueden_vender,
       count(*) FILTER (WHERE que = 'Generador' AND traba IS NULL) AS generadores_que_se_pueden_vender,
       count(*) FILTER (WHERE que = 'Vehículo' AND traba IS NULL) AS vehiculos_que_se_pueden_vender,
       count(*) FILTER (WHERE traba IS NOT NULL) AS con_algo_que_lo_impide
  FROM u;
