import { RepoError, type Db } from '@/shared/repository/types';
import { parsearOrdenesPago, type OrdenDePago } from '../domain/ordenes-pago';

/** Migración 411 · Órdenes de pago del período. Null si la base todavía no tiene la migración. */
export function ordenesPagoRepository(db: Db) {
  return {
    async listar(desde: string | null, hasta: string | null): Promise<OrdenDePago[] | null> {
      const { data, error } = await db.schema('fin').rpc('fn_ordenes_pago', { p_desde: desde, p_hasta: hasta });
      if (error) {
        if (['PGRST202', '42883'].includes((error as { code?: string }).code ?? '')) return null;
        throw new RepoError(error);
      }
      return parsearOrdenesPago(data);
    },
  };
}
