import { RepoError, type Db } from '@/shared/repository/types';
import { parsearTablero, type TableroOperaciones } from '../domain/tablero';

/** Migración 399: el tablero de Operaciones. null = la base todavía no tiene la migración. */
export function tableroRepository(db: Db) {
  return {
    /** `mes` («AAAA-MM-01») = un mes anterior (migración 425); null = el mes en curso. */
    async leer(mes: string | null = null): Promise<TableroOperaciones | null> {
      const { data, error } = mes
        ? await db.schema('ops').rpc('fn_tablero_operaciones_mes', { p_mes: mes })
        : await db.schema('ops').rpc('fn_tablero_operaciones');
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return null;
        throw new RepoError(error);
      }
      return parsearTablero(data);
    },
  };
}
