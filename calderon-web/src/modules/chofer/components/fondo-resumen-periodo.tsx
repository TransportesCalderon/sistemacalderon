'use client';

import { Fragment } from 'react';
import { TD, TH } from '@/modules/catalogos/components/comun';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia } from '@/shared/lib/fechas';
import { dinero } from '../domain/chofer.types';
import type { PeriodoFondo } from '../domain/fondo-periodos';

/**
 * Migración 446 · El resumen del fondo de un período, como la planilla de liquidación: cada entrega con su fecha y una
 * columna por moneda; total entregado, gastos presentados, subtotal, lo devuelto y la diferencia. Aparte, lo extraordinario
 * (adelanto, visa, pasaporte), que no se rinde con tickets.
 */
export function ResumenPeriodo({ p }: { p: PeriodoFondo }) {
  const monedas = p.monedas.map((m) => m.moneda);
  if (monedas.length === 0) return <p className="text-sm text-tinta-suave">Sin entregas ni gastos en este período.</p>;
  const viaje = p.entregas.filter((e) => e.clase === 'viaje');
  const extra = p.entregas.filter((e) => e.clase === 'extraordinario');
  const hayExtra = p.monedas.some((m) => m.extraordinario !== 0);
  const hayCambio = p.monedas.some((m) => m.cambio !== 0);
  const celda = (v: number | null, moneda: string, clase?: string) => (
    <td className={cn(TD, 'text-right tabular-nums', clase)}>{v === null || v === 0 ? '—' : dinero(v, moneda)}</td>
  );
  const total = (titulo: string, de: (m: PeriodoFondo['monedas'][number]) => number | null, fuerte = false, nota?: string) => (
    <tr className={cn(fuerte && 'bg-fondo font-semibold text-tinta')}>
      <td className={TD} colSpan={2}>
        {titulo}
        {nota && <span className="block text-xs font-normal text-tinta-suave">{nota}</span>}
      </td>
      {p.monedas.map((m) => (
        <Fragment key={m.moneda}>{celda(de(m), m.moneda)}</Fragment>
      ))}
    </tr>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-borde">
            <th className={TH}>Fecha</th>
            <th className={TH}>Fondo fijo para viajes</th>
            {monedas.map((m) => (
              <th key={m} className={cn(TH, 'text-right')}>
                {m}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">
          {viaje.map((e) => (
            <tr key={e.id}>
              <td className={cn(TD, 'tabular-nums')}>{formatearFechaDia(e.fecha)}</td>
              <td className={cn(TD, 'text-tinta-suave')}>{e.detalle ?? e.numero}</td>
              {monedas.map((m) => (
                <Fragment key={m}>{celda(e.moneda === m ? e.importe : null, m)}</Fragment>
              ))}
            </tr>
          ))}
          {total('Total entregado al chofer', (m) => m.entregadoViaje, true)}
          {total('Gastos presentados por el chofer', (m) => m.gastos, false, p.monedas.some((m) => m.porRevisar > 0) ? 'Hay gastos por revisar que todavía no cuentan' : undefined)}
          {total('Subtotal', (m) => m.subtotal)}
          {p.devoluciones.map((e) => (
            <tr key={e.id}>
              <td className={cn(TD, 'tabular-nums')}>{formatearFechaDia(e.fecha)}</td>
              <td className={cn(TD, 'text-tinta-suave')}>Devolvió · {e.detalle ?? e.numero}</td>
              {monedas.map((m) => (
                <Fragment key={m}>{celda(e.moneda === m ? e.importe : null, m)}</Fragment>
              ))}
            </tr>
          ))}
          {total('Pesos devueltos', (m) => m.devuelto)}
          {total('Diferencia del fondo de viaje', (m) => m.diferencia, true, 'Positivo: le quedó plata sin rendir (se descuenta). Negativo: gastó de más (se le reintegra).')}
          {hayExtra && (
            <>
              <tr className="border-t-2 border-borde">
                <td className={cn(TD, 'pt-3 text-xs font-semibold uppercase text-tinta-suave')} colSpan={2 + monedas.length}>
                  Extraordinarios del chofer (adelanto, visa, pasaporte…): no se rinden, se descuentan
                </td>
              </tr>
              {extra.map((e) => (
                <tr key={e.id}>
                  <td className={cn(TD, 'tabular-nums')}>{formatearFechaDia(e.fecha)}</td>
                  <td className={cn(TD, 'text-tinta-suave')}>{e.detalle ?? e.numero}</td>
                  {monedas.map((m) => (
                    <Fragment key={m}>{celda(e.moneda === m ? e.importe : null, m)}</Fragment>
                  ))}
                </tr>
              ))}
              {total('Total extraordinarios', (m) => m.extraordinario, true)}
            </>
          )}
          {hayCambio && total('Una moneda cubrió a la otra', (m) => m.cambio, false, 'Al cerrar, lo que sobraba de una moneda cubrió lo que faltaba de la otra, al tipo de cambio contable de la fecha de corte.')}
          {p.cerrado && total('Pasó a la liquidación al cerrar', (m) => m.cierre, true, 'Diferencia del fondo de viaje más los extraordinarios (y lo que hubiera quedado de antes).')}
        </tbody>
      </table>
    </div>
  );
}
