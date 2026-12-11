import { RepoError, type Db } from '@/shared/repository/types';
import type { Json } from '@/shared/types/database.generated';
import { parsearReintegros, type PagarReintegroEntrada, type PedirReintegroEntrada, type Reintegros } from '../domain/reintegros';

/** La base todavía no tiene la migración 468 (la función no existe). */
const FUNCION_INEXISTENTE = new Set(['PGRST202', '42883']);

/** Migración 468 · Reintegros de gastos. La base valida todo; su mensaje se muestra tal cual. */
export function reintegrosRepository(db: Db) {
  const fin = () => db.schema('fin');
  return {
    /** Lo que puede hacer quien mira, las listas para el formulario y los reintegros; null si la base todavía no lo tiene. */
    async lista(): Promise<Reintegros | null> {
      const { data, error } = await fin().rpc('fn_reintegros');
      if (error) {
        if (FUNCION_INEXISTENTE.has((error as { code?: string }).code ?? '')) return null;
        throw new RepoError(error);
      }
      return parsearReintegros(data);
    },
    async pedir(d: PedirReintegroEntrada): Promise<void> {
      const { error } = await fin().rpc('fn_pedir_reintegro', {
        p_datos: {
          fecha: d.fecha,
          tipo: d.tipo,
          camion_id: d.camionId,
          general: d.general,
          moneda: d.moneda,
          importe: d.importe,
          detalle: d.detalle,
          comprobante: d.comprobante,
          hash: d.hash,
          nombre_archivo: d.nombreArchivo,
        } as Json,
      });
      if (error) throw new RepoError(error);
    },
    async resolver(id: number, aprobar: boolean, motivo: string): Promise<void> {
      const { error } = await fin().rpc('fn_resolver_reintegro', { p_id: id, p_aprobar: aprobar, p_motivo: motivo || null });
      if (error) throw new RepoError(error);
    },
    async pagar(d: PagarReintegroEntrada): Promise<void> {
      const { error } = await fin().rpc('fn_pagar_reintegro', { p_id: d.id, p_fecha: d.fecha, p_cuenta: d.cuentaId, p_monto_cuenta: d.montoCuenta });
      if (error) throw new RepoError(error);
    },
    async anular(id: number, motivo: string): Promise<void> {
      const { error } = await fin().rpc('fn_anular_reintegro', { p_id: id, p_motivo: motivo });
      if (error) throw new RepoError(error);
    },
  };
}
