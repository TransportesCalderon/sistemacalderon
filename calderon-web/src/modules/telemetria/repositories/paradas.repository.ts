import { RepoError, type Db } from '@/shared/repository/types';
import { parsearParadas, parsearParadasNoche, type GuardarParada, type ParadaSegura, type ParadasNoche } from '../domain/paradas.types';

/** La base todavía no tiene la función (no se corrió la migración): la pantalla no muestra el bloque. */
const noEsta = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883';

/** Migraciones 397 y 398 · Paradas seguras: lo calcula y controla la base; la web muestra y edita. */
export const paradasRepository = (db: Db) => ({
  async listado(): Promise<ParadaSegura[] | null> {
    const { data, error } = await db.schema('tel').rpc('fn_paradas_seguras');
    if (noEsta(error)) return null;
    if (error) throw new RepoError(error);
    return parsearParadas(data);
  },
  async deLaNoche(): Promise<ParadasNoche | null> {
    const { data, error } = await db.schema('tel').rpc('fn_paradas_noche');
    if (noEsta(error)) return null;
    if (error) throw new RepoError(error);
    return parsearParadasNoche(data);
  },
  async guardar(d: GuardarParada): Promise<void> {
    const { error } = await db.schema('tel').rpc('fn_guardar_parada_segura', {
      p_id: d.id,
      p_nombre: d.nombre,
      p_pais: d.pais,
      p_link: d.link,
      p_latitud: d.latitud,
      p_longitud: d.longitud,
      p_notas: d.notas,
    });
    if (error) throw new RepoError(error);
  },
  async baja(id: number, motivo: string): Promise<void> {
    const { error } = await db.schema('tel').rpc('fn_baja_parada_segura', { p_id: id, p_motivo: motivo });
    if (error) throw new RepoError(error);
  },
  async reactivar(id: number): Promise<void> {
    const { error } = await db.schema('tel').rpc('fn_reactivar_parada_segura', { p_id: id });
    if (error) throw new RepoError(error);
  },
  async decidir(id: number, paradaId: number | null, motivo: string | null): Promise<void> {
    const { error } = await db.schema('tel').rpc('fn_decidir_parada_noche', { p_id: id, p_parada: paradaId, p_motivo: motivo });
    if (error) throw new RepoError(error);
  },
});
