'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { ArrowDownRight, ArrowUpRight, Gauge, Minus, X } from 'lucide-react';
import { TD, TH } from '@/modules/catalogos/components/comun';
import irisLogo from '@/modules/ia/asistente/iris-logo.png';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia } from '@/shared/lib/fechas';
import { mesDe, nombreMes } from '@/shared/lib/meses';
import { formatearNumero } from '@/shared/lib/numeros';
import { BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { ElegirMes } from '@/shared/ui/elegir-mes';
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
const VIOLETA = '#7a5af8';
const l1 = (v: number | null) => (v === null ? '—' : formatearNumero(v, 1));
const l0 = (v: number | null) => (v === null ? '—' : formatearNumero(v, 0));
const diaMes = (iso: string) => formatearFechaDia(iso).slice(0, 5);
const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const BORDE: Record<EstadoCvm, string> = { rojo: 'border-error/40', ambar: 'border-alerta/40', verde: 'border-exito/30', gris: 'border-borde' };
const PALABRA: Record<EstadoCvm, string> = { rojo: 'Alta', ambar: 'Para seguir de cerca', verde: 'Dentro de lo esperable', gris: 'Sin datos' };
const COLOR: Record<EstadoCvm, string> = { rojo: 'text-error', ambar: 'text-alerta', verde: 'text-exito', gris: 'text-tinta-suave' };

// El cuadro de Iris se abre solo una vez por visita a la aplicación (no cada vez que se vuelve a la pestaña)
let irisYaSeMostro = false;

export function CargadoVsMotorResumen({ onVerViajes }: { onVerViajes: () => void }) {
  // Migración 441: se puede elegir un mes anterior (null = las últimas 4 semanas)
  const [mes, setMes] = useState<string | null>(null);
  const hoy = useResumenCargadoVsMotor(null);
  const pedido = useResumenCargadoVsMotor(mes);
  const { data, isPending, isError, error, refetch } = mes ? pedido : hoy;
  const elegir = hoy.data ? (
    <ElegirMes mes={mes} actual={mesDe(hoy.data.hoy)} primero={hoy.data.primerMes} onCambiar={setMes} textoActual="Últimas 4 semanas" textoVolver="Volver a las últimas 4 semanas" />
  ) : null;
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
      <div className="space-y-3">
        {mes && elegir}
        <p className="rounded-lg border border-alerta/30 bg-alerta-suave p-3 text-sm text-alerta">
          {mes ? 'Para ver otros períodos' : 'El tablero todavía no está en la base:'} falta correr la migración <b>20261207140000_tablero_combustible_otros_periodos.sql</b>.
          {!mes && ' Mientras tanto, mirá «Por viaje».'}
        </p>
      </div>
    );
  }
  const per = data.periodo;
  // En un mes anterior las barras llevan el nombre de cada mes; hoy, «Antes» y «Ahora»
  const nombres: [string, string] = per.mes ? [mayus(per.antes), mayus(per.ahora.split(' ')[0] ?? per.ahora)] : ['Antes', 'Ahora'];
  const filas = cada === 'semana' ? data.semanas : data.meses;
  const conAntes = data.flotaAntes.viajes > 0;
  const etiqueta = (f: FilaCvm) => (cada === 'semana' ? diaMes(f.desde) : nombreMes(f.desde).split(' ')[0]!.slice(0, 3));
  const nombre = (f: FilaCvm) => (cada === 'semana' ? `Semana del ${diaMes(f.desde)}` : nombreMes(f.desde).replace(/^./, (c) => c.toUpperCase()));

  return (
    <div className={cn('space-y-5', mes && pedido.isPlaceholderData && 'opacity-60')}>
      <Encabezado titulo="Tablero de combustible">{elegir}</Encabezado>
      <p className="text-sm text-tinta-suave">
        <b className="font-medium text-tinta">Cargado</b> es el combustible que se le puso al camión para cada viaje. <b className="font-medium text-tinta">Motor</b> es lo
        que midió la telemetría. La <b className="font-medium text-tinta">diferencia</b> es lo que se cargó de más. Todo cada 100 km, con los cierres de viaje aprobados.
      </p>

      <TiraIris iris={data.iris} onAbrir={() => setIris(true)} />

      {!hayDatos ? (
        <Vacio icono={<Gauge className="size-6" />} texto={`No hay cierres de viaje aprobados en ${per.ahora}.`} />
      ) : (
        <>
          {/* 1 · Antes y ahora: las últimas 4 semanas contra las 4 anteriores, en barras lado a lado */}
          <section className={cn(TARJETA, 'space-y-4 p-5')} aria-label="Antes y ahora">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-tinta">¿Mejoramos o empeoramos?</h2>
              <p className="text-xs text-tinta-suave">
                Litros cada 100 km · {per.ahora} contra {per.antes}
              </p>
            </div>
            <FraseAntesAhora ahora={data.flota} antes={conAntes ? data.flotaAntes : null} per={per} />
            <div className="grid gap-4 sm:grid-cols-3">
              <BarrasAntesAhora titulo="Se carga" ahora={data.flota.l100Cargado} antes={conAntes ? data.flotaAntes.l100Cargado : null} color={NARANJA} nombres={nombres} />
              <BarrasAntesAhora titulo="Mide el motor" ahora={data.flota.l100Motor} antes={conAntes ? data.flotaAntes.l100Motor : null} color={AZUL} nombres={nombres} />
              <BarrasAntesAhora titulo="Diferencia (lo cargado de más)" ahora={data.flota.difL100} antes={conAntes ? data.flotaAntes.difL100 : null} color={VIOLETA} nombres={nombres} />
            </div>
            <p className="text-xs text-tinta-suave">
              Gris: {per.antes}{conAntes ? ` (${data.flotaAntes.viajes} viajes)` : ' (sin viajes cerrados)'}. Color: {per.ahora} ({data.flota.viajes} viajes, {l0(data.flota.km)} km). En
              litros, la diferencia fue de {l0(data.flota.difL)} L{conAntes ? `; antes, ${l0(data.flotaAntes.difL)} L` : ''}.
            </p>
          </section>

          {/* 2 · Cómo viene: una barra por semana (o por mes) */}
          <section className={cn(TARJETA, 'space-y-4 p-5')} aria-label="Cómo viene">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-tinta">¿Cómo viene, {cada === 'semana' ? 'semana a semana' : 'mes a mes'}?</h2>
              <div className="flex gap-1" role="tablist" aria-label="Cada cuánto">
                {(['semana', 'mes'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={cada === c}
                    onClick={() => setCada(c)}
                    className={cn('rounded-md px-3 py-1.5 text-sm', cada === c ? 'bg-marca text-white' : 'bg-fondo text-tinta-suave hover:text-tinta')}
                  >
                    {c === 'semana' ? 'Semana a semana' : 'Mes a mes'}
                  </button>
                ))}
              </div>
            </div>
            <GraficoPeriodos filas={filas} etiqueta={etiqueta} nombre={nombre} />
          </section>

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
            Por camión y por chofer: {per.ahora}, ordenado por los litros de diferencia; «antes» es {per.antes}. Para ver cada viaje,{' '}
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

function TablaDe({ titulo, columna, filas, umbrales, mono }: { titulo: string; columna: string; filas: FilaDeCvm[]; umbrales: ResumenCvm['umbrales']; mono?: boolean }) {
  return (
    <section className={cn(TARJETA, 'overflow-hidden')} aria-label={titulo}>
      <h2 className="px-4 pt-4 pb-2 font-medium text-tinta">{titulo}</h2>
      {filas.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-tinta-suave">Sin viajes cerrados en el período.</p>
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
// Gráficos: barras simples, con el número escrito arriba de cada una
// ---------------------------------------------------------------------------

/** La frase de la sección: qué pasó con la diferencia entre antes y ahora. */
function FraseAntesAhora({ ahora, antes, per }: { ahora: FilaCvm; antes: FilaCvm | null; per: ResumenCvm['periodo'] }) {
  const pasado = per.mes !== null;
  const t = antes ? tendencia(ahora.difL100, antes.difL100) : null;
  const tono = t === 'bajo' ? 'border-exito/30 bg-exito/10 text-exito' : t === 'subio' ? 'border-alerta/30 bg-alerta-suave text-alerta' : 'border-borde bg-fondo text-tinta';
  return (
    <p role="status" className={cn('rounded-lg border p-3 text-sm font-medium', tono)}>
      {!antes
        ? `${pasado ? 'Se cargaron' : 'Se cargan'} ${l1(ahora.difL100)} L de más cada 100 km. No hay viajes cerrados de ${per.antes} para comparar.`
        : pasado
          ? `${t === 'bajo' ? 'Mejoró' : t === 'subio' ? 'Empeoró' : 'Igual'}: en ${per.antes} se cargaban ${l1(antes.difL100)} L de más cada 100 km y en ${per.ahora}, ${l1(ahora.difL100)}.`
          : t === 'bajo'
            ? `Mejoramos: antes se cargaban ${l1(antes.difL100)} L de más cada 100 km y ahora ${l1(ahora.difL100)}.`
            : t === 'subio'
              ? `Empeoramos: antes se cargaban ${l1(antes.difL100)} L de más cada 100 km y ahora ${l1(ahora.difL100)}.`
              : `Estamos igual que antes: se cargan ${l1(ahora.difL100)} L de más cada 100 km.`}
    </p>
  );
}

/** Dos barras lado a lado: «Antes» en gris y «Ahora» en color, con el número arriba y, abajo, si bajó o subió. */
function BarrasAntesAhora({ titulo, ahora, antes, color, nombres }: { titulo: string; ahora: number | null; antes: number | null; color: string; nombres: [string, string] }) {
  const W = 240;
  const H = 170;
  const base = H - 26;
  const max = Math.max(ahora ?? 0, antes ?? 0, 0.1) * 1.18;
  const alto = (v: number | null) => (v === null ? 0 : Math.max((Math.max(v, 0) / max) * (base - 22), 2));
  const t = tendencia(ahora, antes);
  const barras = [
    { x: 46, v: antes, texto: nombres[0], relleno: undefined as string | undefined },
    { x: 134, v: ahora, texto: nombres[1], relleno: color },
  ];
  return (
    <div className="rounded-lg border border-borde p-3">
      <p className="text-sm font-medium text-tinta">{titulo}</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto mt-1 h-auto w-full max-w-64" role="img" aria-label={`${titulo}: antes ${l1(antes)}, ahora ${l1(ahora)} litros cada 100 km`}>
        <line x1={24} x2={W - 24} y1={base} y2={base} stroke="currentColor" className="text-borde" strokeWidth={1.2} />
        {barras.map((b) => (
          <g key={b.texto}>
            {b.v !== null && <rect x={b.x} y={base - alto(b.v)} width={60} height={alto(b.v)} rx={5} fill={b.relleno} className={b.relleno ? undefined : 'fill-tinta-suave'} opacity={b.relleno ? 1 : 0.45} />}
            <text x={b.x + 30} y={b.v === null ? base - 8 : base - alto(b.v) - 7} textAnchor="middle" className={cn('text-[17px] font-semibold tabular-nums', b.relleno ? 'fill-tinta' : 'fill-tinta-suave')}>
              {l1(b.v)}
            </text>
            <text x={b.x + 30} y={H - 7} textAnchor="middle" className="fill-tinta-suave text-[13px]">
              {b.texto}
            </text>
          </g>
        ))}
      </svg>
      <p className={cn('mt-1 text-center text-sm font-medium', t === 'bajo' ? 'text-exito' : t === 'subio' ? 'text-alerta' : 'text-tinta-suave')}>
        {t === null ? 'sin datos de antes' : t === 'igual' ? 'Igual que antes' : `${t === 'bajo' ? 'Bajó' : 'Subió'} ${formatearNumero(Math.abs((ahora ?? 0) - (antes ?? 0)), 1)} · ${t === 'bajo' ? 'mejoró' : 'empeoró'}`}
      </p>
    </div>
  );
}

const AN = 760;
const AL = 300;
const M = { izq: 16, der: 16, arr: 34, aba: 34 };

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

/**
 * Una barra por semana (o por mes). La parte azul es lo que midió el motor y la naranja, lo que se cargó de más: la barra
 * entera es lo que se cargó. El número de arriba es lo cargado y el de la parte naranja, la diferencia.
 * Las barras no arrancan en cero (si no, todas se ven iguales): arrancan un poco por debajo del valor más bajo.
 */
function GraficoPeriodos({ filas, etiqueta, nombre }: { filas: FilaCvm[]; etiqueta: (f: FilaCvm) => string; nombre: (f: FilaCvm) => string }) {
  const con = filas.filter((f) => f.viajes > 0 && f.l100Cargado !== null && f.l100Motor !== null);
  if (con.length === 0) return <p className="text-sm text-tinta-suave">Todavía no hay viajes cerrados para dibujar.</p>;
  const minimo = Math.min(...con.map((f) => Math.min(f.l100Motor ?? 0, f.l100Cargado ?? 0)));
  const maximo = Math.max(...con.map((f) => Math.max(f.l100Motor ?? 0, f.l100Cargado ?? 0)));
  const piso = Math.max(0, Math.floor((minimo - Math.max((maximo - minimo) * 1.2, 2)) / 5) * 5);
  const y = (v: number) => M.arr + ((maximo - v) / (maximo - piso || 1)) * (AL - M.arr - M.aba);
  const paso = (AN - M.izq - M.der) / filas.length;
  const ancho = Math.max(14, Math.min(46, paso - 12));
  const xc = (i: number) => M.izq + i * paso + paso / 2;
  return (
    <div className="space-y-2">
      <Leyenda
        items={[
          { color: AZUL, texto: 'Lo que midió el motor' },
          { color: NARANJA, texto: 'Lo que se cargó de más (la diferencia)' },
        ]}
      />
      <svg viewBox={`0 0 ${AN} ${AL}`} className="h-auto w-full" role="img" aria-label="Litros cada 100 km por período: lo que midió el motor y lo que se cargó de más">
        <line x1={M.izq} x2={AN - M.der} y1={y(piso)} y2={y(piso)} stroke="currentColor" className="text-borde" strokeWidth={1.2} />
        {filas.map((f, i) => {
          const hay = f.viajes > 0 && f.l100Cargado !== null && f.l100Motor !== null;
          const motor = f.l100Motor ?? 0;
          const cargado = f.l100Cargado ?? 0;
          const arriba = Math.max(motor, cargado);
          const dif = f.difL100 ?? 0;
          return (
            <g key={f.desde} opacity={f.enCurso ? 0.6 : 1}>
              <title>{hay ? `${nombre(f)}: se cargó ${l1(f.l100Cargado)}, el motor midió ${l1(f.l100Motor)}, diferencia ${l1(f.difL100)} L cada 100 km (${l0(f.difL)} L en ${f.viajes} viajes)` : `${nombre(f)}: sin viajes cerrados`}</title>
              {hay ? (
                <>
                  <rect x={xc(i) - ancho / 2} y={y(Math.min(motor, cargado))} width={ancho} height={Math.max(y(piso) - y(Math.min(motor, cargado)), 1)} fill={AZUL} />
                  {dif > 0 && <rect x={xc(i) - ancho / 2} y={y(cargado)} width={ancho} height={Math.max(y(motor) - y(cargado), 1)} rx={3} fill={NARANJA} />}
                  <text x={xc(i)} y={y(arriba) - 7} textAnchor="middle" className="fill-tinta text-[13px] font-semibold tabular-nums">
                    {l1(f.l100Cargado)}
                  </text>
                  {dif > 0 && y(motor) - y(cargado) >= 15 && ancho >= 30 && (
                    <text x={xc(i)} y={(y(cargado) + y(motor)) / 2 + 4} textAnchor="middle" fontSize={11} fill="#fff" fontWeight={600}>
                      +{l1(dif)}
                    </text>
                  )}
                  {y(piso) - y(motor) >= 18 && ancho >= 30 && (
                    <text x={xc(i)} y={y(piso) - 6} textAnchor="middle" fontSize={11} fill="#fff" fontWeight={600}>
                      {l1(f.l100Motor)}
                    </text>
                  )}
                </>
              ) : (
                <text x={xc(i)} y={y(piso) - 8} textAnchor="middle" className="fill-tinta-suave text-[11px]">
                  sin viajes
                </text>
              )}
              <text x={xc(i)} y={AL - 12} textAnchor="middle" className="fill-tinta-suave text-[12px]">
                {etiqueta(f)}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="text-xs text-tinta-suave">
        Litros cada 100 km. La barra entera es lo que se cargó (el número de arriba); la parte azul, lo que midió el motor; la naranja, lo cargado de más. Para que se note
        el cambio, las barras arrancan en {formatearNumero(piso, 0)} y no en cero.
      </p>
    </div>
  );
}
