import { RepoError, type Db } from '@/shared/repository/types';
import { parsearRevisarDevengado, type EgresoAPagoEntrada, type MesDevengadoEntrada, type RevisarDevengado } from '../domain/devengado';

/** Migración 408 · El resultado por lo devengado. La base valida todo; su mensaje se muestra tal cual. */
export function devengadoRepository(db: Db) {
  const fin = () => db.schema('fin');
  return {
    async revisar(desde: string, hasta: string): Promise<RevisarDevengado> {
      const { data, error } = await fin().rpc('fn_revisar_devengado', { p_desde: desde, p_hasta: hasta });
      if (error) throw new RepoError(error);
      return parsearRevisarDevengado(data);
    },
    async mes(d: MesDevengadoEntrada): Promise<void> {
      const { error } = await fin().rpc('fn_mes_devengado', { p_tipo: d.tipo, p_id: d.id, p_mes: d.mes ? `${d.mes}-01` : null });
      if (error) throw new RepoError(error);
    },
    async egresoAPago(d: EgresoAPagoEntrada): Promise<void> {
      const { error } = await fin().rpc('fn_egreso_a_pago', { p_mov: d.movimientoId, p_gasto: d.gastoId });
      if (error) throw new RepoError(error);
    },
  };
}
