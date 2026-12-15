'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Check, ChevronDown, ChevronRight, ExternalLink, Pencil, Search, X } from 'lucide-react';
import { Cargando, ErrorBase } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { invalidar } from '@/shared/query/invalidar';
import { FRESCURA } from '@/shared/query/frescura';
import { browserDb } from '@/shared/supabase/browser';
import { TARJETA } from '@/shared/ui/clases';
import { bajaRutaGuardada, guardarRutaGuardada } from '../../actions/rutas-guardadas.actions';
import { linkCompleto } from '../../domain/rutas';
import { buscarRutasGuardadas, type RutaGuardada } from '../../domain/rutas-guardadas';
import { rutasGuardadasRepository } from '../../repositories/rutas-guardadas.repository';

/**
 * Migración 473 (prueba piloto) · Rutas guardadas para transporte pesado. Antes las rutas de punto A a punto B estaban
 * en un grupo de WhatsApp: había que buscar el link, copiarlo y pegarlo. Ahora quedan en el sistema y se eligen de una lista.
 * Si la base todavía no tiene la migración, `data` es null y nada de esto se muestra.
 */
export const useRutasGuardadas = (activo = true) =>
  useQuery({
    queryKey: ['logistica', 'rutas', 'guardadas'] as const,
    queryFn: () => rutasGuardadasRepository(browserDb()).todas(),
    staleTime: FRESCURA.maestro,
    enabled: activo,
  });

const tramo = (r: RutaGuardada) => `${r.puntos[0]?.nombre ?? ''} → ${r.puntos[r.puntos.length - 1]?.nombre ?? ''}`;

/** Dentro del formulario de la ruta: buscar una ruta guardada y usarla (completa los puntos y el aviso). */
export function ElegirRutaGuardada({ elegidaId, onElegir }: { elegidaId: number | null; onElegir: (r: RutaGuardada) => void }) {
  const { data } = useRutasGuardadas();
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const filtradas = useMemo(() => buscarRutasGuardadas(data ?? [], texto), [data, texto]);
  if (!data) return null;
  const elegida = data.find((r) => r.id === elegidaId) ?? null;

  return (
    <div className="space-y-1">
      <span className="flex items-center gap-1.5 text-sm font-medium text-tinta">
        <Bookmark className="size-4 text-marca" /> Elegir una ruta guardada
      </span>
      {data.length === 0 ? (
        <p className="text-xs text-tinta-suave">Todavía no hay rutas guardadas. Cargá esta con el link y tildá «Guardarla para volver a usarla» antes de guardar.</p>
      ) : (
        <>
          <label className="flex h-9 items-center gap-2 rounded-md border border-borde bg-panel px-3 text-sm focus-within:border-marca">
            <Search className="size-4 shrink-0 text-tinta-suave" />
            <input
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value);
                setAbierto(true);
              }}
              onFocus={() => setAbierto(true)}
              placeholder={`Buscar entre ${data.length} rutas: cliente, ciudad, destino…`}
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
            {abierto && (
              <button type="button" onClick={() => setAbierto(false)} className="rounded p-0.5 text-tinta-suave hover:text-tinta" aria-label="Cerrar la lista">
                <X className="size-4" />
              </button>
            )}
          </label>
          {abierto && (
            <ul className="max-h-56 overflow-y-auto rounded-md border border-borde bg-panel">
              {filtradas.length === 0 && <li className="px-3 py-2 text-sm text-tinta-suave">Ninguna ruta guardada con «{texto.trim()}».</li>}
              {filtradas.map((r) => (
                <li key={r.id} className="border-b border-borde last:border-b-0">
                  <button
                    type="button"
                    onClick={() => {
                      onElegir(r);
                      setAbierto(false);
                      setTexto('');
                    }}
                    className={cn('block w-full px-3 py-2 text-left text-sm hover:bg-hover', r.id === elegidaId && 'bg-marca-suave')}
                  >
                    <span className="font-medium text-tinta">{r.nombre}</span>
                    <span className="block text-xs text-tinta-suave">
                      {tramo(r)} · {r.puntos.length} puntos{r.notas ? ' · con aviso para el chofer' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {elegida && !abierto && (
            <p className="flex items-center gap-1.5 text-xs text-exito">
              <Check className="size-3.5" /> Se cargó «{elegida.nombre}». Podés cambiar los puntos o el aviso antes de guardar: la ruta guardada no cambia.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** En la pantalla Rutas para choferes: la lista de rutas guardadas, para cambiarles el nombre o darlas de baja. */
export function RutasGuardadas() {
  const { data, isPending } = useRutasGuardadas();
  const puede = useCan('operacion.rutas:editar');
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState(false);
  const [texto, setTexto] = useState('');
  const [renombrar, setRenombrar] = useState<{ id: number; nombre: string } | null>(null);
  const [baja, setBaja] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const filtradas = useMemo(() => buscarRutasGuardadas(data ?? [], texto), [data, texto]);
  if (isPending) return abierta ? <Cargando texto="Leyendo las rutas guardadas…" /> : null;
  if (!data) return null; // la base todavía no tiene la migración 473

  const correr = async (p: Promise<{ ok: true } | { ok: false; error: ErrorAccion }>) => {
    setError(null);
    setOcupado(true);
    const r = await p;
    setOcupado(false);
    if (!r.ok) return setError(r.error);
    setRenombrar(null);
    setBaja(null);
    await invalidar(qc, 'operacion');
  };

  return (
    <section className={cn(TARJETA, 'text-sm')} aria-label="Rutas guardadas">
      <button type="button" onClick={() => setAbierta((a) => !a)} aria-expanded={abierta} className="flex w-full items-center gap-2 px-4 py-3 text-left">
        {abierta ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <Bookmark className="size-4 text-marca" />
        <span className="font-medium text-tinta">Rutas guardadas</span>
        <span className="text-tinta-suave">· {data.length}</span>
        <span className="ml-auto rounded-full bg-alerta-suave px-2 py-0.5 text-xs font-medium text-alerta">Prueba piloto</span>
      </button>
      {abierta && (
        <div className="space-y-3 border-t border-borde px-4 py-3">
          <p className="text-tinta-suave">
            Las rutas de punto A a punto B para transporte pesado. Se eligen al agregarle una ruta a un chofer, sin buscar el link en WhatsApp. Para
            sumar una, cargale la ruta a un chofer y tildá «Guardarla para volver a usarla».
          </p>
          {data.length > 6 && (
            <label className="flex h-9 max-w-sm items-center gap-2 rounded-md border border-borde bg-panel px-3">
              <Search className="size-4 text-tinta-suave" />
              <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar…" className="min-w-0 flex-1 bg-transparent outline-none" />
            </label>
          )}
          {data.length === 0 && <p className="text-tinta-suave">Todavía no hay ninguna.</p>}
          <ul className="space-y-1">
            {filtradas.map((r) => {
              const link = linkCompleto(r.puntos);
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-borde bg-panel px-2 py-1.5">
                  {renombrar?.id === r.id ? (
                    <form
                      className="flex min-w-0 flex-1 items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void correr(guardarRutaGuardada({ id: r.id, nombre: renombrar.nombre, notas: r.notas ?? '', puntos: r.puntos, linkOriginal: r.linkOriginal }));
                      }}
                    >
                      <input
                        autoFocus
                        value={renombrar.nombre}
                        maxLength={80}
                        onChange={(e) => setRenombrar({ id: r.id, nombre: e.target.value })}
                        className="h-8 min-w-0 flex-1 rounded-md border border-borde bg-panel px-2 outline-none focus:border-marca"
                      />
                      <button type="submit" disabled={ocupado} className="font-medium text-marca hover:underline">
                        Guardar
                      </button>
                      <button type="button" onClick={() => setRenombrar(null)} className="text-tinta-suave hover:underline">
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-tinta">{r.nombre}</span>
                      <span className="block text-xs text-tinta-suave">
                        {tramo(r)} · {r.puntos.length} puntos
                      </span>
                      {r.notas && <span className="block text-xs text-alerta">{r.notas}</span>}
                    </span>
                  )}
                  {link && renombrar?.id !== r.id && (
                    <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-marca hover:underline">
                      <ExternalLink className="size-3.5" /> Maps
                    </a>
                  )}
                  {puede && renombrar?.id !== r.id && (
                    <>
                      <button type="button" onClick={() => setRenombrar({ id: r.id, nombre: r.nombre })} className="rounded p-1 text-marca hover:bg-hover" title="Cambiar el nombre">
                        <Pencil className="size-3.5" />
                      </button>
                      {baja === r.id ? (
                        <span className="flex items-center gap-2 text-xs">
                          ¿Dejar de ofrecerla?
                          <button type="button" disabled={ocupado} onClick={() => void correr(bajaRutaGuardada({ id: r.id }))} className="font-medium text-error hover:underline">
                            Sí
                          </button>
                          <button type="button" onClick={() => setBaja(null)} className="text-tinta-suave hover:underline">
                            No
                          </button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setBaja(r.id)} className="text-xs text-tinta-suave hover:text-error hover:underline">
                          Dar de baja
                        </button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <ErrorBase error={error} />
        </div>
      )}
    </section>
  );
}
