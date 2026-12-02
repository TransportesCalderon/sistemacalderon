import { describe, expect, it } from 'vitest';
import { aMes, mesDevengadoSchema, mesTexto, mesValido, parsearRevisarDevengado } from '@/modules/finanzas/domain/devengado';

describe('resultado por lo devengado (migración 408)', () => {
  it('maneja meses', () => {
    expect(aMes('2026-11-01')).toBe('2026-11');
    expect(mesTexto('2026-11')).toBe('11/2026');
    expect(mesValido('2026-11', '2026-12-03')).toBe(true);
    expect(mesValido('2027-01', '2026-12-03')).toBe(false);
    expect(mesValido('', '2026-12-03')).toBe(true);
  });
  it('valida el mes', () => {
    expect(mesDevengadoSchema.safeParse({ tipo: 'gasto', id: 3, mes: '2026-11' }).success).toBe(true);
    expect(mesDevengadoSchema.parse({ tipo: 'gasto', id: 3, mes: '' }).mes).toBeNull();
    expect(mesDevengadoSchema.safeParse({ tipo: 'gasto', id: 3, mes: '11/2026' }).success).toBe(false);
  });
  it('lee lo que devuelve la base', () => {
    const r = parsearRevisarDevengado({
      movimientos: [{ id: 1, numero: 'MV-1', fecha: '2026-12-02', tipo: 'egreso', monto: '100', moneda: 'CLP', candidatos: [{ id: 9, numero: 'GA-9', saldo: '100' }] }],
      gastos: [{ id: 2, numero: 'GA-2', fecha: '2026-12-01', total: 50, devengado: '2026-11-01' }],
    });
    expect(r.movimientos[0]!.candidatos[0]!.saldo).toBe(100);
    expect(r.gastos[0]!.devengado).toBe('2026-11-01');
  });
});
