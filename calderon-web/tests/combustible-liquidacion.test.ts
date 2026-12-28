import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { moverMes, parsearCombustibleDeLiquidacion } from '@/modules/liquidacion/domain/combustible-liquidacion';

describe('combustible a descontar por viaje (migración 452)', () => {
  it('lee los cierres de la liquidación', () => {
    const d = parsearCombustibleDeLiquidacion({
      periodo: '2026-12-01',
      se_puede_cambiar: true,
      cierres: [{ id: 63, numero: 'CV-000063', litros: 31.73, importe: 48229.6, periodo_original: '2026-11-01', pasado: true, motivo: 'El viaje se liquida en diciembre' }],
    });
    expect(d.sePuedeCambiar).toBe(true);
    expect(d.cierres[0]).toMatchObject({ id: 63, numero: 'CV-000063', litros: 31.73, pasado: true, periodoOriginal: '2026-11-01' });
  });
  it('cada cierre trae el precio real con el que se valoriza y de dónde sale (28/12/2026)', () => {
    const d = parsearCombustibleDeLiquidacion({
      periodo: '2026-12-01',
      se_puede_cambiar: true,
      cierres: [
        { id: 797, numero: 'CV-000797', litros: 110.82, importe: 166882.73, precio: 1505.89, costo: { precio: 1505.89, fuente: 'cargas', texto: 'Costo real: 1.505,89 por litro · 3 cargas del viaje' } },
        { id: 63, numero: 'CV-000063', litros: 31.73, importe: 48229.6 },
      ],
    });
    expect(d.cierres[0]).toMatchObject({ importe: 166882.73, precio: 1505.89, precioDetalle: 'Costo real: 1.505,89 por litro · 3 cargas del viaje' });
    expect(d.cierres[1]).toMatchObject({ precio: null, precioDetalle: null });
    expect(readFileSync('src/modules/liquidacion/components/combustible-de-liquidacion.tsx', 'utf8')).toContain('c.precioDetalle');
  });
  it('sin datos no inventa', () => {
    expect(parsearCombustibleDeLiquidacion(null)).toEqual({ periodo: '', sePuedeCambiar: false, cierres: [] });
  });
  it('el período siguiente y el anterior, también en el cambio de año', () => {
    expect(moverMes('2026-11-01', 1)).toBe('2026-12-01');
    expect(moverMes('2026-12-01', 1)).toBe('2027-01-01');
    expect(moverMes('2027-01-01', -1)).toBe('2026-12-01');
  });
  it('está en el paso 3 de la liquidación', () => {
    expect(readFileSync('src/modules/liquidacion/components/pasos-liquidacion.tsx', 'utf8')).toContain('<CombustibleDeLiquidacion liquidacionId={l.id} periodo={l.periodo} />');
  });
  it('el exceso de ralentí también se pasa a otra liquidación (migración 465) y, si la base no contesta, se dice', () => {
    expect(readFileSync('src/modules/liquidacion/components/pasos-liquidacion.tsx', 'utf8')).toContain('<RalentiDeLiquidacion liquidacionId={l.id} periodo={l.periodo} />');
    const c = readFileSync('src/modules/liquidacion/components/combustible-de-liquidacion.tsx', 'utf8');
    expect(c).toContain('useRalentiDeLiquidacion');
    expect(c).toContain('no se pudo leer para pasarlo a otra liquidación');
    const d = parsearCombustibleDeLiquidacion({ periodo: '2026-11-01', se_puede_cambiar: true, cierres: [{ id: 15, numero: 'CR-000015 (11/2026)', litros: 2.81, importe: 4303, periodo_original: '2026-11-01', pasado: false, motivo: null }] });
    expect(d.cierres[0]).toMatchObject({ id: 15, litros: 2.81, importe: 4303, pasado: false });
  });
  it('el bono dice cuánto de los otros descuentos es fondos por rendir, para no descontarlo dos veces (migración 469)', () => {
    const p = readFileSync('src/modules/liquidacion/components/pasos-liquidacion.tsx', 'utf8');
    expect(p).toContain("['fondoDescontado', 'de eso, fondos por rendir']");
    expect(p).toContain('+ Fondos por rendir que ya descontó el bono');
    expect(readFileSync('src/modules/liquidacion/repositories/liquidacion.repository.ts', 'utf8')).toContain('fondo_descontado: b.fondoDescontado');
    expect(readFileSync('src/modules/liquidacion/domain/bonos-pdf.ts', 'utf8')).toContain('fondoDescontado: Number(d.fondo_descontado ?? 0)');
  });
});
