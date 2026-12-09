import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clasesDeEntregas, esDePeriodoAbierto, parsearPeriodosFondo } from '@/modules/chofer/domain/fondo-periodos';

const crudo = {
  ultimo_cierre: '2026-11-01',
  periodos: [
    { periodo: '2026-12-01', cerrado: false, monedas: [{ moneda: 'ARS', entregado_viaje: 300000, extraordinario: 0, gastos: 0, devuelto: 0, subtotal: 300000, diferencia: 300000, cierre: null }], entregas: [{ id: 10, numero: 'FF-ZZ10', fecha: '2026-12-02', moneda: 'ARS', importe: 300000, clase: 'viaje' }], devoluciones: [] },
    {
      periodo: '2026-11-01',
      desde: '2026-10-26',
      hasta: '2026-11-25',
      cerrado: true,
      monedas: [{ moneda: 'ARS', entregado_viaje: 560000, extraordinario: 200000, gastos: 459479, gastos_cantidad: 1, por_revisar: 0, devuelto: 50000, subtotal: 100521, diferencia: 50521, cierre: 250521 }],
      entregas: [
        { id: 1, numero: 'FF-ZZ01', fecha: '2026-10-29', moneda: 'ARS', importe: 400000, detalle: 'ZZ viaje', clase: 'viaje' },
        { id: 4, numero: 'FF-ZZ04', fecha: '2026-11-11', moneda: 'ARS', importe: 200000, detalle: 'ZZ Adelanto', clase: 'extraordinario' },
      ],
      devoluciones: [{ id: 7, numero: 'FF-ZZ07', fecha: '2026-11-20', moneda: 'ARS', importe: 50000 }],
    },
  ],
};

describe('Fondos de choferes: resumen por período y extraordinarios (446)', () => {
  it('lee el resumen de cada período como la planilla', () => {
    const d = parsearPeriodosFondo(crudo);
    expect(d.ultimoCierre).toBe('2026-11-01');
    const nov = d.periodos[1]!;
    expect(nov.cerrado).toBe(true);
    expect(nov.monedas[0]).toMatchObject({ entregadoViaje: 560000, gastos: 459479, subtotal: 100521, devuelto: 50000, diferencia: 50521, extraordinario: 200000, cierre: 250521 });
    // lo que pasó a la liquidación = diferencia del fondo de viaje + extraordinarios
    expect(nov.monedas[0]!.diferencia + nov.monedas[0]!.extraordinario).toBe(nov.monedas[0]!.cierre);
    expect(d.periodos[0]?.monedas[0]?.cierre).toBeNull();
    expect(parsearPeriodosFondo(null)).toEqual({ ultimoCierre: null, periodos: [] });
  });

  it('sabe la clase de cada entrega y qué movimientos siguen a la vista', () => {
    const d = parsearPeriodosFondo(crudo);
    const c = clasesDeEntregas(d.periodos);
    expect(c.get(4)).toBe('extraordinario');
    expect(c.get(10)).toBe('viaje');
    expect(esDePeriodoAbierto('2026-12-01', '2026-11-01')).toBe(true);
    expect(esDePeriodoAbierto('2026-11-01', '2026-11-01')).toBe(false); // lo cerrado ya no aparece en la lista
    expect(esDePeriodoAbierto('2026-11-01', null)).toBe(true);
  });

  it('la cuenta corta en lo cerrado y deja elegir para qué es la entrega', () => {
    const p = readFileSync('src/modules/chofer/components/fondos-pantalla.tsx', 'utf8');
    expect(p).toContain('Períodos cerrados');
    // 09/12/2026: tres pestañas en vez de una página larga
    for (const t of ['Saldo de cada chofer', 'Gastos por revisar', 'Comprobantes repetidos']) expect(p).toContain(`texto: '${t}'`);
    expect(p).toContain('role="tablist"');
    // 09/12/2026: la cuenta del chofer en tres partes, un período abierto por vez y los anulados aparte
    for (const t of ['Períodos abiertos', 'Períodos cerrados', 'Cuentas y cuotas']) expect(p).toContain(t);
    expect(p).toContain('aLaVista.map((m) => (');
    expect(p).toContain('Ver también los anulados');
    // Migración 450: la entrega va en lo que recibió el chofer; si la cuenta es de otra moneda se pide cuánto salió
    expect(p).toContain('Salió de la cuenta (${cuenta.moneda})');
    expect(p).toContain('<CorregirMoneda m={m} />');
    expect(readFileSync('src/modules/chofer/repositories/chofer.repository.ts', 'utf8')).toContain("fn_entregar_fondo_cuenta");
    // 09/12/2026: el último cerrado se reabre siempre (en la caja del período y dentro del período cerrado)
    expect(p.split('etiqueta={`Reabrir ${nombrePeriodo(ultimoCierre)}`}').length - 1).toBe(2);
    expect(p).toContain('esDePeriodoAbierto(m.periodo, ultimoCierre)');
    expect(p).toContain('Extraordinario del chofer (adelanto, visa, pasaporte…)');
    // y desde el paso 3 de la liquidación se abre el mismo resumen
    expect(readFileSync('src/modules/liquidacion/components/pasos-liquidacion.tsx', 'utf8')).toContain('<ResumenFondoDeLaLiquidacion');
  });
});
