import type { Metadata } from 'next';
import { SeguimientoPublico } from '@/modules/cliente/components/seguimiento-publico';

export const metadata: Metadata = { title: 'Seguimiento de tu carga', robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

/**
 * Migración 485 · Enlace de seguimiento que se le manda al cliente (sin usuario): dónde está su carga.
 * La base decide todo con el código del enlace (public.fn_seguimiento_publico).
 */
export default async function Pagina({ params }: Props) {
  const { token } = await params;
  return <SeguimientoPublico token={token} />;
}
