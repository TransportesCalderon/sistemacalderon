import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sueldosAPagar } from '@/modules/liquidacion/domain/sueldos-a-pagar';
import type { FilaLiquidacion } from '@/modules/liquidacion/domain/liquidacion.types';

const fila = (id: number, estado: FilaLiquidacion['estado'], aPagar: number | null): FilaLiquidacion => ({
  id, numero: `LQ-${id}`, choferId: id, chofer: `Chofer ${id}`, estado, remunerativo: 0, noRemunerativo: 0, descuentos: 0, neto: 0, avisos: 0, pagadaEn: null, conBono: true, aPagar,
});

describe('pestaña «Sueldos a pagar» (10/12/2026)', () => {
  it('lista solo las cerradas por transferir y suma el total', () => {
    const s = sueldosAPagar([fila(1, 'aprobada', 174318), fila(2, 'aprobada', 100000), fila(3, 'borrador', 50000), fila(4, 'pagada', 80000), fila(5, 'anulada', 1)]);
    expect(s.porPagar.map((l) => l.id)).toEqual([1, 2]);
    expect(s.total).toBe(274318);
    expect(s.pagados.map((l) => l.id)).toEqual([4]);
    expect(s.enPreparacion).toBe(1);
  });
  it('la transferencia se registra desde la pestaña, no desde la ficha', () => {
    const p = readFileSync('src/modules/liquidacion/components/liquidaciones-pantalla.tsx', 'utf8');
    expect(p).toContain("texto: 'Sueldos a pagar'");
    expect(p).not.toContain('usePagarLiquidacion()');
    expect(readFileSync('src/modules/liquidacion/components/sueldos-a-pagar.tsx', 'utf8')).toContain('usePagarLiquidacion()');
  });
});
