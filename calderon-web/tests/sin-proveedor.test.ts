import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { esSinProveedor, grupoSinProveedor, sinProveedor } from '@/modules/finanzas/domain/sin-proveedor';

describe('Cobros y pagos · sueldos y otros pagos sin proveedor', () => {
  const gastos = [
    { proveedor: 'ZZ Estación SA', descripcion: 'ZZ factura de gasoil' },
    { proveedor: null, descripcion: 'Sueldo · Administración · ZZ Persona · 12/2026' },
    { proveedor: null, descripcion: 'Saldos de sueldo de octubre de 2026 sin pagar' },
    { proveedor: '  ', descripcion: 'ZZ patente municipal' },
  ];

  it('toma solo lo que no es de ningún proveedor', () => {
    expect(esSinProveedor(gastos[0]!)).toBe(false);
    expect(sinProveedor(gastos).length).toBe(3);
  });

  it('separa los sueldos del resto', () => {
    expect(grupoSinProveedor(gastos[1]!)).toBe('Sueldos');
    expect(grupoSinProveedor(gastos[2]!)).toBe('Sueldos');
    expect(grupoSinProveedor(gastos[3]!)).toBe('Otros pagos sin proveedor');
  });

  it('el bloque va siempre a la vista, debajo de la cuenta de proveedores', () => {
    const pantalla = readFileSync('src/modules/finanzas/components/cobros-pagos-pantalla.tsx', 'utf8');
    expect(pantalla).toContain('<SinProveedorPorPagar />');
    expect(pantalla.indexOf('<CuentaProveedores />')).toBeLessThan(pantalla.indexOf('<SinProveedorPorPagar />'));
  });
});
