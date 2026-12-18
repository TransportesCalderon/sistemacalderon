'use client';

import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import dynamic from 'next/dynamic';
import { CheckCheck, Map as MapaIcono, Navigation, TriangleAlert } from 'lucide-react';
import { ErrorBase } from '@/modules/combustible/components/comun/ui';
import { llegueMiDestino } from '@/modules/logistica/actions/rutas.actions';
import type { ErrorAccion } from '@/server/actions/result';
import { useInvalidar } from '@/shared/query/invalidar';
import { linkDesde, paradasDelTelefono, siguientePunto, type PuntoRuta } from '@/modules/logistica/domain/rutas';
import { cn } from '@/shared/lib/cn';
import { desbloquearVoz } from '../domain/voz';

type Pos = { lat: number; lng: number };

/** Migración 489: el modo guía (con el mapa) se carga recién al abrirlo. */
const ModoGuia = dynamic(() => import('./modo-guia').then((m) => m.ModoGuia), { ssr: false });

/**
 * Migración 135: la ruta del chofer para Google Maps. El botón abre Google Maps desde donde está
 * el chofer, con las paradas que le faltan (si cerró Google Maps, vuelve a tocar el mismo botón).
 */
/** Lo que necesita para mostrarse: la de una carga (158) o la ruta en curso del chofer (161). */
export interface RutaParaChofer {
  /** La ruta (ops.operacion_ruta): con ella el modo guía trae el camino por las rutas (489). */
  id?: number | null;
  nombre: string;
  notas: string | null;
  puntos: PuntoRuta[];
}

/**
 * La ruta en curso del chofer (cargada por Telemetría). 18/12/2026 (489): «Abrir la guía» la muestra en el mapa
 * de la app, en azul, con el camión en tiempo real. «Abrir en Google Maps» queda de respaldo: el sistema ve
 * dónde está el chofer y abre Google Maps desde ahí, con las paradas que le faltan.
 */
export function RutaDelChofer({ ruta }: { ruta: RutaParaChofer }) {
  const [pos, setPos] = useState<Pos | null>(null);

  const ubicar = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => undefined,
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  }, []);

  // Se ubica solo al abrir y cada minuto (el chofer ya comparte la ubicación del viaje)
  useEffect(() => {
    ubicar();
    const t = setInterval(ubicar, 60_000);
    return () => clearInterval(t);
  }, [ubicar]);

  const [buscando, setBuscando] = useState(false);
  // 18/12/2026 · migración 489: la guía propia, con la ruta de Telemetría en azul (Google Maps queda de respaldo)
  const [guia, setGuia] = useState(false);
  const ubicadas = ruta.puntos.filter((p) => p.lat !== null && p.lng !== null).length;
  // 17/12/2026: las próximas paradas seguidas (9 en Android, 3 en iPhone) para que Google siga el camino de Telemetría
  const maxParadas = paradasDelTelefono(typeof navigator === 'undefined' ? null : navigator.userAgent);
  const link = linkDesde(ruta.puntos, siguientePunto(ruta.puntos, pos), maxParadas);
  if (!link) return null;

  /** Al tocar: la posición de ESTE momento, y Google Maps desde ahí hasta el último punto. */
  const continuar = (e: MouseEvent<HTMLAnchorElement>) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return; // sigue el link con la última posición
    e.preventDefault();
    setBuscando(true);
    const abrir = (p: Pos | null) => {
      setBuscando(false);
      if (p) setPos(p);
      const l = linkDesde(ruta.puntos, siguientePunto(ruta.puntos, p ?? pos), maxParadas) ?? link;
      window.location.assign(l.url);
    };
    navigator.geolocation.getCurrentPosition(
      (g) => abrir({ lat: g.coords.latitude, lng: g.coords.longitude }),
      () => abrir(null),
      { enableHighAccuracy: true, timeout: 5_000, maximumAge: 0 },
    );
  };

  return (
    <section className="space-y-3 rounded-lg border border-marca/40 bg-marca-suave/40 p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-tinta">
        <Navigation className="size-4 text-marca" /> Tu ruta · {ruta.nombre}
      </h3>
      {ruta.notas && (
        <p className="flex gap-2 rounded-md bg-alerta-suave px-3 py-2 text-sm text-alerta">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {ruta.notas}
        </p>
      )}

      {ubicadas >= 2 && (
        <button
          type="button"
          onClick={() => {
            // Migración 490: la voz de las indicaciones (en iPhone tiene que arrancar con este toque)
            desbloquearVoz();
            setGuia(true);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-marca px-4 py-4 text-base font-semibold text-white shadow-sm active:opacity-90"
        >
          <MapaIcono className="size-5" /> Abrir la guía
        </button>
      )}
      {ubicadas >= 2 && (
        <p className="text-xs text-tinta-suave">
          Te muestra en el mapa la ruta que armó Telemetría (la línea azul) y dónde vas, y te dice en voz alta dónde doblar. Si te salís,
          te avisa y te marca por dónde volver. Abrila antes de salir, con señal: la ruta queda guardada y sigue andando aunque te
          quedes sin señal. Dejá la guía abierta, con el volumen alto y el teléfono enchufado.
        </p>
      )}

      <a
        href={link.url}
        target="_blank"
        rel="noreferrer"
        onClick={continuar}
        aria-busy={buscando}
        className={cn(
          'flex w-full items-center justify-center gap-2 rounded-xl border border-marca bg-panel px-4 py-3 text-sm font-semibold text-marca active:opacity-90',
          buscando && 'opacity-70',
        )}
      >
        <Navigation className="size-4" /> {buscando ? 'Buscando dónde estás…' : 'Abrir en Google Maps'}
      </a>
      <p className="text-xs text-tinta-suave">
        De respaldo: abre Google Maps desde donde estás hasta el final de la ruta, por las próximas paradas. Si se cerró o te hace volver,
        tocalo de nuevo{link.quedanSinMarcar > 0 ? ' (manda las paradas que siguen)' : ''}.
      </p>

      {guia && <ModoGuia rutaId={ruta.id ?? null} nombre={ruta.nombre} notas={ruta.notas} puntos={ruta.puntos} onCerrar={() => setGuia(false)} />}

      {/* Migración 158: al llegar al destino (también lo detecta el GPS). El chofer no ve si hay otras rutas cargadas. */}
      <LlegueAlDestino />
    </section>
  );
}

function LlegueAlDestino() {
  const invalidar = useInvalidar();
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const enviar = async () => {
    setError(null);
    setOcupado(true);
    // Migración 177: la base controla que esté en el destino (GPS del camión o, si no manda, el celular)
    const pos = await ubicacionCelular();
    const r = await llegueMiDestino(pos ?? {});
    setOcupado(false);
    if (!r.ok) return setError(r.error);
    setConfirmar(false);
    await invalidar('chofer_portal');
  };
  return (
    <div className="space-y-2">
      {confirmar ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-panel px-3 py-2 text-sm">
          <span className="flex-1">¿Llegaste al destino?</span>
          <button type="button" disabled={ocupado} onClick={() => void enviar()} className="rounded-md bg-marca px-3 py-1.5 font-medium text-white disabled:opacity-60">
            Sí, llegué
          </button>
          <button type="button" onClick={() => setConfirmar(false)} className="px-2 py-1.5 text-tinta-suave">
            No
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmar(true)}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-marca bg-panel px-4 py-3 text-sm font-semibold text-marca"
        >
          <CheckCheck className="size-4" /> Llegué al destino
        </button>
      )}
      <ErrorBase error={error} />
    </div>
  );
}

/** La ubicación del celular para «Llegué a destino» (null si no la da o tarda). */
function ubicacionCelular(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((ok) =>
    navigator.geolocation.getCurrentPosition(
      (g) => ok({ lat: g.coords.latitude, lng: g.coords.longitude }),
      () => ok(null),
      { enableHighAccuracy: true, timeout: 8_000, maximumAge: 60_000 },
    ),
  );
}
