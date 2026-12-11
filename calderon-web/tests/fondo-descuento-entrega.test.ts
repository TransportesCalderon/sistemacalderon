import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { descuentoEntregaSchema, parsearDescuentosEntrega } from '@/modules/chofer/domain/fondo-al-costo';

describe('fondos: «Descontar otro monto en la liquidación» (migración 464)', () => {
  it('lee por entrega si tiene monto propio y cuánto sería con el valor de Gerencia', () => {
    const m = parsearDescuentosEntrega([
      { movimiento_id: 412, marcada: true, monto_fijo: 235349, descuento: 235349, gerencia: 500000, moneda_base: 'CLP' },
      { movimiento_id: 603, marcada: true, monto_fijo: null, descuento: 261201, gerencia: 537500, moneda_base: 'CLP' },
      { movimiento_id: 700, marcada: false, monto_fijo: null, descuento: 125000, gerencia: 125000, moneda_base: 'CLP' },
    ]);
    expect(m.get(412)).toMatchObject({ marcada: true, montoFijo: 235349, descuento: 235349, gerencia: 500000 });
    expect(m.get(603)?.montoFijo).toBeNull();
    expect(m.get(700)?.marcada).toBe(false);
    expect(parsearDescuentosEntrega(null).size).toBe(0);
  });
  it('el monto se escribe con puntos de miles; para volver al valor de Gerencia no hace falta', () => {
    expect(descuentoEntregaSchema.parse({ movimientoId: 1, marcar: true, monto: '253.000' }).monto).toBe(253000);
    expect(descuentoEntregaSchema.parse({ movimientoId: 1, marcar: false, monto: null }).monto).toBeNull();
    expect(descuentoEntregaSchema.safeParse({ movimientoId: 1, marcar: true, monto: 'abc' }).success).toBe(false);
  });
  it('el esquema vive en domain (los archivos de acciones solo exportan funciones) y la pantalla tiene el botón', () => {
    expect(readFileSync('src/modules/chofer/actions/chofer.actions.ts', 'utf8')).toContain("from '../domain/fondo-al-costo'");
    const p = readFileSync('src/modules/chofer/components/fondos-pantalla.tsx', 'utf8');
    expect(p).toContain('Descontar otro monto en la liquidación');
    expect(p).toContain('Volver al valor de Gerencia');
  });
});
