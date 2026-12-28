-- =====================================================================================
-- Migración 498 · Chofer dado de baja → se elimina su usuario
-- 21/12/2026
--   · Al pasar un chofer a «baja» (o al eliminarlo), su usuario se elimina solo, igual que con el botón
--     «Eliminar» de Configuración › Usuarios: se borra la cuenta de acceso de Supabase, se le sacan los roles,
--     queda inactivo, desvinculado del chofer y con el email libre (el nombre queda para el historial).
--   · SOLO usuarios que son únicamente choferes: si el usuario tiene otro rol además de «chofer», no se toca.
--   · Licencia no elimina nada.
--   · Si Supabase no borra la cuenta de acceso, el usuario igual queda inactivo (no puede entrar) y la baja
--     del chofer no se frena.
--   · Al final elimina los usuarios de los choferes que YA están de baja (al 21/12: Alarcon, Fernandez, Gomez,
--     Argomedo, Coria y Gonzalez).
-- Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION seg.fn_eliminar_usuario_de_chofer(p_chofer bigint, p_motivo text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
DECLARE
  u seg.usuario%ROWTYPE;
  r record;
  v_borrada boolean;
  v_n integer := 0;
BEGIN
  FOR u IN
    SELECT x.* FROM seg.usuario x
     WHERE x.chofer_id = p_chofer AND x.eliminado_en IS NULL
       -- solo los que son únicamente choferes
       AND NOT EXISTS (SELECT 1 FROM seg.usuario_rol rr WHERE rr.usuario_id = x.id AND rr.rol_codigo <> 'chofer')
     FOR UPDATE
  LOOP
    -- 1 · La cuenta de acceso (si ya no existe en Supabase, sigue igual)
    v_borrada := true;
    IF u.auth_user_id IS NOT NULL THEN
      BEGIN
        SELECT * INTO r FROM seg.fn_auth_borrar_cuenta(u.auth_user_id);
        v_borrada := r.status BETWEEN 200 AND 299 OR r.status = 404;
      EXCEPTION WHEN OTHERS THEN
        v_borrada := false;
      END;
    END IF;

    IF v_borrada THEN
      -- 2 · Como «Eliminar»: sin roles, inactivo, desvinculado y con el email libre
      DELETE FROM seg.usuario_rol WHERE usuario_id = u.id;
      UPDATE seg.usuario
         SET activo = false, auth_user_id = NULL, chofer_id = NULL,
             login = left(coalesce(u.login, 'usuario'), 200) || '#baja-' || u.id,
             aprueba_cierres = false, aviso_tanque_bajo = false, recibe_escalamiento = false,
             aprueba_segundo_nivel = false, autoriza_cargas = false, aprueba_fondos = false,
             eliminado_en = now(), eliminado_por = aud.fn_usuario_actual(), motivo_baja = left(btrim(p_motivo), 300)
       WHERE id = u.id;
    ELSE
      -- Supabase no respondió: al menos que no pueda entrar (TI lo elimina después con el botón)
      UPDATE seg.usuario SET activo = false, motivo_baja = left(btrim(p_motivo) || ' (falta borrar la cuenta de acceso)', 300)
       WHERE id = u.id;
      RAISE WARNING 'Usuario % (%): no se pudo borrar la cuenta de acceso; quedó inactivo', u.id, u.nombre;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION seg.fn_eliminar_usuario_de_chofer(bigint, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION mae.fn_tg_chofer_baja_usuario()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'extensions' AS $$
BEGIN
  IF (NEW.estado = 'baja' AND OLD.estado IS DISTINCT FROM 'baja')
     OR (NEW.eliminado_en IS NOT NULL AND OLD.eliminado_en IS NULL) THEN
    PERFORM seg.fn_eliminar_usuario_de_chofer(NEW.id,
      CASE WHEN NEW.eliminado_en IS NOT NULL THEN 'Chofer eliminado' ELSE 'Chofer dado de baja' END
      || CASE WHEN NEW.fecha_egreso IS NOT NULL THEN ' (egreso ' || to_char(NEW.fecha_egreso, 'DD/MM/YYYY') || ')' ELSE '' END);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS tg_80_baja_usuario ON mae.chofer;
CREATE TRIGGER tg_80_baja_usuario AFTER UPDATE OF estado, eliminado_en ON mae.chofer
  FOR EACH ROW EXECUTE FUNCTION mae.fn_tg_chofer_baja_usuario();

-- Los que ya están de baja
DO $do$
DECLARE
  c record;
  v_total integer := 0;
BEGIN
  FOR c IN
    SELECT ch.id, ch.fecha_egreso, ch.eliminado_en FROM mae.chofer ch
     WHERE (ch.estado = 'baja' OR ch.eliminado_en IS NOT NULL)
       AND EXISTS (SELECT 1 FROM seg.usuario u WHERE u.chofer_id = ch.id AND u.eliminado_en IS NULL)
  LOOP
    v_total := v_total + seg.fn_eliminar_usuario_de_chofer(c.id,
      CASE WHEN c.eliminado_en IS NOT NULL THEN 'Chofer eliminado' ELSE 'Chofer dado de baja' END
      || CASE WHEN c.fecha_egreso IS NOT NULL THEN ' (egreso ' || to_char(c.fecha_egreso, 'DD/MM/YYYY') || ')' ELSE '' END);
  END LOOP;
  RAISE NOTICE 'Migración 498: % usuarios de choferes de baja eliminados', v_total;
END $do$;

COMMIT;

SELECT 'migración 498 aplicada' AS que,
       (SELECT string_agg(u.nombre || ' · ' || coalesce(u.motivo_baja, ''), E'\n' ORDER BY u.nombre)
          FROM seg.usuario u WHERE u.eliminado_en > now() - interval '5 minutes' OR (u.activo = false AND u.motivo_baja LIKE '%falta borrar%')) AS eliminados,
       (SELECT count(*) FROM mae.chofer ch JOIN seg.usuario u ON u.chofer_id = ch.id
         WHERE ch.estado = 'baja' AND u.eliminado_en IS NULL AND u.activo) AS quedan_activos_con_otro_rol;
