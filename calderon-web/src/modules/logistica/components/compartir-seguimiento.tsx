'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, LoaderCircle, MessageCircle, Share2 } from 'lucide-react';
import { ErrorBase } from '@/modules/combustible/components/comun/ui';
import type { ErrorAccion } from '@/server/actions/result';
import { browserDb } from '@/shared/supabase/browser';
import { BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { anularEnlacesSeguimiento, crearEnlaceSeguimiento } from '../actions/enlace-seguimiento.actions';
import { enlaceSeguimientoRepository } from '../repositories/enlace-seguimiento.repository';

const fecha = (iso: string, zona: string) =>
  new Date(iso).toLocaleString('es-AR', { timeZone: zona, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * Migración 486 · Enlace para que el cliente vea dónde está su carga, sin usuario ni clave. Solo muestra la posición
 * (sin el chofer), deja de mostrarla al entregarse la carga y se vence solo. El enlace se ve una sola vez al crearlo.
 */
export function CompartirSeguimiento({ servicioId, zona }: { servicioId: number; zona: string }) {
  const qc = useQueryClient();
  const clave = ['logistica', 'enlace-seguimiento', servicioId] as const;
  const estado = useQuery({ queryKey: clave, queryFn: () => enlaceSeguimientoRepository(browserDb()).estado(servicioId), staleTime: 60_000 });
  const [link, setLink] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const crear = useMutation({ mutationFn: crearEnlaceSeguimiento, onSuccess: () => qc.invalidateQueries({ queryKey: clave }) });
  const anular = useMutation({ mutationFn: anularEnlacesSeguimiento, onSuccess: () => qc.invalidateQueries({ queryKey: clave }) });

  if (estado.data === null) return null; // la base todavía no tiene la migración 485
  const e = estado.data;
  const mensaje = link ? `Podés seguir tu carga en vivo acá: ${link}` : '';

  return (
    <div className="rounded-lg border border-borde p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Share2 className="size-4 text-marca" />
        <span className="font-medium text-tinta">Seguimiento para el cliente</span>
        {e && e.activos > 0 && (
          <span className="text-xs text-tinta-suave">
            {e.activos === 1 ? '1 enlace activo' : `${e.activos} enlaces activos`}
            {e.venceEn && ` hasta el ${fecha(e.venceEn, zona)}`} · {e.visitas === 1 ? '1 visita' : `${e.visitas} visitas`}
            {e.ultimaVisita && ` (última ${fecha(e.ultimaVisita, zona)})`}
          </span>
        )}
        <span className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            className={BOTON_SECUNDARIO}
            disabled={crear.isPending}
            onClick={async () => {
              setError(null);
              const r = await crear.mutateAsync({ servicioId, dias: 15 });
              if (!r.ok) return setError(r.error);
              setLink(`${window.location.origin}/seguir/${r.data.token}`);
            }}
          >
            {crear.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Share2 className="size-4" />} Crear enlace
          </button>
          {e && e.activos > 0 && (
            <button
              type="button"
              className={BOTON_SECUNDARIO}
              disabled={anular.isPending}
              onClick={async () => {
                setError(null);
                const r = await anular.mutateAsync({ servicioId });
                if (!r.ok) return setError(r.error);
                setLink(null);
              }}
            >
              Anular los enlaces
            </button>
          )}
        </span>
      </div>
      {link && (
        <div className="mt-3 space-y-2 rounded-md bg-exito/10 p-3">
          <p className="text-xs font-medium text-exito">Enlace listo (dura 15 días o hasta que se entregue la carga). Copialo ahora: no se vuelve a mostrar.</p>
          <p className="font-mono text-xs break-all text-tinta select-all">{link}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BOTON_SECUNDARIO}
              onClick={() => void navigator.clipboard?.writeText(link).then(() => (setCopiado(true), setTimeout(() => setCopiado(false), 1500)))}
            >
              {copiado ? <Check className="size-4" /> : <Copy className="size-4" />} {copiado ? 'Copiado' : 'Copiar'}
            </button>
            <a className={BOTON_SECUNDARIO} href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer">
              <MessageCircle className="size-4" /> Mandar por WhatsApp
            </a>
          </div>
        </div>
      )}
      <ErrorBase error={error} />
    </div>
  );
}
