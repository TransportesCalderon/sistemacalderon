-- Migración 495: los choferes no ven los errores técnicos de Iris; a TI y Gerencia les llega un aviso si se acaba el saldo.
--
-- Pedido (21/12/2026, captura de «Nuevo gasto» en el teléfono de un chofer): «Iris respondió con un error (400): la
-- cuenta de Iris no tiene saldo: hay que cargar crédito en la cuenta de Anthropic» — «no puede salirles este mensaje a
-- los choferes, queda mal».
--
-- * ia.fn_error_para_chofer(error): el mensaje en palabras del chofer, sin hablar de cuentas, claves ni modelos.
--   Siempre le dice que puede completar a mano.
-- * ia.fn_resultado(lectura): si quien pregunta es solo chofer, devuelve ese mensaje. En la base queda el error
--   completo (lo ve la oficina en las lecturas y TI).
-- * Aviso a TI y Gerencia (una vez por día) cuando la API responde que la cuenta no tiene saldo, desde cualquier uso
--   de Iris (lecturas de fotos, chat, partes): disparadores en ia.lectura, ia.asistente_turno e ia.parte.
-- Se puede correr más de una vez.

SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION ia.fn_error_para_chofer(p_error text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
  SELECT CASE
    WHEN p_error IS NULL THEN NULL
    WHEN p_error ILIKE '%demasiado grande%' THEN 'La foto es muy pesada para leerla sola: sacala de nuevo o completá los datos a mano.'
    WHEN p_error ILIKE '%saturada%' OR p_error ILIKE '%a tiempo%' OR p_error ILIKE '%cupo%' THEN 'No se pudo leer la foto en este momento: completá los datos a mano (o probá en un rato).'
    ELSE 'No se pudo leer la foto: completá los datos a mano.'
  END
$$;

-- El chofer recibe el mensaje simple; la oficina y TI, el error completo
DO $$
DECLARE
  v_def text := pg_get_functiondef('ia.fn_resultado(bigint)'::regprocedure);
  v_ancla text := '''error'', l.error,';
  v_n int;
BEGIN
  IF position('Migración 495' IN v_def) > 0 THEN
    RETURN;
  END IF;
  v_n := (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'No se encontró dónde cambiar ia.fn_resultado (% coincidencias): no se cambió nada', v_n;
  END IF;
  EXECUTE replace(v_def, v_ancla,
    $txt$'error', CASE WHEN l.error IS NOT NULL AND NOT EXISTS (SELECT 1 FROM seg.usuario_rol ur WHERE ur.usuario_id = v_usr AND ur.rol_codigo <> 'chofer') THEN ia.fn_error_para_chofer(l.error) ELSE l.error END /* Migración 495 */,$txt$);
END $$;

-- Aviso a TI y Gerencia cuando se acaba el saldo de la cuenta de Iris (una vez por día)
CREATE OR REPLACE FUNCTION ia.fn_tg_aviso_sin_saldo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $$
DECLARE v_usuarios bigint[];
BEGIN
  IF NEW.error IS NULL OR NEW.error IS NOT DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.error END)
     OR NOT (NEW.error ILIKE '%no tiene saldo%' OR NEW.error ILIKE '%credit balance%') THEN
    RETURN NULL;
  END IF;
  BEGIN
    SELECT array_agg(DISTINCT u.id) INTO v_usuarios
      FROM seg.usuario u JOIN seg.usuario_rol r ON r.usuario_id = u.id AND r.rol_codigo IN ('ti', 'gerencia')
     WHERE u.activo;
    IF v_usuarios IS NOT NULL THEN
      PERFORM ops.fn_avisar(
        v_usuarios,
        'ia_sin_saldo_' || to_char(now() AT TIME ZONE 'America/Santiago', 'YYYYMMDD'),
        'Iris se quedó sin saldo',
        'La cuenta de Anthropic no tiene crédito: Iris no lee comprobantes ni tickets (los choferes los completan a mano) y no arma los partes. Cargá crédito en console.anthropic.com.',
        '/hoy',
        true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'No se pudo avisar que Iris no tiene saldo: %', SQLERRM;
  END;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION ia.fn_tg_aviso_sin_saldo() FROM PUBLIC;

CREATE OR REPLACE TRIGGER tg_80_aviso_sin_saldo AFTER INSERT OR UPDATE OF error ON ia.lectura
  FOR EACH ROW EXECUTE FUNCTION ia.fn_tg_aviso_sin_saldo();
CREATE OR REPLACE TRIGGER tg_80_aviso_sin_saldo AFTER INSERT OR UPDATE OF error ON ia.asistente_turno
  FOR EACH ROW EXECUTE FUNCTION ia.fn_tg_aviso_sin_saldo();
CREATE OR REPLACE TRIGGER tg_80_aviso_sin_saldo AFTER INSERT OR UPDATE OF error ON ia.parte
  FOR EACH ROW EXECUTE FUNCTION ia.fn_tg_aviso_sin_saldo();

SELECT 'migración 495 aplicada' AS que,
       position('Migración 495' IN pg_get_functiondef('ia.fn_resultado(bigint)'::regprocedure)) > 0 AS chofer_ve_mensaje_simple,
       ia.fn_error_para_chofer('Iris respondió con un error (400): la cuenta de Iris no tiene saldo') AS ejemplo,
       (SELECT count(*) FROM ia.lectura WHERE estado = 'error' AND error ILIKE '%no tiene saldo%' AND creado_en > now() - interval '3 days') AS lecturas_sin_saldo_3_dias;
