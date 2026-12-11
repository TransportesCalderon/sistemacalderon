import type { Json } from '@/shared/types/database.generated';

/**
 * Migración 467: tramos que el chofer tomó después del corte. Se pueden traer a esta liquidación (y devolver);
 * la del mes siguiente deja de contarlos. Lo decide y lo controla la base.
 */
export type TramoParaTraer = {
  tramoId: number;
  operacion: number | null;
  tractor: string | null;
  recorrido: string;
  desde: string | null;
  hasta: string | null;
  /** Solo en los ya traídos */
  motivo: string | null;
};
export type TramosParaTraer = { corte: string | null; sePuedeCambiar: boolean; siguientes: TramoParaTraer[]; traidos: TramoParaTraer[] };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const txt = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const lista = (v: unknown): TramoParaTraer[] =>
  (Array.isArray(v) ? v : []).map((t) => {
    const y = obj(t);
    return { tramoId: num(y.tramo_id) ?? 0, operacion: num(y.operacion), tractor: txt(y.tractor), recorrido: txt(y.recorrido) ?? '—', desde: txt(y.desde), hasta: txt(y.hasta), motivo: txt(y.motivo) };
  });

export function parsearTramosParaTraer(j: Json | null): TramosParaTraer {
  const x = obj(j);
  return { corte: txt(x.corte), sePuedeCambiar: x.se_puede_cambiar === true, siguientes: lista(x.siguientes), traidos: lista(x.traidos) };
}
