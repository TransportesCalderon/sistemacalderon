'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { ArrowDownRight, ArrowUpRight, Gauge, Minus, X } from 'lucide-react';
import { TD, TH } from '@/modules/catalogos/components/comun';
import irisLogo from '@/modules/ia/asistente/iris-logo.png';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia } from '@/shared/lib/fechas';
import { nombreMes } from '@/shared/lib/meses';
import { formatearNumero } from '@/shared/lib/numeros';
import { BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { tendencia, textoTendencia, tonoDiferencia, type EstadoCvm, type FilaCvm, type FilaDeCvm, type IrisCvm, type ResumenCvm } from '../../domain/cargado-vs-motor';
import { useResumenCargadoVsMotor } from '../../queries/hooks';
import { Cargando, Encabezado, ErrorLectura, Vacio } from '../comun/ui';

/**
 * Migración 440 · Combustible › Cargado vs. motor › Resumen. Lo mismo que «Por viaje», pero para leerlo de un vistazo:
 * cuánto se carga y cuánto mide el motor cada 100 km, cómo viene la diferencia semana a semana y mes a mes, qué camiones
 * y choferes se apartan, y lo que ve Iris (en un cuadro que se abre solo la primera vez y con el botón después).
 * Todos los números y las frases los arma la base con los cierres de viaje aprobados.
 */
const AZUL = '#2a78d6';
const NARANJA = '#eb6834';
const l1 = (v: number | null) => (v === null ? '—' : formatearNumero(v, 1));
const l0 = (v: number | null) => (v === null ? '—' : formatearNumero(v, 0));
const diaMes = (iso: string) => formatearFechaDia(iso).slice(0, 5);
const BORDE: Record<EstadoCvm, string> = { rojo: 'border-error/40', ambar: 'border-alerta/40', verde: 'border-exito/30', gris: 'border-borde' };
const PALABRA: Record<EstadoCvm, string> = { rojo: 'Alta', ambar: 'Para seguir de cerca', verde: 'Dentro de lo esperable', gris: 'Sin datos' };
const COLOR: Record<EstadoCvm, string> = { rojo: 'text-error', ambar: 'text-alerta', verde: 'text-exito', gris: 'text-tinta-suave' };

// El cuadro de Iris se abre solo una vez por visita a la aplicación (no cada vez que se vuelve a la pestaña)
let irisYaSeMostro = false;

export function CargadoVsMotorResumen({ onVerViajes }: { onVerViajes: () => void }) {
  const { data, isPending, isError, error, refetch } = useResumenCargadoVsMotor();
  const [cada, setCada] = useState<'semana' | 'mes'>('semana');
  const [iris, setIris] = useState(false);
  const hayDatos = !!data && data.flota.viajes > 0;
  useEffect(() => {
    if (hayDatos && !irisYaSeMostro) {
      irisYaSeMostro = true;
      setIris(true);
    }
  }, [hayDatos]);

  if (isPending) return <Cargando texto="Armando el resumen…" />;
  if (isError) return <ErrorLectura texto={error instanceof Error ? error.message : 'No se pudo armar el resumen.'} onReintentar={() => refetch()} />;
  if (!data) {
    return (
      <p className="rounded-lg border border-alerta/30 bg-alerta-suave p-3 text-sm text-alerta">
        El resumen todavía no está en la base: falta correr la migración <b>20261207120000_cargado_vs_motor_resumen.sql</b>. Mientras tanto, mirá «Por viaje».
      </p>
    );
  }
  const filas = cada === 'semana' ? data.semanas : data.meses;
  const conAntes = data.flotaAntes.viajes > 0;
  const etiqueta = (f: FilaCvm) => (cada === 'semana' ? diaMes(f.desde) : nombreMes(f.desde).split(' ')[0]!.slice(0, 3));
  const nombre = (f: FilaCvm) => (cada === 'semana' ? `Semana del ${diaMes(f.desde)}` : nombreMes(f.desde).replace(/^./, (c) => c.toUpperCase()));

  return (
    <div className="space-y-5">
      <Encabezado titulo="Tablero de combustible" />
      <p className="text-sm text-tinta-suave">
        <b className="font-medium text-tinta">Cargado</b> es el combustible que se le puso al camión para cada viaje. <b className="font-medium text-tinta">Motor</b> es lo
        que midió la telemetría. La <b className="font-medium text-tinta">diferencia</b> es lo que se cargó de más. Todo cada 100 km, con los cierres de viaje aprobados.
      </p>

      <TiraIris iris={data.iris} onAbrir={() => setIris(true)} />

      {!hayDatos ? (
        <Vacio icono={<Gauge className="size-6" />} texto="No hay cierres de viaje aprobados en las últimas 4 semanas." />
      ) : (
        <>
          {/* Las últimas 4 semanas contra las 4 anteriores */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Numero titulo="Se carga" valor={`${l1(data.flota.l100Cargado)} L/100 km`} ahora={data.flota.l100Cargado} antes={conAntes ? data.flotaAntes.l100Cargado : null} />
            <Numero titulo="Mide el motor" valor={`${l1(data.flota.l100Motor)} L/100 km`} ahora={data.flota.l100Motor} antes={conAntes ? data.flotaAntes.l100Motor : null} />
            <Numero
              titulo="Diferencia"
              valor={`${l1(data.flota.difL100)} L/100 km`}
              ahora={data.flota.difL100}
              antes={conAntes ? data.flotaAntes.difL100 : null}
              detalle={data.flota.difPct === null ? undefined : `${l1(data.flota.difPct)} % sobre lo del motor`}
              tono={tonoDiferencia(data.flota.difPct, data.umbrales)}
            />
            <Numero
              titulo="Litros de diferencia"
              valor={`${l0(data.flota.difL)} L`}
              ahora={data.flota.difL}
              antes={conAntes ? data.flotaAntes.difL : null}
              unidad="L"
              piso={1}
              sinDecimales
              detalle={`en ${data.flota.viajes} viajes y ${l0(data.flota.km)} km`}
            />
          </div>
          <p className="-mt-2 text-xs text-tinta-suave">Últimas 4 semanas, comparadas con las 4 anteriores («antes»).</p>

          {data.flotaAntes.viajes > 0 && (
            <section className={cn(TARJETA, 'space-y-3 p-4')} aria-label="Antes y ahora">
              <h2 className="font-medium text-tinta">Antes y ahora: ¿mejoró o empeoró?</h2>
              <AntesYAhora ahora={data.flota} antes={data.flotaAntes} />
              <p className="text-xs text-tinta-suave">
                El punto gris es cómo estaba en las 4 semanas anteriores ({data.flotaAntes.viajes} viajes) y el de color, las últimas 4 ({data.flota.viajes} viajes). Hacia la
                izquierda es menos combustible: mejor.
              </p>
            </section>
          )}

          <div className="flex gap-1" role="tablist" aria-label="Cada cuánto">
            {(['semana', 'mes'] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={cada === c}
                onClick={() => setCada(c)}
                className={cn('rounded-md px-3 py-1.5 text-sm', cada === c ? 'bg-marca text-white' : 'bg-panel text-tinta-suave hover:text-tinta')}
              >
                {c === 'semana' ? 'Semana a semana' : 'Mes a mes'}
              </button>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className={cn(TARJETA, 'space-y-3 p-4')} aria-label="Cargado y motor">
              <h2 className="font-medium text-tinta">Lo que se carga y lo que mide el motor</h2>
              <GraficoLineas filas={filas} etiqueta={etiqueta} nombre={nombre} />
              <p className="text-xs text-tinta-suave">Cuanto más separadas están las dos líneas, más combustible se carga de más.</p>
            </section>
            <section className={cn(TARJETA, 'space-y-3 p-4')} aria-label="Diferencia">
              <h2 className="font-medium text-tinta">La diferencia, {cada === 'semana' ? 'semana a semana' : 'mes a mes'}</h2>
              <GraficoDiferencia filas={filas} etiqueta={etiqueta} nombre={nombre} umbrales={data.umbrales} />
              <p className="text-xs text-tinta-suave">
                Litros cargados de más cada 100 km. Verde: menos de {data.umbrales.atencionPct} % · naranja: hasta {data.umbrales.alertaPct} % · rojo: más.
              </p>
            </section>
          </div>

          <section className={cn(TARJETA, 'overflow-hidden')} aria-label="Detalle por período">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="border-b border-borde bg-fondo">
                  <tr>
                    <th className={TH}>{cada === 'semana' ? 'Semana' : 'Mes'}</th>
                    <th className={cn(TH, 'text-right')}>Viajes</th>
                    <th className={cn(TH, 'text-right')}>Km</th>
                    <th className={cn(TH, 'text-right')}>Se cargó</th>
                    <th className={cn(TH, 'text-right')}>Midió el motor</th>
                    <th className={cn(TH, 'text-right')}>Diferencia</th>
                    <th className={TH}>Contra {cada === 'semana' ? 'la semana anterior' : 'el mes anterior'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borde">
                  {[...filas].reverse().map((f, i, lista) => {
                    const anterior = lista.slice(i + 1).find((x) => x.viajes > 0) ?? null;
                    return (
                      <tr key={f.desde} className={cn(f.viajes === 0 && 'text-tinta-suave')}>
                        <td className={cn(TD, 'whitespace-nowrap')}>
                          {nombre(f)}
                          {f.enCurso && <span className="ml-1 text-xs text-tinta-suave">(en curso)</span>}
                        </td>
                        <td className={cn(TD, 'text-right tabular-nums')}>{f.viajes}</td>
                        <td className={cn(TD, 'text-right tabular-nums')}>{f.viajes ? l0(f.km) : '—'}</td>
                        <td className={cn(TD, 'text-right tabular-nums')}>{l1(f.l100Cargado)}</td>
                        <td className={cn(TD, 'text-right tabular-nums')}>{l1(f.l100Motor)}</td>
                        <td className={cn(TD, 'text-right tabular-nums whitespace-nowrap')}>
                          <span className="font-semibold">{l1(f.difL100)}</span>
                          {f.viajes > 0 && <span className="block text-xs text-tinta-suave">{l0(f.difL)} L</span>}
                        </td>
                        <td className={TD}>{f.viajes > 0 && anterior ? <Cambio ahora={f.difL100} antes={anterior.difL100} /> : <span className="text-tinta-suave">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="border-t border-borde px-4 py-2 text-xs text-tinta-suave">Litros cada 100 km. Cada viaje cuenta en la semana o el mes en que llegó.</p>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <TablaDe titulo="Por camión" columna="Camión" filas={data.camiones} umbrales={data.umbrales} mono />
            <TablaDe titulo="Por chofer" columna="Chofer" filas={data.choferes} umbrales={data.umbrales} />
          </div>
          <p className="text-xs text-tinta-suave">
            Por camión y por chofer: últimas 4 semanas, ordenado por los litros de diferencia. Para ver cada viaje,{' '}
            <button type="button" className="font-medium text-marca hover:underline" onClick={onVerViajes}>
              abrí «Por viaje»
            </button>
            .
          </p>
        </>
      )}

      {iris && <CuadroIris iris={data.iris} onCerrar={() => setIris(false)} />}
    </div>
  );
}

/** La frase de Iris, siempre a la vista; el botón abre el cuadro con todo el análisis. */
function TiraIris({ iris, onAbrir }: { iris: IrisCvm; onAbrir: () => void }) {
  return (
    <section aria-label="Lo que ve Iris" className={cn(TARJETA, 'flex flex-wrap items-center gap-3 border-2 p-3', BORDE[iris.estado])}>
      <Image src={irisLogo} alt="" aria-hidden className="size-10 shrink-0 object-contain" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide text-tinta-suave uppercase">
          Lo que ve Iris <span className={cn('normal-case', COLOR[iris.estado])}>· {PALABRA[iris.estado]}</span>
        </p>
        <p className="mt-0.5 text-base leading-snug font-semibold text-tinta">{iris.titulo}</p>
      </div>
      <button type="button" className={BOTON_SECUNDARIO} onClick={onAbrir}>
        Ver el análisis de Iris
      </button>
    </section>
  );
}

/** El cuadro (pop-up) con lo que Iris ve: en general de la flota y en particular. */
function CuadroIris({ iris, onCerrar }: { iris: IrisCvm; onCerrar: () => void }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onCerrar]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center print:hidden" onClick={onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="El análisis de Iris: cargado vs. motor"
        className={cn('max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border-2 bg-panel p-5 shadow-xl', BORDE[iris.estado])}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start gap-3">
          <Image src={irisLogo} alt="" aria-hidden className="size-12 shrink-0 object-contain" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-wide text-tinta-suave uppercase">
              Iris · cargado vs. motor <span className={cn('normal-case', COLOR[iris.estado])}>· {PALABRA[iris.estado]}</span>
            </p>
            <p className="mt-1 text-lg leading-snug font-semibold text-tinta">{iris.titulo}</p>
          </div>
          <button type="button" aria-label="Cerrar" className="rounded-md p-1 text-tinta-suave hover:bg-hover" onClick={onCerrar}>
            <X className="size-5" />
          </button>
        </header>
        <Parte titulo="En general, la flota" frases={iris.general} />
        <Parte titulo="En particular" frases={iris.particular} />
        {iris.datosQueFaltan.length > 0 && <Parte titulo="Para tener en cuenta" frases={iris.datosQueFaltan} suave />}
        <p className="mt-4 text-xs text-tinta-suave">
          Iris lo arma con reglas fijas sobre los cierres de viaje aprobados: muestra dónde mirar, no saca conclusiones sobre nadie.
        </p>
        <div className="mt-4 flex justify-end">
          <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}

function Parte({ titulo, frases, suave }: { titulo: string; frases: string[]; suave?: boolean }) {
  if (frases.length === 0) return null;
  return (
    <section className="mt-4">
      <h3 className="text-sm font-semibold text-tinta">{titulo}</h3>
      <ul className={cn('mt-1.5 list-disc space-y-1.5 pl-5 text-sm', suave ? 'text-tinta-suave' : 'text-tinta')}>
        {frases.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </section>
  );
}

/** «bajó 0,4» en verde, «subió 0,6» en ámbar: en la diferencia y en el consumo, bajar es mejorar. */
function Cambio({ ahora, antes, piso = 0.1, sinDecimales, unidad }: { ahora: number | null; antes: number | null; piso?: number; sinDecimales?: boolean; unidad?: string }) {
  const x = tendencia(ahora, antes, piso);
  if (x === null || antes === null) return <span className="text-tinta-suave">—</span>;
  const Icono = x === 'bajo' ? ArrowDownRight : x === 'subio' ? ArrowUpRight : Minus;
  const f = (v: number) => formatearNumero(v, sinDecimales ? 0 : 1);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs whitespace-nowrap">
      {/* El dato con el que se compara, siempre a la vista */}
      <span className="text-tinta-suave tabular-nums">
        antes {f(antes)}
        {unidad ? ` ${unidad}` : ''}
      </span>
      <span className={cn('inline-flex items-center gap-0.5 font-medium', x === 'bajo' ? 'text-exito' : x === 'subio' ? 'text-alerta' : 'text-tinta-suave')}>
        <Icono className="size-3.5" aria-hidden /> {textoTendencia(ahora, antes, f, piso)}
      </span>
    </span>
  );
}

function Numero({
  titulo,
  valor,
  ahora,
  antes,
  detalle,
  tono,
  piso,
  sinDecimales,
  unidad,
}: {
  titulo: string;
  valor: string;
  ahora: number | null;
  antes: number | null;
  detalle?: string;
  tono?: ReturnType<typeof tonoDiferencia>;
  piso?: number;
  sinDecimales?: boolean;
  unidad?: string;
}) {
  return (
    <div className={cn(TARJETA, 'p-4')}>
      <p className="text-xs font-medium text-tinta-suave">{titulo}</p>
      <p className={cn('mt-1 text-2xl font-semibold tabular-nums', tono === 'alto' ? 'text-error' : tono === 'atencion' ? 'text-alerta' : 'text-tinta')}>{valor}</p>
      <p className="mt-0.5">
        <Cambio ahora={ahora} antes={antes} piso={piso} sinDecimales={sinDecimales} unidad={unidad} />
      </p>
      {detalle && <p className="mt-0.5 text-xs text-tinta-suave">{detalle}</p>}
    </div>
  );
}

function TablaDe({ titulo, columna, filas, umbrales, mono }: { titulo: string; columna: string; filas: FilaDeCvm[]; umbrales: ResumenCvm['umbrales']; mono?: boolean }) {
  return (
    <section className={cn(TARJETA, 'overflow-hidden')} aria-label={titulo}>
      <h2 className="px-4 pt-4 pb-2 font-medium text-tinta">{titulo}</h2>
      {filas.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-tinta-suave">Sin viajes cerrados en las últimas 4 semanas.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="border-y border-borde bg-fondo">
              <tr>
                <th className={TH}>{columna}</th>
                <th className={cn(TH, 'text-right')}>Viajes</th>
                <th className={cn(TH, 'text-right')}>Carga</th>
                <th className={cn(TH, 'text-right')}>Motor</th>
                <th className={cn(TH, 'text-right')}>Diferencia</th>
                <th className={TH}>Contra antes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {filas.map((f) => {
                const tono = f.viajes >= 2 ? tonoDiferencia(f.difPct, umbrales) : null;
                return (
                  <tr key={f.id}>
                    <td className={cn(TD, 'font-medium', mono && 'font-mono')}>{f.nombre}</td>
                    <td className={cn(TD, 'text-right tabular-nums')}>{f.viajes}</td>
                    <td className={cn(TD, 'text-right tabular-nums')}>{l1(f.l100Cargado)}</td>
                    <td className={cn(TD, 'text-right tabular-nums')}>{l1(f.l100Motor)}</td>
                    <td className={cn(TD, 'text-right tabular-nums whitespace-nowrap')}>
                      <span className={cn('font-semibold', tono === 'alto' ? 'text-error' : tono === 'atencion' || tono === 'raro' ? 'text-alerta' : 'text-tinta')}>{l1(f.difL100)}</span>
                      <span className="block text-xs text-tinta-suave">
                        {l0(f.difL)} L{tono === 'raro' ? ' · el motor marca más' : ''}
                      </span>
                    </td>
                    <td className={TD}>{f.antes && f.antes.viajes > 0 ? <Cambio ahora={f.difL100} antes={f.antes.difL100} /> : <span className="text-xs text-tinta-suave">sin viajes antes</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Gráficos (SVG propio, como los del tablero financiero)
// ---------------------------------------------------------------------------
const AN = 560;
const AL = 230;
const M = { izq: 44, der: 10, arr: 14, aba: 28 };

function Leyenda({ items }: { items: { color: string; texto: string }[] }) {
  return (
    <div className="flex flex-wrap gap-4 text-xs text-tinta-suave">
      {items.map((i) => (
        <span key={i.texto} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: i.color }} aria-hidden /> {i.texto}
        </span>
      ))}
    </div>
  );
}

function Ayuda({ x, children }: { x: number; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-2 z-10 min-w-52 -translate-x-1/2 rounded-md border border-borde bg-panel px-3 py-2 text-xs whitespace-nowrap shadow-md"
      style={{ left: `${Math.min(Math.max((x / AN) * 100, 22), 78)}%` }}
    >
      {children}
    </div>
  );
}

/**
 * Antes y ahora, renglón por renglón: un punto gris (las 4 semanas anteriores) y uno de color (las últimas 4), unidos por
 * una flecha. «Se carga» y «Mide el motor» comparten la escala; la diferencia tiene la suya. Menos es mejor.
 */
function AntesYAhora({ ahora, antes }: { ahora: FilaCvm; antes: FilaCvm }) {
  const renglones = [
    { titulo: 'Se carga', a: antes.l100Cargado, b: ahora.l100Cargado, color: NARANJA, grupo: 0 },
    { titulo: 'Mide el motor', a: antes.l100Motor, b: ahora.l100Motor, color: AZUL, grupo: 0 },
    { titulo: 'Diferencia', a: antes.difL100, b: ahora.difL100, color: '#7a5af8', grupo: 1 },
  ];
  const W = 760;
  const IZQ = 130;
  const DER = 190;
  const ALTO = 54;
  const escalaDe = (grupo: number) => {
    const v = renglones.filter((r) => r.grupo === grupo).flatMap((r) => [r.a, r.b]).filter((x): x is number => x !== null);
    const min = Math.min(...v);
    const max = Math.max(...v);
    const margen = Math.max((max - min) * 0.35, grupo === 0 ? 0.6 : 0.3);
    return { min: min - margen, max: max + margen };
  };
  const escalas = [escalaDe(0), escalaDe(1)];
  return (
    <svg viewBox={`0 0 ${W} ${renglones.length * ALTO + 6}`} className="h-auto w-full" role="img" aria-label="Antes y ahora: lo que se carga, lo que mide el motor y la diferencia, en litros cada 100 km">
      {renglones.map((r, i) => {
        const e = escalas[r.grupo]!;
        const x = (v: number) => IZQ + ((v - e.min) / (e.max - e.min || 1)) * (W - IZQ - DER);
        const cy = i * ALTO + ALTO / 2 + 6;
        const t = tendencia(r.b, r.a);
        const hay = r.a !== null && r.b !== null;
        // Las etiquetas de los dos puntos no se pisan: la del que está más a la izquierda va a su izquierda
        const izq = hay && r.a! <= r.b! ? 'a' : 'b';
        return (
          <g key={r.titulo}>
            {i === 2 && <line x1={0} x2={W} y1={i * ALTO + 4} y2={i * ALTO + 4} stroke="currentColor" className="text-borde" strokeWidth={1} strokeDasharray="3 4" />}
            <text x={0} y={cy + 4} className="fill-tinta text-[14px] font-medium">
              {r.titulo}
            </text>
            <line x1={IZQ} x2={W - DER} y1={cy} y2={cy} stroke="currentColor" className="text-borde" strokeWidth={1} />
            {hay && (
              <>
                <line x1={x(r.a!)} x2={x(r.b!)} y1={cy} y2={cy} stroke={r.color} strokeWidth={4} strokeLinecap="round" opacity={0.45} />
                <circle cx={x(r.a!)} cy={cy} r={7} className="fill-tinta-suave" opacity={0.7} />
                <circle cx={x(r.b!)} cy={cy} r={8} fill={r.color} />
                <text x={x(r.a!) + (izq === 'a' ? -12 : 12)} y={cy - 12} textAnchor={izq === 'a' ? 'end' : 'start'} className="fill-tinta-suave text-[12px] tabular-nums">
                  antes {l1(r.a)}
                </text>
                <text x={x(r.b!) + (izq === 'b' ? -12 : 12)} y={cy + 22} textAnchor={izq === 'b' ? 'end' : 'start'} className="fill-tinta text-[13px] font-semibold tabular-nums">
                  ahora {l1(r.b)}
                </text>
                <text x={W} y={cy + 5} textAnchor="end" className={cn('text-[13px] font-medium', t === 'bajo' ? 'fill-exito' : t === 'subio' ? 'fill-alerta' : 'fill-tinta-suave')}>
                  {t === 'igual' ? 'igual que antes' : `${textoTendencia(r.b, r.a, (v) => formatearNumero(v, 1))} · ${t === 'bajo' ? 'mejoró' : 'empeoró'}`}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

type Graf = { filas: FilaCvm[]; etiqueta: (f: FilaCvm) => string; nombre: (f: FilaCvm) => string };

/** Marcas redondas entre el mínimo y el máximo (el eje no arranca en cero: así se ve la diferencia). */
function marcasEntre(min: number, max: number): number[] {
  const paso = [0.5, 1, 2, 5, 10].find((p) => (max - min) / p <= 5) ?? 10;
  const desde = Math.floor(min / paso) * paso;
  const lista: number[] = [];
  for (let v = desde; v <= max + paso * 0.999; v += paso) lista.push(Math.round(v * 10) / 10);
  return lista;
}

function GraficoLineas({ filas, etiqueta, nombre }: Graf) {
  const [foco, setFoco] = useState<number | null>(null);
  const con = filas.filter((f) => f.l100Cargado !== null && f.l100Motor !== null);
  if (con.length === 0) return <p className="text-sm text-tinta-suave">Todavía no hay viajes cerrados para dibujar.</p>;
  const valores = con.flatMap((f) => [f.l100Cargado ?? 0, f.l100Motor ?? 0]);
  const marcas = marcasEntre(Math.min(...valores) - 0.5, Math.max(...valores) + 0.5);
  const desde = marcas[0] ?? 0;
  const hasta = marcas.at(-1) ?? 1;
  const y = (v: number) => M.arr + ((hasta - v) / (hasta - desde || 1)) * (AL - M.arr - M.aba);
  const paso = (AN - M.izq - M.der) / filas.length;
  const xc = (i: number) => M.izq + i * paso + paso / 2;
  const puntos = filas.map((f, i) => ({ f, i })).filter((p) => p.f.l100Cargado !== null && p.f.l100Motor !== null);
  const camino = (v: (f: FilaCvm) => number) => puntos.map((p, k) => `${k === 0 ? 'M' : 'L'}${xc(p.i)},${y(v(p.f))}`).join(' ');
  const area = `${camino((f) => f.l100Cargado ?? 0)} ${[...puntos].reverse().map((p) => `L${xc(p.i)},${y(p.f.l100Motor ?? 0)}`).join(' ')} Z`;
  const f = foco !== null ? filas[foco] : undefined;
  return (
    <div className="space-y-2">
      <Leyenda
        items={[
          { color: NARANJA, texto: 'Se carga' },
          { color: AZUL, texto: 'Mide el motor' },
        ]}
      />
      <div className="relative" onMouseLeave={() => setFoco(null)}>
        <svg viewBox={`0 0 ${AN} ${AL}`} className="h-auto w-full" role="img" aria-label="Litros cada 100 km: lo que se carga y lo que mide el motor">
          {marcas.map((m) => (
            <g key={m}>
              <line x1={M.izq} x2={AN - M.der} y1={y(m)} y2={y(m)} stroke="currentColor" className="text-borde" strokeWidth={0.6} />
              <text x={M.izq - 8} y={y(m) + 4} textAnchor="end" className="fill-tinta-suave text-[12px]">
                {formatearNumero(m, m % 1 === 0 ? 0 : 1)}
              </text>
            </g>
          ))}
          <path d={area} fill={NARANJA} opacity={0.12} />
          <path d={camino((x) => x.l100Motor ?? 0)} fill="none" stroke={AZUL} strokeWidth={2.5} strokeLinejoin="round" />
          <path d={camino((x) => x.l100Cargado ?? 0)} fill="none" stroke={NARANJA} strokeWidth={2.5} strokeLinejoin="round" />
          {puntos.map((p) => (
            <g key={p.f.desde}>
              <circle cx={xc(p.i)} cy={y(p.f.l100Motor ?? 0)} r={3} fill={AZUL} />
              <circle cx={xc(p.i)} cy={y(p.f.l100Cargado ?? 0)} r={3} fill={NARANJA} />
            </g>
          ))}
          {filas.map((x, i) => (
            <g key={x.desde}>
              {(filas.length <= 8 || i % 2 === 1) && (
                <text x={xc(i)} y={AL - 8} textAnchor="middle" className="fill-tinta-suave text-[12px]">
                  {etiqueta(x)}
                </text>
              )}
              <rect
                x={M.izq + i * paso}
                y={0}
                width={paso}
                height={AL}
                fill="transparent"
                tabIndex={0}
                onMouseEnter={() => setFoco(i)}
                onFocus={() => setFoco(i)}
                aria-label={`${nombre(x)}: se cargó ${l1(x.l100Cargado)} y el motor midió ${l1(x.l100Motor)} litros cada 100 km`}
              />
            </g>
          ))}
        </svg>
        {f && foco !== null && (
          <Ayuda x={xc(foco)}>
            <p className="font-medium text-tinta">{nombre(f)}</p>
            {f.viajes === 0 ? (
              <p className="text-tinta-suave">Sin viajes cerrados.</p>
            ) : (
              <>
                <p className="text-tinta-suave">
                  Se cargó <span className="font-medium text-tinta tabular-nums">{l1(f.l100Cargado)}</span> · motor <span className="font-medium text-tinta tabular-nums">{l1(f.l100Motor)}</span>
                </p>
                <p className="text-tinta-suave">
                  Diferencia <span className="font-medium text-tinta tabular-nums">{l1(f.difL100)} L/100 km</span> ({l0(f.difL)} L en {f.viajes} viajes)
                </p>
              </>
            )}
          </Ayuda>
        )}
      </div>
    </div>
  );
}

function GraficoDiferencia({ filas, etiqueta, nombre, umbrales }: Graf & { umbrales: ResumenCvm['umbrales'] }) {
  const [foco, setFoco] = useState<number | null>(null);
  const valores = filas.map((f) => f.difL100 ?? 0);
  if (filas.every((f) => f.viajes === 0)) return <p className="text-sm text-tinta-suave">Todavía no hay viajes cerrados para dibujar.</p>;
  const marcas = marcasEntre(Math.min(...valores, 0), Math.max(...valores, 1));
  const desde = marcas[0] ?? 0;
  const hasta = marcas.at(-1) ?? 1;
  const y = (v: number) => M.arr + ((hasta - v) / (hasta - desde || 1)) * (AL - M.arr - M.aba);
  const paso = (AN - M.izq - M.der) / filas.length;
  const ancho = Math.max(6, Math.min(26, paso - 10));
  const xc = (i: number) => M.izq + i * paso + paso / 2;
  const clase = (f: FilaCvm) => {
    const t = tonoDiferencia(f.difPct, umbrales);
    return t === 'alto' ? 'fill-error' : t === 'atencion' || t === 'raro' ? 'fill-alerta' : 'fill-exito';
  };
  const f = foco !== null ? filas[foco] : undefined;
  return (
    <div className="relative" onMouseLeave={() => setFoco(null)}>
      <svg viewBox={`0 0 ${AN} ${AL}`} className="h-auto w-full" role="img" aria-label="Diferencia entre lo cargado y el motor, en litros cada 100 km">
        {marcas.map((m) => (
          <g key={m}>
            <line x1={M.izq} x2={AN - M.der} y1={y(m)} y2={y(m)} stroke="currentColor" className={m === 0 ? 'text-tinta-suave' : 'text-borde'} strokeWidth={m === 0 ? 1.2 : 0.6} />
            <text x={M.izq - 8} y={y(m) + 4} textAnchor="end" className="fill-tinta-suave text-[12px]">
              {formatearNumero(m, m % 1 === 0 ? 0 : 1)}
            </text>
          </g>
        ))}
        {filas.map((x, i) => {
          const v = x.difL100;
          const arriba = v === null ? y(0) : Math.min(y(v), y(0));
          const alto = v === null ? 0 : Math.abs(y(v) - y(0));
          return (
            <g key={x.desde}>
              {v !== null && x.viajes > 0 && <rect x={xc(i) - ancho / 2} y={arriba} width={ancho} height={Math.max(alto, 1)} rx={3} className={clase(x)} opacity={x.enCurso ? 0.5 : 0.9} />}
              {v !== null && x.viajes > 0 && filas.length <= 8 && (
                <text x={xc(i)} y={arriba - 5} textAnchor="middle" className="fill-tinta text-[12px] font-medium">
                  {l1(v)}
                </text>
              )}
              {(filas.length <= 8 || i % 2 === 1) && (
                <text x={xc(i)} y={AL - 8} textAnchor="middle" className="fill-tinta-suave text-[12px]">
                  {etiqueta(x)}
                </text>
              )}
              <rect
                x={M.izq + i * paso}
                y={0}
                width={paso}
                height={AL}
                fill="transparent"
                tabIndex={0}
                onMouseEnter={() => setFoco(i)}
                onFocus={() => setFoco(i)}
                aria-label={`${nombre(x)}: diferencia de ${l1(x.difL100)} litros cada 100 km`}
              />
            </g>
          );
        })}
      </svg>
      {f && foco !== null && (
        <Ayuda x={xc(foco)}>
          <p className="font-medium text-tinta">
            {nombre(f)}
            {f.enCurso ? ' (en curso)' : ''}
          </p>
          {f.viajes === 0 ? (
            <p className="text-tinta-suave">Sin viajes cerrados.</p>
          ) : (
            <p className="text-tinta-suave">
              <span className="font-medium text-tinta tabular-nums">{l1(f.difL100)} L/100 km</span> · {l1(f.difPct)} % · {l0(f.difL)} L en {f.viajes} viajes
            </p>
          )}
        </Ayuda>
      )}
    </div>
  );
}
