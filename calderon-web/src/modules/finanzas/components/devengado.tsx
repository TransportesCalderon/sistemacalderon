'use client';

import { useState } from 'react';
import { Save } from 'lucide-react';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { Cargando, Chip, ErrorBase, ErrorLectura, Seccion } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { cn } from '@/shared/lib/cn';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { FilaDesplegable } from '@/shared/ui/fila-desplegable';
import { aMes, mesTexto, mesValido, type GastoDelPeriodo, type MovimientoAlResultado } from '../domain/devengado';
import { dinero } from '../domain/finanzas.types';
import { useEgresoAPago, useGuardarMesDevengado, useRevisarDevengado } from '../queries/devengado.hooks';
import { fecha } from './comun';

/**
 * Migración 408 · Finanzas › Informes › Revisar el devengado. El resultado de cada mes va por lo devengado, no por lo
 * pagado: acá se ve lo que cayó al resultado de un mes por pagos directos (otros egresos a una cuenta de costo o gasto)
 * y los gastos del período, y se dice a qué mes corresponden o qué gasto pagó cada egreso.
 */
export function RevisarDevengado({ desde, hasta }: { desde: string; hasta: string }) {
  const { data, isLoading, isError, error, refetch } = useRevisarDevengado(desde, hasta);
  const puede = useCan('finanzas.cobros_pagos:editar');
  const [abierto, setAbierto] = useState<string | null>(null);
  if (isLoading) return <Cargando texto="Buscando qué cayó en cada mes…" />;
  if (isError || !data) return <ErrorLectura texto="No se pudo revisar el período." onReintentar={() => void refetch()} error={error} />;
  const alternar = (k: string) => setAbierto(abierto === k ? null : k);
  return (
    <div className="space-y-5">
      <p className="text-sm text-tinta-suave">
        El resultado de cada mes es por lo devengado: el costo va al mes en que se produjo, no al mes en que se pagó. Un pago de un gasto ya cargado no
        vuelve a restar. Revisá acá lo que cayó al resultado y corregí el mes cuando corresponda a otro.
      </p>
      <Seccion titulo={`Pagos que fueron directo al resultado · ${data.movimientos.length}`}>
        <p className="text-sm text-tinta-suave">
          Otros egresos (o ingresos) cargados a una cuenta de costo o gasto, muchas veces desde la cartola. Si pagaron un gasto que ya estaba cargado, tocá
          el renglón y elegí «Era el pago de…»: deja de contarse dos veces. Si son de un mes anterior, elegí el mes.
        </p>
        {data.movimientos.length === 0 ? (
          <p className="text-sm text-tinta-suave">No hay pagos directos al resultado en el período.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-y border-borde bg-fondo">
                <tr>
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Qué es</th>
                  <th className={TH}>Cuenta</th>
                  <th className={cn(TH, 'text-right')}>Monto</th>
                  <th className={TH}>Corresponde a</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {data.movimientos.map((m) => (
                  <FilaDesplegable
                    key={m.id}
                    abierta={abierto === `m${m.id}`}
                    onAlternar={() => alternar(`m${m.id}`)}
                    columnas={5}
                    detalle={puede ? <CorregirMovimiento m={m} onListo={() => setAbierto(null)} /> : <p className="text-sm text-tinta-suave">Lo corrige Finanzas.</p>}
                  >
                    <td className={cn(TD, 'whitespace-nowrap tabular-nums')}>{fecha(m.fecha)}</td>
                    <td className={TD}>
                      {m.descripcion ?? (m.tipo === 'egreso' ? 'Otro egreso' : 'Otro ingreso')}
                      <span className="block text-xs text-tinta-suave">
                        {m.numero} · {m.cuentaDinero}
                        {m.conciliado && ' · conciliado'}
                      </span>
                    </td>
                    <td className={cn(TD, 'text-tinta-suave')}>{m.cuenta}</td>
                    <td className={cn(TD, 'text-right whitespace-nowrap tabular-nums')}>
                      {m.tipo === 'ingreso' ? '+' : '−'}
                      {dinero(m.monto, m.moneda)}
                    </td>
                    <td className={TD}>
                      {m.devengado ? <Chip tono="exito">{mesTexto(aMes(m.devengado))}</Chip> : <span className="text-tinta-suave">{mesTexto(aMes(m.fecha))}</span>}
                      {m.candidatos.length > 0 && <span className="block text-xs text-alerta">¿Pagó un gasto ya cargado?</span>}
                    </td>
                  </FilaDesplegable>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Seccion>
      <Seccion titulo={`Gastos del período · ${data.gastos.length}`}>
        <p className="text-sm text-tinta-suave">
          Cada gasto va al mes de su documento. Si el costo es de un mes anterior (la factura de noviembre que llegó en diciembre), tocá el renglón y elegí
          el mes.
        </p>
        {data.gastos.length === 0 ? (
          <p className="text-sm text-tinta-suave">No hay gastos en el período.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-y border-borde bg-fondo">
                <tr>
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Gasto</th>
                  <th className={TH}>Cuenta</th>
                  <th className={cn(TH, 'text-right')}>Total</th>
                  <th className={TH}>Corresponde a</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {data.gastos.map((g) => (
                  <FilaDesplegable
                    key={g.id}
                    abierta={abierto === `g${g.id}`}
                    onAlternar={() => alternar(`g${g.id}`)}
                    columnas={5}
                    detalle={puede ? <ElegirMes tipo="gasto" id={g.id} fecha={g.fecha} actual={g.devengado} onListo={() => setAbierto(null)} /> : <p className="text-sm text-tinta-suave">Lo corrige Finanzas.</p>}
                  >
                    <td className={cn(TD, 'whitespace-nowrap tabular-nums')}>{fecha(g.fecha)}</td>
                    <td className={TD}>
                      {g.descripcion}
                      <span className="block text-xs text-tinta-suave">
                        {g.numero}
                        {g.proveedor && ` · ${g.proveedor}`}
                      </span>
                    </td>
                    <td className={cn(TD, 'text-tinta-suave')}>{g.cuenta}</td>
                    <td className={cn(TD, 'text-right whitespace-nowrap tabular-nums')}>{dinero(g.total, g.moneda)}</td>
                    <td className={TD}>{celdaMes(g)}</td>
                  </FilaDesplegable>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Seccion>
    </div>
  );
}

const celdaMes = (g: GastoDelPeriodo) =>
  g.devengado ? <Chip tono="exito">{mesTexto(aMes(g.devengado))}</Chip> : <span className="text-tinta-suave">{mesTexto(aMes(g.fecha))}</span>;

function CorregirMovimiento({ m, onListo }: { m: MovimientoAlResultado; onListo: () => void }) {
  const aPago = useEgresoAPago();
  const envio = useEnvio();
  return (
    <div className="space-y-3">
      {m.candidatos.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-tinta">¿Era el pago de un gasto ya cargado?</p>
          <p className="text-xs text-tinta-suave">
            Pasa a ser el pago de ese gasto: deja de restar en el resultado (el costo ya está en el mes del gasto). Mantiene el número y la conciliación.
          </p>
          <ul className="space-y-1">
            {m.candidatos.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 text-sm">
                <button
                  type="button"
                  className={BOTON_SECUNDARIO}
                  disabled={aPago.isPending}
                  onClick={() => void envio.enviar(aPago.mutateAsync({ movimientoId: m.id, gastoId: c.id }), onListo)}
                >
                  Era el pago de {c.numero}
                </button>
                <span className="text-tinta-suave">
                  {fecha(c.fecha)} · {c.descripcion}
                  {c.proveedor && ` · ${c.proveedor}`} · falta pagar {dinero(c.saldo, c.moneda)}
                </span>
              </li>
            ))}
          </ul>
          <ErrorBase error={envio.error} />
        </div>
      )}
      <ElegirMes tipo="movimiento" id={m.id} fecha={m.fecha} actual={m.devengado} onListo={onListo} />
    </div>
  );
}

function ElegirMes({ tipo, id, fecha: f, actual, onListo }: { tipo: 'gasto' | 'movimiento'; id: number; fecha: string; actual: string | null; onListo: () => void }) {
  const guardar = useGuardarMesDevengado();
  const envio = useEnvio();
  const [mes, setMes] = useState(aMes(actual) || aMes(f));
  const valido = mesValido(mes, f);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Campo label="Corresponde al mes" ayuda={`Vacío o ${mesTexto(aMes(f))} = el mes de la fecha. Puede ser un mes anterior.`}>
        <input type="month" value={mes} max={aMes(f)} onChange={(e) => setMes(e.target.value)} />
      </Campo>
      <button
        type="button"
        className={BOTON_PRIMARIO}
        disabled={guardar.isPending || !valido}
        onClick={() => void envio.enviar(guardar.mutateAsync({ tipo, id, mes: mes === aMes(f) ? null : mes }), onListo)}
      >
        <Save className="size-4" /> Guardar el mes
      </button>
      {!valido && <p className="text-xs text-error">No puede ser posterior a {mesTexto(aMes(f))}.</p>}
      <ErrorBase error={envio.error} />
    </div>
  );
}
