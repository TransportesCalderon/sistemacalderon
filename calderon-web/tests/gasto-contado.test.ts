import { describe, expect, it } from 'vitest';
import { gastoSchema } from '@/modules/finanzas/domain/finanzas.schemas';

const base = {
  id: null,
  version: null,
  fecha: '2026-12-01',
  vence: null,
  proveedorId: null,
  proveedorNombre: 'Ferretería',
  tipoDocumento: 'sin_documento' as const,
  numeroDocumento: '',
  descripcion: 'Tornillos',
  cuentaId: 5,
  camionId: null,
  moneda: 'CLP',
  neto: '',
  exento: '',
  total: '25000',
};

describe('gasto al contado (migración 406)', () => {
  it('cuenta corriente: sin pago', () => {
    expect(gastoSchema.safeParse(base).success).toBe(true);
    expect(gastoSchema.safeParse({ ...base, pago: null }).success).toBe(true);
  });
  it('contado: pide con qué se pagó', () => {
    expect(gastoSchema.safeParse({ ...base, pago: { cuentaDineroId: 0, monto: null } }).success).toBe(false);
    expect(gastoSchema.safeParse({ ...base, pago: { cuentaDineroId: 3, monto: null } }).success).toBe(true);
  });
});
