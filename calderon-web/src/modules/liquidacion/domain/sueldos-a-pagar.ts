import type { FilaLiquidacion } from './liquidacion.types';

/** Las cerradas que falta transferir y las ya transferidas del período. */
export const sueldosAPagar = (ls: FilaLiquidacion[]) => ({
  porPagar: ls.filter((l) => l.estado === 'aprobada'),
  pagados: ls.filter((l) => l.estado === 'pagada'),
  enPreparacion: ls.filter((l) => l.estado === 'borrador').length,
  total: ls.filter((l) => l.estado === 'aprobada').reduce((a, l) => a + (l.aPagar ?? 0), 0),
});
