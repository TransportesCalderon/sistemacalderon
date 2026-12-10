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
});
