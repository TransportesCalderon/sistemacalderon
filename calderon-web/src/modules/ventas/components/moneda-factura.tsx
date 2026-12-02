'use client';

import { LoaderCircle } from 'lucide-react';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { ETIQUETA_MONEDA_FACTURA, MONEDAS_FACTURA, notaMonedaFactura, type MonedaFactura as Moneda } from '../domain/moneda-factura';
import { useCambiarMonedaFactura } from '../queries/moneda-factura.hooks';

/**
 * Migración 401 · «Moneda de la factura» en la prefactura: dólares (como siempre) o pesos chilenos.
 * Se guarda al tocar (la base pasa los precios); los cambios sin guardar de los renglones se pierden, por eso se avisa.
 */
export function MonedaFactura({
  id,
  version,
  moneda,
  hayCambios,
  onError,
}: {
  id: number;
  version: number;
  moneda: string;
  hayCambios: boolean;
  onError: (error: ErrorAccion | null) => void;
}) {
  const cambiar = useCambiarMonedaFactura();
  const elegir = async (m: Moneda) => {
    if (m === moneda || cambiar.isPending) return;
    onError(null);
    const r = await cambiar.mutateAsync({ id, version, moneda: m });
    if (!r.ok) onError(r.error);
  };
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-tinta">Moneda de la factura</span>
        <div role="radiogroup" aria-label="Moneda de la factura" className="inline-flex overflow-hidden rounded-md border border-borde">
          {MONEDAS_FACTURA.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={moneda === m}
              disabled={cambiar.isPending || hayCambios}
              className={cn(
                'px-3 py-1.5 disabled:opacity-60',
                moneda === m ? 'bg-marca-suave font-medium text-marca' : 'text-tinta-suave hover:bg-hover hover:text-tinta',
              )}
              onClick={() => void elegir(m)}
            >
              {ETIQUETA_MONEDA_FACTURA[m]}
            </button>
          ))}
        </div>
        {cambiar.isPending && <LoaderCircle className="size-4 animate-spin text-tinta-suave" />}
      </div>
      <p className="text-xs text-tinta-suave">{hayCambios ? 'Guardá los cambios de los renglones antes de cambiar la moneda.' : notaMonedaFactura(moneda)}</p>
    </div>
  );
}
