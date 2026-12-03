import type { CuentaDinero, Movimiento } from './finanzas.types';

/**
 * Migración 422 · Bancos muestra solo las cuentas reales. Las internas de ajustes (las que crean los scripts de
 * conciliación) siguen existiendo, pero aparte.
 */
export function separarCuentas<T extends Pick<CuentaDinero, 'deAjuste'>>(cuentas: T[]): { reales: T[]; deAjuste: T[] } {
  return { reales: cuentas.filter((c) => !c.deAjuste), deAjuste: cuentas.filter((c) => c.deAjuste) };
}

/** Desde qué día se leen los últimos movimientos de una cuenta (hoy menos `dias`). */
export function desdeHace(hoy: string, dias: number): string {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

/** Los últimos movimientos vigentes de la cuenta, del más nuevo al más viejo. */
export function ultimosMovimientos(movs: Movimiento[], cuantos: number): Movimiento[] {
  return movs
    .filter((m) => m.estado === 'vigente')
    .sort((a, b) => (a.fecha === b.fecha ? b.id - a.id : a.fecha < b.fecha ? 1 : -1))
    .slice(0, cuantos);
}

/** Cuánto entró y cuánto salió en esos movimientos (el monto ya viene con el signo de la cuenta). */
export function entroYSalio(movs: Movimiento[]): { entro: number; salio: number } {
  let entro = 0;
  let salio = 0;
  for (const m of movs) {
    if (m.monto >= 0) entro += m.monto;
    else salio -= m.monto;
  }
  return { entro, salio };
}
