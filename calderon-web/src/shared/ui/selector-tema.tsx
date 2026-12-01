'use client';

import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { guardarTema, leerTema, type Tema } from './tema';

const OPCIONES: { t: Tema; etiqueta: string; icono: typeof Sun }[] = [
  { t: 'claro', etiqueta: 'Claro', icono: Sun },
  { t: 'oscuro', etiqueta: 'Oscuro', icono: Moon },
  { t: 'auto', etiqueta: 'Automático', icono: Monitor },
];

/** Claro, oscuro o el del sistema. Va en el menú del usuario. */
export function SelectorTema() {
  const [tema, setTema] = useState<Tema>('claro');
  useEffect(() => {
    setTema(leerTema());
    const al = () => setTema(leerTema());
    window.addEventListener('irontrack-tema', al);
    return () => window.removeEventListener('irontrack-tema', al);
  }, []);
  return (
    <div className="px-2 py-1.5">
      <p className="mb-1 text-xs text-tinta-suave">Apariencia</p>
      <div role="radiogroup" aria-label="Apariencia" className="grid grid-cols-3 overflow-hidden rounded-md border border-borde">
        {OPCIONES.map(({ t, etiqueta, icono: Icono }) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={tema === t}
            onClick={() => {
              guardarTema(t);
              setTema(t);
            }}
            className={cn(
              'flex flex-col items-center gap-0.5 px-1 py-1.5 text-[11px]',
              tema === t ? 'bg-marca-suave font-medium text-marca' : 'text-tinta-suave hover:bg-hover hover:text-tinta',
            )}
          >
            <Icono className="size-4" />
            {etiqueta}
          </button>
        ))}
      </div>
    </div>
  );
}
