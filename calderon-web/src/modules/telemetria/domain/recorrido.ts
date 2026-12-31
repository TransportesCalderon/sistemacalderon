/**
 * Migración 513 · Recorrido del camión entre dos fechas (como el de OptiFleet): los puntos del camino, el resumen del
 * combustible (cuánto gastó y cuánto de eso en ralentí), las paradas y las cargas. La base calcula; acá se lee y se
 * ubica el camión en un momento dado para reproducir el viaje.
 */
export interface PuntoRecorrido {
  /** Segundos desde 1970 (UTC) */
  t: number;
  lat: number;
  lng: number;
  velocidad: number;
  motor: boolean | null;
  ralenti: boolean | null;
}

export interface ParadaRecorrido {
  desde: string;
  hasta: string;
  minutos: number;
  lat: number;
  lng: number;
  motor: boolean;
  ralentiMin: number;
}

export interface CargaRecorrido {
  id: number;
  fechaHora: string;
  litros: number;
  estacion: string | null;
  lat: number | null;
  lng: number | null;
}

export type FuenteDato = 'telemetria' | 'resumen_diario' | null;

export interface ResumenRecorrido {
  km: number | null;
  litros: number | null;
  litrosFuente: FuenteDato;
  ralentiL: number | null;
  ralentiH: number | null;
  ralentiFuente: FuenteDato;
  ralentiPct: number | null;
  l100km: number | null;
  horasMotor: number | null;
  movimientoH: number | null;
  velocidadMax: number | null;
  velocidadMedia: number | null;
}

export interface Recorrido {
  camionId: number;
  patente: string;
  desde: string;
  hasta: string;
  lecturas: number;
  puntos: PuntoRecorrido[];
  resumen: ResumenRecorrido;
  paradas: ParadaRecorrido[];
  cargas: CargaRecorrido[];
}

const o = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const s = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const fuente = (v: unknown): FuenteDato => (v === 'telemetria' || v === 'resumen_diario' ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);

export function parsearRecorrido(d: unknown): Recorrido {
  const x = o(d);
  const r = o(x.resumen);
  return {
    camionId: Number(x.camion_id),
    patente: s(x.patente) ?? '',
    desde: s(x.desde) ?? '',
    hasta: s(x.hasta) ?? '',
    lecturas: n(x.lecturas) ?? 0,
    puntos: arr(x.puntos).flatMap((p) => {
      const a = arr(p);
      const t = n(a[0]);
      const lat = n(a[1]);
      const lng = n(a[2]);
      return t !== null && lat !== null && lng !== null ? [{ t, lat, lng, velocidad: n(a[3]) ?? 0, motor: bool(a[4]), ralenti: bool(a[5]) }] : [];
    }),
    resumen: {
      km: n(r.km),
      litros: n(r.litros),
      litrosFuente: fuente(r.litros_fuente),
      ralentiL: n(r.ralenti_l),
      ralentiH: n(r.ralenti_h),
      ralentiFuente: fuente(r.ralenti_fuente),
      ralentiPct: n(r.ralenti_pct),
      l100km: n(r.l_100km),
      horasMotor: n(r.horas_motor),
      movimientoH: n(r.movimiento_h),
      velocidadMax: n(r.velocidad_max),
      velocidadMedia: n(r.velocidad_media),
    },
    paradas: arr(x.paradas).map((v) => {
      const p = o(v);
      return {
        desde: s(p.desde) ?? '',
        hasta: s(p.hasta) ?? '',
        minutos: n(p.minutos) ?? 0,
        lat: n(p.lat) ?? 0,
        lng: n(p.lng) ?? 0,
        motor: p.motor === true,
        ralentiMin: n(p.ralenti_min) ?? 0,
      };
    }),
    cargas: arr(x.cargas).map((v) => {
      const c = o(v);
      return { id: Number(c.id), fechaHora: s(c.fecha_hora) ?? '', litros: n(c.litros) ?? 0, estacion: s(c.estacion), lat: n(c.lat), lng: n(c.lng) };
    }),
  };
}

/** El índice del último punto que no pasa del momento t (búsqueda binaria). -1 si t es antes del primero. */
export function indiceEn(puntos: readonly PuntoRecorrido[], t: number): number {
  let a = 0;
  let b = puntos.length - 1;
  if (b < 0 || t < puntos[0]!.t) return -1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (puntos[m]!.t <= t) a = m;
    else b = m - 1;
  }
  return a;
}

/** Dónde estaba el camión en el momento t: entre dos puntos, en línea recta y proporcional al tiempo. */
export function posicionEn(puntos: readonly PuntoRecorrido[], t: number): { lat: number; lng: number; velocidad: number; i: number } | null {
  if (puntos.length === 0) return null;
  const i = indiceEn(puntos, t);
  if (i < 0) return { lat: puntos[0]!.lat, lng: puntos[0]!.lng, velocidad: puntos[0]!.velocidad, i: 0 };
  const a = puntos[i]!;
  const b = puntos[i + 1];
  if (!b || b.t === a.t) return { lat: a.lat, lng: a.lng, velocidad: a.velocidad, i };
  const f = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, velocidad: a.velocidad, i };
}

/** Un hueco de más de 30 minutos entre lecturas: no se sabe a cuánto iba. */
const HUECO_S = 1800;

/** 31/12/2026 · La velocidad a lo largo del recorrido, en n barras parejas de tiempo (la más alta de cada una; null = sin datos). */
export function perfilVelocidad(puntos: readonly PuntoRecorrido[], n: number): (number | null)[] {
  const res: (number | null)[] = new Array<number | null>(n).fill(null);
  const ini = puntos[0]?.t ?? 0;
  const dura = (puntos[puntos.length - 1]?.t ?? 0) - ini;
  if (dura <= 0) return res;
  const barra = (t: number) => Math.min(n - 1, Math.floor(((t - ini) / dura) * n));
  puntos.forEach((p, i) => {
    const sig = puntos[i + 1];
    const hasta = sig && sig.t - p.t <= HUECO_S ? barra(sig.t) : barra(p.t);
    for (let b = barra(p.t); b <= hasta; b++) {
      // La barra donde empieza la lectura siguiente es de esa lectura
      if (b === hasta && b !== barra(p.t)) break;
      res[b] = Math.max(res[b] ?? 0, p.velocidad);
    }
  });
  return res;
}

/** La lectura más cercana a un lugar del mapa (para decir a cuánto iba ahí). */
export function puntoCercano(puntos: readonly PuntoRecorrido[], lat: number, lng: number): PuntoRecorrido | null {
  const k = Math.cos((lat * Math.PI) / 180);
  let mejor: PuntoRecorrido | null = null;
  let d = Infinity;
  for (const p of puntos) {
    const x = (p.lng - lng) * k;
    const y = p.lat - lat;
    const e = x * x + y * y;
    if (e < d) {
      d = e;
      mejor = p;
    }
  }
  return mejor;
}

export const COLORES_VELOCIDAD = [
  { color: '#9ca3af', texto: 'Detenido' },
  { color: '#16a34a', texto: 'Menos de 60' },
  { color: '#2563eb', texto: '60 a 90' },
  { color: '#dc2626', texto: 'Más de 90 km/h' },
] as const;

/** Color de la línea según la velocidad (como OptiFleet): detenido gris, lento verde, normal azul, rápido rojo. */
export function colorVelocidad(kmh: number): string {
  if (kmh < 3) return '#9ca3af';
  if (kmh < 60) return '#16a34a';
  if (kmh <= 90) return '#2563eb';
  return '#dc2626';
}

/** Horas en texto: 1,5 → «1 h 30 min». */
export function horasTexto(h: number | null): string {
  if (h === null) return '—';
  const min = Math.round(h * 60);
  if (min < 60) return `${min} min`;
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}
