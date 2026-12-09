import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { arsEnClp, enMiles, parsearValoresGerencia } from '@/modules/liquidacion/domain/valores-gerencia';

describe('valores que fija Gerencia (migración 449)', () => {
  it('lee lo que devuelve la base', () => {
    const v = parsearValoresGerencia({ periodo: '2026-11-01', rige_desde: '2026-11-01', combustible_clp_por_litro: 1520, clp_por_1000_ars: 1250, cargado_por: null, puede_cambiar: true, en_borrador: 23 });
    expect(v).toMatchObject({ combustibleClpPorLitro: 1520, clpPor1000Ars: 1250, puedeCambiar: true, enBorrador: 23, rigeDesde: '2026-11-01' });
  });
  it('sin valores cargados no inventa', () => {
    const v = parsearValoresGerencia({ periodo: '2026-09-01', rige_desde: null, combustible_clp_por_litro: null, clp_por_1000_ars: null });
    expect(v.combustibleClpPorLitro).toBeNull();
    expect(v.clpPor1000Ars).toBeNull();
    expect(v.puedeCambiar).toBe(false);
    expect(arsEnClp(1000, v.clpPor1000Ars)).toBeNull();
  });
  it('cada ARS 1.000 son CLP 1.250', () => {
    expect(arsEnClp(1000, 1250)).toBe(1250);
    expect(arsEnClp(252876.01, 1250)).toBe(316095.01);
    expect(enMiles(1520)).toBe('1.520');
  });
  it('la pantalla de liquidaciones los muestra y la web no decide quién los cambia', () => {
    expect(readFileSync('src/modules/liquidacion/components/liquidaciones-pantalla.tsx', 'utf8')).toContain('<ValoresGerencia periodo={periodo} />');
    const c = readFileSync('src/modules/liquidacion/components/valores-gerencia.tsx', 'utf8');
    expect(c).toContain('data.puedeCambiar');
    expect(c).not.toContain('useCan(');
  });
});
