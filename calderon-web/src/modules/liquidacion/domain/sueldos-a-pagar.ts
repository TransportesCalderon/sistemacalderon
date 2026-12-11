import type { FilaLiquidacion } from './liquidacion.types';

/** Las cerradas que falta transferir y las ya transferidas del período. */
export const sueldosAPagar = (ls: FilaLiquidacion[]) => ({
  porPagar: ls.filter((l) => l.estado === 'aprobada'),
  pagados: ls.filter((l) => l.estado === 'pagada'),
  enPreparacion: ls.filter((l) => l.estado === 'borrador').length,
  total: ls.filter((l) => l.estado === 'aprobada').reduce((a, l) => a + (l.aPagar ?? 0), 0),
});

/**
 * 11/12/2026 · A qué cuenta va el sueldo. No tiene que ser en la moneda de la liquidación: se transfiere desde Vita
 * en CLP y llega en la moneda de la cuenta del chofer. Primero la que más se usó en los últimos pagos; si empatan,
 * la recomendada, la principal y por último la que está en la moneda de la liquidación.
 */
export function cuentaDelSueldo<C extends { moneda: string; principal: boolean; recomendada: boolean; veces: number }>(cuentas: C[], moneda: string): C | null {
  const puntos = (c: C) => c.veces * 1000 + (c.recomendada ? 100 : 0) + (c.principal ? 10 : 0) + (c.moneda === moneda ? 1 : 0);
  return cuentas.reduce<C | null>((mejor, c) => (mejor === null || puntos(c) > puntos(mejor) ? c : mejor), null);
}
