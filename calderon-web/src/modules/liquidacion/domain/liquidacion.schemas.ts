import { z } from 'zod';
// Número escrito por el usuario: admite «1.234,56», «1.500.000» y «1234.56»; vacío = null (03/12/2026: el de ventas, con los puntos de miles)
import { numeroOpc } from '@/modules/ventas/domain/ventas.schemas';

/** Forma de los datos de los formularios. Las reglas (quién, cuándo, cuánto) las decide la base. */
const id = z.number().int().positive();
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elegí la fecha.');
const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .nullish()
    .transform((v) => (v ? v : null));
const motivo = z.string().trim().min(1, 'Escribí el motivo.').max(500);

export const tarifaSchema = z.object({
  choferId: id.nullable(),
  desde: fecha,
  sueldoFijo: numeroOpc,
  precioKm: numeroOpc,
  observacion: texto(300),
});
export type TarifaEntrada = z.infer<typeof tarifaSchema>;

export const conceptoSchema = z.object({
  id: id.nullable(),
  codigo: z.string().trim().min(2, 'Escribí el código.').max(30),
  nombre: z.string().trim().min(2, 'Escribí el nombre.').max(80),
  tipo: z.enum(['remunerativo', 'no_remunerativo', 'descuento']),
  calculo: z.enum(['manual', 'fijo', 'porcentaje']),
  valor: numeroOpc,
  base: z.enum(['remunerativo', 'bruto']).nullable(),
  automatico: z.boolean(),
  activo: z.boolean(),
  orden: z.number().int().min(0).max(999),
});
export type ConceptoEntrada = z.infer<typeof conceptoSchema>;

export const prepararSchema = z.object({ choferId: id, periodo: fecha });
export const prepararTodasSchema = z.object({ periodo: fecha });
export const renglonSchema = z.object({
  liquidacionId: id,
  tipo: z.enum(['remunerativo', 'no_remunerativo', 'descuento']).nullable(),
  descripcion: texto(200),
  importe: numeroOpc.refine((v) => v !== null && v > 0, 'Escribí el importe.'),
  conceptoId: id.nullable(),
});
export type RenglonEntrada = z.infer<typeof renglonSchema>;
export const idSchema = z.object({ id });
export const aprobarSchema = z.object({ id, version: z.number().int().positive() });
export const pagarSchema = z.object({ id, fecha, forma: texto(120), banco: texto(80), numero: texto(40), cuentaId: id.nullable().optional() });

// Migración 66: datos para la liquidación de sueldo de Chile
export const empresaSchema = z.object({
  razonSocial: z.string().trim().min(3, 'Escribí la razón social.').max(120),
  rut: z.string().trim().min(3, 'Escribí el RUT.').max(15),
  direccion: texto(150),
  comuna: texto(80),
});
export type EmpresaEntrada = z.infer<typeof empresaSchema>;
export const indicadoresSchema = z.object({
  periodo: fecha,
  uf: numeroOpc.refine((v) => v !== null && v > 0, 'Escribí la UF.'),
  utm: numeroOpc.refine((v) => v !== null && v > 0, 'Escribí la UTM.'),
  topeImponibleUf: numeroOpc.refine((v) => v !== null && v > 0, 'Escribí el tope.'),
  topeCesantiaUf: numeroOpc.refine((v) => v !== null && v > 0, 'Escribí el tope.'),
});
export type IndicadoresEntrada = z.infer<typeof indicadoresSchema>;
// Migración 449: los dos valores que fija Gerencia (qué es válido lo decide la base)
export const valoresGerenciaSchema = z.object({ periodo: fecha, combustible: numeroOpc, clpPor1000Ars: numeroOpc });
export type ValoresGerenciaEntrada = z.infer<typeof valoresGerenciaSchema>;
// Migración 452: el combustible de un viaje pasa a la liquidación siguiente (o vuelve); lo controla la base
export const pasarCombustibleSchema = z.object({ cierreId: id, sentido: z.enum(['siguiente', 'anterior']), motivo: z.string().trim().min(1, 'Escribí el motivo.').max(300) });
// Migración 467: traer a esta liquidación un tramo posterior al corte (o devolverlo); lo controla la base
export const traerTramoSchema = z.object({ liquidacionId: id, tramoId: id, traer: z.boolean(), motivo: z.string().trim().max(300) });
export const fichaSchema = z.object({
  choferId: id,
  rut: z.string().trim().min(3, 'Escribí el RUT.').max(15),
  extranjero: z.boolean(),
  cargo: z.string().trim().min(2, 'Escribí el cargo.').max(80),
  afp: z.string().trim().min(2, 'Escribí la AFP.').max(40),
  afpComisionPct: numeroOpc.refine((v) => v !== null, 'Escribí la comisión.'),
  salud: z.enum(['fonasa', 'isapre']),
  isapre: texto(60),
  isaprePlanUf: numeroOpc,
  contrato: z.enum(['indefinido', 'plazo_fijo']),
  contratoFirmado: z.boolean(),
  observacion: texto(500),
});
export type FichaEntrada = z.infer<typeof fichaSchema>;
export const legalSchema = z.object({
  liquidacionId: id,
  diasLicencia: z.number().int().min(0).max(31),
  diasSinLicencia: z.number().int().min(0).max(31),
  diasVacaciones: z.number().int().min(0).max(31),
  haberes: z.array(z.object({ codigo: z.string().regex(/^[A-Z_]{3,30}$/), importe: numeroOpc })).max(30),
});
export type LegalEntrada = z.infer<typeof legalSchema>;
export const firmadaSchema = z.object({ id, ruta: z.string().min(5).max(300) });

/** Liquidación en 3 pasos */
export const diaTrabajadoSchema = z.object({
  choferId: id,
  fecha,
  trabajado: z.boolean().nullable(),
  motivo: texto(300),
});
export type DiaTrabajadoEntrada = z.infer<typeof diaTrabajadoSchema>;
export const bonoDesempenoSchema = z.object({
  id,
  cuidado: z.boolean().nullable(),
  limpieza: z.boolean().nullable(),
  otorgar: z.boolean(),
  motivo: texto(300),
});
export type BonoDesempenoEntrada = z.infer<typeof bonoDesempenoSchema>;
const pesosEnteros = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => (v === null || v === undefined ? '' : String(v).replace(/[^\d]/g, '')));
export const bonoColaboradoresSchema = z.object({
  id,
  imponible: pesosEnteros,
  noImponible: pesosEnteros,
  gratificacion: pesosEnteros,
  afp: pesosEnteros,
  salud: pesosEnteros,
  cesantia: pesosEnteros,
  impuesto: pesosEnteros,
  otrosDescuentos: pesosEnteros,
  /** Migración 469: de los otros descuentos, cuánto es fondos por rendir (el bono ya lo descontó) */
  fondoDescontado: pesosEnteros,
  liquido: pesosEnteros,
  aporteEmpleador: pesosEnteros,
  pdfRuta: z.string().max(300).nullable(),
});
export type BonoColaboradoresEntrada = z.infer<typeof bonoColaboradoresSchema>;
/** Liquidación por tramo: liquidar null = vuelve a lo del viaje; false = no se liquida acá; true = bono/km ajustados */
export const tramoLiquidacionSchema = z.object({
  /** > 0 = movimiento entero; < 0 = una parte armada con una línea (migración 20261125230000) */
  itemId: z.number().int().refine((v) => v !== 0, 'Tramo inválido.'),
  liquidar: z.boolean().nullable(),
  canon: numeroOpc,
  moneda: z.string().trim().max(3).nullish().transform((v) => (v ? v.toUpperCase() : null)),
  km: numeroOpc,
  motivo: texto(300),
  /** Migración 384: la liquidación que se está mirando (con relevo de chofer, el mismo movimiento está en la de los dos) */
  liquidacionId: id.nullish(),
});
export type TramoLiquidacionEntrada = z.infer<typeof tramoLiquidacionSchema>;
export const motivoSchema = z.object({ id, motivo });
