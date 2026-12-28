/**
 * Migración 486 · Salud de los camiones (luces del tablero que mandan Renault y Volvo) y paradas del día.
 * La base calcula todo; acá solo se convierten tipos.
 */

type J = Record<string, unknown>;
const o = (v: unknown): J => (v && typeof v === 'object' ? (v as J) : {});
const s = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export type ColorLuz = 'RED' | 'YELLOW' | 'INFO';
export type ClaseLuz = 'aviso' | 'mantenimiento';

export const COLOR_LUZ: Record<ColorLuz, { texto: string; tono: 'error' | 'alerta' | 'marca'; punto: string }> = {
  RED: { texto: 'Roja', tono: 'error', punto: 'bg-error' },
  YELLOW: { texto: 'Amarilla', tono: 'alerta', punto: 'bg-alerta' },
  INFO: { texto: 'Información', tono: 'marca', punto: 'bg-marca' },
};

const color = (v: unknown): ColorLuz => (v === 'RED' || v === 'YELLOW' || v === 'INFO' ? v : 'YELLOW');

export interface LuzAbierta {
  id: number;
  camionId: number;
  patente: string;
  codigo: string;
  nombre: string;
  queHacer: string | null;
  clase: ClaseLuz;
  color: ColorLuz;
  desde: string;
  latitud: number | null;
  longitud: number | null;
  odometroKm: number | null;
  horasMotor: number | null;
  otId: number | null;
  otEstado: string | null;
}

export interface LuzHistorial {
  id: number;
  patente: string;
  nombre: string;
  color: ColorLuz;
  desde: string;
  hasta: string;
  otId: number | null;
}

export interface FallaAbierta {
  camionId: number;
  patente: string;
  codigo: string;
  queEs: string | null;
  desde: string;
  otId: number | null;
}

export interface SaludFlota {
  otHoras: number;
  actualizado: string | null;
  camionesConDato: number;
  abiertas: LuzAbierta[];
  historial: LuzHistorial[];
  fallas: FallaAbierta[];
  descartadas7d: Record<string, number>;
}

export function parsearSalud(v: unknown): SaludFlota {
  const y = o(v);
  const desc = o(y.descartadas_7d);
  return {
    otHoras: n(y.ot_horas) ?? 24,
    actualizado: s(y.actualizado),
    camionesConDato: n(y.camiones_con_dato) ?? 0,
    abiertas: lista(y.abiertas).map((x) => {
      const a = o(x);
      return {
        id: Number(a.id),
        camionId: Number(a.camion_id),
        patente: s(a.patente) ?? '',
        codigo: s(a.codigo) ?? '',
        nombre: s(a.nombre) ?? s(a.codigo) ?? '',
        queHacer: s(a.que_hacer),
        clase: a.clase === 'mantenimiento' ? 'mantenimiento' : 'aviso',
        color: color(a.color),
        desde: s(a.desde) ?? '',
        latitud: n(a.latitud),
        longitud: n(a.longitud),
        odometroKm: n(a.odometro_km),
        horasMotor: n(a.horas_motor),
        otId: n(a.ot_id),
        otEstado: s(a.ot_estado),
      };
    }),
    historial: lista(y.historial).map((x) => {
      const a = o(x);
      return {
        id: Number(a.id),
        patente: s(a.patente) ?? '',
        nombre: s(a.nombre) ?? '',
        color: color(a.color),
        desde: s(a.desde) ?? '',
        hasta: s(a.hasta) ?? '',
        otId: n(a.ot_id),
      };
    }),
    fallas: lista(y.fallas).map((x) => {
      const a = o(x);
      return {
        camionId: Number(a.camion_id),
        patente: s(a.patente) ?? '',
        codigo: s(a.codigo) ?? '',
        queEs: s(a.que_es),
        desde: s(a.desde) ?? '',
        otId: n(a.ot_id),
      };
    }),
    descartadas7d: Object.fromEntries(Object.entries(desc).map(([k, val]) => [k, n(val) ?? 0])),
  };
}

/** Qué se descartó, en palabras (para el pie de la pantalla). */
export const MOTIVO_DESCARTE: Record<string, string> = {
  salto_posicion: 'saltos del GPS',
  velocidad: 'velocidades imposibles',
  posicion_cero: 'posiciones vacías',
  odometro: 'cuentakilómetros fuera de orden',
  combustible: 'contadores de combustible fuera de orden',
  horas_motor: 'horas de motor fuera de orden',
};

// ---------------------------------------------------------------------------------------------------------------
// Paradas del día
// ---------------------------------------------------------------------------------------------------------------

export interface ParadaDia {
  n: number;
  desde: string;
  hasta: string;
  minutos: number;
  motorMin: number;
  sigue: boolean;
  latitud: number;
  longitud: number;
  lugar: string | null;
}

export interface ParadasDia {
  dia: string;
  km: number | null;
  paradas: ParadaDia[];
}

export function parsearParadasDia(v: unknown): ParadasDia {
  const y = o(v);
  return {
    dia: s(y.dia) ?? '',
    km: n(y.km),
    paradas: lista(y.paradas)
      .map((x) => {
        const a = o(x);
        return {
          n: Number(a.n),
          desde: s(a.desde) ?? '',
          hasta: s(a.hasta) ?? '',
          minutos: n(a.minutos) ?? 0,
          motorMin: n(a.motor_min) ?? 0,
          sigue: a.sigue === true,
          latitud: n(a.latitud) ?? NaN,
          longitud: n(a.longitud) ?? NaN,
          lugar: s(o(a.lugar).texto),
        };
      })
      .filter((p) => Number.isFinite(p.latitud) && Number.isFinite(p.longitud)),
  };
}

/** «3 h 25 min», «45 min» */
export function duracionTexto(minutos: number): string {
  const m = Math.max(0, Math.round(minutos));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
