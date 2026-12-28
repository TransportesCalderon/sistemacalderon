import type { Json } from '@/shared/types/database.generated';

/**
 * Migración 452: los cierres de combustible que se descuentan en una liquidación. Un cierre se puede pasar a la
 * liquidación siguiente cuando su viaje no se liquida en esta (y devolver); lo decide y lo controla la base.
 */
export type CierreDeLiquidacion = {
  id: number;
  numero: string;
  litros: number;
  importe: number | null;
  /** 28/12/2026: precio por litro con el que se valoriza (costo real de las cargas del viaje) y de dónde sale. */
  precio: number | null;
  precioDetalle: string | null;
  /** Período en el que caía por su fecha de aprobación */
  periodoOriginal: string | null;
  /** Vino de otra liquidación */
  pasado: boolean;
  motivo: string | null;
};
export type CombustibleDeLiquidacion = { periodo: string; sePuedeCambiar: boolean; cierres: CierreDeLiquidacion[] };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const txt = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function parsearCombustibleDeLiquidacion(j: Json | null): CombustibleDeLiquidacion {
  const x = obj(j);
  return {
    periodo: txt(x.periodo) ?? '',
    sePuedeCambiar: x.se_puede_cambiar === true,
    cierres: (Array.isArray(x.cierres) ? x.cierres : []).map((c) => {
      const y = obj(c);
      return {
        id: num(y.id) ?? 0,
        numero: txt(y.numero) ?? '',
        litros: num(y.litros) ?? 0,
        importe: num(y.importe),
        precio: num(y.precio),
        precioDetalle: txt(obj(y.costo).texto),
        periodoOriginal: txt(y.periodo_original),
        pasado: y.pasado === true,
        motivo: txt(y.motivo),
      };
    }),
  };
}

/** «2026-11-01» + 1 → «2026-12-01» */
export function moverMes(periodo: string, meses: number): string {
  const [a, m] = periodo.split('-').map(Number);
  const d = new Date(Date.UTC(a ?? 2000, (m ?? 1) - 1 + meses, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}
