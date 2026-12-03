import { describe, expect, it } from 'vitest';
import { parsearCargasParecidas } from '@/modules/combustible/domain/orden-carga.types';

/** Migración 424 · Orden abierta cuyo tractor ya tiene la carga registrada a mano (OC-000039 y OC-000040, 25/11/2026). */
describe('carga ya registrada a mano para una orden', () => {
  it('lee la carga de cada orden', () => {
    const m = parsearCargasParecidas([
      {
        orden_id: 40,
        numero: 'OC-000040',
        carga_id: 167,
        fecha_hora: '2026-11-25T18:50:00-03:00',
        litros: 1053.97,
        estacion: 'Shell Lo Espejo',
        misma_estacion: true,
        medio_pago: 'tarjeta',
        importe: 1500000,
        moneda: 'CLP',
      },
      { orden_id: 39, numero: 'OC-000039', carga_id: 166, fecha_hora: '2026-11-25T20:36:00-03:00', litros: '1509.46', estacion: 'Shell San Antonio', misma_estacion: false },
    ]);
    expect(m.size).toBe(2);
    expect(m.get(40)).toEqual({
      ordenId: 40,
      numero: 'OC-000040',
      cargaId: 167,
      fechaHora: '2026-11-25T18:50:00-03:00',
      litros: 1053.97,
      estacion: 'Shell Lo Espejo',
      mismaEstacion: true,
      medioPago: 'tarjeta',
      importe: 1500000,
      moneda: 'CLP',
    });
    expect(m.get(39)?.litros).toBe(1509.46);
    expect(m.get(39)?.mismaEstacion).toBe(false);
    expect(m.get(39)?.medioPago).toBeNull();
  });

  it('sin datos no hay ninguna', () => {
    expect(parsearCargasParecidas(null).size).toBe(0);
    expect(parsearCargasParecidas({}).size).toBe(0);
  });
});
