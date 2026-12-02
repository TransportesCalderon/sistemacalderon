import { describe, expect, it } from 'vitest';
import { esMonedaFactura, monedaFacturaSchema, notaMonedaFactura } from '@/modules/ventas/domain/moneda-factura';

describe('moneda de la factura (migración 401)', () => {
  it('acepta dólares y pesos chilenos', () => {
    expect(monedaFacturaSchema.safeParse({ id: 5, version: 3, moneda: 'CLP' }).success).toBe(true);
    expect(monedaFacturaSchema.safeParse({ id: 5, version: 3, moneda: 'USD' }).success).toBe(true);
  });
  it('rechaza otra moneda o sin versión', () => {
    expect(monedaFacturaSchema.safeParse({ id: 5, version: 3, moneda: 'ARS' }).success).toBe(false);
    expect(monedaFacturaSchema.safeParse({ id: 5, moneda: 'CLP' }).success).toBe(false);
  });
  it('reconoce la moneda', () => {
    expect(esMonedaFactura('CLP')).toBe(true);
    expect(esMonedaFactura('clp')).toBe(false);
  });
  it('explica qué pasa en pesos', () => {
    expect(notaMonedaFactura('CLP')).toContain('dólar de la fecha de la factura');
    expect(notaMonedaFactura('USD')).toContain('pasala a pesos');
  });
});
