'use client';

import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Map as MapaLeaflet, LayerGroup } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Clock, LoaderCircle, MapPin, PackageCheck, Truck } from 'lucide-react';
import { haceTexto, minutosDesde } from '@/modules/telemetria/domain/flota.types';
import { browserDb } from '@/shared/supabase/browser';
import { LogoIronTrack } from '@/shared/ui/marca/marca';
import { TARJETA } from '@/shared/ui/clases';

type J = Record<string, unknown>;
const s = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

interface Seguimiento {
  estado: 'en_viaje' | 'sin_salir' | 'entregado' | 'vencido' | 'anulado' | 'no_existe';
  cliente: string | null;
  operacion: string | null;
  tractor: string | null;
  contenedor: string | null;
  referencia: string | null;
  enBase: boolean;
  lugar: string | null;
  cerca: string | null;
  latitud: number | null;
  longitud: number | null;
  ts: string | null;
  venceEn: string | null;
}

function parsear(v: unknown): Seguimiento {
  const y = (v && typeof v === 'object' ? v : {}) as J;
  const estados = ['en_viaje', 'sin_salir', 'entregado', 'vencido', 'anulado'] as const;
  const e = estados.find((x) => x === y.estado) ?? 'no_existe';
  return {
    estado: e,
    cliente: s(y.cliente),
    operacion: s(y.operacion),
    tractor: s(y.tractor),
    contenedor: s(y.contenedor),
    referencia: s(y.referencia),
    enBase: y.en_base === true,
    lugar: s(y.lugar),
    cerca: s(y.cerca),
    latitud: n(y.latitud),
    longitud: n(y.longitud),
    ts: s(y.ts),
    venceEn: s(y.vence_en),
  };
}

const ZONA = 'America/Argentina/Mendoza';
const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const MENSAJE: Record<Exclude<Seguimiento['estado'], 'en_viaje'>, string> = {
  sin_salir: 'La carga todavía no salió. Cuando la retiremos, vas a ver acá dónde está.',
  entregado: 'La carga ya fue entregada. Gracias por confiar en nosotros.',
  vencido: 'Este enlace se venció. Pedile uno nuevo a quien te lo mandó.',
  anulado: 'Este enlace ya no está disponible. Pedile uno nuevo a quien te lo mandó.',
  no_existe: 'Este enlace no es válido. Revisá que esté completo o pedile uno nuevo a quien te lo mandó.',
};

/**
 * Migración 486 · Página pública del enlace de seguimiento (sin usuario): dónde está la carga del cliente.
 * Solo la posición, el tractor y los datos de su carga (sin el chofer). Se actualiza sola cada minuto.
 */
export function SeguimientoPublico({ token }: { token: string }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['seguir', token],
    queryFn: async () => {
      const { data: d, error } = await browserDb().rpc('fn_seguimiento_publico', { p_token: token });
      if (error) throw error;
      return parsear(d);
    },
    refetchInterval: 60_000,
    retry: 1,
  });

  return (
    <main className="min-h-dvh bg-fondo">
      <header className="sobre-marino bg-[#0b1f3a] px-4 py-3">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <div className="w-40">
            <LogoIronTrack tono="oscuro" />
          </div>
          <span className="text-xs text-[#a9bad0]">Seguimiento en vivo</span>
        </div>
      </header>
      <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
        {isPending ? (
          <LoaderCircle className="mx-auto mt-16 size-8 animate-spin text-tinta-suave" />
        ) : isError ? (
          <p className={`${TARJETA} p-6 text-center text-sm text-error`}>No se pudo leer el seguimiento. Revisá la conexión y volvé a abrir el enlace.</p>
        ) : data.estado !== 'en_viaje' ? (
          <div className={`${TARJETA} mx-auto mt-10 max-w-md space-y-2 p-6 text-center`}>
            {data.estado === 'entregado' && <PackageCheck className="mx-auto size-10 text-exito" />}
            {data.cliente && <p className="text-sm text-tinta-suave">{data.cliente}{data.operacion ? ` · Operación ${data.operacion}` : ''}</p>}
            <p className="text-lg font-semibold text-tinta">{MENSAJE[data.estado]}</p>
          </div>
        ) : (
          <>
            <div>
              <p className="text-xs font-semibold tracking-widest text-[#f07c1b] uppercase">{data.cliente ?? 'Tu carga'}</p>
              <h1 className="text-2xl font-semibold text-tinta">
                {data.contenedor ?? data.referencia ?? `Operación ${data.operacion ?? ''}`}
              </h1>
              <p className="text-sm text-tinta-suave">
                {[data.referencia && data.contenedor ? `Referencia ${data.referencia}` : null, data.operacion ? `Operación ${data.operacion}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Dato icono={<MapPin className="size-5" />} titulo="Dónde está">
                {data.enBase ? `En ${data.lugar ?? 'nuestra base'}, esperando el próximo tramo` : (data.cerca ?? (data.latitud !== null ? 'En ruta' : 'Sin posición todavía'))}
              </Dato>
              <Dato icono={<Truck className="size-5" />} titulo="Camión">
                {data.enBase ? 'En la base' : (data.tractor ?? '—')}
              </Dato>
              <Dato icono={<Clock className="size-5" />} titulo="Última posición">
                {data.ts ? `${fecha(data.ts)} (${haceTexto(minutosDesde(data.ts))})` : '—'}
              </Dato>
            </div>
            <div className={`${TARJETA} h-[60dvh] min-h-[320px] overflow-hidden`}>
              {data.latitud !== null && data.longitud !== null ? (
                <Mapa lat={data.latitud} lng={data.longitud} titulo={data.enBase ? (data.lugar ?? 'Base') : (data.tractor ?? 'Camión')} />
              ) : (
                <p className="p-6 text-sm text-tinta-suave">El camión todavía no informó su posición.</p>
              )}
            </div>
            {data.venceEn && <p className="text-center text-xs text-tinta-suave">Este enlace funciona hasta el {fecha(data.venceEn)} o hasta que se entregue la carga.</p>}
          </>
        )}
      </div>
    </main>
  );
}

function Dato({ icono, titulo, children }: { icono: ReactElement; titulo: string; children: ReactNode }) {
  return (
    <div className={`${TARJETA} flex items-center gap-3 p-4`}>
      <span className="text-[#f07c1b]">{icono}</span>
      <div className="min-w-0">
        <p className="text-xs text-tinta-suave">{titulo}</p>
        <p className="text-sm font-semibold text-tinta">{children}</p>
      </div>
    </div>
  );
}

function Mapa({ lat, lng, titulo }: { lat: number; lng: number; titulo: string }) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<MapaLeaflet | null>(null);
  const capa = useRef<LayerGroup | null>(null);
  useEffect(() => {
    let vivo = true;
    void import('leaflet').then((L) => {
      if (!vivo || !div.current) return;
      if (!mapa.current) {
        const m = L.map(div.current, { zoomControl: true }).setView([lat, lng], 12);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 18,
          attribution: '&copy; colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(m);
        mapa.current = m;
        capa.current = L.layerGroup().addTo(m);
      } else {
        mapa.current.panTo([lat, lng]);
      }
      const c = capa.current!;
      c.clearLayers();
      L.circleMarker([lat, lng], { radius: 10, color: '#ffffff', weight: 3, fillColor: '#f07c1b', fillOpacity: 1 })
        .bindTooltip(titulo.replace(/[&<>"']/g, ''), { permanent: true, direction: 'right', offset: [12, 0] })
        .addTo(c);
    });
    return () => {
      vivo = false;
    };
  }, [lat, lng, titulo]);
  useEffect(
    () => () => {
      mapa.current?.remove();
      mapa.current = null;
    },
    [],
  );
  return <div ref={div} className="h-full w-full" aria-label="Mapa con la posición de la carga" />;
}
