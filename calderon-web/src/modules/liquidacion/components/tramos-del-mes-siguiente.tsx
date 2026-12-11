'use client';

import { useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo } from '@/modules/combustible/components/comun/ui';
import { formatearFechaDia } from '@/shared/lib/fechas';
import type { TramoParaTraer } from '../domain/tramos-para-traer';
import { useTraerTramo, useTramosParaTraer } from '../queries/hooks';

/**
 * Migración 467 · Los tramos que el chofer hizo después del corte entran en la liquidación siguiente. Si uno se paga
 * con este mes, se trae acá («Liquidar en este mes») y el mes siguiente deja de contarlo. Se puede devolver.
 */
export function TramosDelMesSiguiente({ liquidacionId }: { liquidacionId: number }) {
  const { data } = useTramosParaTraer(liquidacionId);
  const traer = useTraerTramo();
  const envio = useEnvio();
  // Sin la migración 467, o sin nada para traer ni traído, no se muestra
  if (!data || (data.siguientes.length === 0 && data.traidos.length === 0)) return null;
  const mover = (tramoId: number, traerlo: boolean) => async (motivo: string) => {
    const r = await traer.mutateAsync({ liquidacionId, tramoId, traer: traerlo, motivo });
    if (!r.ok) envio.setError(r.error);
    return r.ok;
  };
  const fila = (t: TramoParaTraer) => (
    <>
      <span className="font-medium text-tinta">
        Op. {t.operacion ?? '—'}
        {t.tractor && ` · ${t.tractor}`}
      </span>
      <span>{t.recorrido}</span>
      <span className="tabular-nums text-tinta-suave">
        {t.desde ? formatearFechaDia(t.desde) : '—'} · {t.hasta ? formatearFechaDia(t.hasta) : '—'}
      </span>
    </>
  );
  return (
    <div className="mt-3 rounded-lg border border-borde p-3 text-sm">
      <p className="font-medium text-tinta">Tramos después del corte{data.corte ? ` (${formatearFechaDia(data.corte)})` : ''}</p>
      <p className="text-xs text-tinta-suave">Entran en la liquidación del mes siguiente. Si alguno se paga con este mes, traelo acá: el mes siguiente deja de contarlo.</p>
      <ul className="mt-2 divide-y divide-borde">
        {data.traidos.map((t) => (
          <li key={`t${t.tramoId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            {fila(t)}
            <span className="text-xs font-semibold text-exito" title={t.motivo ?? undefined}>
              Se liquida en este mes
            </span>
            {data.sePuedeCambiar && (
              <span className="ml-auto">
                <AccionConMotivo
                  etiqueta="Devolver al mes siguiente"
                  titulo={`Devolver la Op. ${t.operacion ?? ''} al mes siguiente`}
                  explicacion="Sale de esta liquidación y vuelve a entrar en la del mes siguiente."
                  motivoOpcional
                  ocupado={traer.isPending}
                  error={envio.error}
                  onConfirmar={mover(t.tramoId, false)}
                />
              </span>
            )}
          </li>
        ))}
        {data.siguientes.map((t) => (
          <li key={`s${t.tramoId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            {fila(t)}
            {data.sePuedeCambiar && (
              <span className="ml-auto">
                <AccionConMotivo
                  etiqueta="Liquidar en este mes"
                  titulo={`Liquidar la Op. ${t.operacion ?? ''} en este mes`}
                  explicacion="Entra en esta liquidación con su bono y sus km, y el mes siguiente deja de contarlo. No se paga dos veces."
                  ocupado={traer.isPending}
                  error={envio.error}
                  onConfirmar={mover(t.tramoId, true)}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
