'use client';

import { CircleParking } from 'lucide-react';
import { Seccion } from '@/modules/combustible/components/comun/ui';
import { formatearNumero } from '@/shared/lib/numeros';
import { duracionTexto, type ParadasDia } from '../domain/salud.types';

const hora = (iso: string, zona: string) =>
  new Date(iso).toLocaleTimeString('es-AR', { timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * Migración 485 · Las paradas de hoy del camión elegido en el mapa: dónde (lugar conocido o «a X km de …»), cuánto
 * tiempo y cuánto estuvo con el motor en marcha. Los números coinciden con los del mapa.
 */
export function ParadasDelDia({
  patente,
  datos,
  cargando,
  zonaHoraria,
}: {
  patente: string;
  datos: ParadasDia | null | undefined;
  cargando: boolean;
  zonaHoraria: string;
}) {
  if (datos === null) return null; // la base todavía no tiene la migración 485
  const paradas = datos?.paradas ?? [];
  return (
    <Seccion
      titulo={`Paradas de hoy · ${patente}`}
      acciones={datos?.km !== null && datos?.km !== undefined ? <span className="text-sm text-tinta-suave">{formatearNumero(datos.km, 0)} km recorridos hoy</span> : undefined}
    >
      {cargando && !datos ? (
        <p className="text-sm text-tinta-suave">Buscando las paradas…</p>
      ) : paradas.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-tinta-suave">
          <CircleParking className="size-4" /> Hoy no paró 5 minutos o más.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="border-y border-borde bg-fondo text-left text-xs text-tinta-suave">
              <tr>
                <th className="px-3 py-2">N.º</th>
                <th className="px-3 py-2">Dónde</th>
                <th className="px-3 py-2">Llegó</th>
                <th className="px-3 py-2">Salió</th>
                <th className="px-3 py-2">Duración</th>
                <th className="px-3 py-2">Motor en marcha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {paradas.map((p) => (
                <tr key={p.n}>
                  <td className="px-3 py-2">
                    <span className="grid size-6 place-items-center rounded-full bg-[#7c3aed] text-xs font-bold text-white">{p.n}</span>
                  </td>
                  <td className="px-3 py-2">
                    <a className="hover:underline" href={`https://www.google.com/maps?q=${p.latitud},${p.longitud}`} target="_blank" rel="noreferrer">
                      {p.lugar ?? `${p.latitud.toFixed(4)}, ${p.longitud.toFixed(4)}`}
                    </a>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{hora(p.desde, zonaHoraria)}</td>
                  <td className="px-3 py-2 tabular-nums">{p.sigue ? 'Sigue ahí' : hora(p.hasta, zonaHoraria)}</td>
                  <td className="px-3 py-2 font-medium tabular-nums">{duracionTexto(p.minutos)}</td>
                  <td className={`px-3 py-2 tabular-nums ${p.motorMin >= 15 ? 'font-medium text-alerta' : 'text-tinta-suave'}`}>
                    {p.motorMin > 0 ? duracionTexto(p.motorMin) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Seccion>
  );
}
