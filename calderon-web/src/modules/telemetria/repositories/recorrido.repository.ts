import { RepoError, type Db } from '@/shared/repository/types';
import { parsearRecorrido, type Recorrido } from '../domain/recorrido';

const noEsta = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883';

/** Migración 513 · Recorrido del camión. null si la base todavía no tiene la función. */
export const recorridoRepository = (db: Db) => ({
  async recorrido(camionId: number, desde: string, hasta: string): Promise<Recorrido | null> {
    const { data, error } = await db.schema('tel').rpc('fn_recorrido', { p_camion: camionId, p_desde: desde, p_hasta: hasta });
    if (noEsta(error)) return null;
    if (error) throw new RepoError(error);
    return parsearRecorrido(data);
  },
});
