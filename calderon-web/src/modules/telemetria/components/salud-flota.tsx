'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { CircleCheck, HeartPulse, OctagonAlert, TriangleAlert, Wrench } from 'lucide-react';
import { Cargando, Chip, Encabezado, ErrorLectura, Seccion, Vacio } from '@/modules/combustible/components/comun/ui';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { formatearFechaHora } from '@/shared/lib/fechas';
import { formatearNumero } from '@/shared/lib/numeros';
import { TARJETA } from '@/shared/ui/clases';
import { COLOR_LUZ, MOTIVO_DESCARTE, duracionTexto, type LuzAbierta } from '../domain/salud.types';
import { useSaludFlota } from '../queries/salud.hooks';

const minutosDesde = (iso: string, hasta?: string) => (new Date(hasta ?? Date.now()).getTime() - new Date(iso).getTime()) / 60_000;

/**
 * Migración 486 · Salud de los camiones: las luces del tablero que mandan Renault y Volvo, con qué hacer en cada caso.
 * Las de mantenimiento que siguen encendidas más de un día abren solas una orden de trabajo.
 */
export function SaludFlota() {
  const { zonaHoraria } = useSesion();
  const { data, isPending, isError, refetch } = useSaludFlota();

  if (isPending) return <Cargando texto="Cargando la salud de los camiones…" />;
  if (isError) return <ErrorLectura texto="No se pudo leer la salud de los camiones." onReintentar={() => refetch()} />;
  if (data === null)
    return (
      <div className="space-y-5">
        <Encabezado titulo="Salud de los camiones" subtitulo="Mantenimiento" />
        <Vacio icono={<HeartPulse className="size-6" />} texto="Falta correr la migración 485 en la base para ver las luces del tablero." />
      </div>
    );

  const porCamion = new Map<string, LuzAbierta[]>();
  for (const l of data.abiertas) porCamion.set(l.patente, [...(porCamion.get(l.patente) ?? []), l]);
  const fallasDe = new Map<string, typeof data.fallas>();
  for (const f of data.fallas) fallasDe.set(f.patente, [...(fallasDe.get(f.patente) ?? []), f]);
  const patentes = [...new Set([...porCamion.keys(), ...fallasDe.keys()])];
  const gravedad = (p: string) => {
    const l = porCamion.get(p) ?? [];
    return l.some((x) => x.color === 'RED') ? 0 : l.some((x) => x.clase === 'mantenimiento') ? 1 : 2;
  };
  patentes.sort((a, b) => gravedad(a) - gravedad(b) || a.localeCompare(b));
  const rojas = patentes.filter((p) => (porCamion.get(p) ?? []).some((x) => x.color === 'RED')).length;
  const amarillas = patentes.filter((p) => (porCamion.get(p) ?? []).some((x) => x.color === 'YELLOW')).length;
  const conOt = patentes.filter((p) => (porCamion.get(p) ?? []).some((x) => x.otId !== null)).length;
  const sinAvisos = Math.max(0, data.camionesConDato - patentes.length);
  const descartes = Object.entries(data.descartadas7d).filter(([, n]) => n > 0);

  return (
    <div className="space-y-5">
      <Encabezado titulo="Salud de los camiones" subtitulo="Mantenimiento">
        <span className="text-xs text-tinta-suave">
          {data.actualizado ? `Último dato del tablero: ${formatearFechaHora(data.actualizado, zonaHoraria)}` : 'Todavía no llegaron datos del tablero'}
        </span>
      </Encabezado>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador icono={<OctagonAlert className="size-5" />} tono="text-error bg-error/10" titulo="Con luces rojas" valor={rojas} detalle="Detener y llamar al taller" />
        <Indicador icono={<TriangleAlert className="size-5" />} tono="text-alerta bg-alerta/10" titulo="Con luces amarillas" valor={amarillas} detalle="Revisar pronto" />
        <Indicador icono={<Wrench className="size-5" />} tono="text-marca bg-marca/10" titulo="Con orden de trabajo" valor={conOt} detalle={`Abierta sola después de ${data.otHoras} h`} />
        <Indicador icono={<CircleCheck className="size-5" />} tono="text-exito bg-exito/10" titulo="Sin avisos" valor={sinAvisos} detalle={`de ${data.camionesConDato} que mandan el tablero`} />
      </div>

      {patentes.length === 0 ? (
        <Vacio icono={<CircleCheck className="size-6" />} texto="Ningún camión tiene luces de falla encendidas ahora." />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {patentes.map((p) => {
            const luces = porCamion.get(p) ?? [];
            const fallas = fallasDe.get(p) ?? [];
            return (
              <Seccion key={p} titulo={p} acciones={luces.some((l) => l.otId !== null) ? <Link href="/ajustes/flota?vista=ordenes" className="text-sm font-medium text-marca hover:underline">Ver la orden de trabajo</Link> : undefined}>
                <div className="flex flex-wrap gap-1.5">
                  {luces.map((l) => (
                    <Chip key={l.id} tono={COLOR_LUZ[l.color].tono}>{l.nombre}</Chip>
                  ))}
                  {fallas.map((f) => (
                    <Chip key={`f-${f.codigo}`} tono="neutro">Falla {f.codigo}</Chip>
                  ))}
                </div>
                <div className="space-y-2">
                  {luces.map((l) => (
                    <details key={l.id} className="group rounded-lg border border-borde">
                      <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5">
                        <span className={cn('size-2.5 shrink-0 rounded-full', COLOR_LUZ[l.color].punto)} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-tinta">{l.nombre}</span>
                          <span className="block text-xs text-tinta-suave">
                            Luz {COLOR_LUZ[l.color].texto.toLowerCase()} · encendida hace {duracionTexto(minutosDesde(l.desde))}
                            {l.otId !== null && ` · OT ${l.otId}${l.otEstado ? ` (${l.otEstado.replace('_', ' ')})` : ''}`}
                          </span>
                        </span>
                        <span className="text-xs font-medium text-marca group-open:hidden">Ver detalles</span>
                      </summary>
                      <div className="grid gap-3 border-t border-borde px-3 py-3 text-sm sm:grid-cols-2">
                        <div>
                          <p className="text-xs font-semibold tracking-wide text-tinta-suave uppercase">Qué hacer</p>
                          <p className="mt-1 text-tinta">{l.queHacer ?? 'Avisar al taller.'}</p>
                          {l.clase === 'mantenimiento' && l.otId === null && (
                            <p className="mt-1 text-xs text-tinta-suave">Si sigue encendida {data.otHoras} horas, se abre sola una orden de trabajo.</p>
                          )}
                        </div>
                        <dl className="space-y-0.5 text-xs">
                          <p className="font-semibold tracking-wide text-tinta-suave uppercase">Primera vez</p>
                          <div><dt className="inline text-tinta-suave">Fecha: </dt><dd className="inline">{formatearFechaHora(l.desde, zonaHoraria)}</dd></div>
                          {l.latitud !== null && l.longitud !== null && (
                            <div>
                              <dt className="inline text-tinta-suave">Lugar: </dt>
                              <dd className="inline">
                                <a className="text-marca hover:underline" href={`https://www.google.com/maps?q=${l.latitud},${l.longitud}`} target="_blank" rel="noreferrer">
                                  ver en el mapa
                                </a>
                              </dd>
                            </div>
                          )}
                          {l.odometroKm !== null && <div><dt className="inline text-tinta-suave">Cuentakilómetros: </dt><dd className="inline">{formatearNumero(l.odometroKm, 0)} km</dd></div>}
                          {l.horasMotor !== null && <div><dt className="inline text-tinta-suave">Horas de motor: </dt><dd className="inline">{formatearNumero(l.horasMotor, 0)} h</dd></div>}
                        </dl>
                      </div>
                    </details>
                  ))}
                  {fallas.map((f) => (
                    <div key={`d-${f.codigo}`} className="rounded-lg border border-borde px-3 py-2.5 text-sm">
                      <span className="font-mono font-medium text-tinta">{f.codigo}</span>
                      {f.queEs && <span className="text-tinta-suave"> · {f.queEs}</span>}
                      <span className="block text-xs text-tinta-suave">Falla del motor desde {formatearFechaHora(f.desde, zonaHoraria)}{f.otId !== null && ` · OT ${f.otId}`}</span>
                    </div>
                  ))}
                </div>
              </Seccion>
            );
          })}
        </div>
      )}

      <Seccion titulo="Luces que se apagaron (30 días)">
        {data.historial.length === 0 ? (
          <p className="text-sm text-tinta-suave">Sin luces de falla que se hayan apagado en los últimos 30 días.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-y border-borde bg-fondo text-left text-xs text-tinta-suave">
                <tr><th className="px-3 py-2">Camión</th><th className="px-3 py-2">Luz</th><th className="px-3 py-2">Desde</th><th className="px-3 py-2">Hasta</th><th className="px-3 py-2">Duró</th></tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {data.historial.slice(0, 100).map((h) => (
                  <tr key={h.id}>
                    <td className="px-3 py-2 font-mono font-medium">{h.patente}</td>
                    <td className="px-3 py-2"><span className={cn('mr-2 inline-block size-2 rounded-full', COLOR_LUZ[h.color].punto)} aria-hidden />{h.nombre}</td>
                    <td className="px-3 py-2 text-xs tabular-nums">{formatearFechaHora(h.desde, zonaHoraria)}</td>
                    <td className="px-3 py-2 text-xs tabular-nums">{formatearFechaHora(h.hasta, zonaHoraria)}</td>
                    <td className="px-3 py-2 tabular-nums">{duracionTexto(minutosDesde(h.desde, h.hasta))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Seccion>

      <p className="text-xs text-tinta-suave">
        Las luces las manda la telemetría de Renault y Volvo. No se muestran las de uso normal (giro, balizas, luces, freno de mano).
        {descartes.length > 0 &&
          ` En los últimos 7 días se descartaron datos imposibles: ${descartes.map(([m, n]) => `${n} ${MOTIVO_DESCARTE[m] ?? m}`).join(', ')}. No suman km, consumo ni alertas.`}
      </p>
    </div>
  );
}

function Indicador({ icono, tono, titulo, valor, detalle }: { icono: ReactNode; tono: string; titulo: string; valor: number; detalle: string }) {
  return (
    <div className={cn(TARJETA, 'flex items-center gap-3 p-4')}>
      <span className={cn('hidden size-10 shrink-0 place-items-center rounded-lg sm:grid', tono)}>{icono}</span>
      <div className="min-w-0">
        <p className="text-xs text-tinta-suave">{titulo}</p>
        <p className="text-xl font-semibold text-tinta tabular-nums">{valor}</p>
        <p className="truncate text-xs text-tinta-suave">{detalle}</p>
      </div>
    </div>
  );
}
