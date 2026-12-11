'use client';

import { useState } from 'react';
import { AlertTriangle, Check, Copy, Landmark } from 'lucide-react';
import { AvisoCartola } from '@/modules/finanzas/components/aviso-cartola';
import { ElegirCuentaDinero } from '@/modules/finanzas/components/elegir-cuenta';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { ErrorBase, Vacio } from '@/modules/combustible/components/comun/ui';
import { useCuentasTransferencia } from '@/modules/chofer/components/use-cuentas';
import { cuentaParaCopiar, type CuentaTransferencia } from '@/modules/chofer/domain/cuenta-transferencia';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia, hoyEnZona } from '@/shared/lib/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { clp } from '../domain/legal.types';
import type { FilaLiquidacion } from '../domain/liquidacion.types';
import { cuentaDelSueldo, sueldosAPagar } from '../domain/sueldos-a-pagar';
import { useLiquidacion, usePagarLiquidacion } from '../queries/hooks';

/**
 * 10/12/2026 · Pestaña «Sueldos a pagar» de Liquidaciones: el listado para Gerencia de lo que hay que transferir
 * (liquidaciones cerradas), con la cuenta de cada chofer, y desde acá se registra cada transferencia.
 */
export function SueldosAPagar({ liquidaciones, moneda }: { liquidaciones: FilaLiquidacion[]; moneda: string }) {
  const puedePagar = useCan('liquidacion.liquidaciones:transicionar');
  const [pagando, setPagando] = useState<number | null>(null);
  const s = sueldosAPagar(liquidaciones);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={cn(TARJETA, 'p-4')}>
          <p className="text-sm text-tinta-suave">Falta transferir</p>
          <p className="text-2xl font-semibold tabular-nums text-tinta">
            {clp(s.total)} <span className="text-sm font-normal text-tinta-suave">{moneda}</span>
          </p>
          <p className="text-xs text-tinta-suave">{s.porPagar.length} sueldo(s)</p>
        </div>
        <div className={cn(TARJETA, 'p-4')}>
          <p className="text-sm text-tinta-suave">Ya transferido</p>
          <p className="text-2xl font-semibold tabular-nums text-tinta">{clp(s.pagados.reduce((a, l) => a + (l.aPagar ?? 0), 0))}</p>
          <p className="text-xs text-tinta-suave">{s.pagados.length} sueldo(s)</p>
        </div>
        <div className={cn(TARJETA, 'p-4')}>
          <p className="text-sm text-tinta-suave">Todavía en preparación</p>
          <p className="text-2xl font-semibold tabular-nums text-tinta">{s.enPreparacion}</p>
          <p className="text-xs text-tinta-suave">Entran acá cuando se cierran (pestaña Liquidaciones)</p>
        </div>
      </div>

      {s.porPagar.length === 0 ? (
        <Vacio icono={<Check className="size-6" />} texto="No hay sueldos por transferir en este período." />
      ) : (
        <div className={cn(TARJETA, 'overflow-x-auto')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-borde">
                <th className={TH}>Chofer</th>
                <th className={TH}>Transferir a</th>
                <th className={cn(TH, 'text-right')}>A transferir ({moneda})</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {s.porPagar.map((l) => (
                <FilaSueldo key={l.id} l={l} moneda={moneda} puedePagar={puedePagar} abierta={pagando === l.id} onAlternar={() => setPagando(pagando === l.id ? null : l.id)} />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-borde font-semibold">
                <td className={TD} colSpan={2}>
                  Total a transferir
                </td>
                <td className={cn(TD, 'text-right tabular-nums')}>{clp(s.total)}</td>
                <td className={TD} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {s.pagados.length > 0 && (
        <details className={cn(TARJETA, 'p-4 text-sm')}>
          <summary className="cursor-pointer font-medium text-tinta">Ya transferidos ({s.pagados.length})</summary>
          <ul className="mt-2 divide-y divide-borde">
            {s.pagados.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
                <span className="text-tinta">{l.chofer}</span>
                <span className="text-xs text-tinta-suave">
                  {l.numero}
                  {l.pagadaEn ? ` · ${formatearFechaDia(l.pagadaEn)}` : ''}
                </span>
                <span className="ml-auto tabular-nums">{clp(l.aPagar)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function FilaSueldo({ l, moneda, puedePagar, abierta, onAlternar }: { l: FilaLiquidacion; moneda: string; puedePagar: boolean; abierta: boolean; onAlternar: () => void }) {
  return (
    <>
      <tr>
        <td className={TD}>
          <span className="font-medium text-tinta">{l.chofer}</span>
          <span className="block text-xs text-tinta-suave">{l.numero}</span>
        </td>
        <td className={TD}>
          <CuentaEnRenglon choferId={l.choferId} moneda={moneda} />
        </td>
        <td className={cn(TD, 'text-right text-base font-semibold tabular-nums')}>{l.aPagar === null ? '—' : clp(l.aPagar)}</td>
        <td className={cn(TD, 'text-right')}>
          {puedePagar && (
            <button type="button" className={abierta ? BOTON_SECUNDARIO : BOTON_PRIMARIO} aria-expanded={abierta} onClick={onAlternar}>
              {abierta ? 'Cancelar' : 'Registrar la transferencia'}
            </button>
          )}
        </td>
      </tr>
      {abierta && (
        <tr>
          <td className={cn(TD, 'bg-fondo/40')} colSpan={4}>
            <FormPago liquidacionId={l.id} onListo={onAlternar} />
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * La cuenta del chofer para copiar. 11/12/2026: en cualquier moneda (se transfiere desde Vita en CLP y llega en la
 * moneda de la cuenta); si tiene más de una, las otras quedan a un toque.
 */
function CuentaEnRenglon({ choferId, moneda }: { choferId: number; moneda: string }) {
  const q = useCuentasTransferencia(choferId);
  if (q.isPending) return <span className="text-xs text-tinta-suave">…</span>;
  if (q.isError) return <span className="text-xs text-tinta-suave">—</span>;
  const c = cuentaDelSueldo(q.data, moneda);
  if (!c) return <span className="text-xs text-alerta">Sin cuenta cargada</span>;
  const otras = q.data.filter((x) => x !== c);
  return (
    <span className="block text-sm">
      <UnaCuenta c={c} moneda={moneda} />
      {otras.length > 0 && (
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer text-tinta-suave">Otras cuentas ({otras.length})</summary>
          <span className="mt-1 block space-y-2">
            {otras.map((o, i) => (
              <UnaCuenta key={o.id ?? i} c={o} moneda={moneda} />
            ))}
          </span>
        </details>
      )}
    </span>
  );
}

function UnaCuenta({ c, moneda }: { c: CuentaTransferencia; moneda: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <span className="block">
      <span className="flex flex-wrap items-center gap-1 text-tinta">
        <Landmark className="size-4 shrink-0" /> {c.banco}
        {c.tipoCuenta && ` · ${c.tipoCuenta}`} · <span className="font-mono">{c.numero}</span>
        <span className="rounded bg-fondo px-1 text-xs text-tinta-suave">{c.moneda}</span>
      </span>
      <span className="block text-xs text-tinta-suave">
        {c.titular}
        {c.titularDocumento && ` · ${c.titularDocumento}`}
        {c.moneda !== moneda && ` · llega en ${c.moneda}`}
      </span>
      <button
        type="button"
        className={cn('inline-flex items-center gap-1 text-xs text-marca underline', copiado && 'text-exito')}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cuentaParaCopiar(c));
            setCopiado(true);
            setTimeout(() => setCopiado(false), 2000);
          } catch {
            setCopiado(false);
          }
        }}
      >
        <Copy className="size-3" /> {copiado ? 'Copiado' : 'Copiar'}
      </button>
    </span>
  );
}

/** Registrar la transferencia de una liquidación cerrada (numera el comprobante de egreso). Lo que se puede, lo decide la base. */
function FormPago({ liquidacionId, onListo }: { liquidacionId: number; onListo: () => void }) {
  const { zonaHoraria } = useSesion();
  const { data: l } = useLiquidacion(liquidacionId);
  const pagar = usePagarLiquidacion();
  const envio = useEnvio();
  const [pago, setPago] = useState({ fecha: hoyEnZona(zonaHoraria) as string, forma: 'Transferencia', banco: '', numero: '', cuentaId: null as number | null });
  // Migración 363: al chofer de baja no se le transfiere mientras le falten cierres
  if (l?.pagoFrenado)
    return (
      <p className="flex items-start gap-2 rounded-lg bg-alerta-suave p-3 text-sm text-alerta">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {l.pagoFrenado}
      </p>
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Campo label="Fecha de la transferencia">
          <input type="date" value={pago.fecha} onChange={(e) => setPago({ ...pago, fecha: e.target.value })} />
        </Campo>
        <Campo label="Forma (opcional)">
          <input value={pago.forma} maxLength={120} placeholder="Transferencia, cheque…" onChange={(e) => setPago({ ...pago, forma: e.target.value })} />
        </Campo>
        <Campo label="Banco (opcional)">
          <input value={pago.banco} maxLength={80} onChange={(e) => setPago({ ...pago, banco: e.target.value })} />
        </Campo>
        <Campo label="N° de cheque u operación">
          <input value={pago.numero} maxLength={40} onChange={(e) => setPago({ ...pago, numero: e.target.value })} />
        </Campo>
        <ElegirCuentaDinero valor={pago.cuentaId} onCambio={(c) => setPago({ ...pago, cuentaId: c })} />
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={pagar.isPending}
          onClick={() => void envio.enviar(pagar.mutateAsync({ id: liquidacionId, fecha: pago.fecha, forma: pago.forma, banco: pago.banco, numero: pago.numero, cuentaId: pago.cuentaId }), onListo)}
        >
          Registrar la transferencia (numera el comprobante de egreso)
        </button>
      </div>
      <AvisoCartola cuentaId={pago.cuentaId} fecha={pago.fecha} />
      <ErrorBase error={envio.error} />
    </div>
  );
}
