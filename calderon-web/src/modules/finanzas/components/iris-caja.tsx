'use client';

import { useState } from 'react';
import Image from 'next/image';
import { ChevronDown, ChevronRight, LoaderCircle, TriangleAlert } from 'lucide-react';
import irisLogo from '@/modules/ia/asistente/iris-logo.png';
import { cn } from '@/shared/lib/cn';
import { BOTON_SECUNDARIO, CONTROL_FILTRO, TARJETA } from '@/shared/ui/clases';
import { leerMonto, plataClara, type EstadoIris, type PrioridadIris } from '../domain/iris-caja';
import { useIrisCaja } from '../queries/plan-caja.hooks';

/**
 * Migración 418 · «Iris recomienda» arriba del planificador de caja: qué pagar primero, en este orden: combustible y
 * fondos de los choferes, sueldos del 4.º día hábil, ningún leasing con 3 cuotas atrasadas y, con lo que sobra, lo que
 * cobra interés. Los textos los escribe la base; acá se muestran. Es una propuesta: los pagos se registran en Por pagar.
 */
const BORDE: Record<EstadoIris, string> = {
  rojo: 'border-error/40 bg-error-suave',
  ambar: 'border-alerta/40 bg-alerta-suave',
  verde: 'border-exito/30 bg-exito/10',
  gris: 'border-borde bg-panel',
};
const PUNTO: Record<EstadoIris, string> = { rojo: 'bg-error', ambar: 'bg-alerta', verde: 'bg-exito', gris: 'bg-tinta-suave/40' };
const PALABRA: Record<EstadoIris, string> = { rojo: 'Urgente', ambar: 'Atención', verde: 'En orden', gris: 'Nada que hacer' };
const COLOR: Record<EstadoIris, string> = { rojo: 'text-error', ambar: 'text-alerta', verde: 'text-exito', gris: 'text-tinta-suave' };

export function IrisCaja({ onVerPorPagar }: { onVerPorPagar?: () => void }) {
  const [entraTexto, setEntraTexto] = useState('');
  const [entra, setEntra] = useState<number | null>(null);
  const q = useIrisCaja(entra);
  if (q.isPending) return null;
  if (q.isError || !q.data) return null; // sin la migración 418, o sin permiso: no se muestra nada
  const d = q.data;
  const montoValido = Number.isFinite(leerMonto(entraTexto)) && leerMonto(entraTexto) > 0;
  return (
    <section aria-label="Iris recomienda" className={cn(TARJETA, 'space-y-4 border-2 p-4', d.estado === 'rojo' ? 'border-error/40' : d.estado === 'ambar' ? 'border-alerta/40' : 'border-exito/30')}>
      <header className="flex items-start gap-3">
        <Image src={irisLogo} alt="" aria-hidden className="size-10 shrink-0 object-contain" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide text-tinta-suave uppercase">
            Iris recomienda
            <span className={cn('inline-flex items-center gap-1 normal-case', COLOR[d.estado])}>
              <span className={cn('size-2 rounded-full', PUNTO[d.estado])} /> {PALABRA[d.estado]}
            </span>
            {q.isFetching && <LoaderCircle className="size-3.5 animate-spin" aria-label="Actualizando" />}
          </p>
          <p className="mt-1 text-lg leading-snug font-semibold text-tinta">{d.titulo}</p>
          <p className="mt-1 text-xs text-tinta-suave">
            Con {plataClara(d.plata)} {d.entra > 0 ? `(la caja de hoy más ${plataClara(d.entra)} que entran)` : 'en caja hoy'}.
          </p>
        </div>
      </header>

      <ol className="space-y-2">
        {d.prioridades.map((p) => (
          <Prioridad key={p.codigo} p={p} />
        ))}
      </ol>

      {d.datosQueFaltan.length > 0 && <DatosQueFaltan avisos={d.datosQueFaltan} />}

      <form
        className="flex flex-wrap items-center gap-2 border-t border-borde pt-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          setEntra(montoValido ? leerMonto(entraTexto) : null);
        }}
      >
        <label className="text-tinta-suave" htmlFor="iris-entra">
          ¿Y si entra plata?
        </label>
        <input
          id="iris-entra"
          className={cn(CONTROL_FILTRO, 'w-44')}
          inputMode="decimal"
          placeholder="Ej. 150 millones"
          value={entraTexto}
          onChange={(e) => setEntraTexto(e.target.value)}
        />
        <button type="submit" className={BOTON_SECUNDARIO} disabled={!montoValido}>
          Ver qué conviene
        </button>
        {entra !== null && (
          <button type="button" className="text-xs text-tinta-suave underline" onClick={() => (setEntra(null), setEntraTexto(''))}>
            Volver a la caja de hoy
          </button>
        )}
        {onVerPorPagar && (
          <button type="button" className="ml-auto text-sm font-medium text-marca hover:underline" onClick={onVerPorPagar}>
            Ir a Por pagar
          </button>
        )}
      </form>
      <p className="text-xs text-tinta-suave">{d.reglas} Es una propuesta: los pagos se registran en Por pagar.</p>
    </section>
  );
}

function Prioridad({ p }: { p: PrioridadIris }) {
  const [porQue, setPorQue] = useState(false);
  return (
    <li className={cn('rounded-lg border p-3', BORDE[p.estado])}>
      <div className="flex items-start gap-3">
        <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white', PUNTO[p.estado])} aria-hidden>
          {p.orden}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold text-tinta">
            {p.titulo}
            <span className={cn('text-xs font-semibold', COLOR[p.estado])}>{PALABRA[p.estado]}</span>
          </p>
          <p className="text-sm text-tinta">{p.texto}</p>

          {p.contratos.length > 0 && (
            <ul className="space-y-1 pt-1 text-sm">
              {p.contratos.map((c) => (
                <li key={c.contrato} className="flex gap-2">
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', PUNTO[c.estado])} />
                  <span>
                    <span className="font-medium text-tinta">{c.contrato}</span>
                    <span className="text-tinta"> · {c.texto}</span>
                    {!c.alcanza && c.estado === 'rojo' && <span className="text-error"> Hoy no alcanza.</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {p.pagos.length > 0 && (
            <ol className="space-y-1 pt-1 text-sm">
              {p.pagos.map((x, i) => (
                <li key={`${x.aQuien}-${i}`} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-tinta-suave">{i + 1}.</span>
                  <span className="font-medium text-tinta">{x.aQuien}</span>
                  <span className="text-tinta tabular-nums">{plataClara(x.monto)}</span>
                  <span className="text-xs text-tinta-suave">{x.porQue}</span>
                </li>
              ))}
            </ol>
          )}
          {p.despues && <p className="text-sm text-tinta">{p.despues}</p>}

          {p.porQue && (
            <button type="button" className="inline-flex items-center gap-1 text-xs text-tinta-suave hover:text-tinta" aria-expanded={porQue} onClick={() => setPorQue(!porQue)}>
              {porQue ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} ¿Por qué va {p.orden === 1 ? 'primero' : 'en este lugar'}?
            </button>
          )}
          {porQue && <p className="text-xs text-tinta-suave">{p.porQue}</p>}
        </div>
      </div>
    </li>
  );
}

function DatosQueFaltan({ avisos }: { avisos: string[] }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="rounded-lg border border-alerta/30 bg-alerta-suave p-3 text-sm text-tinta">
      <button type="button" className="flex w-full items-center gap-2 text-left font-medium" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        <TriangleAlert className="size-4 shrink-0 text-alerta" />
        Antes de confiar del todo en estos números: {avisos.length === 1 ? 'hay 1 dato por revisar' : `hay ${avisos.length} datos por revisar`}
        {abierto ? <ChevronDown className="ml-auto size-4" /> : <ChevronRight className="ml-auto size-4" />}
      </button>
      {abierto && (
        <ul className="mt-2 list-disc space-y-1 pl-6 text-xs">
          {avisos.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
