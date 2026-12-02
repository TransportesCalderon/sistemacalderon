import { RepoError, type Db } from '@/shared/repository/types';
import type { MonedaFacturaEntrada } from '../domain/moneda-factura';

/** Migración 401 · Moneda de la prefactura. La base valida todo; su mensaje se muestra tal cual. */
export function monedaFacturaRepository(db: Db) {
  return {
    async cambiar(d: MonedaFacturaEntrada): Promise<void> {
      const { error } = await db.schema('ops').rpc('fn_ven_moneda_factura', { p_id: d.id, p_version: d.version, p_moneda: d.moneda });
      if (error) throw new RepoError(error);
    },
  };
}
