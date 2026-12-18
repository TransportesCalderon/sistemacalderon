/**
 * Modo guía del chofer (etapa 1, migración 489): seguir en el teléfono la ruta que armó Telemetría.
 * Todo es cálculo puro (sin mapa ni GPS) para poder probarlo: dónde va el camión sobre la línea, cuánto avanzó,
 * si se salió, por dónde vuelve, la próxima parada y lo que falta.
 */
import type { PuntoRuta } from '@/modules/logistica/domain/rutas';

export type LatLng = [number, number];

/** Se sale de la ruta a más de 300 m; vuelve a estar en ruta a menos de 150 m (para que no titile). */
export const FUERA_DE_RUTA_M = 300;
export const DE_VUELTA_M = 150;
/** Una parada cuenta como pasada a 150 m (medido sobre la ruta). */
export const PARADA_PASADA_M = 150;
/** Se busca la posición desde 1 km atrás hasta 40 km adelante de lo último recorrido. */
const ATRAS_M = 1_000;
const ADELANTE_M = 40_000;
/** Velocidad para el tiempo aproximado (camión en ruta, con paradas cortas). */
export const VELOCIDAD_KMH = 60;

const R = 6_371_000;
const rad = (g: number) => (g * Math.PI) / 180;

export function distanciaM(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Rumbo de a hacia b, en grados desde el norte (0 a 360, como la brújula). */
export function rumbo(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export interface Linea {
  puntos: LatLng[];
  /** Metros desde el comienzo hasta cada punto. */
  acum: number[];
  total: number;
}

export function armarLinea(puntos: readonly LatLng[]): Linea {
  const p = puntos.filter((x) => Number.isFinite(x[0]) && Number.isFinite(x[1]));
  const acum: number[] = [];
  let t = 0;
  p.forEach((x, i) => {
    if (i > 0) t += distanciaM(p[i - 1]!, x);
    acum.push(t);
  });
  return { puntos: p, acum, total: t };
}

/** La línea desde los puntos de la ruta, en recta (cuando la base todavía no calculó el camino). */
export const lineaEnRecta = (puntos: readonly PuntoRuta[]): LatLng[] =>
  puntos.filter((p) => p.lat !== null && p.lng !== null).map((p) => [p.lat!, p.lng!] as LatLng);

export interface Proyeccion {
  /** El punto de la ruta más cercano. */
  punto: LatLng;
  /** Metros hasta la ruta. */
  dist: number;
  /** Metros recorridos sobre la ruta hasta ese punto. */
  a: number;
}

/** El punto de la ruta más cercano a pos, buscando solo entre los metros desde y hasta (si se pasan). */
export function proyectar(l: Linea, pos: LatLng, desde = -Infinity, hasta = Infinity): Proyeccion | null {
  if (l.puntos.length === 0) return null;
  if (l.puntos.length === 1) return { punto: l.puntos[0]!, dist: distanciaM(pos, l.puntos[0]!), a: 0 };
  // Plano local alrededor de pos (alcanza para tramos de pocos km)
  const kx = Math.cos(rad(pos[0])) * 111_320;
  const ky = 110_540;
  let mejor: Proyeccion | null = null;
  for (let i = 0; i < l.puntos.length - 1; i++) {
    const a0 = l.acum[i]!, a1 = l.acum[i + 1]!;
    if (a1 < desde || a0 > hasta) continue;
    const p = l.puntos[i]!, q = l.puntos[i + 1]!;
    const ax = (p[1] - pos[1]) * kx, ay = (p[0] - pos[0]) * ky;
    const bx = (q[1] - pos[1]) * kx, by = (q[0] - pos[0]) * ky;
    const dx = bx - ax, dy = by - ay;
    const largo2 = dx * dx + dy * dy;
    let t = largo2 > 0 ? -(ax * dx + ay * dy) / largo2 : 0;
    // Respeta la ventana también dentro del tramo
    const largo = a1 - a0;
    if (largo > 0) {
      if (a0 + t * largo < desde) t = (desde - a0) / largo;
      if (a0 + t * largo > hasta) t = (hasta - a0) / largo;
    }
    t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx, y = ay + t * dy;
    const dist = Math.hypot(x, y);
    if (!mejor || dist < mejor.dist) {
      mejor = { punto: [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])], dist, a: a0 + t * largo };
    }
  }
  return mejor;
}

/** El punto de la ruta a «a» metros del comienzo. */
export function puntoEn(l: Linea, a: number): LatLng | null {
  if (l.puntos.length === 0) return null;
  if (a <= 0) return l.puntos[0]!;
  if (a >= l.total) return l.puntos[l.puntos.length - 1]!;
  let i = 0;
  while (i < l.acum.length - 1 && l.acum[i + 1]! < a) i++;
  const a0 = l.acum[i]!, a1 = l.acum[i + 1]!;
  const t = a1 > a0 ? (a - a0) / (a1 - a0) : 0;
  const p = l.puntos[i]!, q = l.puntos[i + 1]!;
  return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
}

/** La parte de la línea ya recorrida (hasta «a» metros). */
export function tramoHasta(l: Linea, a: number): LatLng[] {
  if (l.puntos.length === 0 || a <= 0) return [];
  const fin = puntoEn(l, a);
  const r: LatLng[] = [];
  for (let i = 0; i < l.puntos.length && l.acum[i]! < a; i++) r.push(l.puntos[i]!);
  if (fin) r.push(fin);
  return r;
}

export interface Seguimiento {
  /** Metros recorridos sobre la ruta (nunca vuelve para atrás). */
  avance: number;
  /** Metros hasta la ruta. */
  dist: number;
  fuera: boolean;
  /** Dónde está sobre la ruta (lo más cercano). */
  punto: LatLng;
  /** Por dónde vuelve a la ruta si se salió: lo más cercano hacia adelante, nunca para atrás. */
  volverA: LatLng | null;
}

/**
 * Sigue al camión sobre la ruta. Busca cerca de lo último recorrido para no saltar a otra parte de la ruta
 * que pase cerca (idas y vueltas por el mismo camino) y avanza solo mientras va por la ruta.
 */
export function seguir(l: Linea, pos: LatLng, antes: Pick<Seguimiento, 'avance' | 'fuera'> | null): Seguimiento | null {
  const avance0 = antes?.avance ?? 0;
  // Cerca de lo último recorrido (para no saltar a otra parte de la ruta que pase cerca: idas y vueltas)…
  const cerca = antes ? proyectar(l, pos, avance0 - ATRAS_M, avance0 + ADELANTE_M) : null;
  // …y en cualquier parte de lo que falta (al abrir la guía, o si tomó un atajo o se fue lejos)
  const resto = proyectar(l, pos, antes ? avance0 - ATRAS_M : -Infinity);
  let p = cerca ?? resto;
  if (cerca && resto && ((resto.dist < DE_VUELTA_M && cerca.dist > DE_VUELTA_M) || resto.dist < cerca.dist - 500)) p = resto;
  if (!p) return null;
  const fuera = antes?.fuera ? p.dist > DE_VUELTA_M : p.dist > FUERA_DE_RUTA_M;
  // Al abrir se ubica donde está aunque esté afuera; después avanza solo mientras va por la ruta
  const avance = !antes ? Math.min(p.a, l.total) : fuera ? avance0 : Math.max(avance0, Math.min(p.a, l.total));
  let volverA: LatLng | null = null;
  if (fuera) {
    const desde = Math.max(avance, p.a);
    volverA = proyectar(l, pos, desde, desde + ADELANTE_M)?.punto ?? p.punto;
  }
  return { avance, dist: p.dist, fuera, punto: p.punto, volverA };
}

export interface ParadaEnRuta {
  indice: number;
  nombre: string;
  pos: LatLng;
  /** Metros desde el comienzo de la ruta. */
  a: number;
}

/** Cada parada ubicada sobre la ruta, en orden (cada una se busca después de la anterior). */
export function paradasEnRuta(l: Linea, puntos: readonly PuntoRuta[]): ParadaEnRuta[] {
  const r: ParadaEnRuta[] = [];
  let desde = 0;
  puntos.forEach((p, i) => {
    if (p.lat === null || p.lng === null) return;
    const pr = proyectar(l, [p.lat, p.lng], desde);
    const a = pr ? pr.a : desde;
    r.push({ indice: i, nombre: p.nombre || `Parada ${i + 1}`, pos: [p.lat, p.lng], a });
    desde = a;
  });
  return r;
}

/** La próxima parada por delante (la primera todavía no pasada); null si ya pasó todas. */
export const proximaParada = (paradas: readonly ParadaEnRuta[], avance: number): ParadaEnRuta | null =>
  paradas.find((p, k) => k > 0 && p.a > avance + PARADA_PASADA_M) ?? null;

export function textoDistancia(m: number): string {
  if (m < 1_000) return `${Math.max(0, Math.round(m / 10) * 10)} m`;
  const km = m / 1_000;
  return `${km < 100 ? km.toFixed(1).replace('.', ',') : Math.round(km).toLocaleString('es-AR')} km`;
}

export function textoTiempo(m: number, kmh = VELOCIDAD_KMH): string {
  const min = Math.round((m / 1_000 / kmh) * 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `${h} h ${resto} min` : `${h} h`;
}

/** Lleva el ángulo al más cercano del anterior (para que el mapa no dé una vuelta entera al pasar de 359° a 0°). */
export function giroContinuo(anterior: number, nuevo: number): number {
  let d = ((nuevo - anterior) % 360 + 540) % 360 - 180;
  if (d === -180) d = 180;
  return anterior + d;
}

/** Lo que manda la base (migración 489). */
export interface MiCamino {
  rutaId: number;
  km: number | null;
  camino: LatLng[] | null;
}

export function parsearMiCamino(raw: unknown): MiCamino | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const camino = Array.isArray(o.camino)
    ? (o.camino as unknown[])
        .map((c) => (Array.isArray(c) ? ([Number(c[0]), Number(c[1])] as LatLng) : null))
        .filter((c): c is LatLng => c !== null && Number.isFinite(c[0]) && Number.isFinite(c[1]))
    : null;
  return {
    rutaId: Number(o.ruta_id),
    km: o.km === null || o.km === undefined ? null : Number(o.km),
    camino: camino && camino.length >= 2 ? camino : null,
  };
}
