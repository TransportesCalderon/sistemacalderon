import { RepoError, type Db } from '@/shared/repository/types';
import { parsearTablero, type TableroOperaciones } from '../domain/tablero';

/** Migración 399: el tablero de Operaciones. null = la base todavía no tiene la migración. */
export function tableroRepository(db: Db) {
  return {
    async leer(): Promise<TableroOperaciones | null> {
      const { data, error } = await db.schema('ops').rpc('fn_tablero_operaciones');
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return null;
        throw new RepoError(error);
      }
      return parsearTablero(data);
    },
  };
}
