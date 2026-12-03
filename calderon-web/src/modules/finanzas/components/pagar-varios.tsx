'use client';

import { AvisoCartola } from './aviso-cartola';
import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { ErrorBase } from '@/modules/combustible/components/comun/ui';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { hoyEnZona } from '@/shared/lib/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { dinero } from '../domain/finanzas.types';
import { aNumero, totalPago, type CuotaElegida } from '../domain/pagar-varios';
import { useCuentasDinero } from '../queries/hooks';
import { usePagarVarios } from '../queries/pagar-varios.hooks';
import { fecha as fechaCorta } from './comun';

/**
 * Migración 403 · Pagar las cuotas tildadas de una vez: misma cuenta y fecha, el monto de cada una (arranca con lo que
 * falta) y su interés por mora si se pagó con atraso.
 * Migración 405: queda como UNA orden de pago (un egreso del banco) aplicada a cada cuota; el interés, como recargo.
 */
export function PagarVarios({ cuotas, moneda, onListo, onCerrar }: { cuotas: CuotaElegida[]; moneda: string; onListo: () => void; onCerrar: () => void }) {
  const { zonaHoraria } = useSesion();
  const { data: cuentas } = useCuentasDinero();
  const pagar = usePagarVarios();
  const envio = useEnvio();
  // Solo cuentas en la moneda de las cuotas (la base lo vuelve a controlar)
  const activas = (cuentas ?? []).filter((c) => c.activa && c.moneda === moneda);
  const [cuenta, setCuenta] = useState<number | null>(null);
  const [f, setF] = useState(hoyEnZona(zonaHoraria) as string);
  const [obs, setObs] = useState('');
  const [filas, setFilas] = useState<Record<number, { monto: string; mora: string }>>({});
  useEffect(() => {
    if (cuenta === null && activas.length > 0) setCuenta(activas[0]!.id);
  }, [activas, cuenta]);
  const fila = (c: CuotaElegida) => filas[c.id] ?? { monto: String(c.pendiente), mora: '' };
  const cambiar = (id: number, v: Partial<{ monto: string; mora: string }>, c: CuotaElegida) =>
    setFilas((x) => ({ ...x, [id]: { ...fila(c), ...v } }));
  const t = totalPago(cuotas.map(fila));

  if (activas.length === 0)
    return <p className="text-sm text-tinta-suave">No hay un banco o caja en {moneda} para pagar estas cuotas.</p>;

  return (
    <div className={cn(TARJETA, 'space-y-3 bg-fondo/40 p-3')}>
      <p className="text-sm font-medium text-tinta">
        Una orden de pago para {cuotas.length} {cuotas.length === 1 ? 'cuota' : 'cuotas'}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo label="Desde">
          <select value={cuenta ?? ''} onChange={(e) => setCuenta(Number(e.target.value))}>
            {activas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.moneda})
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Fecha">
          <input type="date" value={f} onChange={(e) => setF(e.target.value)} />
        </Campo>
        <AvisoCartola cuentaId={cuenta} fecha={f} />
        <Campo label="Observación (opcional)">
          <input value={obs} maxLength={500} placeholder="N° de transferencia…" onChange={(e) => setObs(e.target.value)} />
        </Campo>
      </div>
      <ul className="divide-y divide-borde rounded-md border border-borde bg-panel">
        {cuotas.map((c) => {
          const v = fila(c);
          const monto = aNumero(v.monto);
          return (
            <li key={c.id} className="grid gap-2 p-2 sm:grid-cols-[1fr_10rem_10rem] sm:items-end">
              <div className="text-sm">
                <p className="font-medium text-tinta">{c.numero}</p>
                <p className="text-xs text-tinta-suave">
                  {c.vence ? `Vence ${fechaCorta(c.vence)} · ` : ''}falta pagar {dinero(c.pendiente, moneda)}
                  {monto !== null && monto > 0 && monto < c.pendiente && ' · pago parcial'}
                </p>
              </div>
              <Campo label={`Monto (${moneda})`}>
                <input inputMode="decimal" data-miles value={v.monto} onChange={(e) => cambiar(c.id, { monto: e.target.value }, c)} />
              </Campo>
              <Campo label="Interés por mora">
                <input inputMode="decimal" data-miles placeholder="0" value={v.mora} onChange={(e) => cambiar(c.id, { mora: e.target.value }, c)} />
              </Campo>
            </li>
          );
        })}
      </ul>
      <p className="text-sm">
        Sale de la cuenta: <strong className="tabular-nums">{dinero(t.total, moneda)}</strong>
        {t.mora > 0 && (
          <span className="text-tinta-suave">
            {' '}
            ({dinero(t.cuotas, moneda)} de cuotas + {dinero(t.mora, moneda)} de interés)
          </span>
        )}
      </p>
      <p className="text-xs text-tinta-suave">
        Queda como una sola orden de pago (un egreso del banco) aplicada a cada cuota. El interés de cada cuota queda como recargo aparte, pagado con la
        misma orden. Si después se anula la orden, las cuotas vuelven a quedar por pagar.
      </p>
      <ErrorBase error={envio.error} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={pagar.isPending || cuenta === null}
          onClick={() =>
            void envio.enviar(
              pagar.mutateAsync({
                cuentaDineroId: cuenta ?? 0,
                fecha: f,
                observacion: obs,
                cuotas: cuotas.map((c) => {
                  const v = fila(c);
                  const mora = aNumero(v.mora);
                  return { gastoId: c.id, monto: aNumero(v.monto) ?? 0, mora: mora && mora > 0 ? mora : null };
                }),
              }),
              onListo,
            )
          }
        >
          <Save className="size-4" /> {pagar.isPending ? 'Registrando…' : 'Registrar la orden de pago'}
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
