/**
 * Migración 444 · Vencimientos administrativos: lo que vence y no es de un camión ni de una operación
 * (carnets de conducir, dominios web, revisión técnica de los rodados particulares, seguros…).
 * La base decide el estado y quién los ve (Gerencia, Finanzas y TI); acá solo se muestra.
 */
export type EstadoVencAdmin = 'vencido' | 'por_vencer' | 'al_dia';
export interface VencimientoAdmin {
  id: number;
  categoria: string;
  nombre: string;
  titular: string | null;
  vence: string;
  dias: number;
  diasAviso: number;
  estado: EstadoVencAdmin;
  responsableId: number | null;
  responsable: string | null;
  observacion: string | null;
  /** Las fechas anteriores (ya renovadas), de la más nueva a la más vieja. */
  historial: { vence: string; renovadoEn: string | null }[];
}
export interface VencimientosAdminDatos {
  hoy: string;
  categorias: string[];
  responsables: { id: number; nombre: string }[];
  items: VencimientoAdmin[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strN = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const estadoDe = (v: unknown): EstadoVencAdmin => (v === 'vencido' || v === 'por_vencer' ? v : 'al_dia');

export function parsearVencimientosAdmin(raw: unknown): VencimientosAdminDatos {
  const j = obj(raw);
  return {
    hoy: String(j.hoy ?? ''),
    categorias: arr(j.categorias).map(String),
    responsables: arr(j.responsables).map((r) => ({ id: Number(obj(r).id), nombre: String(obj(r).nombre ?? '') })),
    items: arr(j.items).map((x) => {
      const v = obj(x);
      return {
        id: Number(v.id),
        categoria: String(v.categoria ?? ''),
        nombre: String(v.nombre ?? ''),
        titular: strN(v.titular),
        vence: String(v.vence ?? ''),
        dias: Number(v.dias ?? 0),
        diasAviso: Number(v.dias_aviso ?? 30),
        estado: estadoDe(v.estado),
        responsableId: v.responsable_id === null || v.responsable_id === undefined ? null : Number(v.responsable_id),
        responsable: strN(v.responsable),
        observacion: strN(v.observacion),
        historial: arr(v.historial).map((h) => ({ vence: String(obj(h).vence ?? ''), renovadoEn: strN(obj(h).renovado_en) })),
      };
    }),
  };
}

export const ETIQUETA_VENC_ADMIN: Record<EstadoVencAdmin, string> = { vencido: 'Vencido', por_vencer: 'Por vencer', al_dia: 'Al día' };

/** Cuántos hay en cada estado (para el resumen de arriba). */
export function resumenVencAdmin(items: readonly VencimientoAdmin[]): Record<EstadoVencAdmin, number> {
  const r: Record<EstadoVencAdmin, number> = { vencido: 0, por_vencer: 0, al_dia: 0 };
  for (const i of items) r[i.estado] += 1;
  return r;
}

/** Agrupados por tipo (categoría), cada grupo ordenado por lo que vence primero; primero los grupos con algo vencido o por vencer. */
export function porCategoria(items: readonly VencimientoAdmin[]): { categoria: string; items: VencimientoAdmin[] }[] {
  const m = new Map<string, VencimientoAdmin[]>();
  for (const i of items) m.set(i.categoria, [...(m.get(i.categoria) ?? []), i]);
  const peso = (x: VencimientoAdmin[]) => Math.min(...x.map((i) => i.dias));
  return [...m.entries()]
    .map(([categoria, xs]) => ({ categoria, items: [...xs].sort((a, b) => a.vence.localeCompare(b.vence)) }))
    .sort((a, b) => peso(a.items) - peso(b.items) || a.categoria.localeCompare(b.categoria, 'es'));
}
