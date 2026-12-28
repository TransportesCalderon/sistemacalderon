'use client';

import { useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo } from '@/modules/combustible/components/comun/ui';
import { nombrePeriodo } from '@/modules/chofer/domain/chofer.types';
import type { ActionResult } from '@/server/actions/result';
import { clp } from '../domain/legal.types';
import { moverMes, type CombustibleDeLiquidacion as Datos } from '../domain/combustible-liquidacion';
import { useCombustibleDeLiquidacion, usePasarCombustible, usePasarRalenti, useRalentiDeLiquidacion } from '../queries/hooks';

type Sentido = 'siguiente' | 'anterior';

/**
 * Migración 452 · El combustible a descontar de esta liquidación, viaje por viaje. Si el viaje no se liquida ahora,
 * su descuento se pasa a la liquidación siguiente (y se puede devolver). La liquidación se pone al día sola.
 */
export function CombustibleDeLiquidacion({ liquidacionId, periodo }: { liquidacionId: number; periodo: string }) {
  const q = useCombustibleDeLiquidacion(liquidacionId);
  const pasar = usePasarCombustible();
  return (
    <DescuentosQueSePasan
      titulo="Combustible a descontar, por viaje"
      ayuda="Cada faltante se descuenta al costo real: lo que la empresa pagó por las cargas de ese viaje. Si el viaje no se liquida en esta liquidación, pasá su descuento a la siguiente: va con el viaje."
      sinCambios="Los litros y el cierre de combustible no cambian."
      datos={q.data}
      error={q.isError ? q.error : null}
      periodo={periodo}
      ocupado={pasar.isPending}
      onPasar={(cierreId, sentido, motivo) => pasar.mutateAsync({ cierreId, sentido, motivo })}
    />
  );
}

/** Migración 465 · Lo mismo para el exceso de ralentí: se pasa a la liquidación siguiente o se devuelve. */
export function RalentiDeLiquidacion({ liquidacionId, periodo }: { liquidacionId: number; periodo: string }) {
  const q = useRalentiDeLiquidacion(liquidacionId);
  const pasar = usePasarRalenti();
  return (
    <DescuentosQueSePasan
      titulo="Exceso de ralentí a descontar"
      ayuda="Si no corresponde descontarlo en esta liquidación, pasalo a la siguiente."
      sinCambios="Los litros y el cierre de ralentí no cambian."
      datos={q.data}
      error={q.isError ? q.error : null}
      periodo={periodo}
      ocupado={pasar.isPending}
      onPasar={(cierreId, sentido, motivo) => pasar.mutateAsync({ cierreId, sentido, motivo })}
    />
  );
}

function DescuentosQueSePasan({
  titulo,
  ayuda,
  sinCambios,
  datos,
  error,
  periodo,
  ocupado,
  onPasar,
}: {
  titulo: string;
  ayuda: string;
  sinCambios: string;
  datos: Datos | undefined;
  error: unknown;
  periodo: string;
  ocupado: boolean;
  onPasar: (cierreId: number, sentido: Sentido, motivo: string) => Promise<ActionResult<unknown>>;
}) {
  const envio = useEnvio();
  // 11/12/2026: si la base no contesta (por ejemplo, falta su migración) se dice, en vez de no mostrar nada
  if (error)
    return (
      <p className="mt-3 rounded-lg border border-borde p-3 text-xs text-tinta-suave">
        {titulo}: no se pudo leer para pasarlo a otra liquidación ({error instanceof Error ? error.message : 'falta actualizar la base'}).
      </p>
    );
  // Sin nada a descontar, no se muestra
  if (!datos || datos.cierres.length === 0) return null;
  const siguiente = nombrePeriodo(moverMes(periodo, 1));
  const anterior = nombrePeriodo(moverMes(periodo, -1));
  const mover = (cierreId: number, sentido: Sentido) => async (motivo: string) => {
    const r = await onPasar(cierreId, sentido, motivo);
    if (!r.ok) envio.setError(r.error);
    return r.ok;
  };
  return (
    <div className="mt-3 rounded-lg border border-borde p-3">
      <p className="text-sm font-medium text-tinta">{titulo}</p>
      <p className="text-xs text-tinta-suave">{datos.sePuedeCambiar ? ayuda : 'La liquidación está cerrada: para pasarlo a otra hay que reabrirla.'}</p>
      <ul className="mt-2 divide-y divide-borde">
        {datos.cierres.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="font-medium text-tinta">{c.numero}</span>
            <span className="text-tinta-suave">{c.litros.toLocaleString('es-CL', { maximumFractionDigits: 2 })} L</span>
            <span className="tabular-nums text-error">{clp(c.importe)}</span>
            {c.precioDetalle && <span className="w-full text-xs text-tinta-suave">{c.precioDetalle}</span>}
            {c.pasado && c.periodoOriginal && (
              <span className="text-xs text-marca" title={c.motivo ?? undefined}>
                viene de {nombrePeriodo(c.periodoOriginal)}
              </span>
            )}
            {datos.sePuedeCambiar && (
              <span className="ml-auto flex flex-wrap gap-2">
                {c.pasado && (
                  <AccionConMotivo
                    etiqueta={`Devolver a ${anterior}`}
                    titulo={`Devolver ${c.numero} a ${anterior}`}
                    explicacion="Vuelve a descontarse en la liquidación anterior, si todavía no está cerrada."
                    ocupado={ocupado}
                    error={envio.error}
                    onConfirmar={mover(c.id, 'anterior')}
                  />
                )}
                <AccionConMotivo
                  etiqueta={`Pasar a ${siguiente}`}
                  titulo={`Pasar ${c.numero} a ${siguiente}`}
                  explicacion={`Sale de esta liquidación y se descuenta en la siguiente. ${sinCambios}`}
                  ocupado={ocupado}
                  error={envio.error}
                  onConfirmar={mover(c.id, 'siguiente')}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
