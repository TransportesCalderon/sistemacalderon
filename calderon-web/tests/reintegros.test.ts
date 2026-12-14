import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pagarReintegroSchema, parsearReintegros, pedirReintegroSchema, reintegrosParaMi } from '@/modules/finanzas/domain/reintegros';

const base = {
  puedo_pedir: true,
  puedo_resolver: true,
  puedo_pagar: true,
  moneda_base: 'CLP',
  tipos: [{ codigo: 'repuestos', nombre: 'Repuestos' }],
  monedas: ['CLP', 'ARS'],
  camiones: [{ id: 1, patente: 'RLWB45' }],
  reintegros: [
    { id: 1, numero: 'RI-000001', estado: 'pedido', mio: false, solicitante: 'Jefe de taller', tipo: 'Repuestos', camion: 'RLWB45', moneda: 'CLP', importe: 45000, detalle: 'Correa' },
    { id: 2, numero: 'RI-000002', estado: 'pedido', mio: true, solicitante: 'Yo', tipo: 'Peajes', camion: null, moneda: 'ARS', importe: 12000, detalle: 'Peaje' },
    { id: 3, numero: 'RI-000003', estado: 'aprobado', mio: false, solicitante: 'Operaciones', tipo: 'Otro', camion: null, moneda: 'CLP', importe: 9000, detalle: 'Trámite' },
    { id: 4, numero: 'RI-000004', estado: 'algo_nuevo', mio: true, solicitante: 'Yo', tipo: 'Otro', camion: null, moneda: 'CLP', importe: 1, detalle: 'x' },
  ],
};

describe('reintegros de gastos (migración 468)', () => {
  it('lee la lista y lo que puede hacer quien mira', () => {
    const d = parsearReintegros(base);
    expect(d.puedoPedir && d.puedoResolver && d.puedoPagar).toBe(true);
    expect(d.reintegros[0]).toMatchObject({ numero: 'RI-000001', estado: 'pedido', camion: 'RLWB45', importe: 45000 });
    expect(d.reintegros[3]?.estado).toBe('pedido');
    expect(parsearReintegros(null).reintegros).toEqual([]);
  });
  it('Gerencia aprueba los de otros (nunca los propios) y transfiere los aprobados', () => {
    const m = reintegrosParaMi(parsearReintegros(base));
    expect(m.porAprobar.map((r) => r.id)).toEqual([1]);
    expect(m.porTransferir.map((r) => r.id)).toEqual([3]);
    const sinRol = reintegrosParaMi(parsearReintegros({ ...base, puedo_resolver: false, puedo_pagar: false }));
    expect(sinRol.porAprobar).toEqual([]);
    expect(sinRol.porTransferir).toEqual([]);
  });
  it('el importe se escribe con puntos de miles y la foto es obligatoria', () => {
    const ok = { fecha: '2026-12-10', tipo: 'repuestos', camionId: 1, general: false, moneda: 'CLP', importe: '45.000', detalle: 'Correa', comprobante: 'oficina/reintegros/a.jpg', hash: null, nombreArchivo: null };
    expect(pedirReintegroSchema.parse(ok).importe).toBe(45000);
    expect(pedirReintegroSchema.safeParse({ ...ok, comprobante: '' }).success).toBe(false);
    expect(pagarReintegroSchema.parse({ id: 1, fecha: '2026-12-11', cuentaId: 2, montoCuenta: '19.500' }).montoCuenta).toBe(19500);
    expect(pagarReintegroSchema.parse({ id: 1, fecha: '2026-12-11', cuentaId: 2, montoCuenta: null }).montoCuenta).toBeNull();
  });
  it('está en «Hoy» y los esquemas viven en domain', () => {
    expect(readFileSync('src/modules/hoy/components/hoy-pantalla.tsx', 'utf8')).toContain('<ReintegrosEnHoy />');
    expect(readFileSync('src/modules/finanzas/actions/reintegros.actions.ts', 'utf8')).not.toContain('z.object');
  });
  it('Iris lee el comprobante también para la oficina y, si no puede, el pedido sigue a mano', () => {
    expect(readFileSync('src/modules/ia/ia.actions.ts', 'utf8')).toContain("permiso: ['chofer.mis_gastos:editar', 'inicio.hoy:ver']");
    expect(readFileSync('src/modules/finanzas/components/reintegros.tsx', 'utf8')).toContain('el reintegro se pide igual');
  });
});
