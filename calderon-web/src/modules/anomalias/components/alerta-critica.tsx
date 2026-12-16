'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Hand, LoaderCircle, MapPin, Siren } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useSesion } from '@/modules/core/session/session-provider';
import { formatearFechaHora } from '@/shared/lib/fechas';
import { BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { detalleCritica, type ResultadoMeEncargo } from '../domain/criticas';
import { meEncargo, useCriticasPendientes } from '../queries/hooks';

/**
 * Migración 478 · Ventana roja de alerta crítica. Aparece en cualquier pantalla a quien le toca (Telemetría; Gerencia
 * si a los 10 minutos nadie la tomó) y no se puede cerrar: hay que tocar «Me encargo». El aviso al teléfono se repite
 * cada minuto hasta que alguien lo toca; el primero que lo toca la corta para todos.
 */
export function AlertaCriticaEmergente() {
  const { zonaHoraria } = useSesion();
  const qc = useQueryClient();
  const { data } = useCriticasPendientes();
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const lista = data ?? [];
  const a = lista[0];

  useEffect(() => setMensaje(null), [a?.alertaId]);

  if (!a) return null;

  const encargarme = async () => {
    setEnviando(true);
    setMensaje(null);
    const r: ResultadoMeEncargo = await meEncargo(a.alertaId);
    setEnviando(false);
    if (!r.ok) {
      setMensaje(r.error ?? 'No se pudo. Probá de nuevo.');
      return;
    }
    if (r.yaTomada) setMensaje(`Ya se está encargando ${r.por ?? 'otra persona'}.`);
    await qc.invalidateQueries({ queryKey: ['anomalias'] });
  };

  const detalle = detalleCritica(a);
  const mapa = a.latitud !== null && a.longitud !== null ? `https://www.google.com/maps?q=${a.latitud},${a.longitud}` : null;

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="titulo-critica">
      <div className="w-full max-w-lg space-y-4 rounded-xl border-2 border-error bg-panel p-5 shadow-2xl">
        <h2 id="titulo-critica" className="flex items-center gap-2 text-xl font-bold text-error">
          <Siren className="size-6 animate-pulse" /> Alerta crítica
        </h2>
        <div className="space-y-1">
          <p className="text-lg font-semibold text-tinta">
            {a.tipo}
            {a.patente ? ` · ${a.patente}` : ''}
          </p>
          {a.chofer && <p className="text-tinta">{a.chofer}</p>}
          {detalle && <p className="text-tinta">{detalle}</p>}
          <p className="text-sm text-tinta-suave">
            {a.ocurrio ? `Desde ${formatearFechaHora(a.ocurrio, zonaHoraria)} · ` : ''}
            {a.minutos > 0 ? `sin que nadie la tome hace ${a.minutos} min` : 'recién avisada'}
            {a.gerencia ? ' · ya le llega también a Gerencia' : ''}
          </p>
        </div>
        {mensaje && <p className="rounded-lg bg-error/10 px-3 py-2 text-sm text-tinta">{mensaje}</p>}
        <button
          type="button"
          onClick={encargarme}
          disabled={enviando}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-error px-4 py-4 text-lg font-bold text-white shadow hover:opacity-90 disabled:opacity-60"
        >
          {enviando ? <LoaderCircle className="size-6 animate-spin" /> : <Hand className="size-6" />} Me encargo
        </button>
        <div className="flex flex-wrap gap-2">
          {mapa && (
            <a href={mapa} target="_blank" rel="noreferrer" className={BOTON_SECUNDARIO}>
              <MapPin className="size-4" /> Ver dónde está
            </a>
          )}
          <Link href="/telemetria/mapa" className={BOTON_SECUNDARIO}>
            Mapa de flota
          </Link>
        </div>
        {lista.length > 1 && <p className="text-xs text-tinta-suave">Hay {lista.length - 1} alerta(s) crítica(s) más después de esta.</p>}
      </div>
    </div>
  );
}
