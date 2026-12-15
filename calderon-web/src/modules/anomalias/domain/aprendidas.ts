/**
 * Migración 474 · Iris 28: lo que Iris aprendió de las alertas que cerró Telemetría. Lo decide y lo calcula la base;
 * acá solo se convierten tipos.
 */
export interface Aprendida {
  id: number;
  regla: string;
  reglaNombre: string | null;
  patente: string | null;
  estado: 'activa' | 'vencida' | 'anulada' | 'deshecha';
  cerradas: number;
  falsas: number;
  dias: number;
  hastaGravedad: string | null;
  explicaciones: { texto: string; veces: number }[];
  desde: string | null;
  venceEn: string | null;
  motivoFin: string | null;
  filtradas: number;
  ultimaFiltrada: string | null;
}

export interface AlertasAprendidas {
  activo: boolean;
  comoAprende: string;
  filtradas7: number;
  filtradas30: number;
  aprendidas: Aprendida[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0) || 0);
const t = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
const ESTADOS = ['activa', 'vencida', 'anulada', 'deshecha'] as const;

export function parsearAprendidas(raw: unknown): AlertasAprendidas {
  const o = obj(raw);
  return {
    activo: o.activo !== false,
    comoAprende: t(o.como_aprende) ?? '',
    filtradas7: n(o.filtradas_7_dias),
    filtradas30: n(o.filtradas_30_dias),
    aprendidas: (Array.isArray(o.aprendidas) ? o.aprendidas : []).map((x) => {
      const a = obj(x);
      const estado = ESTADOS.find((e) => e === a.estado) ?? 'vencida';
      return {
        id: n(a.id),
        regla: t(a.regla) ?? '',
        reglaNombre: t(a.regla_nombre),
        patente: t(a.patente),
        estado,
        cerradas: n(a.cerradas),
        falsas: n(a.falsas),
        dias: n(a.dias),
        hastaGravedad: t(a.hasta_gravedad),
        explicaciones: (Array.isArray(a.explicaciones) ? a.explicaciones : [])
          .map((e) => ({ texto: t(obj(e).texto) ?? '', veces: n(obj(e).veces) }))
          .filter((e) => e.texto !== ''),
        desde: t(a.desde),
        venceEn: t(a.vence_en),
        motivoFin: t(a.motivo_fin),
        filtradas: n(a.filtradas),
        ultimaFiltrada: t(a.ultima_filtrada),
      };
    }),
  };
}

export const ETIQUETA_ESTADO_APRENDIDA: Record<Aprendida['estado'], string> = {
  activa: 'Activa',
  vencida: 'Vencida',
  anulada: 'Anulada (se confirmó una alerta)',
  deshecha: 'Deshecha a mano',
};
