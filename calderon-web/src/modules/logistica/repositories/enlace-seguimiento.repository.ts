import { RepoError, type Db } from '@/shared/repository/types';

/** La base todavía no tiene la función (no se corrió la migración 485). */
const noEsta = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883';

type J = Record<string, unknown>;
const o = (v: unknown): J => (v && typeof v === 'object' ? (v as J) : {});

export interface EstadoEnlaces {
  activos: number;
  visitas: number;
  ultimaVisita: string | null;
  venceEn: string | null;
}

/** Migración 485 · Enlaces para que el cliente siga su carga sin usuario. La base controla quién y cuándo. */
export const enlaceSeguimientoRepository = (db: Db) => ({
  async estado(servicioId: number): Promise<EstadoEnlaces | null> {
    const { data, error } = await db.schema('ops').rpc('fn_enlaces_seguimiento', { p_servicio: servicioId });
    if (noEsta(error)) return null;
    if (error) throw new RepoError(error);
    const y = o(data);
    return {
      activos: Number(y.activos ?? 0),
      visitas: Number(y.visitas ?? 0),
      ultimaVisita: typeof y.ultima_visita === 'string' ? y.ultima_visita : null,
      venceEn: typeof y.vence_en === 'string' ? y.vence_en : null,
    };
  },
  async crear(servicioId: number, dias: number): Promise<{ token: string; venceEn: string }> {
    const { data, error } = await db.schema('ops').rpc('fn_crear_enlace_seguimiento', { p_servicio: servicioId, p_dias: dias });
    if (error) throw new RepoError(error);
    const y = o(data);
    return { token: String(y.token ?? ''), venceEn: String(y.vence_en ?? '') };
  },
  async anular(servicioId: number): Promise<number> {
    const { data, error } = await db.schema('ops').rpc('fn_anular_enlaces_seguimiento', { p_servicio: servicioId });
    if (error) throw new RepoError(error);
    return Number(data ?? 0);
  },
});
