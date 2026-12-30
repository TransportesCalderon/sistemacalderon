import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePermiso } from '@/modules/core/auth/guards';
import { ActaCierre } from '@/modules/combustible/components/cierres/acta-cierre';
import { CartaAmonestacion } from '@/modules/combustible/components/cierres/carta-amonestacion';
import { idDeRuta } from '@/modules/combustible/domain/comun';
import { parsearDecision } from '@/modules/combustible/domain/decision.types';
import { datosActa } from '@/modules/combustible/repositories/acta.repository';
import { createSupabaseServerClient } from '@/server/supabase/server';
import { RepoError } from '@/shared/repository/types';
import type { CierreViajeId } from '@/shared/types/dominio';

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: 'Carta de amonestación' };

/**
 * 30/12/2026 · Carta de amonestación por la diferencia de combustible de un cierre, para imprimir y firmar. Solo si el
 * cierre está aprobado, se decidió descontar y quedan litros sin justificar.
 */
export default async function AmonestacionPage({ params }: Props) {
  const ctx = await requirePermiso('combustible.cierre_viaje:editar');
  const id = idDeRuta<CierreViajeId>((await params).id);
  if (!id) notFound();
  const db = await createSupabaseServerClient();
  const [datos, dec] = await Promise.all([datosActa(db, id), db.schema('fue').rpc('fn_decision_cierre', { p_cierre: id })]);
  if (!datos) notFound();
  if (dec.error) throw new RepoError(dec.error);
  const decision = parsearDecision(dec.data);
  const litros = decision.aDescontarL ?? 0;

  if (datos.cierre.estado !== 'aprobado' || decision.decision !== 'descontar' || litros <= 0 || !datos.chofer) {
    return (
      <main className="mx-auto max-w-xl space-y-3 p-8 text-sm">
        <h1 className="text-lg font-semibold">Carta de amonestación</h1>
        <p>La carta sale de un cierre aprobado, con chofer y con una diferencia de combustible sin justificar. Este cierre no la tiene.</p>
        <Link href={`/combustible/cierres/${id}`} className="text-marca hover:underline">
          Volver al cierre
        </Link>
      </main>
    );
  }
  // La carta y, en la hoja siguiente, el acta del cierre a la que hace referencia
  return (
    <>
      <CartaAmonestacion cierre={datos.cierre} camion={datos.camion} chofer={datos.chofer} extra={datos.extra} litros={litros} zonaHoraria={ctx.zonaHoraria} />
      <div className="break-before-page">
        <ActaCierre {...datos} zonaHoraria={ctx.zonaHoraria} sinBarra />
      </div>
    </>
  );
}
