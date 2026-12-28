/**
 * Migración 473 (prueba piloto) · Rutas guardadas para transporte pesado: las rutas de punto A a punto B que antes
 * estaban en un grupo de WhatsApp. Se eligen al cargarle la ruta a un chofer. Funciones puras (sin red).
 */
import { parsearPuntos, type PuntoRuta } from './rutas';

export interface RutaGuardada {
  id: number;
  nombre: string;
  notas: string | null;
  puntos: PuntoRuta[];
  linkOriginal: string | null;
}

export const parsearRutasGuardadas = (v: unknown): RutaGuardada[] =>
  (Array.isArray(v) ? v : []).flatMap((x) => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const puntos = parsearPuntos(o.puntos);
    const id = Number(o.id);
    if (!Number.isFinite(id) || puntos.length < 2) return [];
    return [
      {
        id,
        nombre: typeof o.nombre === 'string' && o.nombre ? o.nombre : `Ruta ${id}`,
        notas: typeof o.notas === 'string' && o.notas ? o.notas : null,
        puntos,
        linkOriginal: typeof o.link_original === 'string' && o.link_original ? o.link_original : null,
      },
    ];
  });

/** Sin tildes ni mayúsculas, para buscar. */
const plano = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Las rutas cuyo nombre o alguno de sus puntos tiene todas las palabras escritas. */
export function buscarRutasGuardadas(rutas: readonly RutaGuardada[], texto: string): RutaGuardada[] {
  const palabras = plano(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return [...rutas];
  return rutas.filter((r) => {
    const donde = plano([r.nombre, ...r.puntos.map((p) => p.nombre)].join(' '));
    return palabras.every((p) => donde.includes(p));
  });
}

/** Nombre que se propone al guardar una ruta: «partida - destino» (23/12/2026: con guion, como las ya guardadas). */
export function nombreSugerido(puntos: readonly PuntoRuta[]): string {
  if (puntos.length < 2) return '';
  const a = puntos[0]?.nombre.trim() || 'Partida';
  const b = puntos[puntos.length - 1]?.nombre.trim() || 'Destino';
  return `${a} - ${b}`.slice(0, 80);
}

/** ¿Los puntos son los de esa ruta guardada? (mismo orden y misma ubicación, a unos 10 metros). */
export function mismosPuntos(a: readonly PuntoRuta[], b: readonly PuntoRuta[]): boolean {
  const r = (n: number | null) => (n === null ? null : Math.round(n * 1e4));
  return a.length === b.length && a.every((p, i) => r(p.lat) === r(b[i]!.lat) && r(p.lng) === r(b[i]!.lng));
}
