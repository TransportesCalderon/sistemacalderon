import { describe, expect, it } from 'vitest';
import type { PorCobrar } from '@/modules/finanzas/domain/finanzas.types';
import type { PartidaPlan, ResumenPlan, SemanaPlan } from '@/modules/finanzas/domain/plan-caja';
import { antiguedadPorCobrar, cascadaDelMes, mayoresDeudores, mesInicialCascada, primeraSemanaEnRojo, resumenSinRitmo, separarRitmo } from '@/modules/finanzas/domain/tablero-financiero';

/** Tablero financiero (maqueta del 01/12/2026): solo agrupa lo que ya devuelve la base. */
const f = (cliente: string, saldoClp: number | null, diasVencida: number, extra: Partial<PorCobrar> = {}): PorCobrar => ({
  id: 1, numero: 'F-1', numeroFiscal: null, cliente, fecha: '2026-11-01', vence: '2026-11-30', moneda: 'CLP', total: saldoClp ?? 100, saldo: saldoClp ?? 100,
  saldoClp, diasVencida, sinCuenta: false, cobradaEn: null, ...extra,
});
const LISTA = [f('Tropical', 60, 0), f('Tropical', 20, 45), f('Dorinka', 15, 10), f('Aurea', 5, 120), f('Chico', 3, -5), f('Sin banco', 999, 0, { sinCuenta: true }), f('Dólar', null, 0)];

describe('tablero financiero', () => {
  it('reparte lo que nos deben por antigüedad, sin lo cobrado sin banco', () => {
    const a = antiguedadPorCobrar(LISTA);
    expect(a.map((t) => [t.codigo, t.monto, t.facturas])).toEqual([['por_vencer', 63, 2], ['d30', 15, 1], ['d60', 20, 1], ['d90', 0, 0], ['mas', 5, 1]]);
  });
  it('ordena los que más deben, junta el resto y avisa lo que no tiene tipo de cambio', () => {
    const d = mayoresDeudores(LISTA, 2);
    expect(d.total).toBe(103);
    expect(d.deudores.map((x) => [x.cliente, x.monto, x.pct])).toEqual([['Tropical', 80, 78], ['Dorinka', 15, 15], ['Otros 2 clientes', 8, 8]]);
    expect(d.deudores[0]!.vencido).toBe(20);
    expect(d.sinCambio).toBe(1);
    expect(mayoresDeudores([]).deudores).toEqual([]);
  });
  it('arma la cascada del mes: cada barra arranca donde terminó la anterior', () => {
    const c = cascadaDelMes({ ingresos: [0, 100], costos: [0, 60], gastos: [0, 55], resultado: [0, -15] }, 1);
    expect(c.map((p) => [p.tipo, p.valor, p.desde, p.hasta])).toEqual([['ingreso', 100, 0, 100], ['resta', -60, 100, 40], ['resta', -55, 40, -15], ['resultado', -15, 0, -15]]);
  });
  it('al abrir muestra el mes que terminó si el actual recién empieza', () => {
    const meses = ['2026-10-01', '2026-11-01', '2026-12-01'];
    expect(mesInicialCascada('2026-12-03', meses)).toBe(1);
    expect(mesInicialCascada('2026-12-20', meses)).toBe(2);
    expect(mesInicialCascada('2026-12-03', ['2026-12-01'])).toBe(0);
  });
  it('encuentra la primera semana en rojo', () => {
    const s = (n: number, saldo: number, saldoPrudente: number) => ({ n, desde: '', hasta: '', entradas: 0, salidas: 0, neto: 0, saldo, saldoPrudente });
    const r = primeraSemanaEnRojo([s(0, 5, 2), s(1, 3, -1), s(2, -4, -9)]);
    expect(r.esperado?.n).toBe(2);
    expect(r.seguro?.n).toBe(1);
  });

  it('«si seguimos como venimos» va aparte: las líneas de siempre quedan con lo cargado', () => {
    const sem = (n: number, entradas: number, salidas: number, saldo: number, saldoPrudente: number): SemanaPlan => ({
      n, desde: `2026-12-${String(7 + n * 7).padStart(2, '0')}`, hasta: `2026-12-${String(13 + n * 7).padStart(2, '0')}`, entradas, salidas, neto: entradas - salidas, saldo, saldoPrudente,
    });
    const p = (origen: string, sentido: 'entrada' | 'salida', semana: number, montoVista: number): PartidaPlan =>
      ({ clave: `${origen}:${semana}`, origen, id: semana, sentido, grupo: 'x', titulo: '', montoVista, monto: montoVista, cubo: 'semana', semana, cuenta: true, certeza: 'probable' }) as unknown as PartidaPlan;
    // Caja 100. Cargado: semana 0 entra 10; semana 1 sale 30. Estimado: gastos de operar 20 por semana y cobros 50 desde la semana 1.
    const semanas = [sem(0, 10, 20, 90, 80), sem(1, 50, 50, 90, 30)];
    const partidas = [p('variable', 'salida', 0, 20), p('variable', 'salida', 1, 20), p('ritmo', 'entrada', 1, 50), p('gasto', 'salida', 1, 30), p('factura', 'entrada', 0, 10)];
    const r = separarRitmo(semanas, partidas);
    expect(r.hayRitmo).toBe(true);
    expect(r.semanas.map((s) => [s.entradas, s.salidas, s.saldo, s.saldoPrudente, s.saldoRitmo])).toEqual([
      [10, 0, 110, 100, 90],
      [0, 30, 80, 70, 90],
    ]);
    expect(separarRitmo(semanas, []).hayRitmo).toBe(false);
    const res = resumenSinRitmo({ saldoFinal: 90 } as ResumenPlan, [sem(0, 0, 0, 5, -2), sem(1, 0, 0, -7, -9)]);
    expect(res.primeraNegativa).toMatchObject({ n: 1, falta: 7 });
    expect(res.prudentePrimeraNegativa).toMatchObject({ n: 0, falta: 2 });
    expect(res.saldoMinimo?.saldo).toBe(-7);
  });
});
