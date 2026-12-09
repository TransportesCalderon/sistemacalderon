import type { Metadata } from 'next';
import { requirePermiso } from '@/modules/core/auth/guards';
import { GastosFijosPantalla } from '@/modules/finanzas/components/gastos-fijos-pantalla';
import { VencimientosAdmin } from '@/modules/finanzas/components/vencimientos-admin';

export const metadata: Metadata = { title: 'Gastos fijos' };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Finanzas › Gastos fijos (migración 73). Con ?vista=vencimientos: Administración › Vencimientos (migración 444). */
export default async function Pagina({ searchParams }: Props) {
  await requirePermiso('finanzas.gastos:ver');
  const sp = await searchParams;
  if (sp.vista === 'vencimientos') return <VencimientosAdmin />;
  return <GastosFijosPantalla />;
}
