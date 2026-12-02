import { RepoError, type Db } from '@/shared/repository/types';
import type { Json } from '@/shared/types/database.generated';
import {
  parsearActivosVenta,
  parsearVentaHecha,
  type ActivosVenta,
  type AnularVentaActivoEntrada,
  type VentaActivoEntrada,
  type VentaHecha,
} from '../domain/venta-activo';

/** La base todavía no tiene la migración 400 (la función no existe). */
const FUNCION_INEXISTENTE = new Set(['PGRST202', '42883']);

/** Migración 400 · Venta de activos. La base valida todo; su mensaje se muestra tal cual. */
export function ventaActivoRepository(db: Db) {
  const fin = () => db.schema('fin');
  return {
    /** Lo que se puede vender, los compradores y las ventas; null si la base todavía no lo tiene. */
    async leer(): Promise<ActivosVenta | null> {
      const { data, error } = await fin().rpc('fn_activos_venta');
      if (error) {
        if (FUNCION_INEXISTENTE.has((error as { code?: string }).code ?? '')) return null;
        throw new RepoError(error);
      }
      return parsearActivosVenta(data);
    },
    async registrar(d: VentaActivoEntrada): Promise<VentaHecha> {
      const { data, error } = await fin().rpc('fn_registrar_venta_activo', {
        p_datos: {
          tipo: d.tipo,
          unidad_id: d.unidadId,
          cliente_id: d.clienteId,
          comprador_nuevo: d.compradorNuevo
            ? { razon_social: d.compradorNuevo.razonSocial, identificador_fiscal: d.compradorNuevo.identificadorFiscal, pais: d.compradorNuevo.pais }
            : null,
          fecha: d.fecha,
          vence: d.vence,
          moneda: d.moneda,
          precio: d.precio,
          iva: d.iva,
          numero_fiscal: d.numeroFiscal,
          observacion: d.observacion,
        } as Json,
      });
      if (error) throw new RepoError(error);
      return parsearVentaHecha(data);
    },
    async anular(d: AnularVentaActivoEntrada): Promise<void> {
      const { error } = await fin().rpc('fn_anular_venta_activo', { p_id: d.id, p_motivo: d.motivo });
      if (error) throw new RepoError(error);
    },
  };
}
