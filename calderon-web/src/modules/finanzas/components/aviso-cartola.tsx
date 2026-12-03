'use client';

import { Landmark } from 'lucide-react';
import { formatearFechaDia } from '@/shared/lib/fechas';
import { useCartolaCubre } from '../queries/hooks';

/**
 * Migración 429 · Al registrar un pago o cobro con fecha de un período cuya cartola ya está cargada, avisa qué va a
 * pasar: no se crea otro movimiento en el banco; se imputa a la línea del banco del mismo monto (±7 días) y, si no
 * la encuentra, queda como pagado (o cobrado) por fuera del banco. Lo hace la base al guardar.
 */
export function AvisoCartola({ cuentaId, fecha, cobro = false }: { cuentaId: number | null; fecha: string | null; cobro?: boolean }) {
  const { data } = useCartolaCubre(cuentaId, fecha);
  if (!data?.cubre) return null;
  const que = cobro ? 'cobro' : 'pago';
  return (
    <p className="col-span-full basis-full flex items-start gap-2 rounded-md bg-marca-suave p-2 text-xs text-tinta">
      <Landmark className="mt-0.5 size-4 shrink-0 text-marca" />
      <span>
        La cartola de esta cuenta ya llega al {formatearFechaDia(data.hasta)}: este {que} no crea otro movimiento en el banco. Se imputa a la
        línea del banco del mismo monto (hasta 7 días de diferencia, por ejemplo la que quedó en «{cobro ? 'Cobros' : 'Pagos'} por aclarar»). Si no
        la encuentra, queda como {cobro ? 'cobrado' : 'pagado'} por fuera del banco, para revisar.
      </span>
    </p>
  );
}
