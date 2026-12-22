'use client';

import { useState } from 'react';
import { FlaskConical, LoaderCircle } from 'lucide-react';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia, hoyEnZona } from '@/shared/lib/fechas';
import { formatearNumero } from '@/shared/lib/numeros';
import { BOTON_PRIMARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { diferenciaPorHora } from '../../domain/prueba-ralenti';
import { useAnularPruebaRalenti, useGuardarPruebaRalenti, usePruebasRalenti } from '../../queries/hooks';
import { AccionConMotivo, Cargando, ErrorBase, ErrorLectura, Vacio } from '../comun/ui';

const lh = (v: number) => `${formatearNumero(v, 2)} L/h`;
const litros = (v: number) => `${formatearNumero(v, 1)} L`;

/**
 * Migración 455 · Pruebas de ralentí por camión: cuánto consume de verdad el camión en una hora de ralentí (medido con
 * probeta) contra lo que dice la telemetría. Con la prueba cargada, el cierre de viaje y el ralentí del mes usan la
 * diferencia de ese camión. Los cierres ya aprobados no se tocan: se lista cuánto cambiarían.
 */
export function PruebasRalenti() {
  const { data, isPending, isError, refetch } = usePruebasRalenti();
  if (isPending) return <Cargando texto="Leyendo las pruebas…" />;
  if (isError || !data)
    return <ErrorLectura texto="No se pudieron leer las pruebas de ralentí. Si dice que la función no existe, falta correr la migración 455." onReintentar={() => refetch()} />;
  const probados = data.camiones.filter((c) => c.prueba);
  // Migración 504: quién hizo cada prueba (viene en el historial)
  const quienLaHizo = new Map(data.pruebas.filter((p) => p.realizadaPor).map((p) => [p.id, p.realizadaPor as string]));
  const totalDeMenos = data.cierresAprobados.reduce((a, c) => a + c.deMenosL, 0);
  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm text-tinta-suave">
        Se deja el camión una hora en ralentí y se mide con la probeta cuánto consumió. Si la telemetría marca menos, esa diferencia por hora es
        combustible que el camión gastó y el sistema no veía: sin la prueba, aparece como faltante y se le descuenta al chofer.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={cn(TARJETA, 'p-4')}>
          <p className="text-sm text-tinta-suave">Camiones con prueba</p>
          <p className="text-2xl font-semibold tabular-nums text-tinta">
            {probados.length} <span className="text-sm font-normal text-tinta-suave">de {data.camiones.length}</span>
          </p>
        </div>
        <div className={cn(TARJETA, 'p-4 sm:col-span-2')}>
          <p className="text-sm text-tinta-suave">Promedio de los probados</p>
          {data.promedio ? (
            <>
              <p className="text-2xl font-semibold tabular-nums text-tinta">La telemetría cuenta {lh(data.promedio.diferenciaLH)} de menos</p>
              <p className="text-xs text-tinta-suave">
                Medido {lh(data.promedio.medidoLH)} · telemetría {lh(data.promedio.telemetriaLH)}. En los camiones sin prueba no se ajusta nada: el cierre
                muestra este promedio para que decida quien cierra.
              </p>
            </>
          ) : (
            <p className="text-sm text-tinta-suave">Todavía no hay ninguna prueba cargada.</p>
          )}
        </div>
      </div>

      {data.puedeCargar && <FormPrueba camiones={data.camiones.map((c) => ({ id: c.camionId, patente: c.patente }))} />}

      <section className={cn(TARJETA, 'overflow-x-auto')}>
        <h2 className="px-4 pt-4 font-semibold text-tinta">Camión por camión</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-borde">
              <th className={TH}>Camión</th>
              <th className={cn(TH, 'text-right')}>Medido</th>
              <th className={cn(TH, 'text-right')}>Telemetría</th>
              <th className={cn(TH, 'text-right')}>Diferencia</th>
              <th className={TH}>Fecha de la prueba</th>
              <th className={TH}>La hizo</th>
              <th className={TH}>Se aplica desde</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {[...probados, ...data.camiones.filter((c) => !c.prueba)].map((c) => (
              <tr key={c.camionId}>
                <td className={cn(TD, 'font-medium text-tinta')}>{c.patente}</td>
                {c.prueba ? (
                  <>
                    <td className={cn(TD, 'text-right tabular-nums')}>{lh(c.prueba.medidoLH)}</td>
                    <td className={cn(TD, 'text-right tabular-nums')}>{lh(c.prueba.telemetriaLH)}</td>
                    <td className={cn(TD, 'text-right font-semibold tabular-nums', c.prueba.diferenciaLH > 0 ? 'text-error' : 'text-tinta')}>{lh(c.prueba.diferenciaLH)}</td>
                    <td className={TD}>{formatearFechaDia(c.prueba.fecha)}</td>
                    <td className={TD}>{quienLaHizo.get(c.prueba.id) ?? <span className="text-tinta-suave">sin registrar</span>}</td>
                    <td className={TD}>{formatearFechaDia(c.prueba.aplicaDesde)}</td>
                  </>
                ) : (
                  <td className={cn(TD, 'text-tinta-suave')} colSpan={6}>
                    Sin prueba: no se ajusta
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={cn(TARJETA, 'overflow-x-auto')}>
        <h2 className="px-4 pt-4 font-semibold text-tinta">Cierres ya aprobados: cuánto cambiarían</h2>
        <p className="px-4 text-xs text-tinta-suave">
          Viajes de los camiones con prueba que se cerraron antes de que la prueba se aplicara. No se tocan: si alguno hay que corregirlo, se pide la quita
          del descuento en ese cierre y la prueba queda como evidencia.
        </p>
        {data.cierresAprobados.length === 0 ? (
          <p className="p-4 text-sm text-tinta-suave">No hay cierres aprobados con descuento en los camiones probados.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-borde">
                <th className={TH}>Cierre</th>
                <th className={TH}>Camión y chofer</th>
                <th className={cn(TH, 'text-right')}>Ralentí</th>
                <th className={cn(TH, 'text-right')}>Se descontó</th>
                <th className={cn(TH, 'text-right')}>Se descontaría</th>
                <th className={cn(TH, 'text-right')}>De menos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {data.cierresAprobados.map((c) => (
                <tr key={c.cierreId}>
                  <td className={TD}>
                    <span className="font-medium text-tinta">{c.numero}</span>
                    <span className="block text-xs text-tinta-suave">{formatearFechaDia(c.llegada)}</span>
                  </td>
                  <td className={TD}>
                    {c.patente}
                    <span className="block text-xs text-tinta-suave">{c.chofer ?? '—'}</span>
                  </td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{formatearNumero(c.horasRalenti, 1)} h</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{litros(c.descontadoL)}</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{litros(c.descontariaL)}</td>
                  <td className={cn(TD, 'text-right font-semibold tabular-nums text-error')}>{litros(c.deMenosL)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-borde font-semibold">
                <td className={TD} colSpan={5}>
                  Total que se habría descontado de menos
                </td>
                <td className={cn(TD, 'text-right tabular-nums')}>{litros(totalDeMenos)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      <Historial />
    </div>
  );
}

function FormPrueba({ camiones }: { camiones: { id: number; patente: string }[] }) {
  const { zonaHoraria } = useSesion();
  const hoy = hoyEnZona(zonaHoraria) as string;
  const guardar = useGuardarPruebaRalenti();
  const envio = useEnvio();
  const vacio = { camionId: '', fecha: hoy, minutos: '60', litrosMedidos: '', litrosTelemetria: '', aplicaDesde: hoy, realizadaPor: '', instrumento: '', observacion: '' };
  const [v, setV] = useState(vacio);
  const dif = diferenciaPorHora(v.minutos, v.litrosMedidos, v.litrosTelemetria);
  return (
    <section className={cn(TARJETA, 'space-y-3 p-4')}>
      <h2 className="flex items-center gap-2 font-semibold text-tinta">
        <FlaskConical className="size-5" /> Cargar una prueba
      </h2>
      <div className="grid items-end gap-3 sm:grid-cols-4">
        <Campo label="Camión" error={envio.campo('camionId')}>
          <select value={v.camionId} onChange={(e) => setV({ ...v, camionId: e.target.value })}>
            <option value="">Elegí…</option>
            {camiones.map((c) => (
              <option key={c.id} value={c.id}>
                {c.patente}
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Fecha de la prueba" error={envio.campo('fecha')}>
          <input type="date" value={v.fecha} onChange={(e) => setV({ ...v, fecha: e.target.value })} />
        </Campo>
        <Campo label="Quién hizo la prueba" error={envio.campo('realizadaPor')}>
          <input value={v.realizadaPor} maxLength={120} placeholder="Nombre y apellido" onChange={(e) => setV({ ...v, realizadaPor: e.target.value })} />
        </Campo>
        <Campo label="Minutos en ralentí" error={envio.campo('minutos')}>
          <input inputMode="decimal" value={v.minutos} onChange={(e) => setV({ ...v, minutos: e.target.value })} />
        </Campo>
        <Campo label="Se aplica a viajes desde" ayuda="Los viajes que llegaron antes no cambian" error={envio.campo('aplicaDesde')}>
          <input type="date" value={v.aplicaDesde} onChange={(e) => setV({ ...v, aplicaDesde: e.target.value })} />
        </Campo>
        <Campo label="Litros medidos (probeta)" error={envio.campo('litrosMedidos')}>
          <input inputMode="decimal" placeholder="Ej.: 1,84" value={v.litrosMedidos} onChange={(e) => setV({ ...v, litrosMedidos: e.target.value })} />
        </Campo>
        <Campo label="Litros según la telemetría" error={envio.campo('litrosTelemetria')}>
          <input inputMode="decimal" placeholder="Ej.: 1,1" value={v.litrosTelemetria} onChange={(e) => setV({ ...v, litrosTelemetria: e.target.value })} />
        </Campo>
        <Campo label="Con qué se midió (opcional)">
          <input value={v.instrumento} maxLength={200} placeholder="Ej.: probeta certificada" onChange={(e) => setV({ ...v, instrumento: e.target.value })} />
        </Campo>
        <Campo label="Observación (opcional)">
          <input value={v.observacion} maxLength={500} onChange={(e) => setV({ ...v, observacion: e.target.value })} />
        </Campo>
      </div>
      {dif !== null && (
        <p className="rounded-md bg-marca-suave p-3 text-sm text-tinta">
          La telemetría cuenta <b>{formatearNumero(dif, 2)} L de menos por cada hora de ralentí</b>. En un viaje con 20 horas de ralentí son{' '}
          {formatearNumero(dif * 20, 1)} L.
        </p>
      )}
      <ErrorBase error={envio.error} />
      <button
        type="button"
        className={BOTON_PRIMARIO}
        disabled={guardar.isPending}
        onClick={() =>
          void envio.enviar(
            guardar.mutateAsync({ ...v, camionId: Number(v.camionId), instrumento: v.instrumento || null, observacion: v.observacion || null }),
            () => setV(vacio),
          )
        }
      >
        {guardar.isPending && <LoaderCircle className="size-4 animate-spin" />} Guardar la prueba
      </button>
    </section>
  );
}

function Historial() {
  const { data } = usePruebasRalenti();
  const anular = useAnularPruebaRalenti();
  const envio = useEnvio();
  if (!data) return null;
  if (data.pruebas.length === 0) return <Vacio icono={<FlaskConical className="size-6" />} texto="Todavía no se cargó ninguna prueba." />;
  return (
    <details className={cn(TARJETA, 'p-4 text-sm')}>
      <summary className="cursor-pointer font-semibold text-tinta">Todas las pruebas cargadas ({data.pruebas.length})</summary>
      <ul className="mt-2 divide-y divide-borde">
        {data.pruebas.map((p) => (
          <li key={p.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 py-2', !p.vigente && 'text-tinta-suave line-through')}>
            <span className="font-medium">{p.patente}</span>
            <span>{formatearFechaDia(p.fecha)}</span>
            <span className="tabular-nums">
              {formatearNumero(p.minutos, 0)} min · medido {formatearNumero(p.litrosMedidos, 2)} L · telemetría {formatearNumero(p.litrosTelemetria, 2)} L · diferencia {lh(p.diferenciaLH)}
            </span>
            <span className="text-xs text-tinta-suave no-underline">
              {[p.realizadaPor && `la hizo ${p.realizadaPor}`, p.instrumento, p.observacion, p.cargadaPor && `la cargó ${p.cargadaPor}`, p.motivoAnulacion && `anulada: ${p.motivoAnulacion}`].filter(Boolean).join(' · ')}
            </span>
            {p.vigente && data.puedeCargar && (
              <span className="ml-auto">
                <AccionConMotivo
                  etiqueta="Anular"
                  titulo={`Anular la prueba de ${p.patente}`}
                  explicacion="Deja de usarse en los cierres y en el ralentí del mes que se calculen de acá en adelante."
                  ocupado={anular.isPending}
                  error={envio.error}
                  onConfirmar={async (motivo) => {
                    const r = await anular.mutateAsync({ id: p.id, motivo });
                    if (!r.ok) envio.setError(r.error);
                    return r.ok;
                  }}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
