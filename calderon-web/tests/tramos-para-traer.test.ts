import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsearTramosParaTraer } from '@/modules/liquidacion/domain/tramos-para-traer';
import { traerTramoSchema } from '@/modules/liquidacion/domain/liquidacion.schemas';

describe('traer a esta liquidación un tramo del mes siguiente (migración 467)', () => {
  it('lee los que se pueden traer y los ya traídos', () => {
    const d = parsearTramosParaTraer({
      corte: '2026-11-26',
      se_puede_cambiar: true,
      siguientes: [{ tramo_id: 7003, operacion: 6317, tractor: 'RLWB45', recorrido: 'Aduana Global → BUENOS AIRES', desde: '2026-12-01', hasta: '2026-12-04' }],
      traidos: [{ tramo_id: 7002, operacion: 6306, tractor: 'RLWB45', recorrido: 'ENTRE RIOS → Base Operativa', desde: '2026-11-27', hasta: '2026-11-30', motivo: 'Se pagó con noviembre' }],
    });
    expect(d.sePuedeCambiar).toBe(true);
    expect(d.siguientes[0]).toMatchObject({ tramoId: 7003, operacion: 6317, motivo: null });
    expect(d.traidos[0]).toMatchObject({ tramoId: 7002, operacion: 6306, motivo: 'Se pagó con noviembre' });
  });
  it('sin datos no inventa', () => {
    expect(parsearTramosParaTraer(null)).toEqual({ corte: null, sePuedeCambiar: false, siguientes: [], traidos: [] });
  });
  it('para devolver no hace falta motivo (lo exige la base al traer)', () => {
    expect(traerTramoSchema.safeParse({ liquidacionId: 113, tramoId: 7002, traer: false, motivo: '' }).success).toBe(true);
  });
  it('está debajo de los tramos de la liquidación', () => {
    expect(readFileSync('src/modules/liquidacion/components/pasos-liquidacion.tsx', 'utf8')).toContain('<TramosDelMesSiguiente liquidacionId={l.id} />');
  });
});
