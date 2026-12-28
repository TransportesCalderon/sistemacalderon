'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Target } from 'lucide-react';
import { Cargando, Chip, ErrorLectura, Vacio, type Tono } from '@/modules/combustible/components/comun/ui';
import { TD, TH } from '@/modules/catalogos/components/comun';
import { DetalleManejo } from '@/modules/chofer/components/mi-manejo';
import { numero, parsearMiManejo, type MiManejo } from '@/modules/chofer/domain/mi-manejo';
import { cn } from '@/shared/lib/cn';
import { browserDb } from '@/shared/supabase/browser';
import { BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { FilaDesplegable } from '@/shared/ui/fila-desplegable';

/**
 * 17/12/2026 · Migración 483: Telemetría › Ranking › «Objetivos del bono». Cómo viene cada chofer con el bono por
 * desempeño en el período de liquidación: lo mismo que él ve en su app («Cómo voy manejando», 387, con el objetivo
 * según sus viajes, 442). La base hace las cuentas; acá solo se muestran. Al abrir una fila, el detalle completo.
 * 28/12/2026: también los períodos anteriores (`tel.fn_objetivos_bono_periodo`), para revisar el que se está liquidando
 * cuando ya empezó el siguiente. Un período cerrado se mira como quedó en su último día.
 */
interface FilaBono {
  choferId: number;
  chofer: string;
  tractor: string | null;
  manejo: MiManejo | null;
}

const FUNCION_INEXISTENTE = new Set(['PGRST202', '42883']);

const aFilas = (data: unknown): FilaBono[] =>
  (Array.isArray(data) ? data : []).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    return {
      choferId: Number(o.chofer_id),
      chofer: typeof o.chofer === 'string' ? o.chofer : '',
      tractor: typeof o.tractor === 'string' && o.tractor ? o.tractor : null,
      manejo: parsearMiManejo(o.manejo),
    };
  });

interface Lectura {
  filas: FilaBono[];
  /** Fechas del período pedido (solo las trae la lista por período). */
  desde: string | null;
  hasta: string | null;
}

/** `atras`: 0 = el período que corre hoy, 1 = el anterior… Devuelve null si la base no tiene la función. */
async function leer(atras: number): Promise<Lectura | null> {
  if (atras === 0) {
    const { data, error } = await browserDb().schema('tel').rpc('fn_objetivos_bono');
    if (error) {
      if (FUNCION_INEXISTENTE.has(error.code ?? '')) return null;
      throw error;
    }
    return { filas: aFilas(data), desde: null, hasta: null };
  }
  const { data, error } = await browserDb().schema('tel').rpc('fn_objetivos_bono_periodo', { p_atras: atras });
  if (error) {
    if (FUNCION_INEXISTENTE.has(error.code ?? '')) return null;
    throw error;
  }
  const o = (data ?? {}) as Record<string, unknown>;
  return { filas: aFilas(o.filas), desde: typeof o.desde === 'string' ? o.desde : null, hasta: typeof o.hasta === 'string' ? o.hasta : null };
}

const ESTADO: Record<MiManejo['estado'], { texto: string; tono: Tono; orden: number }> = {
  en_camino: { texto: 'En camino al bono', tono: 'exito', orden: 0 },
  cerca: { texto: 'Cerca', tono: 'alerta', orden: 1 },
  lejos: { texto: 'Lejos', tono: 'alerta', orden: 2 },
  faltante: { texto: 'Con faltante', tono: 'error', orden: 3 },
  sin_datos: { texto: 'Sin datos todavía', tono: 'neutro', orden: 4 },
  no_aplica: { texto: 'No aplica', tono: 'neutro', orden: 5 },
};

const siNo = (v: boolean | null) => (v === null ? '—' : v ? 'Sí' : 'No');

export function ObjetivosBonoPantalla() {
  const [abierta, setAbierta] = useState<number | null>(null);
  /** 0 = el período que corre hoy; 1 = el anterior… */
  const [atras, setAtras] = useState(0);
  const q = useQuery({ queryKey: ['telemetria', 'objetivos-bono', atras], queryFn: () => leer(atras), staleTime: 5 * 60_000, placeholderData: keepPreviousData });
  const cerrado = atras > 0;

  const elegir = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" className={BOTON_SECUNDARIO} disabled={atras >= 24 || q.isFetching} onClick={() => { setAbierta(null); setAtras(atras + 1); }}>
        <ChevronLeft className="size-4" /> Período anterior
      </button>
      {cerrado && (
        <>
          <button type="button" className={BOTON_SECUNDARIO} disabled={q.isFetching} onClick={() => { setAbierta(null); setAtras(atras - 1); }}>
            Período siguiente <ChevronRight className="size-4" />
          </button>
          <button type="button" className="text-marca underline-offset-2 hover:underline" onClick={() => { setAbierta(null); setAtras(0); }}>
            Volver al período en curso
          </button>
        </>
      )}
      {q.isFetching && !q.isPending && <span className="text-tinta-suave">Buscando…</span>}
    </div>
  );

  if (q.isPending) return <Cargando texto="Mirando cómo viene cada chofer…" />;
  if (q.isError)
    return (
      <div className="space-y-3">
        {elegir}
        <ErrorLectura texto="No se pudieron leer los objetivos del bono." onReintentar={() => void q.refetch()} />
      </div>
    );
  if (q.data === null)
    return (
      <div className="space-y-3">
        {elegir}
        <p className="text-sm text-tinta-suave">
          {cerrado ? 'Para ver períodos anteriores falta aplicar en la base la migración del 28/12 (objetivos del bono de períodos anteriores).' : 'Falta aplicar la migración 483 en la base.'}
        </p>
      </div>
    );

  const filas = [...q.data.filas].sort(
    (a, b) => (a.manejo ? ESTADO[a.manejo.estado].orden : 9) - (b.manejo ? ESTADO[b.manejo.estado].orden : 9) || a.chofer.localeCompare(b.chofer),
  );
  if (filas.length === 0)
    return (
      <div className="space-y-3">
        {elegir}
        <Vacio icono={<Target className="size-6" />} texto="No hay choferes activos." />
      </div>
    );

  const conDato = filas.filter((f) => f.manejo);
  const cuenta = (e: MiManejo['estado']) => conDato.filter((f) => f.manejo?.estado === e).length;
  const periodo = conDato[0]?.manejo?.periodo;
  const desde = q.data.desde ?? periodo?.desde ?? null;
  const hasta = q.data.hasta ?? periodo?.hasta ?? null;
  const importe = conDato.find((f) => f.manejo?.bono.aplica)?.manejo?.bono.importe ?? null;

  return (
    <div className="space-y-4">
      <section className={cn(TARJETA, 'space-y-2 p-4')}>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-tinta">
          <Target className="size-5 text-marca" /> Objetivos del bono por desempeño
        </h2>
        <p className="text-sm text-tinta-suave">
          {importe !== null ? `$${numero(importe, 0)} por mes al que cumple las cuatro cosas: ` : 'Se cobra si se cumplen las cuatro cosas: '}
          consumo de los cierres aprobados dentro de su objetivo (según los viajes que hizo), sin faltantes, cuidado de la unidad y limpieza.
          {desde && hasta
            ? cerrado
              ? ` Período del ${fecha(desde)} al ${fecha(hasta)} · ya cerró: se ve como quedó el último día.`
              : ` Período del ${fecha(desde)} al ${fecha(hasta)}${periodo ? ` · van ${periodo.diasPasados} de ${periodo.dias} días` : ''}.`
            : ''}
        </p>
        {elegir}
        <div className="flex flex-wrap gap-2 text-sm">
          <Chip tono="exito">{cerrado ? 'Cumplió el consumo' : 'En camino'}: {cuenta('en_camino')}</Chip>
          <Chip tono="alerta">Cerca: {cuenta('cerca')}</Chip>
          <Chip tono="alerta">Lejos: {cuenta('lejos')}</Chip>
          <Chip tono="error">Con faltante: {cuenta('faltante')}</Chip>
          <Chip tono="neutro">Sin datos: {cuenta('sin_datos') + filas.length - conDato.length}</Chip>
        </div>
      </section>

      <div className={cn(TARJETA, 'overflow-x-auto')}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-borde">
              <th className={TH}>Chofer</th>
              <th className={TH}>{cerrado ? 'Cómo terminó' : 'Cómo viene'}</th>
              <th className={cn(TH, 'text-right')}>Consumo (cierres)</th>
              <th className={cn(TH, 'text-right')}>Objetivo</th>
              <th className={cn(TH, 'text-right')}>Motor últimos 7 días</th>
              <th className={cn(TH, 'text-right')}>Faltante</th>
              <th className={TH}>Cuidado · limpieza</th>
              <th className={cn(TH, 'text-right')}>Ralentí del mes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {filas.map((f) => {
              const m = f.manejo;
              const pasado = m && m.bono.consumo !== null && m.bono.consumo > m.bono.consumoMax;
              return (
                <FilaDesplegable
                  key={f.choferId}
                  abierta={abierta === f.choferId}
                  onAlternar={() => setAbierta(abierta === f.choferId ? null : f.choferId)}
                  columnas={8}
                  detalle={
                    m ? (
                      <div className="mx-auto max-w-xl space-y-4 py-2">
                        <DetalleManejo m={m} />
                      </div>
                    ) : (
                      <p className="p-3 text-sm text-tinta-suave">No se pudo calcular para este chofer.</p>
                    )
                  }
                >
                  <td className={TD}>
                    <span className="font-medium text-tinta">{f.chofer}</span>
                    {f.tractor && <span className="block text-xs text-tinta-suave">{f.tractor}</span>}
                  </td>
                  <td className={TD}>
                    {m ? <Chip tono={ESTADO[m.estado].tono}>{cerrado && m.estado === 'en_camino' ? 'Cumplió el consumo' : ESTADO[m.estado].texto}</Chip> : <Chip tono="neutro">Sin cálculo</Chip>}
                    {m && <span className="mt-1 block max-w-xs text-xs text-tinta-suave">{m.titulo}</span>}
                  </td>
                  <td className={cn(TD, 'text-right tabular-nums', pasado ? 'font-semibold text-error' : 'text-tinta')}>
                    {m?.bono.consumo != null ? `${numero(m.bono.consumo)} L/100 km` : '—'}
                    {m && <span className="block text-xs font-normal text-tinta-suave">{numero(m.consumo.cierres.km, 0)} km · {m.consumo.cierres.aprobados} cierres</span>}
                  </td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{m ? numero(m.bono.consumoMax) : '—'}</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{m?.consumo.motor.ultimos7 != null ? numero(m.consumo.motor.ultimos7) : '—'}</td>
                  <td className={cn(TD, 'text-right tabular-nums', m && m.bono.faltanteL > 0 ? 'font-semibold text-error' : '')}>
                    {m ? (m.bono.sinFaltantes === null ? '—' : `${numero(m.bono.faltanteL, 0)} L`) : '—'}
                  </td>
                  <td className={TD}>{m ? `${siNo(m.bono.cuidadoUnidad)} · ${siNo(m.bono.limpieza)}` : '—'}</td>
                  <td className={cn(TD, 'text-right tabular-nums', m && m.ralenti.litros > m.ralenti.permitidoL ? 'font-semibold text-error' : '')}>
                    {m ? `${numero(m.ralenti.litros, 0)} de ${numero(m.ralenti.permitidoL, 0)} L` : '—'}
                  </td>
                </FilaDesplegable>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-tinta-suave">
        Cuidado de la unidad y limpieza los marca RRHH en la liquidación. El consumo que cuenta es el de los cierres aprobados; el del motor es para ver
        cómo viene ahora. En un período cerrado, el ralentí es el del mes hasta el último día del período.
      </p>
    </div>
  );
}

function fecha(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return a && m && d ? `${d}/${m}` : iso;
}
