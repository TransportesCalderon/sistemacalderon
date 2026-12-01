import type { Metadata } from 'next';
import { requirePermiso } from '@/modules/core/auth/guards';
import { TableroOperaciones } from '@/modules/logistica/components/tablero-operaciones';

export const metadata: Metadata = { title: 'Tablero de operaciones' };

/** Migración 399 · Viajes › Tablero: la meta del mes, la flota, la eficiencia y lo pendiente. */
export default async function Pagina() {
  await requirePermiso('operacion.servicios:ver');
  return <TableroOperaciones />;
}
