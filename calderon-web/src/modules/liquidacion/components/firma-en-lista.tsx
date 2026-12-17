'use client';

import { useState, type SyntheticEvent } from 'react';
import { CircleCheck, LoaderCircle, PenLine } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { ErrorBase } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { formatearFechaHora } from '@/shared/lib/fechas';
import type { FilaLiquidacion } from '../domain/liquidacion.types';
import { useAdjuntarFirmada } from '../queries/hooks';
import { esSinEscanear, marcaSinEscanear } from './copia-firmada';

/**
 * 17/12/2026 · En la lista de liquidaciones, al lado del chofer: el check «Firmada» o el botón «Ya firmó». Solo para las
 * cerradas (por transferir o transferidas). Guarda la firma igual que «Ya está firmada» de la ficha: el escaneo se sube
 * después desde la ficha. No abre ni cierra la fila.
 */
export function FirmaEnLista({ l, firma }: { l: FilaLiquidacion; firma: { ruta: string | null; en: string | null } | null }) {
  const { zonaHoraria } = useSesion();
  const puede = useCan('liquidacion.liquidaciones:transicionar');
  const adjuntar = useAdjuntarFirmada();
  const envio = useEnvio();
  const [preguntando, setPreguntando] = useState(false);
  if (l.estado !== 'aprobada' && l.estado !== 'pagada') return null;

  const parar = (e: SyntheticEvent) => e.stopPropagation();

  if (firma?.ruta) {
    const sinEscaneo = esSinEscanear(firma.ruta);
    const cuando = firma.en ? ` el ${formatearFechaHora(firma.en, zonaHoraria)}` : '';
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-exito/10 px-2 py-0.5 text-xs font-medium text-exito"
        title={`Firmada${cuando}${sinEscaneo ? ' · falta subir el escaneo (desde la ficha)' : ' · con el escaneo'}`}
      >
        <CircleCheck className="size-3.5" /> Firmada{sinEscaneo ? ' · sin escaneo' : ''}
      </span>
    );
  }
  if (!puede) return null;

  if (preguntando) {
    return (
      <span className="inline-flex items-center gap-1 text-xs" onClick={parar} onKeyDown={parar} role="group">
        <span className="text-tinta">¿Ya firmó?</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md bg-exito px-2 py-0.5 font-medium text-white disabled:opacity-60"
          disabled={adjuntar.isPending}
          onClick={(e) => {
            parar(e);
            void envio.enviar(adjuntar.mutateAsync({ id: l.id, ruta: marcaSinEscanear(l.id) }), () => setPreguntando(false));
          }}
        >
          {adjuntar.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <CircleCheck className="size-3.5" />} Sí
        </button>
        <button
          type="button"
          className="rounded-md border border-borde px-2 py-0.5 text-tinta-suave hover:text-tinta"
          onClick={(e) => {
            parar(e);
            setPreguntando(false);
          }}
        >
          No
        </button>
        <ErrorBase error={envio.error} />
      </span>
    );
  }

  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-full border border-borde px-2 py-0.5 text-xs text-tinta-suave hover:border-marca hover:text-marca"
      onClick={(e) => {
        parar(e);
        setPreguntando(true);
      }}
      title="Avisar que el chofer ya firmó los papeles"
    >
      <PenLine className="size-3.5" /> Ya firmó
    </button>
  );
}
