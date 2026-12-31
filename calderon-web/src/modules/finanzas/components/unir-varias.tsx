'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { ErrorAccion } from '@/server/actions/result';
import { ErrorBase } from '@/modules/combustible/components/comun/ui';
import { cn } from '@/shared/lib/cn';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { dinero, type CuentaDinero, type LineaCartola, type Movimiento } from '../domain/finanzas.types';
import { pagosQueSuman, suma } from '../domain/union';
import { useConciliarVarios } from '../queries/hooks';
import { fecha } from './comun';

const A_LA_VISTA = 8;

/** 31/12/2026 · Las líneas marcadas de la cartola, y los pagos (o cobros) que son. Se unen si suman lo mismo. */
export function UnirVarias({ cuenta, lineas, movs, onSacar, onListo }: { cuenta: CuentaDinero; lineas: LineaCartola[]; movs: Movimiento[]; onSacar: () => void; onListo: () => void }) {
  const unir = useConciliarVarios();
  const [tocados, setTocados] = useState<number[] | null>(null);
  const [verTodos, setVerTodos] = useState(false);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const total = suma(lineas);
  const sale = total < 0;
  const mezcla = lineas.some((l) => l.monto < 0 !== sale);
  const lejania = (m: Movimiento) => Math.min(...lineas.map((l) => Math.abs(Date.parse(m.fecha) - Date.parse(l.fecha))));
  const posibles = movs.filter((m) => m.monto < 0 === sale).sort((a, b) => lejania(a) - lejania(b));
  // Mientras no se toque nada, quedan marcados los que suman justo
  const ids = tocados ?? pagosQueSuman(lineas, posibles).map((m) => m.id);
  const elegidos = posibles.filter((m) => ids.includes(m.id));
  const falta = suma([{ monto: total }, { monto: -suma(elegidos) }]);
  // Los marcados siempre a la vista
  const lista = verTodos ? posibles : [...elegidos, ...posibles.filter((m) => !ids.includes(m.id)).slice(0, Math.max(0, A_LA_VISTA - elegidos.length))];
  const que = sale ? 'pagos' : 'cobros';
  const unoConUno = lineas.length === 1 && elegidos.length === 1;

  return (
    <div className="space-y-2 rounded-lg border border-marca/40 bg-marca/5 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-tinta">
          {lineas.length === 1 ? '1 línea marcada' : `${lineas.length} líneas marcadas`}: <span className="font-semibold tabular-nums">{dinero(total, cuenta.moneda)}</span>. ¿Qué {que} son?
        </p>
        <button type="button" className={cn(BOTON_SECUNDARIO, 'h-8 px-3 text-xs')} onClick={onSacar}>
          <X className="size-3.5" /> Desmarcar
        </button>
      </div>
      {mezcla ? (
        <p className="text-alerta">Marcá líneas que sean todas salidas o todas entradas.</p>
      ) : posibles.length === 0 ? (
        <p className="text-alerta">No hay {que} registrados en esta cuenta sin unir con el banco.</p>
      ) : (
        <>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {lista.map((m) => (
              <li key={m.id}>
                <label className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1 hover:bg-hover">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-marca"
                    checked={ids.includes(m.id)}
                    onChange={(e) => setTocados(e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id))}
                  />
                  <span className="min-w-0 flex-1 text-tinta">
                    {m.detalle || m.numero}
                    <span className="block text-xs text-tinta-suave">
                      {fecha(m.fecha)} · {m.numero}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{dinero(m.monto, cuenta.moneda)}</span>
                </label>
              </li>
            ))}
          </ul>
          {!verTodos && posibles.length > lista.length && (
            <button type="button" className="text-xs font-medium text-marca hover:underline" onClick={() => setVerTodos(true)}>
              Ver los {posibles.length}
            </button>
          )}
          <ErrorBase error={error} />
          <div className="flex flex-wrap items-center gap-3 border-t border-borde pt-2">
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={unir.isPending || elegidos.length === 0 || falta !== 0 || unoConUno}
              onClick={async () => {
                setError(null);
                const r = await unir.mutateAsync({ cuentaId: cuenta.id, lineas: lineas.map((l) => l.id), movimientos: elegidos.map((m) => m.id) });
                if (!r.ok) return setError(r.error);
                onListo();
              }}
            >
              <Check className="size-4" /> Unir
            </button>
            <span className={cn(elegidos.length > 0 && falta === 0 ? 'text-exito' : 'text-tinta-suave')}>
              {elegidos.length === 0
                ? `Marcá los ${que}.`
                : unoConUno
                  ? 'Es una línea con un solo movimiento: unilo desde «Decir qué es…».'
                  : falta === 0
                    ? 'Suman lo mismo.'
                    : `Lo marcado suma ${dinero(suma(elegidos), cuenta.moneda)}: la diferencia es ${dinero(Math.abs(falta), cuenta.moneda)}.`}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
