import { describe, expect, it } from 'vitest';
import { parsearMayorProveedor, periodoMayor, textoRemitosSinFactura } from '@/modules/finanzas/domain/mayor-proveedor';

const crudo = {
  proveedor_id: 77, proveedor: 'ZZ Estación SA', moneda: 'ARS', desde: '2026-10-01', hasta: '2026-12-03', con_remitos: true,
  saldo_anterior: 1000, debe: 6162961.54, haber: 4000000, saldo_final: 2163961.54,
  remitos: { cantidad: 3, importe: 3000, sin_factura: 1, sin_factura_importe: 783352.25 },
  movimientos: [
    { tipo: 'remito', id: 90005, fecha: '2026-11-15', numero: '1-25374', detalle: 'ZZ · GCSC92 · 300,25 L', debe: 0, haber: 0, importe: 783352.25, gasto_id: null, factura: null, saldo: 1000 },
    { tipo: 'remito', id: 90001, fecha: '2026-11-11', numero: 'Carga 90001', detalle: 'ZZ', debe: 0, haber: 0, importe: 1, gasto_id: 5134, factura: 'GA-005134', factura_documento: '0102-348', saldo: 1000 },
    { tipo: 'factura', id: 5134, fecha: '2026-11-18', numero: 'GA-005134', detalle: '0102-348 · ZZ', debe: 6162961.54, haber: 0, saldo: 6163961.54, vence: '2026-11-18', pendiente: 2162961.54, gasto_id: 5134, remitos: 4 },
    { tipo: 'pago', id: 1854, fecha: '2026-11-18', numero: 'MV-001854', detalle: 'Pago de GA-005134', debe: 0, haber: 4000000, saldo: 2163961.54, cuenta: 'ZZ Vita', gasto_id: 5134 },
    { tipo: 'inventado', id: 1 },
  ],
};

describe('migración 435: con remitos, los remitos suman', () => {
  it('lee el renglón de remitos facturados, si los remitos suman y el saldo solo de facturas', () => {
    const m = parsearMayorProveedor({
      ...crudo,
      remitos_suman: true,
      saldo_facturas: 2162961.54,
      movimientos: [
        { tipo: 'remito', id: 90001, fecha: '2026-11-11', numero: 'Carga 90001', detalle: 'ZZ', debe: 1305804.5, haber: 0, importe: 1305804.5, gasto_id: 5134, factura: 'GA-005134', saldo: 1305804.5 },
        { tipo: 'factura', id: 5134, fecha: '2026-11-18', numero: 'GA-005134', detalle: 'ZZ', debe: 6162961.54, haber: 0, saldo: 7468766.04, gasto_id: 5134, remitos: 1 },
        { tipo: 'remitos_facturados', id: 5134, fecha: '2026-11-18', numero: 'GA-005134', detalle: '1 remito que entra en la factura ZZ', debe: 0, haber: 1305804.5, saldo: 6162961.54, gasto_id: 5134, remitos: 1 },
      ],
    });
    expect(m.remitosSuman).toBe(true);
    expect(m.saldoFacturas).toBe(2162961.54);
    expect(m.movimientos.map((x) => x.tipo)).toEqual(['remito', 'factura', 'remitos_facturados']);
    expect(m.movimientos[2]).toMatchObject({ haber: 1305804.5, remitos: 1, gastoId: 5134 });
    // el remito y su factura: la factura suma su total y descuenta el remito
    expect(m.movimientos[0]!.debe + m.movimientos[1]!.debe - m.movimientos[2]!.haber).toBeCloseTo(6162961.54, 2);
  });

  it('sin el dato (base sin la 435), los remitos no suman', () => {
    const m = parsearMayorProveedor(crudo);
    expect(m.remitosSuman).toBe(false);
    expect(m.saldoFacturas).toBeNull();
  });
});

describe('migración 417: movimientos del proveedor por fecha', () => {
  it('lee saldo anterior, totales, renglones y remitos; descarta lo que no conoce', () => {
    const m = parsearMayorProveedor(crudo);
    expect(m).toMatchObject({ proveedorId: 77, moneda: 'ARS', conRemitos: true, saldoAnterior: 1000, debe: 6162961.54, haber: 4000000, saldoFinal: 2163961.54 });
    expect(m.remitos).toEqual({ cantidad: 3, importe: 3000, sinFactura: 1, sinFacturaImporte: 783352.25 });
    expect(m.movimientos).toHaveLength(4);
    expect(m.movimientos[0]).toMatchObject({ tipo: 'remito', importe: 783352.25, factura: null, gastoId: null });
    expect(m.movimientos[1]).toMatchObject({ factura: 'GA-005134', facturaDocumento: '0102-348', gastoId: 5134 });
    expect(m.movimientos[2]).toMatchObject({ tipo: 'factura', remitos: 4, pendiente: 2162961.54, vence: '2026-11-18' });
    expect(m.movimientos[3]).toMatchObject({ tipo: 'pago', cuenta: 'ZZ Vita', haber: 4000000, pendiente: null });
  });

  it('el saldo final es el anterior más el debe menos el haber', () => {
    const m = parsearMayorProveedor(crudo);
    expect(m.saldoAnterior + m.debe - m.haber).toBeCloseTo(m.saldoFinal, 2);
  });

  it('sin datos no se rompe', () => {
    const m = parsearMayorProveedor(null);
    expect(m.movimientos).toEqual([]);
    expect(m.conRemitos).toBe(false);
  });

  it('los períodos rápidos', () => {
    expect(periodoMayor('2026-12-03', 'tres_meses')).toEqual({ desde: '2026-10-01', hasta: '2026-12-03' });
    expect(periodoMayor('2026-12-03', 'mes')).toEqual({ desde: '2026-12-01', hasta: '2026-12-03' });
    expect(periodoMayor('2026-12-03', 'mes_anterior')).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(periodoMayor('2026-12-03', 'anio')).toEqual({ desde: '2026-01-01', hasta: '2026-12-03' });
    // cruza el año
    expect(periodoMayor('2027-01-15', 'tres_meses')).toEqual({ desde: '2026-11-01', hasta: '2027-01-15' });
    expect(periodoMayor('2027-03-10', 'mes_anterior')).toEqual({ desde: '2027-02-01', hasta: '2027-02-28' });
  });

  it('el texto de los remitos sin factura', () => {
    const f = (n: number) => `$ ${n}`;
    expect(textoRemitosSinFactura({ cantidad: 2, importe: 5, sinFactura: 0, sinFacturaImporte: 0 }, f)).toBe('');
    expect(textoRemitosSinFactura({ cantidad: 2, importe: 5, sinFactura: 1, sinFacturaImporte: 5 }, f)).toBe('1 remito sin factura por $ 5');
    expect(textoRemitosSinFactura({ cantidad: 2, importe: 5, sinFactura: 2, sinFacturaImporte: 5 }, f)).toBe('2 remitos sin factura por $ 5');
  });
});
