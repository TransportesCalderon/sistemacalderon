import { describe, expect, it } from 'vitest';
import {
  anularVentaActivoSchema,
  montoFactura,
  parsearActivosVenta,
  parsearVentaHecha,
  unidadesPorTipo,
  ventaActivoSchema,
  ventasPorFactura,
} from '@/modules/ventas/domain/venta-activo';

// Migración 400 · Venta de activos

/** Lo que devuelve fin.fn_activos_venta, con los nombres de la base. */
const crudo = {
  puede: true,
  hoy: '2026-12-02',
  unidades: [
    { tipo: 'semi', id: 801, nombre: 'Semirremolque ZZS001', detalle: 'refrigerado', traba: null, con_compra: false },
    { tipo: 'camion', id: 8, nombre: 'Tractor ZZ0001', detalle: 'Volvo FH 540', traba: null, con_compra: false },
    { tipo: 'camion', id: 28, nombre: 'Tractor ZZ0002', detalle: 'leasing', traba: 'Está en leasing', con_compra: false },
    { tipo: 'vehiculo', id: 38, nombre: 'ZZ Camioneta', detalle: 'comprado el 01/06/2026', traba: null, con_compra: true },
  ],
  compradores: [{ id: 35, nombre: 'ZZ Cliente', fiscal: '76.111.222-3' }],
  ventas: [
    { id: 2, factura_id: 167, factura: 'PF-000134', tipo: 'camion', unidad: 'Tractor ZZ0001', fecha: '2026-12-01', moneda: 'CLP', precio: 45000000, iva: 0, comprador: 'ZZ Sur', estado: 'vigente', motivo: null, factura_estado: 'emitida', saldo: 45000000 },
    { id: 1, factura_id: 166, factura: 'ZZ-A1', tipo: 'semi', unidad: 'Semirremolque ZZS001', fecha: '2026-11-19', moneda: 'USD', precio: 11900, iva: 1900, comprador: 'ZZ Cliente', estado: 'anulada', motivo: 'se cayó', factura_estado: 'anulada', saldo: 0 },
  ],
};

describe('lo que se puede vender', () => {
  const d = parsearActivosVenta(crudo);

  it('lee las unidades, los compradores y las ventas', () => {
    expect(d.puede).toBe(true);
    expect(d.unidades).toHaveLength(4);
    expect(d.unidades[2]).toEqual({ tipo: 'camion', id: 28, nombre: 'Tractor ZZ0002', detalle: 'leasing', traba: 'Está en leasing', conCompra: false });
    expect(d.compradores[0]).toEqual({ id: 35, nombre: 'ZZ Cliente', fiscal: '76.111.222-3' });
    expect(d.ventas[0]).toMatchObject({ id: 2, facturaId: 167, moneda: 'CLP', precio: 45000000, estado: 'vigente', saldo: 45000000 });
    expect(d.ventas[1]).toMatchObject({ estado: 'anulada', motivo: 'se cayó', iva: 1900 });
  });

  it('agrupa por tipo en orden: tractores, semis, generadores, vehículos', () => {
    expect(unidadesPorTipo(d.unidades).map((g) => [g.tipo, g.unidades.length])).toEqual([
      ['camion', 2],
      ['semi', 1],
      ['vehiculo', 1],
    ]);
  });

  it('marca cada factura con su venta', () => {
    const m = ventasPorFactura(d);
    expect(m.get(167)?.unidad).toBe('Tractor ZZ0001');
    expect(m.get(166)?.estado).toBe('anulada');
    expect(m.has(1)).toBe(false);
    expect(ventasPorFactura(null).size).toBe(0);
  });

  it('con datos vacíos no se cae', () => {
    expect(parsearActivosVenta(null)).toEqual({ puede: false, hoy: '', unidades: [], compradores: [], ventas: [] });
  });

  it('el total va en la moneda de la factura', () => {
    expect(montoFactura(45000000, 'CLP')).toBe('$ 45.000.000');
    expect(montoFactura(11900, 'USD')).toBe('US$ 11.900,00');
    expect(montoFactura(10, '')).toBe('US$ 10,00');
  });

  it('lee lo que contesta la base', () => {
    expect(parsearVentaHecha({ venta_id: 2, factura_id: 167, factura: 'PF-000134', resumen: 'Tractor vendido', avisos: ['Falta el número'] })).toEqual({
      ventaId: 2,
      facturaId: 167,
      factura: 'PF-000134',
      resumen: 'Tractor vendido',
      avisos: ['Falta el número'],
    });
  });
});

describe('el formulario', () => {
  const base = {
    tipo: 'camion' as const,
    unidadId: 8,
    clienteId: 35,
    compradorNuevo: null,
    fecha: '2026-12-01',
    vence: null,
    moneda: 'CLP' as const,
    precio: '45.000.000',
    iva: '',
    numeroFiscal: '',
    observacion: '',
  };

  it('acepta los montos escritos con puntos', () => {
    const r = ventaActivoSchema.safeParse(base);
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ precio: 45000000, iva: null, numeroFiscal: null, observacion: null });
  });

  it('pide la unidad, el precio y el comprador', () => {
    const r = ventaActivoSchema.safeParse({ ...base, unidadId: 0, precio: '', clienteId: null });
    expect(r.success).toBe(false);
    const campos = new Set(r.error?.issues.map((i) => i.path.join('.')));
    expect(campos.has('unidadId')).toBe(true);
    expect(campos.has('precio')).toBe(true);
  });

  it('un comprador nuevo necesita la razón social', () => {
    const nuevo = { razonSocial: 'ZZ Transportes del Sur SpA', identificadorFiscal: '76.111.222-3', pais: 'CL' };
    expect(ventaActivoSchema.safeParse({ ...base, clienteId: null, compradorNuevo: nuevo }).success).toBe(true);
    const r = ventaActivoSchema.safeParse({ ...base, clienteId: null, compradorNuevo: { ...nuevo, razonSocial: '' } });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['clienteId']);
  });

  it('para anular pide el motivo', () => {
    expect(anularVentaActivoSchema.safeParse({ id: 2, motivo: ' ' }).success).toBe(false);
    expect(anularVentaActivoSchema.safeParse({ id: 2, motivo: 'se cayó la venta' }).success).toBe(true);
  });
});
