import { z } from 'zod';
import { numeroOpc } from './ventas.schemas';
import { dinero } from '@/modules/finanzas/domain/finanzas.types';

/**
 * Migración 400 · Venta de activos (fin.fn_activos_venta, fin.fn_registrar_venta_activo, fin.fn_anular_venta_activo).
 * La base dice qué se puede vender y por qué no, crea la factura (hecha por fuera) ya emitida, da de baja la unidad y
 * contabiliza. Acá solo se convierten tipos y se arma el formulario.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const num = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
const txt = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

export const TIPOS_ACTIVO = ['camion', 'semi', 'genset', 'vehiculo'] as const;
export type TipoActivo = (typeof TIPOS_ACTIVO)[number];
export const ETIQUETA_TIPO_ACTIVO: Record<TipoActivo, string> = {
  camion: 'Tractores',
  semi: 'Semirremolques',
  genset: 'Generadores',
  vehiculo: 'Camionetas y autos',
};
const tipo = (v: unknown): TipoActivo => TIPOS_ACTIVO.find((t) => t === v) ?? 'camion';

export interface UnidadVendible {
  tipo: TipoActivo;
  id: number;
  nombre: string;
  detalle: string | null;
  /** Por qué no se puede vender (null: se puede). */
  traba: string | null;
  /** Se cargó con «Compra de vehículos con documentos»: sale del activo con su depreciación. */
  conCompra: boolean;
}

export interface Comprador {
  id: number;
  nombre: string;
  fiscal: string | null;
}

export interface VentaActivo {
  id: number;
  facturaId: number;
  factura: string;
  tipo: TipoActivo;
  unidad: string;
  fecha: string;
  moneda: string;
  precio: number;
  iva: number;
  comprador: string;
  estado: 'vigente' | 'anulada';
  motivo: string | null;
  facturaEstado: string;
  saldo: number;
}

export interface ActivosVenta {
  /** La base deja vender a este usuario (Finanzas, Gerencia o TI). */
  puede: boolean;
  hoy: string;
  unidades: UnidadVendible[];
  compradores: Comprador[];
  ventas: VentaActivo[];
}

export function parsearActivosVenta(raw: unknown): ActivosVenta {
  const j = obj(raw);
  return {
    puede: j.puede === true,
    hoy: String(j.hoy ?? ''),
    unidades: arr(j.unidades).map((u) => ({
      tipo: tipo(u.tipo),
      id: num(u.id),
      nombre: String(u.nombre ?? ''),
      detalle: txt(u.detalle),
      traba: txt(u.traba),
      conCompra: u.con_compra === true,
    })),
    compradores: arr(j.compradores).map((c) => ({ id: num(c.id), nombre: String(c.nombre ?? ''), fiscal: txt(c.fiscal) })),
    ventas: arr(j.ventas).map((v) => ({
      id: num(v.id),
      facturaId: num(v.factura_id),
      factura: String(v.factura ?? ''),
      tipo: tipo(v.tipo),
      unidad: String(v.unidad ?? ''),
      fecha: String(v.fecha ?? ''),
      moneda: String(v.moneda ?? 'CLP'),
      precio: num(v.precio),
      iva: num(v.iva),
      comprador: String(v.comprador ?? ''),
      estado: v.estado === 'anulada' ? 'anulada' : 'vigente',
      motivo: txt(v.motivo),
      facturaEstado: String(v.factura_estado ?? ''),
      saldo: num(v.saldo),
    })),
  };
}

/** La venta vigente de cada factura (para marcarla en Facturación). */
export function ventasPorFactura(d: Pick<ActivosVenta, 'ventas'> | null | undefined): Map<number, VentaActivo> {
  const m = new Map<number, VentaActivo>();
  for (const v of d?.ventas ?? []) if (v.estado === 'vigente' || !m.has(v.facturaId)) m.set(v.facturaId, v);
  return m;
}

/** Las unidades agrupadas por tipo, en el orden de TIPOS_ACTIVO (sin grupos vacíos). */
export function unidadesPorTipo(unidades: readonly UnidadVendible[]): { tipo: TipoActivo; unidades: UnidadVendible[] }[] {
  return TIPOS_ACTIVO.map((t) => ({ tipo: t, unidades: unidades.filter((u) => u.tipo === t) })).filter((g) => g.unidades.length > 0);
}

/** Lo que contesta la base al registrar la venta. */
export interface VentaHecha {
  ventaId: number;
  facturaId: number;
  factura: string;
  resumen: string;
  avisos: string[];
}
export function parsearVentaHecha(raw: unknown): VentaHecha {
  const j = obj(raw);
  return {
    ventaId: num(j.venta_id),
    facturaId: num(j.factura_id),
    factura: String(j.factura ?? ''),
    resumen: String(j.resumen ?? ''),
    avisos: Array.isArray(j.avisos) ? j.avisos.map(String) : [],
  };
}

/** Total de una factura con su moneda: «US$ 1.234,00» o, en una venta de activo en pesos, «$ 45.000.000». */
export const montoFactura = (total: number, moneda: string) => dinero(total, moneda || 'USD');

// ---------------------------------------------------------------------------
// Formularios (la forma; las reglas las decide la base)
// ---------------------------------------------------------------------------
const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} letras.`)
    .nullish()
    .transform((v) => (v ? v : null));
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elegí la fecha.');

export const ventaActivoSchema = z
  .object({
    tipo: z.enum(TIPOS_ACTIVO, { error: 'Elegí qué se vende.' }),
    unidadId: z.number({ error: 'Elegí la unidad.' }).int().positive('Elegí la unidad.'),
    clienteId: z.number().int().positive().nullable(),
    compradorNuevo: z
      .object({ razonSocial: z.string().trim().max(200), identificadorFiscal: z.string().trim().max(30), pais: z.string().length(2) })
      .nullable(),
    fecha,
    vence: fecha.nullable(),
    moneda: z.enum(['CLP', 'USD']),
    precio: numeroOpc.refine((v) => v !== null && v > 0, 'Escribí el total de la factura.'),
    iva: numeroOpc,
    numeroFiscal: texto(40),
    observacion: texto(500),
  })
  .refine((d) => d.clienteId !== null || (d.compradorNuevo !== null && d.compradorNuevo.razonSocial.length >= 2), {
    message: 'Elegí el comprador o escribí la razón social del nuevo.',
    path: ['clienteId'],
  });
export type VentaActivoEntrada = z.infer<typeof ventaActivoSchema>;

export const anularVentaActivoSchema = z.object({
  id: z.number().int().positive(),
  motivo: z.string().trim().min(1, 'Escribí el motivo.').max(500, 'Máximo 500 letras.'),
});
export type AnularVentaActivoEntrada = z.infer<typeof anularVentaActivoSchema>;
