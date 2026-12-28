-- =====================================================================================
-- IronTrack · Instancia nueva · Paso 1: dejar la base vacía (sin datos de Transportes Calderón)
-- 22/12/2026
--
-- PARA QUÉ: cada cliente (y la demo) tiene su propia base, copia exacta de la de Calderón hecha con
-- Supabase › Database › Backups › «Restore to new project». Esta copia trae TODO (datos incluidos):
-- este script borra los datos y deja solo la estructura, los catálogos y la configuración general.
--
-- NUNCA en la base de Calderón: el script se frena solo si detecta la base de producción, y además
-- hay que destrabarlo a mano (paso 0 de abajo).
--
-- QUEDA (catálogos y configuración):
--   ref.* (monedas, países, parámetros, tipos), roles de la aplicación, reglas de alertas de Iris,
--   plan de cuentas, conceptos legales y tramos de impuesto, feriados, tipos de reintegro, áreas de Iris,
--   tareas de mantenimiento base, tipos de vencimiento y de acta, luces del tablero, zonas de velocidad,
--   paradas seguras, formas del eco score.
-- SE BORRA: todo lo demás de mae, fue, ops, tel, fin, ven, seg, aud, ana, ia y stg (camiones, choferes, clientes,
--   cargas, viajes, cierres, finanzas, ventas, telemetría, usuarios, auditoría…), los usuarios de acceso (Auth),
--   las claves guardadas (Vault) y se apagan las tareas programadas que llaman a servicios de Calderón.
-- Los números (VC-, CV-, OC-, OB-…) vuelven a empezar de 1.
--
-- Se puede correr más de una vez. Con v_ensayo = true solo muestra lo que haría (sirve en cualquier base).
-- =====================================================================================

-- PASO 0 · Destrabar: sacale los dos guiones a la línea de abajo (si no, el script no borra nada).
-- SELECT set_config('irontrack.borrar_instancia', 'SI, BORRAR TODO', false);

DO $limpiar$
DECLARE
  -- ===== Datos de la instancia nueva (completar) =====
  v_ensayo       boolean := false;                       -- true: solo muestra lo que haría
  v_razon_social text := 'Empresa Demo S.A.';            -- nombre de la empresa del cliente
  v_rut          text := '';                             -- RUT / CUIT (vacío si todavía no)
  v_url_web      text := 'https://demo.irontrack.com.ar'; -- dirección donde va a estar su IronTrack
  -- ====================================================
  c_prod_addr CONSTANT text := '2600:1f1e:c3:2701:556c:a39:c97a:cdc3';  -- la base de Transportes Calderón
  v_esquemas CONSTANT text[] := ARRAY['mae', 'fue', 'ops', 'tel', 'fin', 'ven', 'seg', 'aud', 'ana', 'ia', 'stg'];
  v_quedan CONSTANT text[] := ARRAY[
    'seg.rol_aplicacion', 'aud.particion_config', 'aud.tipo_registro', 'ana.regla_anomalia',
    'fin.concepto_legal', 'fin.cuenta_contable', 'fin.feriado', 'fin.reintegro_tipo', 'fin.tramo_impuesto_unico',
    'fin.concepto_liquidacion', 'ia.area', 'mae.tarea_base', 'mae.tarea_mantenimiento', 'mae.tipo_vencimiento',
    'ops.tipo_acta', 'tel.luz_tipo', 'tel.eco_score_forma', 'tel.trackerway_forma', 'tel.zona_velocidad', 'tel.parada_segura'];
  v_tareas_apagar CONSTANT text[] := ARRAY[
    'telemetria_renault', 'telemetria_volvo', 'telemetria_trackerway', 'telemetria_irontrack', 'fallas_motor_irontrack',
    'historial_api', 'remitos_estaciones', 'iris_control_diario', 'iris_partes', 'iris_aprende_alertas', 'iris_aprendido_lunes',
    'ia_informe_semanal', 'ia_informe_recoger'];
  v_borrar text[];
  v_fk record;
  v_fks jsonb := '[]'::jsonb;
  v_t text;
  v_n integer;
BEGIN
  -- ---------- Frenos ----------
  IF NOT v_ensayo THEN
    IF host(inet_server_addr()) = split_part(c_prod_addr, '/', 1) THEN
      RAISE EXCEPTION 'ESTA ES LA BASE DE TRANSPORTES CALDERÓN: no se borra nada. Abrí el SQL Editor del proyecto nuevo.';
    END IF;
    IF current_setting('irontrack.borrar_instancia', true) IS DISTINCT FROM 'SI, BORRAR TODO' THEN
      RAISE EXCEPTION 'Falta destrabar el script: sacale los dos guiones a la línea del PASO 0 y volvé a correrlo.';
    END IF;
  END IF;
  SET LOCAL lock_timeout = '30s';

  -- ---------- Qué tablas se vacían ----------
  SELECT array_agg(format('%I.%I', n.nspname, c.relname) ORDER BY 1) INTO v_borrar
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
     AND n.nspname = ANY (v_esquemas)
     AND format('%s.%s', n.nspname, c.relname) <> ALL (v_quedan);
  RAISE NOTICE 'Tablas que se vacían: %', array_length(v_borrar, 1);
  RAISE NOTICE 'Quedan con sus datos: todas las de ref y %', array_to_string(v_quedan, ', ');

  -- ---------- Referencias de lo que queda a lo que se borra (sobre todo «creado_por» → usuario) ----------
  FOR v_fk IN
    SELECT c.conrelid::regclass AS tabla, c.conname, pg_get_constraintdef(c.oid) AS def,
           (SELECT array_agg(a.attname ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)) AS columnas,
           (SELECT bool_or(a.attnotnull) FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)) AS obligatoria
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
     WHERE c.contype = 'f'
       AND c.conparentid = 0 AND NOT r.relispartition   -- las particiones siguen a su tabla madre
       AND c.confrelid::regclass::text = ANY (v_borrar)
       AND c.conrelid::regclass::text <> ALL (v_borrar)
  LOOP
    IF v_fk.obligatoria THEN
      RAISE EXCEPTION 'La tabla % (que queda) tiene la columna obligatoria % apuntando a una tabla que se borra: revisar el script', v_fk.tabla, v_fk.columnas;
    END IF;
    v_fks := v_fks || jsonb_build_object('tabla', v_fk.tabla::text, 'nombre', v_fk.conname, 'def', v_fk.def, 'columnas', to_jsonb(v_fk.columnas));
  END LOOP;
  RAISE NOTICE 'Referencias que se sueltan y se vuelven a poner: %', jsonb_array_length(v_fks);

  IF v_ensayo THEN
    RAISE NOTICE 'ENSAYO: no se cambió nada. Tablas: %', array_to_string(v_borrar, ', ');
    RETURN;
  END IF;

  -- 1) Soltar esas referencias y dejar las columnas en blanco (sin disparadores: no es un cambio de negocio)
  FOR v_fk IN SELECT * FROM jsonb_to_recordset(v_fks) AS x(tabla text, nombre text, def text, columnas jsonb) LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', v_fk.tabla, v_fk.nombre);
    EXECUTE format('ALTER TABLE %s DISABLE TRIGGER USER', v_fk.tabla);
    EXECUTE format('UPDATE %s SET %s', v_fk.tabla,
                   (SELECT string_agg(format('%I = NULL', c), ', ') FROM jsonb_array_elements_text(v_fk.columnas) c));
    EXECUTE format('ALTER TABLE %s ENABLE TRIGGER USER', v_fk.tabla);
  END LOOP;

  -- 2) Vaciar (la auditoría no deja vaciar: se apaga su freno un momento)
  FOREACH v_t IN ARRAY ARRAY['aud.cambio', 'aud.acceso_sensible'] LOOP
    IF to_regclass(v_t) IS NOT NULL THEN EXECUTE format('ALTER TABLE %s DISABLE TRIGGER USER', v_t); END IF;
  END LOOP;
  EXECUTE 'TRUNCATE ' || array_to_string(v_borrar, ', ') || ' RESTART IDENTITY';
  FOREACH v_t IN ARRAY ARRAY['aud.cambio', 'aud.acceso_sensible'] LOOP
    IF to_regclass(v_t) IS NOT NULL THEN EXECUTE format('ALTER TABLE %s ENABLE TRIGGER USER', v_t); END IF;
  END LOOP;

  -- 3) Volver a poner las referencias
  FOR v_fk IN SELECT * FROM jsonb_to_recordset(v_fks) AS x(tabla text, nombre text, def text, columnas jsonb) LOOP
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', v_fk.tabla, v_fk.nombre, v_fk.def);
  END LOOP;

  -- 4) Numeradores sueltos (VC-, CV-, OC-, OB-…) de vuelta a 1
  v_n := 0;
  FOR v_t IN
    SELECT format('%I.%I', n.nspname, s.relname) FROM pg_class s JOIN pg_namespace n ON n.oid = s.relnamespace
     WHERE s.relkind = 'S' AND n.nspname = ANY (v_esquemas)
       AND NOT EXISTS (SELECT 1 FROM pg_depend d JOIN pg_class t ON t.oid = d.refobjid
                        WHERE d.objid = s.oid AND d.deptype IN ('a', 'i')
                          AND format('%s.%s', t.relnamespace::regnamespace, t.relname) = ANY (v_quedan))
  LOOP
    EXECUTE format('ALTER SEQUENCE %s RESTART', v_t);
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'Numeradores reiniciados: %', v_n;

  -- 5) Usuarios de acceso, archivos y claves de Calderón
  BEGIN
    DELETE FROM auth.users;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'No se pudieron borrar los usuarios de acceso (%): borralos en Authentication › Users', SQLERRM;
  END;
  BEGIN
    DELETE FROM storage.objects;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'No se pudieron borrar los registros de archivos (%): no molestan (los archivos no se copian)', SQLERRM;
  END;
  BEGIN
    DELETE FROM vault.secrets;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'No se pudieron borrar las claves de Vault (%): borralas en Project Settings › Vault', SQLERRM;
  END;

  -- 6) Tareas programadas que usan servicios o claves de Calderón: apagadas (se prenden cuando el cliente las tenga)
  PERFORM cron.alter_job(j.jobid, active := false) FROM cron.job j WHERE j.jobname = ANY (v_tareas_apagar);

  -- 7) Parámetros propios de Calderón
  ALTER TABLE ref.parametro DISABLE TRIGGER USER;
  UPDATE ref.parametro SET valor = to_jsonb(v_razon_social) WHERE codigo = 'emp.razon_social';
  UPDATE ref.parametro SET valor = to_jsonb(v_rut) WHERE codigo = 'emp.rut';
  UPDATE ref.parametro SET valor = to_jsonb(''::text)
   WHERE codigo IN ('mail.remitente', 'mail.smtp_servidor', 'mail.smtp_usuario', 'mail.imap_servidor', 'mail.imap_url',
                    'fue.enex_usuario', 'tel.api_renault_url', 'tel.api_volvo_url', 'tel.api_irontrack_url',
                    'tel.api_trackerway_url', 'tel.api_trackerway_auth_url', 'tel.api_por_ventanas', 'ops.push_vapid_publica');
  UPDATE ref.parametro SET valor = 'false'::jsonb WHERE codigo IN ('fue.enex_activo', 'fue.enex_automatico', 'ia.activa', 'ia.asistente_activo', 'ia.partes_activo', 'ia.control_diario_activo');
  UPDATE ref.parametro SET valor = '[]'::jsonb WHERE codigo IN ('ia.asistente_usuarios_prueba', 'tel.trackerway_patentes', 'ops.base_ciudad_lugares');
  UPDATE ref.parametro SET valor = 'null'::jsonb WHERE codigo IN ('ops.base_ciudad_id', 'ops.base_operativa_id');
  UPDATE ref.parametro SET valor = to_jsonb(rtrim(v_url_web, '/') || '/api/publico/push') WHERE codigo = 'ops.push_url';
  UPDATE ref.parametro SET valor = to_jsonb(rtrim(v_url_web, '/') || '/api/publico/mail') WHERE codigo = 'mail.smtp_url';
  UPDATE ref.parametro SET valor = to_jsonb(rtrim(v_url_web, '/') || '/api/publico/bcra') WHERE codigo = 'fin.bcra_proxy_url';
  ALTER TABLE ref.parametro ENABLE TRIGGER USER;

  RAISE NOTICE 'Listo: base vacía para %', v_razon_social;
END
$limpiar$;

-- Control: cuántas filas quedan en las tablas de negocio (todo en 0 salvo los catálogos)
SELECT 'instancia limpia' AS que,
       (SELECT count(*) FROM mae.camion) AS camiones,
       (SELECT count(*) FROM mae.chofer) AS choferes,
       (SELECT count(*) FROM fue.carga_combustible) AS cargas,
       (SELECT count(*) FROM seg.usuario) AS usuarios,
       (SELECT count(*) FROM fin.cuenta_contable) AS cuentas_contables_que_quedan,
       (SELECT valor FROM ref.parametro WHERE codigo = 'emp.razon_social') AS empresa;
