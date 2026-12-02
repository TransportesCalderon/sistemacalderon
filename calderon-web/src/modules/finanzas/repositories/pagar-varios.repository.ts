import { RepoError, type Db } from '@/shared/repository/types';
import type { Json } from '@/shared/types/database.generated';
import type { PagarVariosEntrada } from '../domain/pagar-varios';

/** Migración 403 · Pagar varias cuotas juntas. La base valida todo; su mensaje se muestra tal cual. */
export function pagarVariosRepository(db: Db) {
  return {
    async pagar(d: PagarVariosEntrada): Promise<void> {
      const { error } = await db.schema('fin').rpc('fn_pagar_varios_gastos', {
        p_datos: {
          cuenta_dinero_id: d.cuentaDineroId,
          fecha: d.fecha,
          observacion: d.observacion,
          cuotas: d.cuotas.map((c) => ({ gasto_id: c.gastoId, monto: c.monto, mora: c.mora })),
        } as Json,
      });
      if (error) throw new RepoError(error);
    },
  };
}
