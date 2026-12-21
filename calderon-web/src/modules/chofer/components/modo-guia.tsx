'use client';

import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LayerGroup, Map as MapaLeaflet, Marker, Polyline } from 'leaflet';
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  Flag,
  LocateOff,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  RotateCw,
  TriangleAlert,
  Undo2,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { PuntoRuta } from '@/modules/logistica/domain/rutas';
import { cn } from '@/shared/lib/cn';
import {
  armarLinea,
  avisoDeVoz,
  distanciaM,
  enDistancia,
  giroContinuo,
  lineaEnRecta,
  minuscula,
  paradasEnRuta,
  paradasSegurasEnRuta,
  pasosEnRuta,
  PARADA_PASADA_M,
  PRECISION_MAX_M,
  proximaSegura,
  proximoPaso,
  rumbo,
  seguir,
  textoDistancia,
  textoTiempo,
  tramoHasta,
  type IconoPaso,
  type LatLng,
  type Seguimiento,
} from '../domain/navegacion';
import { callar, decir, guardarVozApagada, hayVoz, vozApagada } from '../domain/voz';
import { useMiCamino, useParadasSegurasChofer } from '../queries/hooks';

/** Azul de la ruta (el mismo del mapa de flota, migración 385). */
const AZUL = '#2563eb';
const NARANJA = '#ea580c';
/** Migración 493: las paradas seguras, en violeta. */
const VIOLETA = '#7c3aed';

interface Fix {
  pos: LatLng;
  precision: number;
  /** m/s; null si el teléfono no la da. */
  velocidad: number | null;
  rumbo: number | null;
  ts: number;
}

type Estado = 'buscando' | 'ok' | 'sin_permiso' | 'sin_gps';

/** Migración 490: el dibujo de cada indicación. */
const ICONO: Record<IconoPaso, LucideIcon> = {
  derecha: CornerUpRight,
  izquierda: CornerUpLeft,
  leve_derecha: ArrowUpRight,
  leve_izquierda: ArrowUpLeft,
  u: Undo2,
  rotonda: RotateCw,
  recto: ArrowUp,
  parada: MapPin,
  destino: Flag,
};

const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * IronNav, el GPS del chofer (antes «modo guía»; etapa 1, migración 489): la ruta que armó Telemetría en el teléfono del chofer, como el GPS de los buses.
 * La línea azul es el camino por las rutas (o los puntos en recta si la base todavía no lo calculó); el camión se
 * mueve con el GPS del teléfono. Siguiendo, el mapa gira con el sentido de la marcha; «Ver todo» lo deja con el
 * norte arriba para mirar la ruta entera. Si se sale más de 300 m, una línea naranja lo devuelve a la ruta hacia
 * adelante. La pantalla queda encendida mientras está abierto.
 */
export function ModoGuia({
  rutaId,
  nombre,
  notas,
  puntos,
  onCerrar,
}: {
  rutaId?: number | null;
  nombre: string;
  notas: string | null;
  puntos: PuntoRuta[];
  onCerrar: () => void;
}) {
  const camino = useMiCamino(rutaId ?? null);
  const porCamino = !!(rutaId && camino.data?.camino && camino.data.rutaId === rutaId);
  const linea = useMemo(
    () => armarLinea(porCamino ? camino.data!.camino! : lineaEnRecta(puntos)),
    [porCamino, camino.data, puntos],
  );
  const paradas = useMemo(() => paradasEnRuta(linea, puntos), [linea, puntos]);
  // 18/12/2026 (493): los puntos del medio solo dibujan la ruta; la parada es el destino (el último punto)
  const destino = paradas.length >= 2 ? paradas[paradas.length - 1]! : null;
  const segurasTodas = useParadasSegurasChofer(true);
  const seguras = useMemo(() => paradasSegurasEnRuta(linea, segurasTodas.data ?? []), [linea, segurasTodas.data]);
  // Migración 490: las maniobras del servicio de rutas (solo con el camino calculado) y las paradas, en orden
  const pasosRuta = useMemo(
    () => pasosEnRuta(linea, porCamino ? (camino.data?.pasos ?? []) : [], paradas),
    [linea, porCamino, camino.data, paradas],
  );

  const [fix, setFix] = useState<Fix | null>(null);
  const [estado, setEstado] = useState<Estado>('buscando');
  const [seg, setSeg] = useState<Seguimiento | null>(null);
  const [siguiendo, setSiguiendo] = useState(true);
  const [giro, setGiro] = useState(0);
  const [pantallaFija, setPantallaFija] = useState<boolean | null>(null);
  const ultimoParaRumbo = useRef<LatLng | null>(null);
  // Migración 490: voz
  const [mudo, setMudo] = useState(() => vozApagada());
  const dichos = useRef(new Set<string>());
  const iniciado = useRef(false);
  const fueraAntes = useRef(false);
  const kmh = fix?.velocidad !== null && fix?.velocidad !== undefined && fix.velocidad >= 0 ? Math.round(fix.velocidad * 3.6) : null;
  // Migración 499: «Te saliste de la ruta» solo con el camino real por las rutas (no la línea en recta) y un GPS preciso
  const gpsPreciso = fix !== null && fix.precision <= PRECISION_MAX_M;
  const fuera = !!seg?.fuera && porCamino && gpsPreciso;

  // GPS del teléfono, seguido
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setEstado('sin_gps');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (g) => {
        setEstado('ok');
        setFix({
          pos: [g.coords.latitude, g.coords.longitude],
          precision: g.coords.accuracy,
          velocidad: g.coords.speed,
          rumbo: g.coords.heading,
          ts: g.timestamp,
        });
      },
      (e) => setEstado(e.code === e.PERMISSION_DENIED ? 'sin_permiso' : 'buscando'),
      { enableHighAccuracy: true, maximumAge: 2_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // Pantalla siempre encendida (se pierde al cambiar de app: se vuelve a pedir al volver)
  useEffect(() => {
    type Bloqueo = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Bloqueo> } }).wakeLock;
    if (!wl) {
      setPantallaFija(false);
      return;
    }
    let bloqueo: Bloqueo | null = null;
    let vivo = true;
    const pedir = () =>
      wl
        .request('screen')
        .then((b) => {
          if (!vivo) return void b.release();
          bloqueo = b;
          setPantallaFija(true);
        })
        .catch(() => setPantallaFija(false));
    void pedir();
    const alVolver = () => {
      if (document.visibilityState === 'visible') void pedir();
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      vivo = false;
      document.removeEventListener('visibilitychange', alVolver);
      void bloqueo?.release().catch(() => undefined);
    };
  }, []);

  // Etapa 3: con o sin señal, y el guardado del teléfono (la app y el mapa ya visto) listo para cuando no haya
  const [enLinea, setEnLinea] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setEnLinea(true);
    const off = () => setEnLinea(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Sin scroll de la página de atrás mientras está abierto
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  // Sigue sobre la ruta y calcula el rumbo (el del teléfono andando; si no, el de los últimos metros)
  useEffect(() => {
    if (!fix || linea.puntos.length < 2) return;
    setSeg((antes) => seguir(linea, fix.pos, antes));
    let r: number | null = null;
    if (fix.rumbo !== null && Number.isFinite(fix.rumbo) && (fix.velocidad ?? 0) > 1.5) r = fix.rumbo;
    const prev = ultimoParaRumbo.current;
    if (!prev) ultimoParaRumbo.current = fix.pos;
    else if (distanciaM(prev, fix.pos) > 15) {
      if (r === null) r = rumbo(prev, fix.pos);
      ultimoParaRumbo.current = fix.pos;
    }
    if (r !== null) setGiro((g) => giroContinuo(g, r!));
  }, [fix, linea]);

  // Migración 490: lo que dice la voz (al empezar, al salirse o volver a la ruta, y antes de cada maniobra o parada)
  useEffect(() => {
    if (!seg) return;
    const hablar = !mudo && hayVoz();
    if (!iniciado.current) {
      iniciado.current = true;
      fueraAntes.current = fuera;
      const p = proximoPaso(pasosRuta, seg.avance);
      // Lo que ya dijo al empezar no se repite enseguida
      if (p) {
        const d = p.a - seg.avance;
        if (d <= 2_200) dichos.current.add(`${p.clave}:lejos`);
        if (d <= 600) dichos.current.add(`${p.clave}:cerca`);
        if (d <= 130) dichos.current.add(`${p.clave}:ahora`);
      }
      if (hablar)
        decir(
          fuera
            ? 'IronNav iniciado. Estás fuera de la ruta: volvé por la línea naranja.'
            : p
              ? `IronNav iniciado. ${enDistancia(p.a - seg.avance)}, ${minuscula(p.texto)}.`
              : 'IronNav iniciado. Seguí por la ruta.',
        );
      return;
    }
    if (fuera !== fueraAntes.current) {
      fueraAntes.current = fuera;
      if (hablar) decir(fuera ? 'Te saliste de la ruta. Volvé por la línea naranja.' : 'Volviste a la ruta.');
      return;
    }
    if (fuera) return;
    const v = avisoDeVoz(pasosRuta, seg.avance, kmh, dichos.current);
    if (!v) return;
    v.claves.forEach((c) => dichos.current.add(c));
    if (hablar) decir(v.texto);
    // kmh y pasosRuta se leen en el momento: el aviso se decide con cada posición nueva
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seg]);
  useEffect(() => () => callar(), []);
  const cambiarVoz = () => {
    const apagar = !mudo;
    setMudo(apagar);
    guardarVozApagada(apagar);
    if (apagar) callar();
    else decir('Voz activada.');
  };

  // ---- Mapa ----
  const marco = useRef<HTMLDivElement>(null);
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<MapaLeaflet | null>(null);
  const capaRuta = useRef<LayerGroup | null>(null);
  const hecha = useRef<Polyline | null>(null);
  const volver = useRef<Polyline | null>(null);
  const camion = useRef<Marker | null>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const [listo, setListo] = useState(false);

  // El tamaño visible (el mapa se hace más grande para poder girarlo sin que se vean las esquinas vacías)
  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const medir = () => setTam({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const diagonal = Math.ceil(Math.hypot(tam.w, tam.h));
  const lado = siguiendo ? { w: diagonal, h: diagonal } : tam;
  const anguloMapa = siguiendo ? -giro : 0;

  useEffect(() => {
    let vivo = true;
    void import('leaflet').then((L) => {
      if (!vivo || !div.current || mapa.current) return;
      const m = L.map(div.current, { zoomControl: false, attributionControl: false, zoomSnap: 0.5 }).setView([-33, -69.8], 14);
      // crossOrigin: para que el teléfono pueda guardar los pedazos del mapa ya vistos (etapa 3, sin señal)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, crossOrigin: true }).addTo(m);
      capaRuta.current = L.layerGroup().addTo(m);
      hecha.current = L.polyline([], { color: '#94a3b8', weight: 7, opacity: 0.95, lineCap: 'round', interactive: false }).addTo(m);
      volver.current = L.polyline([], { color: NARANJA, weight: 5, dashArray: '10 8', interactive: false }).addTo(m);
      const icono = L.divIcon({
        className: '',
        html: `<div class="guia-camion" style="width:44px;height:44px;display:flex;align-items:center;justify-content:center">
          <svg viewBox="0 0 44 44" width="44" height="44"><circle cx="22" cy="22" r="20" fill="${AZUL}" fill-opacity=".18"/>
          <path d="M22 6 L34 36 L22 29 L10 36 Z" fill="${AZUL}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg></div>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      });
      camion.current = L.marker([-33, -69.8], { icon: icono, zIndexOffset: 1000, interactive: false, keyboard: false });
      // Si el chofer mueve el mapa con el dedo, deja de seguir (vuelve con «Seguir»)
      m.on('dragstart', () => setSiguiendo(false));
      mapa.current = m;
      setListo(true);
    });
    return () => {
      vivo = false;
      mapa.current?.remove();
      mapa.current = null;
    };
  }, []);

  // La ruta, el destino y las paradas seguras cerca de la ruta
  useEffect(() => {
    const m = mapa.current, g = capaRuta.current;
    if (!listo || !m || !g) return;
    void import('leaflet').then((L) => {
      g.clearLayers();
      if (linea.puntos.length < 2) return;
      L.polyline(linea.puntos, { color: '#ffffff', weight: 12, opacity: 0.9, interactive: false }).addTo(g);
      L.polyline(linea.puntos, { color: AZUL, weight: 7, opacity: 0.95, lineCap: 'round', dashArray: porCamino ? undefined : '14 8', interactive: false }).addTo(g);
      const etiqueta = (fondo: string, dentro: string, nombre: string) =>
        L.divIcon({
          className: '',
          html: `<div class="guia-etiqueta" style="display:flex;flex-direction:column;align-items:center;gap:2px;transform-origin:50% 14px">
            <span style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${fondo};color:#fff;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);font:800 13px/1 system-ui,sans-serif">${dentro}</span>
            <span style="max-width:150px;padding:1px 6px;border-radius:6px;background:rgba(255,255,255,.92);color:#0f172a;font:600 11px/1.3 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 1px 2px rgba(0,0,0,.25)">${escapar(nombre)}</span></div>`,
          iconSize: [150, 50],
          iconAnchor: [75, 14],
        });
      // Migración 493: las paradas seguras cerca de la ruta («P» violeta)
      for (const s of seguras) {
        L.marker(s.pos, { icon: etiqueta(VIOLETA, 'P', s.nombre), interactive: false, keyboard: false, zIndexOffset: 400 }).addTo(g);
      }
      // El destino (los puntos del medio solo dibujan la ruta: no se marcan)
      if (destino) L.marker(destino.pos, { icon: etiqueta('#16a34a', '&#9873;', destino.nombre), interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(g);
      // Lo recorrido y la vuelta, arriba de la línea azul
      hecha.current?.bringToFront();
      volver.current?.bringToFront();
      if (!fix) m.fitBounds(L.latLngBounds(linea.puntos), { padding: [40, 40] });
    });
    // fix a propósito afuera: solo encuadra al abrir, antes de tener GPS
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, linea, destino, seguras, porCamino]);

  // El tamaño del mapa cambia al girar o dejar de seguir
  useEffect(() => {
    mapa.current?.invalidateSize({ pan: false });
  }, [lado.w, lado.h]);

  // Las etiquetas quedan derechas aunque el mapa gire; la flecha del camión apunta al rumbo
  useEffect(() => {
    div.current?.style.setProperty('--guia-giro', `${siguiendo ? giro : 0}deg`);
    const el = camion.current?.getElement()?.querySelector<HTMLElement>('.guia-camion');
    if (el) el.style.transform = `rotate(${giro}deg)`;
  }, [giro, siguiendo, fix]);

  // El camión, lo recorrido, la línea para volver y, siguiendo, el mapa centrado un poco por delante
  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m || !fix) return;
    camion.current?.setLatLng(fix.pos);
    if (camion.current && !m.hasLayer(camion.current)) camion.current.addTo(m);
    const el = camion.current?.getElement()?.querySelector<HTMLElement>('.guia-camion');
    if (el) el.style.transform = `rotate(${giro}deg)`;
    hecha.current?.setLatLngs(seg ? tramoHasta(linea, seg.avance) : []);
    volver.current?.setLatLngs(fuera && seg?.volverA ? [fix.pos, seg.volverA] : []);
    if (siguiendo) {
      // El camión queda abajo de la pantalla: el centro va unos píxeles por delante, en el sentido de la marcha
      const z = Math.max(m.getZoom(), 15);
      const p = m.project(fix.pos, z);
      const adelante = tam.h * 0.22;
      const r = (giro * Math.PI) / 180;
      const c = m.unproject([p.x + Math.sin(r) * adelante, p.y - Math.cos(r) * adelante], z);
      m.setView(c, z, { animate: true, duration: 0.8 });
    }
  }, [listo, fix, seg, fuera, siguiendo, giro, linea, tam.h]);

  const verTodo = () => {
    setSiguiendo(false);
    const m = mapa.current;
    if (!m || linea.puntos.length < 2) return;
    void import('leaflet').then((L) => {
      setTimeout(() => {
        m.invalidateSize({ pan: false });
        const todo = fix ? [...linea.puntos, fix.pos] : linea.puntos;
        m.fitBounds(L.latLngBounds(todo), { padding: [40, 40] });
      }, 60);
    });
  };
  const zoom = (d: number) => mapa.current?.setZoom((mapa.current.getZoom() ?? 15) + d);

  // ---- Datos del panel ----
  const avance = seg?.avance ?? 0;
  const ultima = destino;
  const falta = Math.max(0, linea.total - avance);
  const llego = !!seg && !fuera && ultima !== null && falta <= PARADA_PASADA_M;
  // Migración 493: la próxima parada segura por delante
  const segura = proximaSegura(seguras, avance);
  // Migración 490: la indicación que viene y, si está cerca, la de después
  const paso = seg && !fuera && !llego ? proximoPaso(pasosRuta, avance) : null;
  const pasoDespues = paso ? pasosRuta.find((x) => x.a > paso.a + 1) ?? null : null;
  const IconoPasoActual = paso ? ICONO[paso.icono] : null;

  return (
    <div className="fixed inset-0 z-[1100] flex flex-col bg-slate-900 text-white" role="dialog" aria-modal="true" aria-label={`IronNav · ${nombre}`}>
      <style>{`.guia-etiqueta{transform:rotate(var(--guia-giro,0deg))}.guia-camion{transition:transform .6s ease}`}</style>

      {/* Mapa (se gira entero siguiendo la marcha) */}
      <div ref={marco} className="relative flex-1 overflow-hidden bg-slate-200">
        <div
          ref={div}
          style={{
            position: 'absolute',
            width: lado.w || '100%',
            height: lado.h || '100%',
            left: siguiendo ? (tam.w - diagonal) / 2 : 0,
            top: siguiendo ? (tam.h - diagonal) / 2 : 0,
            transform: `rotate(${anguloMapa}deg)`,
            transition: 'transform .6s ease',
          }}
        />

        {/* Arriba: salir, nombre, aviso de desvío */}
        <div className="pointer-events-none absolute inset-x-0 top-0 space-y-2 p-3">
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onCerrar}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-slate-900 shadow-md"
              aria-label="Salir de IronNav"
            >
              <X className="size-6" />
            </button>
            <div className="min-w-0 flex-1 rounded-full bg-white/95 px-4 py-2 text-sm font-semibold text-slate-900 shadow-md">
              <span className="block truncate">{nombre}</span>
            </div>
            {hayVoz() && (
              <button
                type="button"
                onClick={cambiarVoz}
                className={cn('flex size-11 shrink-0 items-center justify-center rounded-full shadow-md', mudo ? 'bg-slate-700 text-white' : 'bg-white text-slate-900')}
                aria-label={mudo ? 'Activar la voz' : 'Silenciar la voz'}
                aria-pressed={!mudo}
              >
                {mudo ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
              </button>
            )}
          </div>
          {paso && IconoPasoActual && (
            <div className="pointer-events-auto overflow-hidden rounded-xl bg-emerald-700 shadow-lg">
              <div className="flex items-center gap-3 px-4 py-3">
                <IconoPasoActual className="size-11 shrink-0" strokeWidth={2.5} />
                <div className="min-w-0">
                  <p className="text-2xl font-bold tabular-nums leading-tight">{textoDistancia(paso.a - avance)}</p>
                  <p className="text-base font-semibold leading-snug">{paso.texto}</p>
                </div>
              </div>
              {pasoDespues && pasoDespues.a - paso.a < 1_000 && (
                <p className="bg-emerald-900/70 px-4 py-1.5 text-sm">
                  Después: {minuscula(pasoDespues.texto)}
                </p>
              )}
            </div>
          )}
          {fuera && (
            <div className="pointer-events-auto flex items-start gap-2 rounded-xl bg-red-600 px-4 py-3 text-base font-semibold shadow-lg">
              <TriangleAlert className="mt-0.5 size-5 shrink-0" />
              <span>
                Te saliste de la ruta · estás a {textoDistancia(seg.dist)}. Volvé por la línea naranja.
              </span>
            </div>
          )}
          {!enLinea && (
            <div className="pointer-events-auto rounded-xl bg-slate-800/95 px-3 py-2 text-sm text-white shadow">
              Sin señal: IronNav sigue con la ruta guardada. El mapa de fondo se ve solo donde ya pasaste con IronNav.
            </div>
          )}
          {notas && !fuera && (
            <div className="pointer-events-auto rounded-xl bg-amber-100 px-4 py-2 text-sm text-amber-900 shadow">{notas}</div>
          )}
          {!porCamino && linea.puntos.length >= 2 && (
            <div className="pointer-events-auto rounded-xl bg-white/95 px-3 py-1.5 text-xs text-slate-700 shadow">
              {rutaId && (camino.isPending || camino.isFetching)
                ? 'Calculando el camino por las rutas…'
                : 'Todavía no se pudo calcular el camino: la línea une los puntos en recta. Se vuelve a intentar solo.'}
            </div>
          )}
        </div>

        {/* Derecha: seguir / ver todo y zoom */}
        <div className="absolute bottom-3 right-3 flex flex-col items-end gap-2">
          <button type="button" onClick={() => zoom(1)} className="flex size-12 items-center justify-center rounded-full bg-white text-slate-900 shadow-md" aria-label="Acercar">
            <Plus className="size-6" />
          </button>
          <button type="button" onClick={() => zoom(-1)} className="flex size-12 items-center justify-center rounded-full bg-white text-slate-900 shadow-md" aria-label="Alejar">
            <Minus className="size-6" />
          </button>
          {siguiendo ? (
            <button type="button" onClick={verTodo} className="flex size-12 items-center justify-center rounded-full bg-white text-slate-900 shadow-md" aria-label="Ver la ruta entera">
              <Maximize2 className="size-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSiguiendo(true)}
              disabled={!fix}
              className="flex h-12 items-center gap-2 rounded-full bg-blue-600 px-4 font-semibold text-white shadow-md disabled:opacity-60"
            >
              <Crosshair className="size-5" /> Seguir
            </button>
          )}
        </div>

        {/* Abajo a la izquierda: velocidad y brújula */}
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-end gap-2">
          {kmh !== null && (
            <div className="rounded-xl bg-white/95 px-3 py-1.5 text-center text-slate-900 shadow-md">
              <span className="block text-xl font-bold tabular-nums leading-tight">{kmh}</span>
              <span className="block text-[10px] font-medium uppercase text-slate-500">km/h</span>
            </div>
          )}
          {siguiendo && (
            <div className="flex size-10 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-md" title="Norte">
              <Compass className="size-5" style={{ transform: `rotate(${-giro - 45}deg)`, transition: 'transform .6s ease' }} />
            </div>
          )}
        </div>

        <span className="pointer-events-none absolute bottom-0.5 left-1/2 -translate-x-1/2 text-[9px] text-slate-600">© colaboradores de OpenStreetMap</span>
      </div>

      {/* Panel de abajo */}
      <div className="space-y-2 border-t border-white/10 bg-slate-900 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {estado === 'sin_permiso' ? (
          <p className="flex items-center gap-2 text-base">
            <LocateOff className="size-5 shrink-0 text-amber-400" /> El teléfono no deja usar la ubicación. Activala para la app en los ajustes del teléfono y volvé a abrir IronNav.
          </p>
        ) : estado === 'sin_gps' ? (
          <p className="flex items-center gap-2 text-base">
            <LocateOff className="size-5 shrink-0 text-amber-400" /> Este teléfono no tiene GPS disponible.
          </p>
        ) : !fix ? (
          <p className="text-base text-slate-300">Buscando dónde estás…</p>
        ) : llego ? (
          <div className="flex items-center gap-3">
            <Flag className="size-7 shrink-0 text-green-400" />
            <div>
              <p className="text-lg font-bold">Llegaste: {ultima?.nombre}</p>
              <p className="text-sm text-slate-300">Salí de IronNav y tocá «Llegué al destino».</p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-wide text-slate-400">Destino</p>
                <p className="line-clamp-2 text-base font-bold leading-snug">{ultima?.nombre ?? nombre}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-2xl font-bold tabular-nums leading-tight text-blue-300">{textoDistancia(falta)}</p>
                <p className="text-xs text-slate-400">aprox. {textoTiempo(falta)}</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm text-slate-300">
              <span className="flex min-w-0 items-center gap-1.5">
                {segura ? (
                  <>
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-violet-600 text-[11px] font-extrabold text-white">P</span>
                    <span className="shrink-0">
                      Parada segura a <b className="text-white">{textoDistancia(segura.a - avance)}</b>:
                    </span>
                    <span className="truncate font-semibold text-white">{segura.nombre}</span>
                  </>
                ) : (
                  <span className="text-slate-400">Sin paradas seguras por delante en esta ruta</span>
                )}
              </span>
              <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold', fuera ? 'bg-red-600 text-white' : 'bg-green-600/20 text-green-300')}>
                {fuera ? 'Fuera de ruta' : 'En ruta'}
              </span>
            </div>
            {!gpsPreciso && (
              <p className="text-xs text-amber-300">
                Buscando señal de GPS precisa (± {Math.round(fix.precision)} m): hasta tenerla no se avisa si te salís de la ruta.
              </p>
            )}
          </>
        )}
        {pantallaFija === false && (
          <p className="text-xs text-slate-400">Este teléfono no deja mantener la pantalla encendida: subí el tiempo de apagado en los ajustes.</p>
        )}
      </div>
    </div>
  );
}
