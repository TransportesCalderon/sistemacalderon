import { RepoError, type Db } from '@/shared/repository/types';
import { parsearParadasDia, parsearSalud, type ParadasDia, type SaludFlota } from '../domain/salud.types';

/** La base todavía no tiene la función (no se corrió la migración 485): la pantalla avisa o no muestra el bloque. */
const noEsta = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883';

/** Migración 486 · Salud de los camiones y paradas del día. */
export const saludRepository = (db: Db) => ({
  async salud(dias = 30): Promise<SaludFlota | null> {
    const { data, error } = await db.schema('tel').rpc('fn_salud_flota', { p_dias: dias });
    if (noEsta(error)) return null;
    if (error) throw new RepoError(error);
    return parsearSalud(data);
  },
  async paradasDia(camionId: number, dia?: string): Promise<ParadasDia | null> {
    const { data, error } = await db.schema('tel').rpc('fn_paradas_dia', dia ? { p_camion: camionId, p_dia: dia } : { p_camion: camionId });
    if (noEsta(error)) return null;
    if (error) throw new RepoError(error);
    return parsearParadasDia(data);
  },
});
