'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { mesesParaElegir, nombreMes, sumarMeses } from '@/shared/lib/meses';

const BOTON = 'inline-flex size-8 items-center justify-center rounded-md text-tinta-suave hover:bg-hover disabled:opacity-40';

/**
 * Elegir el mes de un tablero (migración 425): atrás, adelante, la lista de meses y «Este mes».
 * `mes` null = el mes en curso. Los meses son «AAAA-MM-01».
 */
export function ElegirMes({
  mes,
  actual,
  primero,
  onCambiar,
  textoActual,
  textoVolver = 'Volver a este mes',
}: {
  mes: string | null;
  actual: string;
  primero?: string | null;
  onCambiar: (mes: string | null) => void;
  /** Cómo se llama la opción de hoy cuando no es «el mes en curso» (por ejemplo «Últimas 4 semanas»). */
  textoActual?: string;
  textoVolver?: string;
}) {
  const elegido = mes ?? actual;
  const lista = mesesParaElegir(actual, primero ?? null);
  const elegir = (m: string) => onCambiar(m >= actual ? null : m);
  const hayAnterior = lista.includes(sumarMeses(elegido, -1));
  const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <div className="inline-flex items-center rounded-lg border border-borde bg-panel p-0.5" role="group" aria-label="Mes del tablero">
        <button type="button" className={BOTON} aria-label="Mes anterior" disabled={!hayAnterior} onClick={() => elegir(sumarMeses(elegido, -1))}>
          <ChevronLeft className="size-4" />
        </button>
        <select
          aria-label="Mes"
          className="rounded-md bg-transparent px-1 py-1 font-medium text-tinta focus:outline-none"
          value={elegido}
          onChange={(e) => elegir(e.target.value)}
        >
          {(lista.includes(elegido) ? lista : [elegido, ...lista]).map((m) => (
            <option key={m} value={m}>
              {m === actual && textoActual ? textoActual : mayus(nombreMes(m))}
              {m === actual && !textoActual ? ' (en curso)' : ''}
            </option>
          ))}
        </select>
        <button type="button" className={BOTON} aria-label="Mes siguiente" disabled={elegido >= actual} onClick={() => elegir(sumarMeses(elegido, 1))}>
          <ChevronRight className="size-4" />
        </button>
      </div>
      {mes !== null && (
        <button type="button" className={cn('font-medium text-marca hover:underline')} onClick={() => onCambiar(null)}>
          {textoVolver}
        </button>
      )}
    </div>
  );
}
