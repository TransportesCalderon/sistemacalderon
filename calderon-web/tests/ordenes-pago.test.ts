import { describe, expect, it } from 'vitest';
import { parsearOrdenesPago, totalesOrdenes } from '@/modules/finanzas/domain/ordenes-pago';

describe('órdenes de pago (migración 411)', () => {
  const ordenes = parsearOrdenesPago([
    { id: 1, numero: 'OP-1', fecha: '2026-12-01', estado: 'vigente', proveedor: 'BK', moneda: 'CLP', monto: '1167000', cuenta: 'Banco', cuenta_moneda: 'CLP', salio: '1167000', a_cuenta: 0, aplicaciones: [{ gasto_id: 9, numero: 'GA-9', monto: '15000', interes: true }] },
    { id: 2, numero: 'OP-2', fecha: '2026-12-01', estado: 'anulado', proveedor: 'BK', moneda: 'CLP', monto: 500 },
    { id: 3, numero: 'OP-3', fecha: '2026-12-02', estado: 'vigente', proveedor: 'RAEL', moneda: 'ARS', monto: 2275595, cuenta_moneda: 'CLP', salio: 1433038 },
  ]);
  it('lee las órdenes', () => {
    expect(ordenes[0]!.aplicaciones[0]!.interes).toBe(true);
    expect(ordenes[2]!.salio).toBe(1433038);
    expect(ordenes[1]!.aplicaciones).toEqual([]);
  });
  it('suma solo las vigentes, por moneda', () => {
    expect(totalesOrdenes(ordenes)).toEqual([
      { moneda: 'CLP', total: 1167000 },
      { moneda: 'ARS', total: 2275595 },
    ]);
  });
});
