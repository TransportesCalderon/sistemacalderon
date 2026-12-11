import { z } from 'zod';
import { leerNumero } from '@/shared/lib/numeros';

/**
 * Migración 464 · Cuánto se le descuenta al chofer en la liquidación por una entrega en otra moneda.
 * Lo normal es el valor que fija Gerencia; a una entrega puntual (el pasaporte) se le puede fijar otro monto.
 */
export interface DescuentoEntrega {
  movimientoId: number;
  /** Tiene un descuento propio (no el valor de Gerencia). */
  marcada: boolean;
  /** El monto que se escribió; null si está marcada sin monto (se usa lo que salió del banco). */
  montoFijo: number | null;
  /** Lo que se descuenta hoy por esta entrega, en la moneda de la liquidación. */
  descuento: number | null;
  /** Lo que sería con el valor de Gerencia. */
  gerencia: number | null;
  monedaBase: string;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Por entrega. */
export const parsearDescuentosEntrega = (d: unknown): Map<number, DescuentoEntrega> =>
  new Map(
    (Array.isArray(d) ? d : []).map((x: Record<string, unknown>): [number, DescuentoEntrega] => [
      Number(x.movimiento_id),
      {
        movimientoId: Number(x.movimiento_id),
        marcada: x.marcada === true,
        montoFijo: num(x.monto_fijo),
        descuento: num(x.descuento),
        gerencia: num(x.gerencia),
        monedaBase: typeof x.moneda_base === 'string' ? x.moneda_base : 'CLP',
      },
    ]),
  );

/** Solo forma: lo que se puede, lo decide la base. */
export const descuentoEntregaSchema = z.object({
  movimientoId: z.number().int().positive(),
  marcar: z.boolean(),
  monto: z
    .union([z.number(), z.string(), z.null()])
    .transform((v) => (v === null || v === '' ? null : typeof v === 'number' ? v : (leerNumero(v) ?? NaN)))
    .refine((v) => v === null || (Number.isFinite(v) && v > 0), 'Escribí el monto.'),
});
