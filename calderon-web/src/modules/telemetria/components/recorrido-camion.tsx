'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LayerGroup, LeafletMouseEvent, Map as MapaLeaflet, CircleMarker } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Fuel, LoaderCircle, Pause, Play, RotateCcw, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { hoyEnZona, horaLocalAIso, isoAHoraLocal } from '@/shared/lib/fechas';
import { formatearNumero } from '@/shared/lib/numeros';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { COLORES_VELOCIDAD, colorVelocidad, horasTexto, perfilVelocidad, posicionEn, puntoCercano, type PuntoRecorrido, type Recorrido } from '../domain/recorrido';
import { useRecorrido } from '../queries/recorrido.hooks';

const VELOCIDADES = [
  { x: 60, texto: '1 min/s' },
  { x: 300, texto: '5 min/s' },
  { x: 900, texto: '15 min/s' },
  { x: 3600, texto: '1 h/s' },
] as const;

const horaCorta = (seg: number, zona: string) =>
  new Date(seg * 1000).toLocaleString('es-AR', { timeZone: zona, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const horaIso = (iso: string, zona: string) => horaCorta(new Date(iso).getTime() / 1000, zona);

type Atajo = '24h' | 'hoy' | 'ayer' | '7d';
const ATAJOS: { id: Atajo; texto: string }[] = [
  { id: '24h', texto: 'Últimas 24 h' },
  { id: 'hoy', texto: 'Hoy' },
  { id: 'ayer', texto: 'Ayer' },
  { id: '7d', texto: '7 días' },
];

/** «YYYY-MM-DDTHH:mm» desde y hasta para cada atajo, en la zona del usuario. */
function rangoDe(zona: string, atajo: Atajo): { desde: string; hasta: string } {
  const ahora = new Date();
  const local = (d: Date) => isoAHoraLocal(d.toISOString(), zona).slice(0, 16);
  const dia = (atras: number) => {
    const x = new Date(`${hoyEnZona(zona, ahora)}T12:00:00Z`);
    x.setUTCDate(x.getUTCDate() - atras);
    return x.toISOString().slice(0, 10);
  };
  if (atajo === '24h') return { desde: local(new Date(ahora.getTime() - 24 * 3600 * 1000)), hasta: local(ahora) };
  if (atajo === '7d') return { desde: local(new Date(ahora.getTime() - 7 * 24 * 3600 * 1000)), hasta: local(ahora) };
  if (atajo === 'hoy') return { desde: `${dia(0)}T00:00`, hasta: local(ahora) };
  return { desde: `${dia(1)}T00:00`, hasta: `${dia(1)}T23:59` };
}

/**
 * Migración 513 · Recorrido del camión, como el de OptiFleet: se eligen las fechas y se ve el camino pintado por
 * velocidad, se reproduce el viaje (el camión avanza por donde pasó) y arriba el resumen: km, combustible gastado y
 * cuánto de eso en ralentí. Las paradas y las cargas van numeradas en el mapa y en la lista.
 */
export function RecorridoCamion({ camionId, patente, zonaHoraria, onCerrar }: { camionId: number; patente: string; zonaHoraria: string; onCerrar: () => void }) {
  const inicial = rangoDe(zonaHoraria, '24h');
  const [desde, setDesde] = useState(inicial.desde);
  const [hasta, setHasta] = useState(inicial.hasta);
  const [rango, setRango] = useState<{ desde: string; hasta: string } | null>(() => {
    const d = horaLocalAIso(inicial.desde, zonaHoraria);
    const h = horaLocalAIso(inicial.hasta, zonaHoraria);
    return d && h ? { desde: d, hasta: h } : null;
  });
  const [errorFechas, setErrorFechas] = useState<string | null>(null);
  const q = useRecorrido(camionId, rango);

  const pedir = (d: string, h: string) => {
    setErrorFechas(null);
    const di = horaLocalAIso(d, zonaHoraria);
    const hi = horaLocalAIso(h, zonaHoraria);
    if (!di || !hi) return setErrorFechas('Revisá las fechas.');
    if (new Date(hi) <= new Date(di)) return setErrorFechas('«Hasta» tiene que ser después de «Desde».');
    if (new Date(hi).getTime() - new Date(di).getTime() > 7 * 24 * 3600 * 1000 + 3600 * 1000) return setErrorFechas('Elegí hasta 7 días.');
    setRango({ desde: di, hasta: hi });
  };
  const atajo = (a: Atajo) => {
    const r = rangoDe(zonaHoraria, a);
    setDesde(r.desde);
    setHasta(r.hasta);
    pedir(r.desde, r.hasta);
  };

  // Va al <body>: así tapa la barra de arriba y el menú (antes quedaba debajo y se cortaba el encabezado)
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[5000] flex flex-col bg-fondo" role="dialog" aria-modal="true" aria-label={`Recorrido de ${patente}`}>
      <div className="flex flex-wrap items-end gap-3 border-b border-borde bg-panel px-4 py-3">
        <div className="mr-auto">
          <p className="text-xs text-tinta-suave uppercase">Recorrido</p>
          <h2 className="font-mono text-lg font-semibold text-tinta">{patente}</h2>
        </div>
        <label className="text-xs text-tinta-suave">
          Desde
          <input type="datetime-local" className="mt-0.5 block h-10 rounded-md border border-borde bg-panel px-2 text-sm text-tinta" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label className="text-xs text-tinta-suave">
          Hasta
          <input type="datetime-local" className="mt-0.5 block h-10 rounded-md border border-borde bg-panel px-2 text-sm text-tinta" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <button type="button" className={cn(BOTON_PRIMARIO, 'h-10')} onClick={() => pedir(desde, hasta)} disabled={q.isFetching}>
          {q.isFetching ? <LoaderCircle className="size-4 animate-spin" /> : null} Ver
        </button>
        <div className="flex flex-wrap gap-1">
          {ATAJOS.map((a) => (
            <button key={a.id} type="button" className={cn(BOTON_SECUNDARIO, 'h-10')} onClick={() => atajo(a.id)}>
              {a.texto}
            </button>
          ))}
        </div>
        <button type="button" aria-label="Cerrar el recorrido" className="rounded-full p-2 text-tinta-suave hover:bg-hover" onClick={onCerrar}>
          <X className="size-5" />
        </button>
      </div>
      {errorFechas && <p className="bg-error-suave px-4 py-2 text-sm text-error">{errorFechas}</p>}
      {q.isError && <p className="bg-error-suave px-4 py-2 text-sm text-error">{q.error instanceof Error ? q.error.message : 'No se pudo leer el recorrido.'}</p>}
      {q.data === null && <p className="bg-alerta-suave px-4 py-2 text-sm text-alerta">Falta actualizar la base (migración 513) para ver el recorrido.</p>}
      {q.data ? <Contenido key={`${q.data.desde}-${q.data.hasta}`} r={q.data} zona={zonaHoraria} /> : q.isPending && rango ? <p className="p-6 text-sm text-tinta-suave">Leyendo el recorrido…</p> : null}
    </div>,
    document.body,
  );
}

function Contenido({ r, zona }: { r: Recorrido; zona: string }) {
  const p = r.puntos;
  const inicio = p[0]?.t ?? 0;
  const fin = p[p.length - 1]?.t ?? 0;
  const [t, setT] = useState(inicio);
  const [jugando, setJugando] = useState(false);
  const [vel, setVel] = useState<number>(300);
  const pos = useMemo(() => posicionEn(p, t), [p, t]);

  // Reproducir: avanza el reloj del viaje a la velocidad elegida
  useEffect(() => {
    if (!jugando) return;
    const id = window.setInterval(() => {
      setT((x) => {
        const y = x + vel * 0.1;
        if (y >= fin) {
          setJugando(false);
          return fin;
        }
        return y;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [jugando, vel, fin]);

  const res = r.resumen;
  const sinConsumo = res.litros === null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Resumen del período */}
      <div className="grid grid-cols-2 gap-2 border-b border-borde bg-panel px-4 py-3 sm:grid-cols-3 lg:grid-cols-6">
        <Dato titulo="Recorrido" valor={res.km !== null ? `${formatearNumero(res.km, 0)} km` : '—'} detalle={res.velocidadMedia !== null ? `media ${res.velocidadMedia} km/h · máx ${formatearNumero(res.velocidadMax ?? 0, 0)}` : undefined} />
        <Dato
          titulo="Combustible gastado"
          valor={res.litros !== null ? `${formatearNumero(res.litros, 0)} L` : 'Sin dato'}
          detalle={sinConsumo ? 'El equipo de este camión no manda el consumo' : res.litrosFuente === 'resumen_diario' ? 'Del resumen de los días completos' : undefined}
          fuerte
        />
        <Dato
          titulo="En ralentí"
          valor={res.ralentiL !== null ? `${formatearNumero(res.ralentiL, 1)} L` : 'Sin dato'}
          detalle={res.ralentiPct !== null ? `${formatearNumero(res.ralentiPct, 1)} % del combustible` : res.ralentiFuente === 'resumen_diario' ? 'Del resumen de los días completos' : undefined}
          alerta={(res.ralentiPct ?? 0) >= 10}
          fuerte
        />
        <Dato titulo="Horas en ralentí" valor={horasTexto(res.ralentiH)} detalle={res.horasMotor !== null ? `de ${horasTexto(res.horasMotor)} de motor` : undefined} />
        <Dato titulo="Consumo" valor={res.l100km !== null ? `${formatearNumero(res.l100km, 1)} L/100 km` : '—'} />
        <Dato titulo="En movimiento" valor={horasTexto(res.movimientoH)} detalle={`${r.paradas.length} paradas · ${r.cargas.length} cargas`} />
      </div>

      {p.length === 0 ? (
        <p className="p-6 text-sm text-tinta-suave">No hay posiciones del camión en esas fechas.</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="relative min-h-[300px] flex-1">
            <MapaRecorrido r={r} pos={pos} zona={zona} onIr={(seg) => setT(seg)} />
            <ul className="pointer-events-none absolute bottom-2 left-2 z-[1000] flex flex-wrap gap-x-3 gap-y-1 rounded-md border border-borde bg-panel/95 px-2 py-1 text-xs text-tinta">
              {COLORES_VELOCIDAD.map((c) => (
                <li key={c.color} className="flex items-center gap-1">
                  <span className="inline-block h-1.5 w-4 rounded-full" style={{ background: c.color }} /> {c.texto}
                </li>
              ))}
            </ul>
          </div>
          <Lista r={r} zona={zona} onIr={(seg) => setT(seg)} />
        </div>
      )}

      {p.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 border-t border-borde bg-panel px-4 py-2">
          <button
            type="button"
            className={cn(BOTON_PRIMARIO, 'h-10 w-10 justify-center p-0')}
            aria-label={jugando ? 'Pausa' : 'Reproducir'}
            onClick={() => {
              if (!jugando && t >= fin) setT(inicio);
              setJugando((j) => !j);
            }}
          >
            {jugando ? <Pause className="size-5" /> : <Play className="size-5" />}
          </button>
          <button type="button" className={cn(BOTON_SECUNDARIO, 'h-10 w-10 justify-center p-0')} aria-label="Volver al principio" onClick={() => { setJugando(false); setT(inicio); }}>
            <RotateCcw className="size-4" />
          </button>
          <div className="min-w-[200px] flex-1">
            <PerfilVelocidad puntos={p} t={t} onIr={setT} />
            <input
              type="range"
              className="block w-full accent-marca"
              min={inicio}
              max={fin}
              step={1}
              value={Math.round(t)}
              onChange={(e) => setT(Number(e.target.value))}
              aria-label="Momento del recorrido"
            />
          </div>
          <span className="w-28 text-tinta tabular-nums">
            <span className="block text-lg leading-tight font-semibold">{pos ? `${Math.round(pos.velocidad)} km/h` : '—'}</span>
            <span className="block text-xs text-tinta-suave">{horaCorta(t, zona)}</span>
          </span>
          <select className="h-10 rounded-md border border-borde bg-panel px-2 text-sm text-tinta" value={vel} onChange={(e) => setVel(Number(e.target.value))} aria-label="Velocidad de reproducción">
            {VELOCIDADES.map((v) => (
              <option key={v.x} value={v.x}>
                {v.texto}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

const BARRAS = 240;

/** 31/12/2026 · La velocidad durante el recorrido, encima de la barra de tiempo. Tocar una parte lleva el camión a ese momento. */
function PerfilVelocidad({ puntos, t, onIr }: { puntos: PuntoRecorrido[]; t: number; onIr: (seg: number) => void }) {
  const barras = useMemo(() => perfilVelocidad(puntos, BARRAS), [puntos]);
  const inicio = puntos[0]?.t ?? 0;
  const fin = puntos[puntos.length - 1]?.t ?? 0;
  const tope = Math.max(100, ...barras.map((b) => b ?? 0));
  if (fin <= inicio) return null;
  return (
    <svg
      viewBox={`0 0 ${BARRAS} 100`}
      preserveAspectRatio="none"
      className="block h-10 w-full cursor-pointer"
      aria-hidden="true"
      onClick={(e) => {
        const c = e.currentTarget.getBoundingClientRect();
        onIr(inicio + Math.min(1, Math.max(0, (e.clientX - c.left) / c.width)) * (fin - inicio));
      }}
    >
      <rect width={BARRAS} height={100} fill="transparent" />
      {barras.map((v, i) => (v === null ? null : <rect key={i} x={i} width={1} y={100 - Math.max(3, (v / tope) * 100)} height={Math.max(3, (v / tope) * 100)} fill={colorVelocidad(v)} />))}
      <line x1={((t - inicio) / (fin - inicio)) * BARRAS} x2={((t - inicio) / (fin - inicio)) * BARRAS} y1={0} y2={100} className="stroke-tinta" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Dato({ titulo, valor, detalle, fuerte = false, alerta = false }: { titulo: string; valor: string; detalle?: string | undefined; fuerte?: boolean; alerta?: boolean }) {
  return (
    <div className={cn('rounded-lg border border-borde px-3 py-2', fuerte && 'bg-marca-suave/40')}>
      <p className="text-xs text-tinta-suave">{titulo}</p>
      <p className={cn('text-lg font-semibold tabular-nums', alerta ? 'text-alerta' : 'text-tinta')}>{valor}</p>
      {detalle && <p className="text-xs text-tinta-suave">{detalle}</p>}
    </div>
  );
}

function Lista({ r, zona, onIr }: { r: Recorrido; zona: string; onIr: (seg: number) => void }) {
  const eventos = [
    ...r.paradas.map((p, i) => ({ tipo: 'parada' as const, n: i + 1, ts: p.desde, p })),
    ...r.cargas.map((c) => ({ tipo: 'carga' as const, n: 0, ts: c.fechaHora, c })),
  ].sort((a, b) => a.ts.localeCompare(b.ts));
  return (
    <div className="max-h-56 overflow-y-auto border-t border-borde bg-panel lg:max-h-none lg:w-80 lg:border-t-0 lg:border-l">
      <p className="sticky top-0 bg-panel px-3 py-2 text-xs font-semibold tracking-wide text-tinta-suave uppercase">Paradas de 10 min o más y cargas</p>
      {eventos.length === 0 ? (
        <p className="px-3 pb-3 text-sm text-tinta-suave">Sin paradas largas ni cargas.</p>
      ) : (
        <ul className="divide-y divide-borde text-sm">
          {eventos.map((e) =>
            e.tipo === 'parada' ? (
              <li key={`p${e.n}`}>
                <button type="button" className="w-full px-3 py-2 text-left hover:bg-hover" onClick={() => onIr(new Date(e.p.desde).getTime() / 1000)}>
                  <span className="mr-2 inline-grid size-5 place-items-center rounded-full bg-tinta-suave text-[10px] font-bold text-white">{e.n}</span>
                  <span className="font-medium text-tinta">{horasTexto(e.p.minutos / 60)}</span>
                  <span className="text-tinta-suave"> · {horaIso(e.p.desde, zona)}</span>
                  <span className={cn('block text-xs', e.p.ralentiMin >= 10 ? 'text-alerta' : 'text-tinta-suave')}>
                    {e.p.motor ? (e.p.ralentiMin > 0 ? `Motor en marcha ${horasTexto(e.p.ralentiMin / 60)} (ralentí)` : 'Motor en marcha') : 'Motor apagado'}
                  </span>
                </button>
              </li>
            ) : (
              <li key={`c${e.c.id}`}>
                <button type="button" className="w-full px-3 py-2 text-left hover:bg-hover" onClick={() => onIr(new Date(e.c.fechaHora).getTime() / 1000)}>
                  <Fuel className="mr-2 inline size-4 text-marca" />
                  <span className="font-medium text-tinta">Carga {formatearNumero(e.c.litros, 0)} L</span>
                  <span className="text-tinta-suave"> · {horaIso(e.c.fechaHora, zona)}</span>
                  {e.c.estacion && <span className="block text-xs text-tinta-suave">{e.c.estacion}</span>}
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function MapaRecorrido({ r, pos, zona, onIr }: { r: Recorrido; pos: { lat: number; lng: number; velocidad: number } | null; zona: string; onIr: (seg: number) => void }) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<MapaLeaflet | null>(null);
  const capa = useRef<LayerGroup | null>(null);
  const camion = useRef<CircleMarker | null>(null);
  const [listo, setListo] = useState(false);
  const onIrRef = useRef(onIr);
  onIrRef.current = onIr;

  useEffect(() => {
    let vivo = true;
    void import('leaflet').then((L) => {
      if (!vivo || !div.current || mapa.current) return;
      const m = L.map(div.current, { zoomControl: true, attributionControl: true }).setView([-33.0, -69.8], 7);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      mapa.current = m;
      capa.current = L.layerGroup().addTo(m);
      setListo(true);
    });
    return () => {
      vivo = false;
      mapa.current?.remove();
      mapa.current = null;
    };
  }, []);

  // El camino (pintado por velocidad), inicio y fin, paradas y cargas
  useEffect(() => {
    if (!listo) return;
    void import('leaflet').then((L) => {
      const m = mapa.current;
      const g = capa.current;
      if (!m || !g) return;
      g.clearLayers();
      camion.current = null;
      const p = r.puntos;
      if (p.length === 0) return;
      // Tramos del mismo color juntos (menos capas); un hueco de más de 30 min se dibuja punteado
      let tramo: [number, number][] = [[p[0]!.lat, p[0]!.lng]];
      let color = colorVelocidad(p[0]!.velocidad);
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1]!;
        const b = p[i]!;
        const c = colorVelocidad(b.velocidad);
        const hueco = b.t - a.t > 1800;
        if (c !== color || hueco) {
          L.polyline(tramo, { color, weight: 5, opacity: 0.85 }).addTo(g);
          if (hueco) L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: '#6b7280', weight: 2, dashArray: '6 6' }).addTo(g);
          tramo = [[b.lat, b.lng]];
          color = c;
        } else tramo.push([b.lat, b.lng]);
      }
      L.polyline(tramo, { color, weight: 5, opacity: 0.85 }).addTo(g);
      // Una línea ancha e invisible encima: al pasar (o tocar) dice a cuánto iba y a qué hora; el clic lleva el camión ahí
      const toque = L.polyline(p.map((x) => [x.lat, x.lng] as [number, number]), { color: '#000', weight: 18, opacity: 0 }).addTo(g);
      toque.bindTooltip('', { sticky: true });
      const enEseLugar = (e: LeafletMouseEvent) => {
        const c = puntoCercano(p, e.latlng.lat, e.latlng.lng);
        if (c) toque.setTooltipContent(`<strong>${Math.round(c.velocidad)} km/h</strong> · ${horaCorta(c.t, zona)}`);
        return c;
      };
      toque.on('mousemove', enEseLugar);
      toque.on('click', (e) => {
        const c = enEseLugar(e);
        if (c) onIrRef.current(c.t);
      });
      const marca = (lat: number, lng: number, texto: string, fondo: string, titulo: string, seg: number) =>
        L.marker([lat, lng], {
          icon: L.divIcon({
            className: '',
            html: `<div style="background:${fondo};color:#fff;border:2px solid #fff;border-radius:9999px;width:22px;height:22px;display:grid;place-items:center;font:700 11px system-ui;box-shadow:0 1px 3px rgba(0,0,0,.4)">${texto}</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11],
          }),
          title: titulo,
        })
          .on('click', () => onIrRef.current(seg))
          .addTo(g);
      marca(p[0]!.lat, p[0]!.lng, 'I', '#16a34a', `Inicio · ${horaCorta(p[0]!.t, zona)}`, p[0]!.t);
      const u = p[p.length - 1]!;
      marca(u.lat, u.lng, 'F', '#dc2626', `Fin · ${horaCorta(u.t, zona)}`, u.t);
      r.paradas.forEach((x, i) =>
        marca(x.lat, x.lng, String(i + 1), x.ralentiMin >= 10 ? '#d97706' : '#6b7280', `Parada ${i + 1} · ${horasTexto(x.minutos / 60)}${x.ralentiMin > 0 ? ` · ralentí ${horasTexto(x.ralentiMin / 60)}` : ''}`, new Date(x.desde).getTime() / 1000),
      );
      r.cargas.forEach((c) => {
        if (c.lat !== null && c.lng !== null) marca(c.lat, c.lng, 'C', '#2563eb', `Carga ${formatearNumero(c.litros, 0)} L${c.estacion ? ` · ${c.estacion}` : ''}`, new Date(c.fechaHora).getTime() / 1000);
      });
      m.fitBounds(L.latLngBounds(p.map((x) => [x.lat, x.lng] as [number, number])), { padding: [30, 30] });
    });
  }, [listo, r, zona]);

  // El camión en el momento elegido
  useEffect(() => {
    if (!listo || !pos) return;
    void import('leaflet').then((L) => {
      const g = capa.current;
      if (!g) return;
      if (!camion.current) {
        camion.current = L.circleMarker([pos.lat, pos.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#111827', fillOpacity: 1 })
          .bindTooltip('', { permanent: true, direction: 'right', offset: [10, 0] })
          .addTo(g);
      } else camion.current.setLatLng([pos.lat, pos.lng]);
      camion.current.setTooltipContent(`<strong>${Math.round(pos.velocidad)} km/h</strong>`);
      camion.current.bringToFront();
    });
  }, [listo, pos]);

  return <div ref={div} className="absolute inset-0" />;
}
