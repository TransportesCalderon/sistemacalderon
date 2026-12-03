-- =====================================================================================
-- Migración 422 · Bancos: solo las cuentas reales (03/12/2026)
-- Pedido: «en la parte de banco, solo deberían aparecer las cuentas bancarias reales, hay muchas otras que se usaron
--          para ajustes que aparecen y no deberían estar».
--   · fin.cuenta_dinero.de_ajuste: marca las cuentas internas que se crearon para ajustes y conciliaciones.
--     No se borran ni se desactivan: siguen sumando en la contabilidad; solo dejan de mostrarse en Bancos y en «Hoy».
--   · fin.fn_cuentas_dinero() devuelve «de_ajuste»; fin.fn_guardar_cuenta_dinero() lo guarda (si no viene, no lo cambia).
--   · fin.fn_cuentas_hoy() (388) ya no trae las de ajuste.
--   · Marca las que crearon los scripts de conciliación (374, 413, 414, 420) por su nombre. El resto se marca desde
--     Bancos › el lápiz de la cuenta › «Cuenta interna de ajustes».
-- No cambia saldos ni movimientos ni web.version_base. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;

DO $guard$
BEGIN
    IF to_regclass('fin.cuenta_dinero') IS NULL OR to_regprocedure('fin.fn_cuentas_dinero()') IS NULL
       OR to_regprocedure('fin.fn_guardar_cuenta_dinero(bigint,jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Faltan las cuentas de dinero de Finanzas (migración 73): no se aplicó nada';
    END IF;
END $guard$;

ALTER TABLE fin.cuenta_dinero ADD COLUMN IF NOT EXISTS de_ajuste boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN fin.cuenta_dinero.de_ajuste IS
    'Migración 422 · Cuenta interna creada para ajustes o conciliaciones (no es un banco ni una caja real): no se muestra en Bancos ni en «Hoy».';

-- Parches con ancla sobre las funciones que ya están (no se reescriben enteras: pueden tener cambios de otras migraciones)
DO $parche$
DECLARE v_fn regprocedure; v_def text; v_nuevo text;
BEGIN
    -- 1) El listado: la función que arma cada cuenta (desde la 376 es fn_cuentas_dinero_sin_tarjeta)
    v_fn := coalesce(to_regprocedure('fin.fn_cuentas_dinero_sin_tarjeta()'), to_regprocedure('fin.fn_cuentas_dinero()'));
    v_def := replace(pg_get_functiondef(v_fn), E'\r', '');
    IF position('''de_ajuste''' IN v_def) = 0 THEN
        v_nuevo := replace(v_def, '''activa'', c.activa,', '''activa'', c.activa, ''de_ajuste'', c.de_ajuste,');
        IF v_nuevo = v_def THEN RAISE EXCEPTION 'No encontré dónde agregar «de_ajuste» en %: no se aplicó nada', v_fn; END IF;
        EXECUTE v_nuevo;
    END IF;

    -- 2) Guardar la cuenta: al cambiarla y al crearla
    v_def := replace(pg_get_functiondef('fin.fn_guardar_cuenta_dinero(bigint,jsonb)'::regprocedure), E'\r', '');
    IF position('de_ajuste' IN v_def) = 0 THEN
        v_nuevo := replace(v_def, 'activa = v_activa', 'activa = v_activa, de_ajuste = coalesce((p_datos ->> ''de_ajuste'')::boolean, de_ajuste)');
        IF v_nuevo = v_def THEN RAISE EXCEPTION 'No encontré dónde guardar «de_ajuste» al cambiar la cuenta: no se aplicó nada'; END IF;
        v_def := v_nuevo;
        v_nuevo := replace(v_def, 'RETURNING id INTO v_id;',
            'RETURNING id INTO v_id;' || E'\n        UPDATE fin.cuenta_dinero SET de_ajuste = coalesce((p_datos ->> ''de_ajuste'')::boolean, false) WHERE id = v_id;');
        IF v_nuevo = v_def THEN RAISE EXCEPTION 'No encontré dónde guardar «de_ajuste» al crear la cuenta: no se aplicó nada'; END IF;
        EXECUTE v_nuevo;
    END IF;

    -- 3) «Hoy» (388): sin las de ajuste. Si la 388 no está, no hay nada que tocar.
    IF to_regprocedure('fin.fn_cuentas_hoy()') IS NOT NULL THEN
        v_def := replace(pg_get_functiondef('fin.fn_cuentas_hoy()'::regprocedure), E'\r', '');
        IF position('de_ajuste' IN v_def) = 0 THEN
            v_nuevo := replace(v_def, 'WHERE (x ->> ''activa'')::boolean),',
                'WHERE (x ->> ''activa'')::boolean AND NOT coalesce((x ->> ''de_ajuste'')::boolean, false)),');
            IF v_nuevo = v_def THEN
                RAISE NOTICE 'No encontré dónde filtrar las cuentas de ajuste en fin.fn_cuentas_hoy(): «Hoy» las sigue mostrando';
            ELSE
                EXECUTE v_nuevo;
            END IF;
        END IF;
    END IF;
END $parche$;

-- Las que crearon los scripts de conciliación
DO $marcar$
BEGIN
    PERFORM set_config('fin.cont_fn', '1', true);
    UPDATE fin.cuenta_dinero SET de_ajuste = true
     WHERE NOT de_ajuste AND eliminado_en IS NULL
       AND (lower(nombre) LIKE 'pagos sin banco (dados por cancelados)%'
         OR lower(nombre) LIKE 'cobros y pagos agrupados%'
         OR lower(nombre) LIKE 'entregas sin pago en el banco%')
       AND NOT EXISTS (SELECT 1 FROM fin.cartola_linea l WHERE l.cuenta_dinero_id = fin.cuenta_dinero.id);
END $marcar$;

-- Prueba (datos ZZ, se deshace sola): crear una cuenta de ajuste, leerla, y que al cambiarla sin decir nada siga marcada
DO $prueba$
DECLARE v_ti bigint; v_id bigint; v_c jsonb;
BEGIN
    SELECT u.id INTO v_ti FROM seg.usuario u JOIN seg.usuario_rol r ON r.usuario_id = u.id AND r.rol_codigo = 'ti'
     WHERE u.activo AND u.eliminado_en IS NULL ORDER BY u.id LIMIT 1;
    IF v_ti IS NULL THEN RAISE NOTICE 'Sin usuario TI activo: no se corrió la prueba'; RETURN; END IF;
    BEGIN
        PERFORM set_config('app.usuario_id', v_ti::text, true);
        v_id := fin.fn_guardar_cuenta_dinero(NULL, jsonb_build_object('nombre', 'ZZ422 ajuste', 'tipo', 'caja', 'moneda', 'CLP',
                    'saldo_inicial', 0, 'saldo_inicial_fecha', current_date, 'de_ajuste', true));
        SELECT x INTO v_c FROM jsonb_array_elements(fin.fn_cuentas_dinero()) x WHERE (x ->> 'id')::bigint = v_id;
        IF v_c IS NULL OR (v_c ->> 'de_ajuste')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PRUEBA 422: el listado no trae la marca (%)', v_c; END IF;
        PERFORM fin.fn_guardar_cuenta_dinero(v_id, jsonb_build_object('nombre', 'ZZ422 ajuste', 'tipo', 'caja', 'moneda', 'CLP',
                    'saldo_inicial', 0, 'saldo_inicial_fecha', current_date, 'activa', true));
        IF NOT (SELECT de_ajuste FROM fin.cuenta_dinero WHERE id = v_id) THEN RAISE EXCEPTION 'PRUEBA 422: la marca se perdió al cambiar la cuenta'; END IF;
        PERFORM fin.fn_guardar_cuenta_dinero(v_id, jsonb_build_object('nombre', 'ZZ422 ajuste', 'tipo', 'caja', 'moneda', 'CLP',
                    'saldo_inicial', 0, 'saldo_inicial_fecha', current_date, 'activa', true, 'de_ajuste', false));
        IF (SELECT de_ajuste FROM fin.cuenta_dinero WHERE id = v_id) THEN RAISE EXCEPTION 'PRUEBA 422: la marca no se pudo sacar'; END IF;
        IF to_regprocedure('fin.fn_cuentas_hoy()') IS NOT NULL THEN
            PERFORM fin.fn_guardar_cuenta_dinero(v_id, jsonb_build_object('nombre', 'ZZ422 ajuste', 'tipo', 'caja', 'moneda', 'CLP',
                        'saldo_inicial', 0, 'saldo_inicial_fecha', current_date, 'activa', true, 'de_ajuste', true));
            IF EXISTS (SELECT 1 FROM jsonb_array_elements(fin.fn_cuentas_hoy() -> 'cuentas') x WHERE (x ->> 'id')::bigint = v_id)
               AND position('de_ajuste' IN pg_get_functiondef('fin.fn_cuentas_hoy()'::regprocedure)) > 0 THEN
                RAISE EXCEPTION 'PRUEBA 422: «Hoy» sigue mostrando la cuenta de ajuste';
            END IF;
        END IF;
        RAISE EXCEPTION 'prueba bien' USING ERRCODE = 'ZZ422';
    EXCEPTION WHEN SQLSTATE 'ZZ422' THEN NULL;   -- deshace los datos ZZ
    END;
    PERFORM set_config('app.usuario_id', '', true);
END $prueba$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Resultado esperado: una fila por cuenta. Las de «Se muestra en Bancos = no» son las de ajuste.
SELECT c.nombre AS cuenta, c.tipo, c.moneda, CASE WHEN c.de_ajuste THEN 'no' ELSE 'sí' END AS "se muestra en Bancos",
       fin.fn_saldo_cuenta_dinero(c.id) AS saldo, c.activa
  FROM fin.cuenta_dinero c WHERE c.eliminado_en IS NULL ORDER BY c.de_ajuste, c.tipo, c.nombre;
