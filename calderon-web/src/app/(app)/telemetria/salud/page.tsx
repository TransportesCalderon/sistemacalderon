import type { Metadata } from 'next';
import { requirePermiso } from '@/modules/core/auth/guards';
import { SaludFlota } from '@/modules/telemetria/components/salud-flota';

export const metadata: Metadata = { title: 'Salud de los camiones' };

/** Migración 485 · Luces del tablero de cada camión (las mandan Renault y Volvo), con qué hacer y la OT que abren. */
export default async function Pagina() {
  await requirePermiso('telemetria.mapa:ver');
  return <SaludFlota />;
}
