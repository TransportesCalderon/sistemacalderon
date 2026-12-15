'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles, Undo2 } from 'lucide-react';
import { AccionConMotivo, Cargando, Chip } from '@/modules/combustible/components/comun/ui';
import type { ErrorAccion } from '@/server/actions/result';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia, formatearFechaHora } from '@/shared/lib/fechas';
import { TARJETA } from '@/shared/ui/clases';
import { ETIQUETA_ESTADO_APRENDIDA, type Aprendida } from '../domain/aprendidas';
import { useAlertasAprendidas, useDeshacerAprendida } from '../queries/hooks';

/**
 * Migración 474 · Iris 28 · Lo que Iris aprendió de las alertas que cerró Telemetría: en qué camión y regla dejó de avisar
 * las falsas alarmas, con las explicaciones que se repiten y cuántas filtró. Se puede deshacer. Si la base no tiene la
 * 474, no se muestra.
 */
export function AprendidasAlertas() {
  const [abierto, setAbierto] = useState(false);
  const { data, isPending } = useAlertasAprendidas();
  if (isPending || !data) return null;
  const activas = data.aprendidas.filter((a) => a.estado === 'activa');
  return (
    <section className={cn(TARJETA, 'p-4')}>
      <button type="button" className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setAbierto(!abierto)} aria-expanded={abierto}>
        <span className="flex items-center gap-2 font-medium text-tinta">
          <Sparkles className="size-4" /> Lo que Iris aprendió
          <span className="text-sm font-normal text-tinta-suave">
            · {activas.length} {activas.length === 1 ? 'caso' : 'casos'} · {data.filtradas7} sin avisar en 7 días
          </span>
        </span>
        {abierto ? <ChevronUp className="size-5 text-tinta-suave" /> : <ChevronDown className="size-5 text-tinta-suave" />}
      </button>
      {abierto && (
        <div className="mt-3 space-y-3">
          {!data.activo && <p className="text-sm font-medium text-alerta">Está apagado: todas las alertas van a la bandeja (parámetro ana.aprender_activo).</p>}
          <p className="text-sm text-tinta-suave">
            {data.comoAprende} Si una alerta es más grave que esas falsas alarmas, se avisa igual. Lo filtrado no se borra: queda anotado y Gerencia
            recibe el resumen los lunes.
          </p>
          {data.aprendidas.length === 0 ? (
            <p className="text-sm text-tinta-suave">Todavía no aprendió nada.</p>
          ) : (
            <ul className="divide-y divide-borde">
              {data.aprendidas.map((a) => (
                <FilaAprendida key={a.id} a={a} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function FilaAprendida({ a }: { a: Aprendida }) {
  const { zonaHoraria } = useSesion();
  const puede = useCan('anomalias.alertas:transicionar');
  const deshacer = useDeshacerAprendida();
  const [error, setError] = useState<ErrorAccion | null>(null);
  const activa = a.estado === 'activa';
  return (
    <li className={cn('space-y-1.5 py-3 text-sm', !activa && 'opacity-70')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-tinta">{a.patente ?? '—'}</span>
        <span className="text-tinta">· {a.reglaNombre ?? a.regla}</span>
        <Chip tono={activa ? 'marca' : 'neutro'}>{ETIQUETA_ESTADO_APRENDIDA[a.estado]}</Chip>
      </div>
      <p className="text-tinta-suave">
        {a.falsas} de {a.cerradas} cerradas como falsa alarma o justificada, en {a.dias} días distintos.
        {a.hastaGravedad && ` Filtra hasta gravedad ${a.hastaGravedad}.`}
        {activa && a.venceEn && ` Vence el ${formatearFechaDia(a.venceEn)} si no se renueva.`}
      </p>
      {a.explicaciones.length > 0 && (
        <ul className="space-y-0.5 border-l-2 border-borde pl-3 text-tinta">
          {a.explicaciones.map((e) => (
            <li key={e.texto}>
              «{e.texto}» {e.veces > 1 && <span className="text-tinta-suave">({e.veces} veces)</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-tinta-suave">
        {a.filtradas === 0 ? 'Todavía no filtró ninguna.' : `Filtró ${a.filtradas}; la última el ${formatearFechaHora(a.ultimaFiltrada, zonaHoraria)}.`}
        {a.motivoFin && ` ${a.motivoFin}.`}
      </p>
      {activa && puede && (
        <AccionConMotivo
          etiqueta="Deshacer"
          icono={<Undo2 className="size-4" />}
          titulo="Volver a avisar estas alertas"
          explicacion="Las alertas de esta regla en este camión vuelven a la bandeja. Iris no lo vuelve a aprender por 30 días."
          ocupado={deshacer.isPending}
          error={error}
          onConfirmar={async (motivo) => {
            setError(null);
            const r = await deshacer.mutateAsync({ id: a.id, motivo });
            if (!r.ok) setError(r.error);
            return r.ok;
          }}
        />
      )}
    </li>
  );
}
