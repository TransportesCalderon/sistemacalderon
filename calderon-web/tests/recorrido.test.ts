import { describe, expect, it } from 'vitest';
import { colorVelocidad, horasTexto, indiceEn, parsearRecorrido, posicionEn } from '@/modules/telemetria/domain/recorrido';

const r = parsearRecorrido({
  camion_id: 10,
  patente: 'GCSC96',
  puntos: [
    [1000, -33, -70, 0, true, true],
    [1100, -33.1, -70.1, 50, true, false],
    [1300, -33.3, -70.3, 80, true, false],
    ['x', 1, 2],
  ],
  resumen: { km: 295.9, litros: 169.1, litros_fuente: 'telemetria', ralenti_l: 1.3, ralenti_pct: 0.8 },
  paradas: [{ desde: '2026-12-27T12:00:00Z', hasta: '2026-12-27T13:00:00Z', minutos: 60, lat: -33, lng: -70, motor: true, ralenti_min: 60 }],
  cargas: [],
});

describe('recorrido', () => {
  it('lee los puntos y descarta los rotos', () => {
    expect(r.puntos).toHaveLength(3);
    expect(r.resumen.litros).toBe(169.1);
    expect(r.resumen.ralentiPct).toBe(0.8);
    expect(r.paradas[0]?.ralentiMin).toBe(60);
  });
  it('ubica el camión entre dos puntos', () => {
    expect(indiceEn(r.puntos, 999)).toBe(-1);
    expect(indiceEn(r.puntos, 1200)).toBe(1);
    const p = posicionEn(r.puntos, 1200)!;
    expect(p.lat).toBeCloseTo(-33.2, 5);
    expect(posicionEn(r.puntos, 5000)!.lat).toBe(-33.3);
  });
  it('colores y horas', () => {
    expect(colorVelocidad(0)).toBe('#9ca3af');
    expect(colorVelocidad(100)).toBe('#dc2626');
    expect(horasTexto(1.5)).toBe('1 h 30 min');
    expect(horasTexto(0.25)).toBe('15 min');
  });
});
