import { z } from 'zod';

/**
 * Migración 401 · Facturar en pesos chilenos (ops.fn_ven_moneda_factura). La prefactura arranca en dólares y se pasa a
 * pesos (o de vuelta) a mano. La base hace la cuenta: en pesos, el precio en dólares se pasa con el dólar de hoy y al
 * emitir se recalcula con el de la fecha de la factura; lo pactado en pesos en la operación va tal cual.
 */
export const MONEDAS_FACTURA = ['USD', 'CLP'] as const;
export type MonedaFactura = (typeof MONEDAS_FACTURA)[number];

export const ETIQUETA_MONEDA_FACTURA: Record<MonedaFactura, string> = {
  USD: 'Dólares',
  CLP: 'Pesos chilenos',
};

export const monedaFacturaSchema = z.object({
  id: z.number().int().positive(),
  version: z.number().int().positive(),
  moneda: z.enum(MONEDAS_FACTURA),
});
export type MonedaFacturaEntrada = z.infer<typeof monedaFacturaSchema>;

export const esMonedaFactura = (v: unknown): v is MonedaFactura => MONEDAS_FACTURA.some((m) => m === v);

/** Lo que se explica debajo del selector. */
export function notaMonedaFactura(moneda: string): string {
  return moneda === 'CLP'
    ? 'En pesos: los precios en dólares se muestran con el dólar de hoy y al emitir se pasan con el dólar de la fecha de la factura. Lo que escribas en pesos queda tal cual.'
    : 'En dólares, como siempre. Si el cliente paga en pesos chilenos, pasala a pesos antes de emitirla.';
}
