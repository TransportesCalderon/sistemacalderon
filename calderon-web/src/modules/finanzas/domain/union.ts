/** 31/12/2026 · Varias líneas de la cartola que son varios pagos (o cobros): la suma tiene que ser la misma. */
export interface ItemUnion {
  id: number;
  fecha: string;
  monto: number;
}
export interface UnionPosible<L extends ItemUnion, M extends ItemUnion> {
  lineas: L[];
  movimientos: M[];
}

const DIAS = 10;
const centavos = (x: readonly { monto: number }[]): number => x.reduce((s, i) => s + Math.round(i.monto * 100), 0);
const lejos = (a: string, b: string): number => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

export const suma = (x: readonly { monto: number }[]): number => centavos(x) / 100;

/** Todos los grupos de 1 a `max` elementos. */
function grupos<T>(items: readonly T[], max: number): T[][] {
  let res: T[][] = [];
  for (const i of items) res = res.concat(res.filter((g) => g.length < max).map((g) => [...g, i]), [[i]]);
  return res;
}

/** Los pagos (hasta 4) que suman justo lo que suman las líneas marcadas; vacío si no hay o si hay más de una forma. */
export function pagosQueSuman<M extends ItemUnion>(lineas: readonly ItemUnion[], movs: readonly M[]): M[] {
  if (lineas.length === 0) return [];
  const total = centavos(lineas);
  const cerca = movs.filter((m) => m.monto * total > 0 && lineas.every((l) => lejos(l.fecha, m.fecha) <= DIAS)).slice(0, 14);
  const van = grupos(cerca, 4).filter((g) => centavos(g) === total);
  return van.length === 1 ? van[0]! : [];
}

/**
 * Una unión que el sistema puede proponer solo: 2 a 4 líneas con 1 a 3 pagos (o 1 línea con 2 o 3) que suman lo mismo.
 * No se proponen totales redondos (terminados en 000): pueden coincidir por casualidad.
 */
export function unionPosible<L extends ItemUnion, M extends ItemUnion>(lineas: readonly L[], movs: readonly M[]): UnionPosible<L, M> | null {
  let mejor: UnionPosible<L, M> | null = null;
  for (const signo of [-1, 1]) {
    const pagos = new Map<number, M[][]>();
    for (const g of grupos(movs.filter((m) => m.monto * signo > 0).slice(0, 14), 3)) {
      const t = centavos(g);
      if (t % 100_000 !== 0) pagos.set(t, [...(pagos.get(t) ?? []), g]);
    }
    if (pagos.size === 0) continue;
    for (const g of grupos(lineas.filter((l) => l.monto * signo > 0).slice(0, 16), 4)) {
      for (const p of pagos.get(centavos(g)) ?? []) {
        if (g.length === 1 && p.length === 1) continue;
        if (!g.every((l) => p.every((m) => lejos(l.fecha, m.fecha) <= DIAS))) continue;
        if (!mejor || g.length + p.length < mejor.lineas.length + mejor.movimientos.length) mejor = { lineas: g, movimientos: p };
      }
    }
  }
  return mejor;
}
