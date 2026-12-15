import { RepoError, type Db } from '@/shared/repository/types';
import type { Json } from '@/shared/types/database.generated';
import type { PuntoRuta } from '../domain/rutas';
import { parsearRutasGuardadas, type RutaGuardada } from '../domain/rutas-guardadas';

/** La base todavía no tiene la migración 473: la pantalla sigue como antes, sin rutas guardadas. */
const FUNCION_INEXISTENTE = new Set(['PGRST202', '42883']);

export interface RutaGuardadaDatos {
  id: number | null;
  nombre: string;
  notas: string;
  puntos: PuntoRuta[];
  linkOriginal: string | null;
}

/** Migración 473 (prueba piloto): rutas guardadas. La base valida todo (quién edita, nombre, puntos y repetidas). */
export const rutasGuardadasRepository = (db: Db) => {
  const ops = () => db.schema('ops');
  return {
    /** null: la base no tiene la lista (falta la migración). */
    async todas(): Promise<RutaGuardada[] | null> {
      const { data, error } = await ops().rpc('fn_rutas_guardadas');
      if (error) {
        if (FUNCION_INEXISTENTE.has(error.code ?? '')) return null;
        throw new RepoError(error);
      }
      return parsearRutasGuardadas(data);
    },
    async guardar(d: RutaGuardadaDatos): Promise<number> {
      const { data, error } = await ops().rpc('fn_guardar_ruta_guardada', {
        p_id: d.id,
        p_datos: {
          nombre: d.nombre,
          notas: d.notas,
          link_original: d.linkOriginal,
          puntos: d.puntos.map((p) => ({ nombre: p.nombre, lat: p.lat, lng: p.lng })),
        } as unknown as Json,
      });
      if (error) throw new RepoError(error);
      return Number(data);
    },
    async baja(id: number): Promise<void> {
      const { error } = await ops().rpc('fn_baja_ruta_guardada', { p_id: id });
      if (error) throw new RepoError(error);
    },
  };
};
