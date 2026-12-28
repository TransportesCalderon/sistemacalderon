'use client';

import { useMemo, useState } from 'react';
import { LoaderCircle, MapPin, MapPinOff } from 'lucide-react';
import { TD, TH } from '@/modules/catalogos/components/comun';
import { Cargando, Chip, ErrorBase, ErrorLectura, Seccion, Vacio, type Tono } from '@/modules/combustible/components/comun/ui';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { formatearFechaHora } from '@/shared/lib/fechas';
import { CONTROL_FILTRO } from '@/shared/ui/clases';
import { haceTexto, minutosDesde } from '../domain/flota.types';
import { nombreMarca, type ConexionGps, type EquipoGps } from '../domain/equipos-gps.types';
import { useEquipoEnMapa, useEquiposGps } from '../queries/hooks';

const TONO_MARCA: Record<string, Tono> = { renault: 'marca', volvo: 'marca', trackerway: 'neutro', irontrack: 'exito' };

/**
 * Migración 485: todos los equipos GPS, con un interruptor para mostrar u ocultar cada camión en el mapa.
 * Ocultar no corta los datos: se siguen guardando para consumo, alertas y liquidaciones.
 */
export function TodosLosEquipos({ puedeCambiar, zonaHoraria }: { puedeCambiar: boolean; zonaHoraria: string }) {
  const { data, isPending, isError, error, refetch } = useEquiposGps();
  const [err, setErr] = useState<ErrorAccion | null>(null);
  const [marca, setMarca] = useState('');

  const equipos = useMemo(() => (data?.equipos ?? []).filter((e) => marca === '' || e.marca === marca), [data, marca]);
  const ocultos = useMemo(() => new Set((data?.equipos ?? []).filter((e) => !e.enMapa && e.camionId !== null).map((e) => e.camionId)).size, [data]);

  if (isPending) return <Cargando texto="Cargando los equipos…" />;
  if (isError) return <ErrorLectura texto="No se pudieron leer los equipos." error={error} onReintentar={() => refetch()} />;

  return (
    <Seccion titulo={`Todos los equipos (${data.equipos.length})`}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {data.conexiones.map((c) => (
          <Conexion key={c.marca} c={c} zonaHoraria={zonaHoraria} />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select className={CONTROL_FILTRO} value={marca} onChange={(e) => setMarca(e.target.value)} aria-label="Filtrar por conexión">
          <option value="">Todas las conexiones</option>
          {data.conexiones.map((c) => (
            <option key={c.marca} value={c.marca}>
              {nombreMarca(c.marca)} ({c.equipos})
            </option>
          ))}
        </select>
        {ocultos > 0 && (
          <Chip tono="alerta">
            {ocultos} {ocultos === 1 ? 'camión oculto' : 'camiones ocultos'} en el mapa
          </Chip>
        )}
      </div>

      <ErrorBase error={err} />

      {equipos.length === 0 ? (
        <Vacio icono={<MapPin className="size-6" />} texto="No hay equipos de esta conexión todavía." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-y border-borde bg-fondo">
              <tr>
                <th className={TH}>Conexión</th>
                <th className={TH}>Equipo</th>
                <th className={TH}>Camión</th>
                <th className={TH}>Último dato</th>
                <th className={TH}>En el mapa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {equipos.map((e) => (
                <Fila key={`${e.marca}-${e.id}`} e={e} puedeCambiar={puedeCambiar} zonaHoraria={zonaHoraria} onResultado={setErr} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-tinta-suave">
        «Oculto» saca el camión del mapa, pero sus datos se siguen guardando (consumo, alertas, liquidaciones). Si un camión tiene dos
        equipos, se prenden y se apagan juntos.
      </p>
    </Seccion>
  );
}

function Conexion({ c, zonaHoraria }: { c: ConexionGps; zonaHoraria: string }) {
  return (
    <div className="rounded-lg border border-borde bg-panel p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-tinta">{nombreMarca(c.marca)}</span>
        <span className="text-xs text-tinta-suave">{c.equipos} {c.equipos === 1 ? 'equipo' : 'equipos'}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {c.tarea ? <Chip tono="exito">Conectada</Chip> : <Chip tono="neutro">Sin actualización automática</Chip>}
      </div>
      {c.ultima && (
        <p className="mt-1 text-xs text-tinta-suave">
          Última vez: {formatearFechaHora(c.ultima.en, zonaHoraria)} ·{' '}
          {c.ultima.ok ? 'bien' : <span className="text-error">{c.ultima.detalle ?? 'con error'}</span>}
        </p>
      )}
    </div>
  );
}

function Fila({
  e,
  puedeCambiar,
  zonaHoraria,
  onResultado,
}: {
  e: EquipoGps;
  puedeCambiar: boolean;
  zonaHoraria: string;
  onResultado: (e: ErrorAccion | null) => void;
}) {
  const cambiar = useEquipoEnMapa();
  const sinCamion = e.camionId === null;
  const min = minutosDesde(e.ultimoDato);

  const alternar = async () => {
    onResultado(null);
    const r = await cambiar.mutateAsync({ id: e.id, enMapa: !e.enMapa });
    if (!r.ok) onResultado(r.error);
  };

  return (
    <tr className={cn(!e.enMapa && 'bg-hover/60')}>
      <td className={TD}>
        <Chip tono={TONO_MARCA[e.marca] ?? 'neutro'}>{nombreMarca(e.marca)}</Chip>
        {e.marca === 'trackerway' && !e.traeDatos && <span className="mt-1 block text-xs text-tinta-suave">No se traen sus datos</span>}
      </td>
      <td className={TD}>
        <span className="font-medium text-tinta">{e.nombre ?? e.modelo ?? 'Sin nombre'}</span>
        <span className="block font-mono text-xs text-tinta-suave">{e.id}</span>
      </td>
      <td className={TD}>
        {sinCamion ? (
          <span className="text-xs text-alerta">Sin camión</span>
        ) : (
          <>
            <span className="font-mono">{e.patente}</span>
            <span className="block text-xs text-tinta-suave">{e.codigoInterno}</span>
          </>
        )}
      </td>
      <td className={cn(TD, 'tabular-nums')}>
        {e.ultimoDato ? formatearFechaHora(e.ultimoDato, zonaHoraria) : '—'}
        <span className="block text-xs text-tinta-suave">{e.ultimoDato ? haceTexto(min) : ''}</span>
      </td>
      <td className={TD}>
        {sinCamion ? (
          <span className="text-xs text-tinta-suave">Primero enlazalo con un camión</span>
        ) : (
          <button
            type="button"
            role="switch"
            aria-checked={e.enMapa}
            aria-label={`${e.enMapa ? 'Ocultar' : 'Mostrar'} ${e.patente ?? e.id} en el mapa`}
            disabled={!puedeCambiar || cambiar.isPending}
            onClick={alternar}
            className={cn(
              'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-60',
              e.enMapa ? 'border-exito/40 bg-exito/10 text-exito' : 'border-borde bg-hover text-tinta-suave',
            )}
          >
            {cambiar.isPending ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : e.enMapa ? (
              <MapPin className="size-3.5" />
            ) : (
              <MapPinOff className="size-3.5" />
            )}
            {e.enMapa ? 'Se ve' : 'Oculto'}
          </button>
        )}
      </td>
    </tr>
  );
}
