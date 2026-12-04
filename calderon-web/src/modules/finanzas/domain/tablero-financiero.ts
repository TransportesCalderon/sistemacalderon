import type { PorCobrar, TableroFinanzas } from './finanzas.types';
import type { FaltaPlan, PartidaPlan, PuntoPlan, ResumenPlan, SemanaPlan } from './plan-caja';

/**
 * Tablero financiero (maqueta aprobada el 01/12/2026). Acá solo se agrupa y se ordena lo que ya devuelve la base
 * (Por cobrar, el plan de caja y los meses del tablero) para dibujarlo: no se calcula ningún saldo nuevo.
 */
export interface TramoAntiguedad {
  codigo: 'por_vencer' | 'd30' | 'd60' | 'd90' | 'mas';
  titulo: string;
  monto: number;
  facturas: number;
}

const TRAMOS: { codigo: TramoAntiguedad['codigo']; titulo: string; hasta: number }[] = [
  { codigo: 'por_vencer', titulo: 'Todavía no vence', hasta: 0 },
  { codigo: 'd30', titulo: 'Vencido hace 1 a 30 días', hasta: 30 },
  { codigo: 'd60', titulo: '31 a 60 días', hasta: 60 },
  { codigo: 'd90', titulo: '61 a 90 días', hasta: 90 },
  { codigo: 'mas', titulo: 'Más de 90 días', hasta: Infinity },
];

/** Las facturas que de verdad faltan cobrar (no las cobradas sin decir el banco), en pesos chilenos. */
const pendientes = (lista: readonly PorCobrar[]) => lista.filter((f) => !f.sinCuenta && (f.saldoClp ?? 0) > 0);

/** Lo que nos deben, por cuánto hace que venció. */
export function antiguedadPorCobrar(lista: readonly PorCobrar[]): TramoAntiguedad[] {
  const r = TRAMOS.map((t) => ({ codigo: t.codigo, titulo: t.titulo, monto: 0, facturas: 0 }));
  for (const f of pendientes(lista)) {
    const i = TRAMOS.findIndex((t) => f.diasVencida <= t.hasta);
    const tramo = r[i === -1 ? r.length - 1 : i]!;
    tramo.monto += f.saldoClp ?? 0;
    tramo.facturas += 1;
  }
  return r;
}

export interface Deudor {
  cliente: string;
  monto: number;
  vencido: number;
  facturas: number;
  /** Parte del total que nos deben (0 a 100). */
  pct: number;
}

/** Los clientes que más deben; el resto va junto en «Otros». */
export function mayoresDeudores(lista: readonly PorCobrar[], cuantos = 5): { deudores: Deudor[]; total: number; sinCambio: number } {
  const por = new Map<string, Deudor>();
  let total = 0;
  for (const f of pendientes(lista)) {
    const d = por.get(f.cliente) ?? { cliente: f.cliente, monto: 0, vencido: 0, facturas: 0, pct: 0 };
    d.monto += f.saldoClp ?? 0;
    if (f.diasVencida > 0) d.vencido += f.saldoClp ?? 0;
    d.facturas += 1;
    por.set(f.cliente, d);
    total += f.saldoClp ?? 0;
  }
  const orden = [...por.values()].sort((a, b) => b.monto - a.monto || a.cliente.localeCompare(b.cliente, 'es'));
  const primeros = orden.slice(0, cuantos);
  const resto = orden.slice(cuantos);
  if (resto.length > 0) {
    primeros.push({
      cliente: `Otros ${resto.length} cliente${resto.length === 1 ? '' : 's'}`,
      monto: resto.reduce((s, d) => s + d.monto, 0),
      vencido: resto.reduce((s, d) => s + d.vencido, 0),
      facturas: resto.reduce((s, d) => s + d.facturas, 0),
      pct: 0,
    });
  }
  return {
    deudores: primeros.map((d) => ({ ...d, pct: total > 0 ? Math.round((d.monto / total) * 100) : 0 })),
    total,
    // Facturas en otra moneda sin tipo de cambio: no se pueden sumar
    sinCambio: lista.filter((f) => !f.sinCuenta && f.saldo > 0 && f.saldoClp === null).length,
  };
}

export interface PasoCascada {
  titulo: string;
  /** Lo que suma (+) o resta (−). */
  valor: number;
  /** Desde dónde y hasta dónde va la barra. */
  desde: number;
  hasta: number;
  tipo: 'ingreso' | 'resta' | 'resultado';
}

/** Del ingreso al resultado de un mes del tablero: ingresos − costos de operar − gastos de administración. */
export function cascadaDelMes(t: Pick<TableroFinanzas, 'ingresos' | 'costos' | 'gastos' | 'resultado'>, i: number): PasoCascada[] {
  const ing = t.ingresos[i] ?? 0;
  const cos = t.costos[i] ?? 0;
  const gas = t.gastos[i] ?? 0;
  const res = t.resultado[i] ?? ing - cos - gas;
  return [
    { titulo: 'Ingresos', valor: ing, desde: 0, hasta: ing, tipo: 'ingreso' },
    { titulo: 'Costos de operar', valor: -cos, desde: ing, hasta: ing - cos, tipo: 'resta' },
    { titulo: 'Gastos de administración', valor: -gas, desde: ing - cos, hasta: ing - cos - gas, tipo: 'resta' },
    { titulo: 'Resultado', valor: res, desde: 0, hasta: res, tipo: 'resultado' },
  ];
}

/** Qué mes mostrar en la cascada al abrir: el que terminó, si el actual recién empieza (hasta el día 10). */
export function mesInicialCascada(hoy: string, meses: readonly string[]): number {
  const ultimo = meses.length - 1;
  const dia = Number(hoy.slice(8, 10)) || 31;
  return dia <= 10 && ultimo > 0 ? ultimo - 1 : Math.max(ultimo, 0);
}

/** La primera semana en que la caja queda en rojo (con lo esperado y si solo entra lo seguro); null si no pasa. */
export function primeraSemanaEnRojo(plan: readonly SemanaPlan[]): { esperado: SemanaPlan | null; seguro: SemanaPlan | null } {
  return { esperado: plan.find((s) => s.saldo < 0) ?? null, seguro: plan.find((s) => s.saldoPrudente < 0) ?? null };
}

/**
 * 04/12/2026 · «Si seguimos trabajando como venimos» va en una línea aparte del gráfico de la caja.
 * La base suma al plan tres estimados (migraciones 433 y 434): los gastos de operar de cada semana (`variable`), los cobros
 * de las operaciones que vienen (`ritmo`) y los sueldos de choferes de los meses sin liquidar (`ritmo_sueldos`).
 * Acá se separan: las barras y las dos líneas de siempre quedan solo con lo cargado, y `saldoRitmo` es la caja con los estimados.
 */
const ORIGENES_RITMO: readonly string[] = ['variable', 'ritmo', 'ritmo_sueldos'];

export interface SemanaConRitmo extends SemanaPlan {
  /** La caja al final de la semana si se sigue trabajando al ritmo del último mes (lo cargado + los estimados). */
  saldoRitmo: number;
}

export function separarRitmo(semanas: readonly SemanaPlan[], partidas: readonly PartidaPlan[]): { semanas: SemanaConRitmo[]; hayRitmo: boolean } {
  const estimadas = partidas.filter((p) => ORIGENES_RITMO.includes(p.origen) && p.cubo === 'semana' && p.cuenta && p.montoVista !== null);
  let entra = 0;
  let sale = 0;
  const lista = semanas.map((s) => {
    const suyas = estimadas.filter((p) => p.semana === s.n);
    const e = suyas.filter((p) => p.sentido === 'entrada').reduce((a, p) => a + (p.montoVista ?? 0), 0);
    const g = suyas.filter((p) => p.sentido === 'salida').reduce((a, p) => a + (p.montoVista ?? 0), 0);
    entra += e;
    sale += g;
    return {
      ...s,
      entradas: s.entradas - e,
      salidas: s.salidas - g,
      neto: s.neto - e + g,
      saldo: s.saldo - entra + sale,
      // «Solo lo seguro» no cuenta los cobros estimados, pero sí traía los gastos estimados: se le sacan
      saldoPrudente: s.saldoPrudente + sale,
      saldoRitmo: s.saldo,
    };
  });
  return { semanas: lista, hayRitmo: estimadas.length > 0 };
}

/** El resumen del plan (primera semana en rojo y saldo más bajo) rehecho con las semanas sin los estimados. */
export function resumenSinRitmo(resumen: ResumenPlan, semanas: readonly SemanaPlan[]): ResumenPlan {
  const falta = (f: (s: SemanaPlan) => number): FaltaPlan | null => {
    const s = semanas.find((x) => f(x) < 0);
    return s ? { n: s.n, desde: s.desde, hasta: s.hasta, falta: -f(s) } : null;
  };
  const minimo = (f: (s: SemanaPlan) => number): PuntoPlan | null => {
    const s = [...semanas].sort((a, b) => f(a) - f(b))[0];
    return s ? { n: s.n, desde: s.desde, hasta: s.hasta, saldo: f(s) } : null;
  };
  return {
    ...resumen,
    saldoFinal: semanas.at(-1)?.saldo ?? resumen.saldoFinal,
    saldoMinimo: minimo((s) => s.saldo),
    primeraNegativa: falta((s) => s.saldo),
    prudenteMinimo: minimo((s) => s.saldoPrudente),
    prudentePrimeraNegativa: falta((s) => s.saldoPrudente),
  };
}
