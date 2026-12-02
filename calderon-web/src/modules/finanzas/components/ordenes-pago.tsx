'use client';

import { useState } from 'react';
import { HandCoins, X } from 'lucide-react';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo, Cargando, Chip, ErrorBase, ErrorLectura, Vacio } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { cn } from '@/shared/lib/cn';
import { CONTROL_FILTRO, TARJETA } from '@/shared/ui/clases';
import { dinero } from '../domain/finanzas.types';
import { totalesOrdenes } from '../domain/ordenes-pago';
import { useAnularOrdenPago } from '../queries/orden-pago.hooks';
import { useOrdenesPago } from '../queries/ordenes-pago.hooks';
import { fecha } from './comun';

/**
 * Migración 411 · Pestaña «Órdenes de pago» de Cobros y pagos, como «Recibos»: lo que se le pagó a cada proveedor, de qué
 * cuenta salió, a qué facturas o cuotas se aplicó y lo que quedó a cuenta (por defecto, los últimos 90 días).
 */
export function OrdenesPago() {
  const puedeAnular = useCan('finanzas.cobros_pagos:transicionar');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [buscar, setBuscar] = useState('');
  const { data, isLoading, isError, error, refetch } = useOrdenesPago(desde || null, hasta || null);
  const anular = useAnularOrdenPago();
  const envio = useEnvio();
  const q = buscar.trim().toLowerCase();
  const lista = (data ?? []).filter(
    (o) =>
      !q ||
      o.numero.toLowerCase().includes(q) ||
      o.proveedor.toLowerCase().includes(q) ||
      (o.observacion ?? '').toLowerCase().includes(q) ||
      o.aplicaciones.some((a) => a.numero.toLowerCase().includes(q) || (a.documento ?? '').toLowerCase().includes(q)),
  );
  const totales = totalesOrdenes(lista);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex items-center gap-1 text-sm text-tinta-suave">
          Desde <input type="date" className={CONTROL_FILTRO} value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label className="flex items-center gap-1 text-sm text-tinta-suave">
          Hasta <input type="date" className={CONTROL_FILTRO} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <input
          type="search"
          className={cn(CONTROL_FILTRO, 'min-w-48')}
          placeholder="Buscar proveedor, OP o factura…"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
        <p className="text-sm text-tinta-suave">Las órdenes de pago se hacen en «Por pagar», con «Pagar» en la fila del proveedor o tildando sus cuotas.</p>
      </div>
      <ErrorBase error={envio.error} />
      {isLoading ? (
        <Cargando texto="Buscando órdenes de pago…" />
      ) : isError ? (
        <ErrorLectura texto="No se pudieron leer las órdenes de pago." onReintentar={() => void refetch()} error={error} />
      ) : data === null || data === undefined ? (
        <p className="text-sm text-tinta-suave">Falta correr la migración 411 en la base.</p>
      ) : lista.length === 0 ? (
        <Vacio icono={<HandCoins className="size-6" />} texto={q ? 'Ninguna orden de pago coincide con la búsqueda.' : 'No hay órdenes de pago en ese período.'} />
      ) : (
        <>
          {totales.length > 0 && (
            <p className="text-sm text-tinta-suave">
              {lista.length} {lista.length === 1 ? 'orden' : 'órdenes'} · pagado{' '}
              <strong className="text-tinta tabular-nums">{totales.map((t) => dinero(t.total, t.moneda)).join(' · ')}</strong>
            </p>
          )}
          <div className={cn(TARJETA, 'overflow-x-auto')}>
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-borde bg-fondo">
                <tr>
                  <th className={TH}>Orden de pago</th>
                  <th className={TH}>Proveedor</th>
                  <th className={TH}>Facturas y cuotas</th>
                  <th className={cn(TH, 'text-right')}>Total</th>
                  <th className={TH} />
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {lista.map((o) => (
                  <tr key={o.id} className={cn('align-top', o.estado === 'anulado' && 'text-tinta-suave')}>
                    <td className={cn(TD, 'tabular-nums')}>
                      <span className="font-medium">{o.numero}</span>
                      <span className="block text-xs text-tinta-suave">
                        {fecha(o.fecha)} · {o.cuenta}
                      </span>
                      {o.conciliado && (
                        <span className="mt-0.5 block">
                          <Chip tono="exito">Conciliada</Chip>
                        </span>
                      )}
                    </td>
                    <td className={TD}>
                      {o.proveedor}
                      {o.observacion && <span className="block text-xs text-tinta-suave">{o.observacion}</span>}
                      {o.estado === 'anulado' && (
                        <span className="block text-xs">
                          <Chip tono="neutro">Anulada</Chip> {o.motivoAnulacion}
                        </span>
                      )}
                    </td>
                    <td className={TD}>
                      {o.aplicaciones.length === 0 && o.aCuenta === 0 ? (
                        <span className="text-tinta-suave">—</span>
                      ) : (
                        <ul className="space-y-0.5">
                          {o.aplicaciones.map((a) => (
                            <li key={a.gastoId} className="flex justify-between gap-3 tabular-nums" title={a.descripcion}>
                              <span>
                                {a.interes ? 'Interés por mora' : a.numero}
                                {!a.interes && a.documento && <span className="text-tinta-suave"> · N° {a.documento}</span>}
                              </span>
                              <span>{dinero(a.monto, o.moneda)}</span>
                            </li>
                          ))}
                          {o.aCuenta > 0 && (
                            <li className="flex justify-between gap-3 text-tinta-suave tabular-nums">
                              <span>Quedó a cuenta</span>
                              <span>{dinero(o.aCuenta, o.moneda)}</span>
                            </li>
                          )}
                        </ul>
                      )}
                    </td>
                    <td className={cn(TD, 'text-right whitespace-nowrap tabular-nums')}>
                      <span className="font-medium">{dinero(o.monto, o.moneda)}</span>
                      {o.cuentaMoneda !== o.moneda && o.salio !== null && (
                        <span className="block text-xs text-tinta-suave">salió {dinero(o.salio, o.cuentaMoneda)}</span>
                      )}
                    </td>
                    <td className={cn(TD, 'text-right')}>
                      {puedeAnular && o.estado === 'vigente' && (
                        <AccionConMotivo
                          etiqueta="Anular"
                          icono={<X className="size-4" />}
                          titulo={`Anular ${o.numero}`}
                          explicacion="Se anula el pago: la plata vuelve al banco o a la caja y las facturas o cuotas que canceló vuelven a quedar por pagar (y el interés por mora que pagó se anula)."
                          ocupado={anular.isPending}
                          error={envio.error}
                          onConfirmar={async (motivo) => {
                            const res = await anular.mutateAsync({ id: o.id, motivo });
                            if (!res.ok) envio.setError(res.error);
                            return res.ok;
                          }}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
