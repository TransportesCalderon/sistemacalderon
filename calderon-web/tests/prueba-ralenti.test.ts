import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsearPruebasRalenti } from '@/modules/combustible/domain/prueba-ralenti';

describe('pruebas de ralentí por camión (migración 455)', () => {
  it('lee las pruebas, el promedio y los cierres que cambiarían', () => {
    const d = parsearPruebasRalenti({
      puede_cargar: true,
      promedio: { camiones: 1, medido_l_h: 1.84, telemetria_l_h: 1.1, diferencia_l_h: 0.74 },
      camiones: [
        { camion_id: 1, patente: 'ZZ001AA', prueba: { id: 5, medido_l_h: 1.84, telemetria_l_h: 1.1, diferencia_l_h: 0.74, fecha: '2026-12-09', aplica_desde: '2026-12-10' } },
        { camion_id: 2, patente: 'ZZ002BB', prueba: null },
      ],
      pruebas: [{ id: 5, camion_id: 1, patente: 'ZZ001AA', fecha: '2026-12-09', minutos: 60, litros_medidos: 1.84, litros_telemetria: 1.1, medido_l_h: 1.84, telemetria_l_h: 1.1, diferencia_l_h: 0.74, aplica_desde: '2026-12-10', estado: 'vigente' }],
      cierres_aprobados: [{ cierre_id: 8, numero: 'CV-ZZ8', patente: 'ZZ001AA', chofer: 'ZZ', llegada: '2026-11-20', horas_ralenti: 20, descontado_l: 11.7, descontaria_l: 0, de_menos_l: 11.7 }],
    });
    expect(d.puedeCargar).toBe(true);
    expect(d.promedio?.diferenciaLH).toBe(0.74);
    expect(d.camiones[0]?.prueba?.diferenciaLH).toBe(0.74);
    expect(d.camiones[1]?.prueba).toBeNull();
    expect(d.pruebas[0]?.vigente).toBe(true);
    expect(d.cierresAprobados[0]).toMatchObject({ numero: 'CV-ZZ8', deMenosL: 11.7, descontariaL: 0 });
  });
  it('sin datos no inventa', () => {
    expect(parsearPruebasRalenti(null)).toEqual({ puedeCargar: false, promedio: null, camiones: [], pruebas: [], cierresAprobados: [] });
  });
  it('está en la pantalla de Ralentí, en su pestaña', () => {
    const p = readFileSync('src/modules/combustible/components/ralenti/ralenti-pantalla.tsx', 'utf8');
    expect(p).toContain("texto: 'Pruebas por camión'");
    expect(p).toContain('<PruebasRalenti />');
  });
});
