-- IronTrack · Instancia nueva (copia de estructura) · Paso A: extensiones y roles. Se corre en la base NUEVA.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS supabase_vault;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['tc_owner','tc_admin','tc_app','tc_etl','tc_ingesta','tc_motor','tc_lectura','tc_auditor','tc_chofer','tc_cliente'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN INHERIT', r);
    END IF;
    EXECUTE format('GRANT %I TO postgres', r);
  END LOOP;
  GRANT tc_admin, tc_app, tc_lectura, tc_auditor, tc_chofer, tc_cliente TO authenticated;
  GRANT tc_cliente TO authenticator;
END $$;
SELECT 'roles y extensiones listos' AS que, (SELECT count(*) FROM pg_roles WHERE rolname LIKE 'tc\_%') AS roles;
