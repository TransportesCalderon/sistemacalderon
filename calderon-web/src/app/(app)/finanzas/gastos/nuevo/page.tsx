import type { Metadata } from 'next';
import { requirePermiso } from '@/modules/core/auth/guards';
import { GastoFicha } from '@/modules/finanzas/components/gasto-ficha';

export const metadata: Metadata = { title: 'Nueva factura o gasto' };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Finanzas › Gastos › nuevo (migración 73). Con ?compra=<pedido>, la factura de esa orden de compra (30/12/2026). */
export default async function Pagina({ searchParams }: Props) {
  await requirePermiso('finanzas.carga_gastos:editar');
  return <GastoFicha id={null} compraId={Number((await searchParams).compra) || null} />;
}
