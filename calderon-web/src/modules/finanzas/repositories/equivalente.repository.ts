import { RepoError, type Db } from '@/shared/repository/types';

/** Migración 410 · Cuánto es un monto en otra moneda, con el tipo de cambio de la fecha (el último cargado hasta ese día). */
export interface Equivalente {
  monto: number;
  tasa: number;
  fechaTc: string | null;
}

export function equivalenteRepository(db: Db) {
  return {
    /** null si falta el tipo de cambio (o la base todavía no tiene la migración 410). */
    async calcular(monto: number, de: string, a: string, fecha: string): Promise<Equivalente | null> {
      const { data, error } = await db.schema('fin').rpc('fn_equivalente', { p_monto: monto, p_de: de, p_a: a, p_fecha: fecha });
      if (error) {
        if (['PGRST202', '42883'].includes((error as { code?: string }).code ?? '')) return null;
        throw new RepoError(error);
      }
      const x = data as { monto?: unknown; tasa?: unknown; fecha_tc?: unknown } | null;
      if (!x || x.monto == null) return null;
      return { monto: Number(x.monto), tasa: Number(x.tasa), fechaTc: x.fecha_tc ? String(x.fecha_tc) : null };
    },
  };
}
