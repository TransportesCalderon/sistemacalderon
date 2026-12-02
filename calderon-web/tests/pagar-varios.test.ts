import { describe, expect, it } from 'vitest';
import { aNumero, pagarVariosSchema, totalPago } from '@/modules/finanzas/domain/pagar-varios';

describe('pagar varias cuotas (migración 403)', () => {
  it('lee montos con puntos de miles y coma decimal', () => {
    expect(aNumero('1.234.567')).toBe(1234567);
    expect(aNumero('1234567,5')).toBe(1234567.5);
    expect(aNumero(' ')).toBeNull();
    expect(aNumero('abc')).toBeNull();
  });
  it('suma cuotas e interés', () => {
    expect(totalPago([{ monto: '100.000', mora: '5.000' }, { monto: '200000', mora: '' }])).toEqual({ cuotas: 300000, mora: 5000, total: 305000 });
  });
  it('pide al menos una cuota con monto', () => {
    expect(pagarVariosSchema.safeParse({ cuentaDineroId: 1, fecha: '2026-12-02', cuotas: [] }).success).toBe(false);
    expect(pagarVariosSchema.safeParse({ cuentaDineroId: 1, fecha: '2026-12-02', cuotas: [{ gastoId: 3, monto: 0, mora: null }] }).success).toBe(false);
    expect(pagarVariosSchema.safeParse({ cuentaDineroId: 1, fecha: '2026-12-02', cuotas: [{ gastoId: 3, monto: 10, mora: 2 }] }).success).toBe(true);
  });
});
