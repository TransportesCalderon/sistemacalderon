# =====================================================================================
# IronTrack · Copiar la ESTRUCTURA de la base de Calderón a una base nueva (sin datos de Calderón)
# Se corre en tu compu, en PowerShell. Necesita las herramientas de PostgreSQL 17 (pg_dump y psql).
#
# Qué copia: tablas, funciones, disparadores, vistas, permisos y los catálogos (monedas, países, parámetros,
# roles de la aplicación, plan de cuentas, reglas de Iris, paradas seguras…). NO copia camiones, choferes,
# clientes, cargas, viajes, usuarios ni nada de la operación.
# Solo LEE la base de Calderón. Escribe únicamente en la base nueva.
# =====================================================================================
$ErrorActionPreference = 'Stop'
$bin = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if ($bin) { $env:Path = (Split-Path $bin.FullName) + ';' + $env:Path }
if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) { Write-Host 'Falta instalar PostgreSQL 17 (Command Line Tools).' -ForegroundColor Red; exit 1 }
$ver = (pg_dump --version) -replace '\D+(\d+).*', '$1'
if ([int]$ver -lt 17) { Write-Host "pg_dump es la version ${ver}; hace falta la 17." -ForegroundColor Red; exit 1 }

Write-Host ''
Write-Host 'Pega las dos direcciones de conexion (Supabase > boton Connect > Session pooler > URI),' -ForegroundColor Cyan
Write-Host 'cada una con su contrasena puesta en lugar de [YOUR-PASSWORD].' -ForegroundColor Cyan
$origen  = Read-Host 'ORIGEN  (Sistema Calderon, solo se lee)'
$destino = Read-Host 'DESTINO (IronTrack Demo, la base nueva)'
# Si quedaron los corchetes de [YOUR-PASSWORD] alrededor de la contrasena, se sacan solos
$origen  = ($origen.Trim())  -replace ':\[([^\]]*)\]@', ':$1@'
$destino = ($destino.Trim()) -replace ':\[([^\]]*)\]@', ':$1@'
if ($origen -eq $destino) { Write-Host 'Origen y destino son iguales: no sigo.' -ForegroundColor Red; exit 1 }
if ($destino -match 'boldcmrudzkfbgzandut') { Write-Host 'El DESTINO es la base de Calderon: no sigo.' -ForegroundColor Red; exit 1 }

$dir = Join-Path $PSScriptRoot 'copia_tmp'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$esquemas = @('mae','fue','ops','tel','fin','ven','seg','ref','aud','ana','ia','stg','public')
$catalogos = @('ref.*','seg.rol_aplicacion','aud.particion_config','aud.tipo_registro','ana.regla_anomalia',
  'fin.concepto_legal','fin.cuenta_contable','fin.feriado','fin.reintegro_tipo','fin.tramo_impuesto_unico',
  'fin.concepto_liquidacion','ia.area','mae.tarea_base','mae.tarea_mantenimiento','mae.tipo_vencimiento',
  'ops.tipo_acta','tel.luz_tipo','tel.eco_score_forma','tel.trackerway_forma','tel.zona_velocidad','tel.parada_segura')

Write-Host '1/4 Leyendo la estructura de Calderon...' -ForegroundColor Yellow
$args1 = @('--schema-only','--no-owner','--no-subscriptions','--no-publications','-f',"$dir\estructura.sql") + ($esquemas | ForEach-Object { "--schema=$_" }) + @($origen)
& pg_dump @args1
if ($LASTEXITCODE -ne 0) { Write-Host 'No se pudo leer la estructura.' -ForegroundColor Red; exit 1 }

Write-Host '2/4 Leyendo los catalogos...' -ForegroundColor Yellow
$args2 = @('--data-only','--no-owner','-f',"$dir\catalogos.sql") + ($catalogos | ForEach-Object { "--table=$_" }) + @($origen)
& pg_dump @args2
if ($LASTEXITCODE -ne 0) { Write-Host 'No se pudieron leer los catalogos.' -ForegroundColor Red; exit 1 }

Write-Host '3/4 Creando la estructura en la base nueva (puede tardar unos minutos)...' -ForegroundColor Yellow
& psql $destino -q -v ON_ERROR_STOP=0 -f "$dir\estructura.sql" 2> "$dir\errores_estructura.txt" | Out-Null

Write-Host '4/4 Cargando los catalogos...' -ForegroundColor Yellow
& psql $destino -q -v ON_ERROR_STOP=0 -c 'SET session_replication_role = replica' -f "$dir\catalogos.sql" 2> "$dir\errores_catalogos.txt" | Out-Null

$e1 = (Get-Content "$dir\errores_estructura.txt" | Select-String 'ERROR').Count
$e2 = (Get-Content "$dir\errores_catalogos.txt" | Select-String 'ERROR').Count
Write-Host ''
Write-Host "Listo. Errores en la estructura: ${e1} - en los catalogos: ${e2}" -ForegroundColor Green
Write-Host "Mandale a Claude los archivos errores_estructura.txt y errores_catalogos.txt de la carpeta $dir" -ForegroundColor Green
Write-Host '(algunos errores son normales: cosas que Supabase ya trae creadas).'
