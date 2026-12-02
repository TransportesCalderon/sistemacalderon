import { z } from 'zod';

/**
 * Migración 403 · Pagar varias cuotas o facturas de un proveedor juntas (fin.fn_pagar_varios_gastos).
 * Migración 405: es UNA orden de pago (un egreso del banco) aplicada a cada cuota con su monto; el interés por mora de
 * cada una queda como recargo pagado con la misma orden. La base valida todo (mismo proveedor, moneda de la cuenta, que
 * no se pague de más) y es todo o nada.
 */
export const MAXIMO_CUOTAS = 60;

/** «1.234.567», «1234567» o «1234567,5» → número; vacío o inválido → null. */
export function aNumero(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, '');
  if (t === '') return null;
  const n = Number(t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export const pagarVariosSchema = z.object({
  cuentaDineroId: z.number().int().positive({ message: 'Elegí la cuenta.' }),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elegí la fecha.'),
  observacion: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => (v ? v : null)),
  cuotas: z
    .array(
      z.object({
        gastoId: z.number().int().positive(),
        monto: z.number().positive('Escribí cuánto se pagó.'),
        mora: z.number().min(0, 'El interés no puede ser negativo.').nullable(),
      }),
    )
    .min(1, 'Elegí al menos una cuota.')
    .max(MAXIMO_CUOTAS, `Pagá hasta ${MAXIMO_CUOTAS} juntas.`),
});
export type PagarVariosEntrada = z.infer<typeof pagarVariosSchema>;

export interface CuotaElegida {
  id: number;
  numero: string;
  vence: string | null;
  pendiente: number;
}

/** Lo que sale de la cuenta: las cuotas más el interés. */
export function totalPago(filas: { monto: string; mora: string }[]): { cuotas: number; mora: number; total: number } {
  const cuotas = filas.reduce((s, f) => s + (aNumero(f.monto) ?? 0), 0);
  const mora = filas.reduce((s, f) => s + (aNumero(f.mora) ?? 0), 0);
  return { cuotas, mora, total: cuotas + mora };
}
