import { z } from 'zod';

/**
 * Migraciones 397 y 398 · Paradas seguras para pasar la noche: el listado (editable) y la parada que el sistema le
 * recomienda a cada camión. La base calcula y decide; acá solo se convierten tipos.
 */

type J = Record<string, unknown>;
const o = (v: unknown): J => (v && typeof v === 'object' ? (v as J) : {});
const s = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

export interface ParadaSegura {
  id: number;
  nombre: string;
  pais: string;
  link: string | null;
  latitud: number | null;
  longitud: number | null;
  notas: string | null;
  activa: boolean;
  bajaMotivo: string | null;
}

export const parsearParadas = (v: unknown): ParadaSegura[] =>
  (Array.isArray(v) ? v : []).map((x) => {
    const y = o(x);
    return {
      id: Number(y.id),
      nombre: s(y.nombre) ?? '',
      pais: s(y.pais) ?? '',
      link: s(y.link),
      latitud: n(y.latitud),
      longitud: n(y.longitud),
      notas: s(y.notas),
      activa: y.activa === true,
      bajaMotivo: s(y.baja_motivo),
    };
  });

export interface Candidata {
  paradaId: number;
  nombre: string;
  km: number | null;
  eta: string | null;
}

export type EstadoParadaNoche = 'sugerida' | 'confirmada' | 'cambiada' | 'sin_parada';
export const ETIQUETA_ESTADO_PARADA: Record<EstadoParadaNoche, string> = {
  sugerida: 'Sugerida por el sistema',
  confirmada: 'Confirmada',
  cambiada: 'Cambiada por Telemetría',
  sin_parada: 'Sin parada en el camino',
};

export interface ParadaNoche {
  id: number;
  patente: string;
  chofer: string | null;
  estado: EstadoParadaNoche;
  eta: string | null;
  km: number | null;
  parada: { id: number; nombre: string; link: string | null } | null;
  sugerida: string | null;
  enviada: boolean;
  enviadaEn: string | null;
  aviso: string | null;
  candidatas: Candidata[];
}

export interface ParadasNoche {
  noche: string;
  desde: string;
  choferDesde: string;
  puedeDecidir: boolean;
  filas: ParadaNoche[];
}

export function parsearParadasNoche(v: unknown): ParadasNoche {
  const x = o(v);
  return {
    noche: s(x.noche) ?? '',
    desde: s(x.desde) ?? '19:00',
    choferDesde: s(x.chofer_desde) ?? '20:00',
    puedeDecidir: x.puede_decidir === true,
    filas: (Array.isArray(x.filas) ? x.filas : []).map((f) => {
      const y = o(f);
      const p = y.parada ? o(y.parada) : null;
      const estado = s(y.estado);
      return {
        id: Number(y.id),
        patente: s(y.patente) ?? '',
        chofer: s(y.chofer),
        estado: (estado && estado in ETIQUETA_ESTADO_PARADA ? estado : 'sugerida') as EstadoParadaNoche,
        eta: s(y.eta),
        km: n(y.km),
        parada: p ? { id: Number(p.id), nombre: s(p.nombre) ?? '', link: s(p.link) } : null,
        sugerida: s(y.sugerida),
        enviada: y.enviada === true,
        enviadaEn: s(y.enviada_en),
        aviso: s(y.aviso),
        candidatas: (Array.isArray(y.candidatas) ? y.candidatas : []).map((c) => {
          const z2 = o(c);
          return { paradaId: Number(z2.parada_id), nombre: s(z2.nombre) ?? '', km: n(z2.km), eta: s(z2.eta) };
        }),
      };
    }),
  };
}

const idPos = z.number().int().positive();
export const guardarParadaSchema = z
  .object({
    id: idPos.nullable(),
    nombre: z.string().trim().min(2, 'Escribí el nombre').max(120),
    pais: z.enum(['AR', 'CL', 'UY']),
    link: z.string().trim().max(500).nullable(),
    latitud: z.number().min(-56).max(-17).nullable(),
    longitud: z.number().min(-76).max(-53).nullable(),
    notas: z.string().trim().max(500).nullable(),
  })
  .refine((d) => d.link || (d.latitud !== null && d.longitud !== null), { message: 'Pegá el link de Google Maps o escribí la latitud y la longitud', path: ['link'] });
export type GuardarParada = z.infer<typeof guardarParadaSchema>;
export const bajaParadaSchema = z.object({ id: idPos, motivo: z.string().trim().min(3, 'Escribí por qué deja de ser segura').max(300) });
export const reactivarParadaSchema = z.object({ id: idPos });
export const decidirParadaSchema = z.object({ id: idPos, paradaId: idPos.nullable(), motivo: z.string().trim().max(300).nullable() });
