import { RepoError, type Db } from '@/shared/repository/types';
import { parsearVencimientosAdmin } from '../domain/vencimientos-admin';

export interface VencimientoAdminEntrada {
  id: number | null;
  categoria: string;
  nombre: string;
  titular: string | null;
  vence: string;
  diasAviso: number;
  responsableId: number | null;
  observacion: string | null;
}

/** Migración 444 · Vencimientos administrativos. Todo lo valida la base. */
export const vencimientosAdminRepository = (db: Db) => {
  const mae = () => db.schema('mae');
  const leer = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
    const { data, error } = await p;
    if (error) throw new RepoError(error as never);
    return data as T;
  };
  return {
    async lista() {
      return parsearVencimientosAdmin(await leer(mae().rpc('fn_vencimientos_admin')));
    },
    async guardar(v: VencimientoAdminEntrada): Promise<number> {
      return leer(
        mae().rpc('fn_guardar_vencimiento_admin', {
          p_id: v.id,
          p_datos: {
            categoria: v.categoria,
            nombre: v.nombre,
            titular: v.titular,
            vence: v.vence,
            dias_aviso: String(v.diasAviso),
            responsable_id: v.responsableId === null ? null : String(v.responsableId),
            observacion: v.observacion,
          },
        }),
      );
    },
    async renovar(id: number, vence: string, observacion: string | null): Promise<number> {
      return leer(mae().rpc('fn_renovar_vencimiento_admin', { p_id: id, p_vence: vence, p_observacion: observacion }));
    },
    async anular(id: number, motivo: string) {
      await leer(mae().rpc('fn_anular_vencimiento_admin', { p_id: id, p_motivo: motivo }));
    },
  };
};
