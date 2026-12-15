import { z } from 'zod';
import { leerNumero } from '@/shared/lib/numeros';
import { TIPOS_DOCUMENTO_OPERACION } from './chofer.types';

/** Forma de los datos de los formularios. Las reglas (a quién, cuándo, cuánto) las decide la base. */
const id = z.number().int().positive();
const textoOpc = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .nullish()
    .transform((v) => (v ? v : null));
const ruta = z.string().regex(/^[A-Za-z0-9/_.-]{3,300}$/, 'Archivo no válido.');
const hash = z.string().regex(/^[0-9a-f]{32,128}$/).nullish().transform((v) => v ?? null);
const coord = z.number().min(-180).max(180).nullish().transform((v) => v ?? null);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elegí la fecha.');
const importe = z
  .union([z.number(), z.string()])
  .transform((v) => {
    if (typeof v === 'number') return v;
    // «1.234,56», «1.500.000» (puntos de miles, 03/12/2026) o «1234.56»
    return leerNumero(v) ?? NaN;
  })
  .refine((v) => Number.isFinite(v) && v > 0, 'Escribí el importe.');
const moneda = z.string().trim().length(3, 'Elegí la moneda.');

export const subirDocumentoSchema = z.object({
  servicioId: id,
  tipo: z.enum(TIPOS_DOCUMENTO_OPERACION, { message: 'Elegí qué documento es.' }),
  archivo: ruta,
  hash,
  nombreArchivo: textoOpc(200),
  nota: textoOpc(500),
  latitud: coord,
  longitud: coord,
});
export type SubirDocumento = z.infer<typeof subirDocumentoSchema>;

export const quitarDocumentoSchema = z.object({ documentoId: id });

export const posicionSchema = z.object({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  precisionM: z.number().min(0).nullish().transform((v) => v ?? null),
  velocidadKmh: z.number().min(0).nullish().transform((v) => v ?? null),
  rumbo: z.number().min(0).max(360).nullish().transform((v) => v ?? null),
  ts: z.string().nullish().transform((v) => v ?? null),
});
export type PosicionEntrada = z.infer<typeof posicionSchema>;

export const subirGastoSchema = z.object({
  categoria: z.string().trim().min(1, 'Elegí qué gasto es.'),
  moneda,
  importe,
  fecha,
  comprobante: ruta.nullish().transform((v) => v ?? null),
  hash,
  nombreArchivo: textoOpc(200),
  detalle: textoOpc(500),
  lugar: textoOpc(120),
  latitud: coord,
  longitud: coord,
  /** Migración 257: la lectura de la IA de esa foto (la base toma de ahí los números del comprobante). */
  lecturaId: id.nullish().transform((v) => v ?? null),
});
export type SubirGasto = z.infer<typeof subirGastoSchema>;

export const retirarGastoSchema = z.object({ gastoId: id });
/** Migración 164: el chofer apela un gasto rechazado (la base controla el largo y si se puede). */
export const apelarGastoSchema = z.object({ gastoId: id, explicacion: z.string().max(500) });

export const entregaSchema = z.object({
  tipo: z.enum(['entrega', 'devolucion']),
  choferId: id,
  moneda,
  importe,
  fecha,
  detalle: textoOpc(500),
  cuentaId: id.nullable().optional(),
  /** Migración 446: fondo de viaje (por defecto) o algo extraordinario del chofer (adelanto, visa, pasaporte). */
  clase: z.enum(['viaje', 'extraordinario']).optional(),
  /** Migración 450: cuánto salió de la cuenta cuando es de otra moneda (Vita en CLP, el chofer recibe ARS). */
  montoCuenta: importe.nullable().optional(),
});
export type Entrega = z.infer<typeof entregaSchema>;
/** Migración 450: la entrega quedó en la moneda de la cuenta; se pasa a lo que recibió el chofer (la base decide si se puede). */
export const corregirMonedaFondoSchema = z.object({ movimientoId: id, moneda, importe, motivo: z.string().trim().min(1, 'Escribí el motivo.').max(300) });

export const gastoOficinaSchema = z.object({
  choferId: id,
  categoria: z.string().trim().min(1, 'Elegí qué gasto es.'),
  moneda,
  importe,
  fecha,
  detalle: textoOpc(500),
  comprobante: ruta.nullish().transform((v) => v ?? null),
  hash,
  nombreArchivo: textoOpc(200),
});
export type GastoOficina = z.infer<typeof gastoOficinaSchema>;

export const revisarGastoSchema = z.object({ gastoId: id, aprobar: z.boolean(), motivo: textoOpc(500) });
/** Migración 296: cambiar la moneda de un gasto sin revisar. */
export const cambiarMonedaGastoSchema = z.object({ gastoId: id, moneda: z.string().trim().toUpperCase().length(3) });
export const anularMovimientoSchema = z.object({ movimientoId: id, motivo: z.string().trim().min(1, 'Escribí el motivo.').max(500) });
/** `cubrir` (migración 470): lo que sobra de una moneda cubre lo que falta de la otra. */
export const cerrarFondoSchema = z.object({ choferId: id, periodo: fecha, cubrir: z.boolean().optional() });
/** Migración 396: pasar gastos y vueltos al período anterior o al siguiente. */
export const cambiarPeriodoFondoSchema = z.object({
  movimientos: z.array(id).min(1, 'Elegí los gastos.').max(200),
  periodo: fecha,
  motivo: z.string().trim().min(3, 'Escribí por qué.').max(300),
});
export const reabrirFondoSchema = z.object({ choferId: id, periodo: fecha, motivo: z.string().trim().min(1, 'Escribí el motivo.').max(500) });
