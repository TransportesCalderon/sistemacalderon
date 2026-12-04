'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LoaderCircle } from 'lucide-react';
import { Cargando, Chip, ErrorLectura } from '@/modules/combustible/components/comun/ui';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { hoyEnZona } from '@/shared/lib/fechas';
import { Campo } from '@/shared/ui/campo';
import { dinero } from '../domain/finanzas.types';
import {
  ETIQUETA_PERIODO_MAYOR,
  ETIQUETA_RENGLON_MAYOR,
  PERIODOS_MAYOR,
  periodoMayor,
  textoRemitosSinFactura,
  type OpcionesMayor,
} from '../domain/mayor-proveedor';
import { useMayorProveedor } from '../queries/orden-pago.hooks';
import { fecha } from './comun';

/**
 * Migración 417 · Los movimientos del proveedor por fecha, como el mayor de un ERP: saldo anterior, debe, haber y saldo
 * en cada renglón, y el saldo final. Se elige el período y si se ven también los remitos de combustible (no suman).
 */
export function MayorProveedor({ proveedorId, moneda, conRemitos = false }: { proveedorId: number; moneda: string; conRemitos?: boolean }) {
  const { zonaHoraria } = useSesion();
  const hoy = hoyEnZona(zonaHoraria) as string;
  const [op, setOp] = useState<OpcionesMayor>({ ...periodoMayor(hoy, 'tres_meses'), remitos: conRemitos });
  const { data, isPending, isError, error, refetch, isFetching } = useMayorProveedor(proveedorId, moneda, op);
  const plata = (n: number) => dinero(n, data?.moneda ?? moneda);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <Campo label="Desde">
            <input type="date" value={op.desde} max={op.hasta} onChange={(e) => e.target.value && setOp({ ...op, desde: e.target.value })} />
          </Campo>
        </div>
        <div className="w-40">
          <Campo label="Hasta">
            <input type="date" value={op.hasta} min={op.desde} onChange={(e) => e.target.value && setOp({ ...op, hasta: e.target.value })} />
          </Campo>
        </div>
        <div className="flex flex-wrap gap-1 pb-1">
          {PERIODOS_MAYOR.map((p) => {
            const r = periodoMayor(hoy, p);
            const activo = r.desde === op.desde && r.hasta === op.hasta;
            return (
              <button
                key={p}
                type="button"
                className={cn('rounded-full border px-2.5 py-1 text-xs', activo ? 'border-marca bg-marca-suave font-medium text-marca' : 'border-borde text-tinta-suave hover:bg-hover')}
                onClick={() => setOp({ ...op, ...r })}
              >
                {ETIQUETA_PERIODO_MAYOR[p]}
              </button>
            );
          })}
        </div>
        <div className="pb-1">
          <span className="sr-only">Qué se muestra</span>
          <div role="radiogroup" aria-label="Qué se muestra" className="inline-flex overflow-hidden rounded-md border border-borde text-sm">
            {[
              { v: false, etiqueta: 'Solo facturas y O/P' },
              { v: true, etiqueta: 'Con remitos sin facturar' },
            ].map((o) => (
              <button
                key={o.etiqueta}
                type="button"
                role="radio"
                aria-checked={op.remitos === o.v}
                className={cn('px-3 py-1.5', op.remitos === o.v ? 'bg-marca-suave font-medium text-marca' : 'text-tinta-suave hover:bg-hover hover:text-tinta')}
                onClick={() => setOp({ ...op, remitos: o.v })}
              >
                {o.etiqueta}
              </button>
            ))}
          </div>
        </div>
        {isFetching && !isPending && <LoaderCircle className="mb-2 size-4 animate-spin text-tinta-suave" />}
      </div>

      {isPending ? (
        <Cargando texto="Buscando los movimientos…" />
      ) : isError ? (
        <ErrorLectura texto="No se pudieron leer los movimientos." onReintentar={() => void refetch()} error={error} />
      ) : !data ? (
        <p className="rounded-lg border border-alerta/30 bg-alerta-suave p-3 text-sm text-alerta">
          Para ver los movimientos por fecha falta correr la migración <b>20261203200000_cuenta_proveedor_movimientos.sql</b>.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-fondo p-3 text-sm tabular-nums">
            <span>
              Saldo al {fecha(op.desde)}: <strong>{plata(data.saldoAnterior)}</strong>
            </span>
            <span>Facturas {plata(data.debe)}</span>
            <span>Pagos {plata(data.haber)}</span>
            <span>
              Saldo al {fecha(data.hasta)}: <strong>{plata(data.saldoFinal)}</strong>
            </span>
            {data.conRemitos && data.remitosSuman && data.saldoFacturas !== null && (
              <span className="text-tinta-suave">
                (facturas {plata(data.saldoFacturas)} + remitos sin facturar {plata(data.remitos.sinFacturaImporte)})
              </span>
            )}
            {data.conRemitos && !data.remitosSuman && textoRemitosSinFactura(data.remitos, plata) && (
              <span className="text-tinta-suave">{textoRemitosSinFactura(data.remitos, plata)} (no suman)</span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-tinta-suave">
                  <th className="py-1 pr-3 font-medium">Fecha</th>
                  <th className="py-1 pr-3 font-medium">Comprobante</th>
                  <th className="py-1 pr-3 font-medium">Detalle</th>
                  <th className="py-1 pr-3 text-right font-medium">Debe</th>
                  <th className="py-1 pr-3 text-right font-medium">Haber</th>
                  <th className="py-1 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                <tr className="bg-fondo/60 text-tinta-suave">
                  <td className="py-1.5 pr-3 whitespace-nowrap">{fecha(op.desde)}</td>
                  <td className="py-1.5 pr-3" colSpan={4}>
                    Saldo anterior
                  </td>
                  <td className="py-1.5 text-right font-medium whitespace-nowrap tabular-nums">{plata(data.saldoAnterior)}</td>
                </tr>
                {data.movimientos.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-3 text-center text-sm text-tinta-suave">
                      No hay movimientos en este período.
                    </td>
                  </tr>
                )}
                {data.movimientos.map((m) =>
                  m.tipo === 'remito' && data.remitosSuman ? (
                    // Migración 435: el remito suma a la deuda el día de la carga
                    <tr key={`remito-${m.id}`}>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fecha(m.fecha)}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        Remito <span className="text-tinta-suave">{m.numero}</span>
                      </td>
                      <td className="py-1.5 pr-3">
                        {m.detalle}{' '}
                        {m.factura ? (
                          <span className="text-tinta-suave">
                            · en la factura{' '}
                            {m.gastoId ? (
                              <Link href={`/finanzas/gastos/${m.gastoId}`} className="text-marca hover:underline">
                                {m.facturaDocumento ?? m.factura}
                              </Link>
                            ) : (
                              (m.facturaDocumento ?? m.factura)
                            )}
                          </span>
                        ) : (
                          <Chip tono="alerta">Sin facturar</Chip>
                        )}
                      </td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{plata(m.debe)}</td>
                      <td className="py-1.5 pr-3" />
                      <td className="py-1.5 text-right font-medium whitespace-nowrap tabular-nums">{plata(m.saldo)}</td>
                    </tr>
                  ) : m.tipo === 'remitos_facturados' ? (
                    // La factura reemplaza a los remitos que trae: se descuentan (la diferencia es IVA o ajuste de precio)
                    <tr key={`remitos-facturados-${m.id}`} className="text-tinta-suave">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fecha(m.fecha)}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">Remitos facturados</td>
                      <td className="py-1.5 pr-3">{m.detalle} (los reemplaza la factura)</td>
                      <td className="py-1.5 pr-3" />
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{plata(m.haber)}</td>
                      <td className="py-1.5 text-right font-medium whitespace-nowrap tabular-nums text-tinta">{plata(m.saldo)}</td>
                    </tr>
                  ) : m.tipo === 'remito' ? (
                    <tr key={`remito-${m.id}`} className="text-tinta-suave">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fecha(m.fecha)}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        Remito <span>{m.numero}</span>
                      </td>
                      <td className="py-1.5 pr-3">
                        {m.detalle} · <span className="tabular-nums">{plata(m.importe)}</span>{' '}
                        {m.factura ? (
                          <span>
                            · en la factura{' '}
                            {m.gastoId ? (
                              <Link href={`/finanzas/gastos/${m.gastoId}`} className="text-marca hover:underline">
                                {m.facturaDocumento ?? m.factura}
                              </Link>
                            ) : (
                              (m.facturaDocumento ?? m.factura)
                            )}
                          </span>
                        ) : (
                          <Chip tono="alerta">Sin factura</Chip>
                        )}
                      </td>
                      <td className="py-1.5 pr-3 text-right" colSpan={2}>
                        <span className="text-xs">no suma</span>
                      </td>
                      <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{plata(m.saldo)}</td>
                    </tr>
                  ) : (
                    <tr key={`${m.tipo}-${m.id}`}>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fecha(m.fecha)}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        {ETIQUETA_RENGLON_MAYOR[m.tipo]}{' '}
                        {m.tipo === 'factura' && m.gastoId ? (
                          <Link href={`/finanzas/gastos/${m.gastoId}`} className="text-marca hover:underline">
                            {m.numero}
                          </Link>
                        ) : (
                          <span className="text-tinta-suave">{m.numero}</span>
                        )}
                      </td>
                      <td className="py-1.5 pr-3">
                        {m.detalle}
                        {m.cuenta && <span className="text-tinta-suave"> · {m.cuenta}</span>}
                        {m.tipo === 'factura' && m.vence && <span className="text-tinta-suave"> · vence {fecha(m.vence)}</span>}
                        {m.tipo === 'factura' && m.remitos > 0 && (
                          <span className="text-tinta-suave">
                            {' '}
                            · {m.remitos} {m.remitos === 1 ? 'remito' : 'remitos'}
                          </span>
                        )}
                        {m.tipo === 'factura' && (m.pendiente ?? 0) > 0 && <span className="text-tinta-suave"> · falta pagar {plata(m.pendiente ?? 0)}</span>}
                        {m.tipo === 'orden_pago' && (m.pendiente ?? 0) > 0 && <span className="text-tinta-suave"> · a cuenta {plata(m.pendiente ?? 0)}</span>}
                      </td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{m.debe > 0 ? plata(m.debe) : ''}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{m.haber > 0 ? plata(m.haber) : ''}</td>
                      <td className="py-1.5 text-right font-medium whitespace-nowrap tabular-nums">{plata(m.saldo)}</td>
                    </tr>
                  ),
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-borde font-semibold">
                  <td className="py-1.5 pr-3" colSpan={3}>
                    Totales del período · saldo al {fecha(data.hasta)}
                  </td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{plata(data.debe)}</td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{plata(data.haber)}</td>
                  <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{plata(data.saldoFinal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-tinta-suave">
            Por fecha, de lo más viejo a lo más nuevo. El saldo es lo que se le debe al proveedor después de cada renglón.
            {data.conRemitos &&
              (data.remitosSuman
                ? ' Con remitos: cada remito suma lo que cuesta el día de la carga y, cuando llega la factura, la factura suma su total y descuenta los remitos que trae (la diferencia es IVA o ajuste de precio). Así el saldo es lo que se le debe aunque no esté facturado.'
                : ' Los remitos (cargas de combustible) se ven en gris y no suman: la deuda la hace la factura.')}
          </p>
        </>
      )}
    </div>
  );
}
