import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cajaDelMes, contraElMesAnterior, ejercicioDelMes } from '@/modules/finanzas/domain/ejercicio-mes';
import type { EstadoResultados, FlujoCaja } from '@/modules/finanzas/domain/finanzas.types';
import { operacionesQueFaltan, parsearTablero, situacionMeta, situacionPlata } from '@/modules/logistica/domain/tablero';
import { finDeMes, mesDe, mesesParaElegir, nombreMes, sumarMeses } from '@/shared/lib/meses';

/** Migración 425 · los tableros de Operaciones y de Finanzas se pueden ver por mes. */
describe('tableros por mes', () => {
  it('las cuentas de meses', () => {
    expect(mesDe('2026-12-03')).toBe('2026-12-01');
    expect(sumarMeses('2026-12-01', -1)).toBe('2026-11-01');
    expect(sumarMeses('2026-01-01', -1)).toBe('2025-12-01');
    expect(sumarMeses('2026-12-01', 1)).toBe('2027-01-01');
    expect(finDeMes('2026-11-01')).toBe('2026-11-30');
    expect(finDeMes('2028-02-01')).toBe('2028-02-29');
    expect(nombreMes('2026-11-01')).toBe('noviembre de 2026');
    expect(mesesParaElegir('2026-12-01', '2026-10-14')).toEqual(['2026-12-01', '2026-11-01', '2026-10-01']);
    expect(mesesParaElegir('2026-12-01', null, 2)).toEqual(['2026-12-01', '2026-11-01']);
  });

  it('Finanzas: el ejercicio del mes sale del estado de resultados', () => {
    const er: EstadoResultados = {
      meses: ['2026-10-01', '2026-11-01'],
      filas: [
        { cuentaId: 1, codigo: '4.1.01', nombre: 'Fletes', tipo: 'ingreso', valores: [900, 1000], total: 1900 },
        { cuentaId: 2, codigo: '5.1.01', nombre: 'Combustible', tipo: 'costo', valores: [400, 500], total: 900 },
        { cuentaId: 3, codigo: '6.1.01', nombre: 'Sueldos', tipo: 'gasto', valores: [100, 300], total: 400 },
        { cuentaId: 4, codigo: '6.1.08', nombre: 'Comisiones', tipo: 'gasto', valores: [50, 0], total: 50 },
      ],
      ingresos: [900, 1000],
      costos: [400, 500],
      gastos: [150, 300],
      margen: [500, 500],
      resultado: [350, 200],
    };
    const e = ejercicioDelMes(er, '2026-11-01');
    expect(e).toMatchObject({ ingresos: 1000, costos: 500, gastos: 300, resultado: 200, margenPct: 20 });
    expect(e?.anterior?.resultado).toBe(350);
    expect(e?.principales).toEqual([
      { nombre: 'Combustible', valor: 500 },
      { nombre: 'Sueldos', valor: 300 },
    ]);
    expect(ejercicioDelMes(er, '2026-11-01', 1000)?.ingresos).toBe(1);
    expect(ejercicioDelMes(er, '2026-10-01')?.anterior).toBeNull();
    expect(ejercicioDelMes(er, '2026-09-01')).toBeNull();
    expect(contraElMesAnterior(1000, 900, '2026-10-01')).toBe('11 % más que en octubre');
    expect(contraElMesAnterior(300, 600, '2026-10-01')).toBe('50 % menos que en octubre');
    expect(contraElMesAnterior(300, 0, '2026-10-01')).toBe('en octubre no hubo');
    expect(contraElMesAnterior(300, undefined, '2026-10-01')).toBeNull();
  });

  it('Finanzas: la caja del mes sale del flujo de caja', () => {
    const f: FlujoCaja = {
      meses: ['2026-11-01'],
      saldoInicial: [100],
      apertura: [0],
      entradas: [500],
      salidas: [450],
      saldoFinal: [150],
      lineas: [
        { concepto: 'Cobros de clientes', entrada: true, valores: [500], total: 500 },
        { concepto: 'Combustible', entrada: false, valores: [300], total: 300 },
        { concepto: 'Sueldos', entrada: false, valores: [150], total: 150 },
      ],
    };
    expect(cajaDelMes(f, '2026-11-01')).toMatchObject({ inicial: 100, entro: 500, salio: 450, final: 150, salidas: [{ concepto: 'Combustible', valor: 300 }, { concepto: 'Sueldos', valor: 150 }] });
    expect(cajaDelMes(f, '2026-10-01')).toBeNull();
  });

  it('Operaciones: un mes cerrado dice cómo cerró', () => {
    const t = parsearTablero({ hoy: '2026-11-30', mes: '2026-11-01', cerrado: true, primer_mes: '2026-08-01', meta: { hechas: 58, meta: 59, piso: 55, proyeccion: 58 } });
    expect(t.cerrado).toBe(true);
    expect(t.primerMes).toBe('2026-08-01');
    expect(situacionMeta(t.meta, true).texto).toBe('El mes cerró en 58 operaciones: cubrió los gastos (55) pero no llegó a la meta (59).');
    expect(parsearTablero({ hoy: '2026-12-03', mes: '2026-12-01' }).cerrado).toBe(false);
  });

  it('Operaciones (427): la meta se mira en plata, con las operaciones como conjunto', () => {
    const base = { hoy: '2026-11-30', mes: '2026-11-01', cerrado: true, meta: { hechas: 52, meta: 58, piso: 55, proyeccion: 52 } };
    // Pocas operaciones, pero caras: en cantidad «faltaron 6»; en plata se cubrió todo y quedó el margen
    const bien = parsearTablero({
      ...base,
      plata: { ingreso_usd: 250000, gasto_de_los_viajes_usd: 67000, aporte_usd: 183000, a_cubrir_usd: 99500, con_cuotas: true, ingreso_proyectado_usd: 250000,
        aporte_proyectado_usd: 183000, resultado_proyectado_usd: 83500, margen_proyectado_pct: 33.4, meta_margen_pct: 12, meta_aporte_usd: 129500,
        falta_equilibrio_usd: 0, falta_meta_usd: 0, aporte_por_operacion_del_mes_usd: 3519, sin_precio: 0 },
    });
    expect(situacionMeta(bien.meta, true).tono).toBe('mal');
    expect(bien.plata).not.toBeNull();
    const s = situacionPlata(bien.plata!, true, 52);
    expect(s.tono).toBe('bien');
    expect(s.texto).toContain('Las 52 operaciones del mes dejaron 183.000 USD');
    expect(s.texto).toContain('Se cumplió la meta de ganar 12 %');
    const justo = { ...bien.plata!, aporte: 105000, aporteProyectado: 105000, resultadoProyectado: 5500, faltaMeta: 24500, aportePorOperacion: 2019 };
    expect(situacionPlata(justo, true, 52).tono).toBe('justo');
    expect(operacionesQueFaltan(justo, justo.faltaMeta)).toBe(13);
    const mal = { ...justo, faltaEquilibrio: 4000, resultadoProyectado: -4000 };
    expect(situacionPlata(mal, false, 20).texto).toContain('faltan 4.000 USD para no perder plata');
    // Sin la migración (o si Iris no pudo medir el gasto), sigue la cuenta en cantidad
    expect(parsearTablero(base).plata).toBeNull();
  });

  it('las pantallas: las dos tienen para elegir el mes', () => {
    const ops = readFileSync('src/modules/logistica/components/tablero-operaciones.tsx', 'utf8');
    expect(ops).toContain('<ElegirMes');
    expect(ops).toContain('{!cerrado && <Orden d={data} />}');
    expect(readFileSync('src/modules/logistica/repositories/tablero.repository.ts', 'utf8')).toContain("rpc('fn_tablero_operaciones_mes', { p_mes: mes })");
    const fin = readFileSync('src/modules/finanzas/components/tablero.tsx', 'utf8');
    expect(fin).toContain('<ElegirMes');
    expect(fin).toContain('<EjercicioMes');
  });
});
