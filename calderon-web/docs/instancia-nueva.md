# IronTrack para un cliente nuevo (y la demo)

Cada cliente tiene **su propio IronTrack**: el mismo código, una base de datos propia y su propia dirección.
Nada se mezcla con Transportes Calderón. La demo es una instancia más, con una empresa inventada.

## 1 · Base de datos (Supabase)

1. Supabase › proyecto «Sistema Calderon» › Database › Backups › **Restore to new project**.
   Elegir el último backup, nombre del proyecto (por ejemplo «IronTrack Demo»), región South America (São Paulo)
   y una contraseña fuerte para la base (guardarla). Supabase cobra el proyecto nuevo aparte.
2. En el proyecto **nuevo** › SQL Editor: pegar `supabase/instancia/01_limpiar_instancia.sql`.
   - Completar arriba: nombre de la empresa, RUT/CUIT y la dirección web (`https://<cliente>.irontrack.com.ar`).
   - Sacarle los dos guiones a la línea del PASO 0 y correrlo.
   - Si por error se abre en la base de Calderón, el script se frena solo.
3. Authentication › Users › **Add user**: el administrador del cliente (email y clave).
   Después, en el SQL Editor: `SELECT seg.fn_vincular_usuario('<email>', '<Nombre>', ARRAY['ti', 'gerencia']);`
4. Project Settings › Vault: cargar las claves que use este cliente (todas opcionales):
   `supabase_url` y `supabase_service_role` (las del proyecto nuevo), `push_vapid_privada`, `mail_smtp_clave`,
   `anthropic_api_key` (Iris) y las de su telemetría (`renault_usuario`/`renault_clave`, etc.).
5. Prender lo que el cliente use (Iris, telemetría, Enex): parámetros en Configuración › Parámetros
   y las tareas apagadas en Integrations › Cron (`telemetria_renault`, `iris_partes`, …).

## 2 · Web (Vercel)

1. Vercel › Add New › Project › el mismo repositorio `TransportesCalderon/sistemacalderon`, carpeta `calderon-web`.
2. Variables (Settings › Environment Variables), con los datos de Supabase › Project Settings › API del proyecto **nuevo**:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_ZONA_HORARIA_DEFECTO` (por ejemplo `America/Argentina/Mendoza` o `America/Santiago`)
   - `NEXT_PUBLIC_EMPRESA_NOMBRE` (sale en el acta de cierre y en el recibo de sueldo)
3. Settings › Domains: `<cliente>.irontrack.com.ar`. En DonWeb, un registro CNAME `<cliente>` → `cname.vercel-dns.com`.
4. Cada Push a `main` actualiza todas las instancias a la vez (mismo código).

## 3 · Migraciones nuevas

Cada migración nueva se corre en **todas** las bases (Calderón, demo y cada cliente).
