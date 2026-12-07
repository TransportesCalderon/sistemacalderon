import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cajaDelMes, contraElMesAnterior, ejercicioDelMes } from '@/modules/finanzas/domain/ejercicio-mes';
import type { EstadoResultados, FlujoCaja } from '@/modules/finanzas/domain/finanzas.types';
import { parsearTablero, situacionMeta, textoEscalera } from '@/modules/logistica/domain/tablero';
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

  it('Operaciones (430): la meta es una cantidad de operaciones y la pantalla no habla de plata', () => {
    const t = parsearTablero({ hoy: '2026-11-30', mes: '2026-11-01', cerrado: true, meta: { hechas: 52, meta: 40, piso: 31, proyeccion: 52, meta_segun: 'rentabilidad' } });
    expect(t.meta.metaSegun).toBe('rentabilidad');
    expect(situacionMeta(t.meta, true).texto).toBe('El mes cerró en 52 operaciones: se cumplió la meta (40).');
    expect(parsearTablero({ meta: { meta: 59 } }).meta.metaSegun).toBe('ritmo');
    // Migración 432: la meta sale de la contabilidad del mes de referencia
    const c = parsearTablero({ meta: { hechas: 58, meta: 47, piso: 38, meta_segun: 'contabilidad', meta_mes_referencia: '2026-11-01' } });
    expect(c.meta.metaSegun).toBe('contabilidad');
    expect(c.meta.metaMesReferencia).toBe('2026-11-01');
    expect(situacionMeta(c.meta, true).tono).toBe('bien');
    // Migración 436: meta = el mes anterior + la mejora; el ideal de Gerencia va aparte
    const r = parsearTablero({ meta: { hechas: 5, meta: 64, piso: 38, proyeccion: 53, referencia: 84, capacidad: 75, meta_segun: 'reto', ideal_sobre_gasto_pct: 50, mes_pasado: 58 } });
    expect(r.meta.metaSegun).toBe('reto');
    expect(r.meta.referencia).toBe(84);
    expect(r.meta.idealSobreGastoPct).toBe(50);
    expect(situacionMeta(r.meta).tono).toBe('justo');
    // Migración 437: la meta en escalera, fija todo el mes
    const e = parsearTablero({
      meta: { hechas: 5, meta: 62, piso: 38, proyeccion: 53, referencia: 84, capacidad: 75, meta_segun: 'escalera',
        meta_escalera: { meta: 62, regla: 'inicio', nivel: 58, fallos: 0, fijada: true, meses_del_nivel: 3, escalon_pct: 25 } },
    });
    expect(e.meta.metaSegun).toBe('escalera');
    expect(textoEscalera(e.meta.escalera!, 62, 75)).toBe(
      'lo que venimos haciendo (58 operaciones por mes, promedio de los últimos 3 meses) más un escalón (25 % de lo que falta hasta lo máximo posible, 75). Queda fija todo el mes.',
    );
    const sube = textoEscalera({ regla: 'escalon', nivel: 60, fallos: 0, fijada: true, metaAnterior: 62, hechasAnterior: 64, mesesDelNivel: 3, escalonPct: 25 }, 65, 75);
    expect(sube).toContain('se cumplió la meta (64 de 62), así que sube un escalón');
    const igual = textoEscalera({ regla: 'se_mantiene', nivel: 60, fallos: 1, fijada: true, metaAnterior: 65, hechasAnterior: 61, mesesDelNivel: 3, escalonPct: 25 }, 65, 75);
    expect(igual).toContain('no se llegó (61 de 65), así que la meta no sube');
    expect(parsearTablero({ meta: { meta_segun: 'escalera' } }).meta.escalera).toBeNull();
    const pantalla = readFileSync('src/modules/logistica/components/tablero-operaciones.tsx', 'utf8');
    expect(pantalla).not.toMatch(/ USD|usd\(|aporteUsd|ingresoUsd|aCubrir|gananciaConLaMeta/);
    expect(pantalla).toContain('Operaciones por cliente');
  });

  it('Operaciones (439): el consumo final, con las diferencias de combustible', () => {
    const t = parsearTablero({ eficiencia: { consumo_l_100km: 35.9, consumo_final_l_100km: 37.8, consumo_final_l_100km_antes: 38.4, consumo_final_telemetria_l_100km: 36.3, consumo_final_diferencia_l: 70, consumo_final_cierres: 3 } });
    expect(t.eficiencia).toMatchObject({ consumo: 35.9, consumoFinal: 37.8, consumoFinalAntes: 38.4, consumoFinalTelemetria: 36.3, consumoFinalDiferenciaL: 70, consumoFinalCierres: 3 });
    expect(parsearTablero({}).eficiencia.consumoFinal).toBeNull();
    expect(readFileSync('src/modules/logistica/components/tablero-operaciones.tsx', 'utf8')).toContain('Consumo final, con las diferencias');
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
