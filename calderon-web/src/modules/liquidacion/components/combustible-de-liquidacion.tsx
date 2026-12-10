'use client';

import { useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo } from '@/modules/combustible/components/comun/ui';
import { nombrePeriodo } from '@/modules/chofer/domain/chofer.types';
import { clp } from '../domain/legal.types';
import { moverMes } from '../domain/combustible-liquidacion';
import { useCombustibleDeLiquidacion, usePasarCombustible } from '../queries/hooks';

/**
 * Migración 452 · El combustible a descontar de esta liquidación, viaje por viaje. Si el viaje no se liquida ahora,
 * su descuento se pasa a la liquidación siguiente (y se puede devolver). La liquidación se pone al día sola.
 */
export function CombustibleDeLiquidacion({ liquidacionId, periodo }: { liquidacionId: number; periodo: string }) {
  const { data } = useCombustibleDeLiquidacion(liquidacionId);
  const pasar = usePasarCombustible();
  const envio = useEnvio();
  // Sin la migración 452, o sin combustible a descontar, no se muestra nada
  if (!data || data.cierres.length === 0) return null;
  const siguiente = nombrePeriodo(moverMes(periodo, 1));
  const anterior = nombrePeriodo(moverMes(periodo, -1));
  const mover = (cierreId: number, sentido: 'siguiente' | 'anterior') => async (motivo: string) => {
    const r = await pasar.mutateAsync({ cierreId, sentido, motivo });
    if (!r.ok) envio.setError(r.error);
    return r.ok;
  };
  return (
    <div className="mt-3 rounded-lg border border-borde p-3">
      <p className="text-sm font-medium text-tinta">Combustible a descontar, por viaje</p>
      <p className="text-xs text-tinta-suave">Si el viaje no se liquida en esta liquidación, pasá su descuento a la siguiente: va con el viaje.</p>
      <ul className="mt-2 divide-y divide-borde">
        {data.cierres.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="font-medium text-tinta">{c.numero}</span>
            <span className="text-tinta-suave">{c.litros.toLocaleString('es-CL', { maximumFractionDigits: 2 })} L</span>
            <span className="tabular-nums text-error">{clp(c.importe)}</span>
            {c.pasado && c.periodoOriginal && (
              <span className="text-xs text-marca" title={c.motivo ?? undefined}>
                viene de {nombrePeriodo(c.periodoOriginal)}
              </span>
            )}
            {data.sePuedeCambiar && (
              <span className="ml-auto flex flex-wrap gap-2">
                {c.pasado && (
                  <AccionConMotivo
                    etiqueta={`Devolver a ${anterior}`}
                    titulo={`Devolver ${c.numero} a ${anterior}`}
                    explicacion="Vuelve a descontarse en la liquidación anterior, si todavía no está cerrada."
                    ocupado={pasar.isPending}
                    error={envio.error}
                    onConfirmar={mover(c.id, 'anterior')}
                  />
                )}
                <AccionConMotivo
                  etiqueta={`Pasar a ${siguiente}`}
                  titulo={`Pasar ${c.numero} a ${siguiente}`}
                  explicacion="Sale de esta liquidación y se descuenta en la siguiente. Los litros y el cierre de combustible no cambian."
                  ocupado={pasar.isPending}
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
