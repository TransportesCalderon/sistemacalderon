import { nombreMes } from '@/shared/lib/meses';
import type { EstadoResultados, FlujoCaja } from './finanzas.types';

/**
 * Migración 425 (solo web en Finanzas) · El ejercicio de un mes anterior en el Tablero financiero: sale del estado de
 * resultados y del flujo de caja de ese mes (las mismas lecturas de Informes).
 */
export interface NumerosMes {
  ingresos: number;
  costos: number;
  gastos: number;
  resultado: number;
}
export interface EjercicioMes extends NumerosMes {
  mes: string;
  /** Resultado sobre ingresos, en %; null sin ingresos. */
  margenPct: number | null;
  /** El mes anterior, si vino en la lectura. */
  anterior: NumerosMes | null;
  /** En qué se fue la plata: las cuentas de costo y gasto con más monto. */
  principales: { nombre: string; valor: number }[];
}

/** Los números del mes pedido. `divisor`: 1 para pesos; el dólar del mes para verlo en dólares. */
export function ejercicioDelMes(er: EstadoResultados, mes: string, divisor = 1, cuantos = 8): EjercicioMes | null {
  const i = er.meses.findIndex((m) => m.slice(0, 7) === mes.slice(0, 7));
  if (i < 0) return null;
  const d = divisor > 0 ? divisor : 1;
  const de = (k: number): NumerosMes => ({
    ingresos: (er.ingresos[k] ?? 0) / d,
    costos: (er.costos[k] ?? 0) / d,
    gastos: (er.gastos[k] ?? 0) / d,
    resultado: (er.resultado[k] ?? 0) / d,
  });
  const actual = de(i);
  return {
    mes,
    ...actual,
    margenPct: actual.ingresos > 0 ? (actual.resultado / actual.ingresos) * 100 : null,
    anterior: i > 0 ? de(i - 1) : null,
    principales: er.filas
      .filter((f) => (f.tipo === 'costo' || f.tipo === 'gasto') && (f.valores[i] ?? 0) > 0)
      .map((f) => ({ nombre: f.nombre, valor: (f.valores[i] ?? 0) / d }))
      .sort((a, b) => b.valor - a.valor)
      .slice(0, cuantos),
  };
}

/** «12 % más que en octubre de 2026», «igual que en…», o null si no hay con qué comparar. */
export function contraElMesAnterior(actual: number, antes: number | null | undefined, mesAnterior: string): string | null {
  if (antes === null || antes === undefined) return null;
  const nombre = nombreMes(mesAnterior).replace(/ de \d{4}$/, '');
  if (antes === 0) return actual === 0 ? `igual que en ${nombre}` : `en ${nombre} no hubo`;
  const pct = Math.round(((actual - antes) / Math.abs(antes)) * 100);
  if (pct === 0) return `igual que en ${nombre}`;
  return `${Math.abs(pct)} % ${pct > 0 ? 'más' : 'menos'} que en ${nombre}`;
}

export interface CajaMes {
  inicial: number;
  entro: number;
  salio: number;
  final: number;
  entradas: { concepto: string; valor: number }[];
  salidas: { concepto: string; valor: number }[];
}

/** La plata del mes: con cuánto empezó, cuánto entró y salió, y con cuánto cerró. */
export function cajaDelMes(f: FlujoCaja, mes: string, divisor = 1, cuantos = 5): CajaMes | null {
  const i = f.meses.findIndex((m) => m.slice(0, 7) === mes.slice(0, 7));
  if (i < 0) return null;
  const d = divisor > 0 ? divisor : 1;
  const lineas = (entrada: boolean) =>
    f.lineas
      .filter((l) => l.entrada === entrada && (l.valores[i] ?? 0) !== 0)
      .map((l) => ({ concepto: l.concepto, valor: Math.abs(l.valores[i] ?? 0) / d }))
      .sort((a, b) => b.valor - a.valor)
      .slice(0, cuantos);
  return {
    inicial: ((f.saldoInicial[i] ?? 0) + (f.apertura[i] ?? 0)) / d,
    entro: (f.entradas[i] ?? 0) / d,
    salio: Math.abs(f.salidas[i] ?? 0) / d,
    final: (f.saldoFinal[i] ?? 0) / d,
    entradas: lineas(true),
    salidas: lineas(false),
  };
}
