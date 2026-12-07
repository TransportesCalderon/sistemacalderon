'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, ChevronRight } from 'lucide-react';
import { Cargando, Encabezado, ErrorLectura } from '@/modules/combustible/components/comun/ui';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia } from '@/shared/lib/fechas';
import { mesDe, nombreMes } from '@/shared/lib/meses';
import { formatearNumero } from '@/shared/lib/numeros';
import { TARJETA } from '@/shared/ui/clases';
import { ElegirMes } from '@/shared/ui/elegir-mes';
import { ETIQUETA_SITUACION, situacionMeta, textoEscalera, type MetaMes, type SituacionCamion, type TableroOperaciones as Datos } from '../domain/tablero';
import { useTableroOperaciones } from '../queries/tablero.hooks';

const COLOR_SITUACION: Record<SituacionCamion, string> = {
  en_ruta_cargado: '#0f5fa8',
  en_ruta: '#6b9fd4',
  parado: '#9a5b00',
  taller: '#8a94a3',
  sin_chofer: '#b42318',
};
// Los colores de los gráficos salen del tema (claro u oscuro)
type ColorTema = 'error' | 'exito' | 'tinta-suave';
const TRAZO: Record<ColorTema, string> = { error: 'stroke-error', exito: 'stroke-exito', 'tinta-suave': 'stroke-tinta-suave' };
const RELLENO: Record<ColorTema, string> = { error: 'fill-error', exito: 'fill-exito', 'tinta-suave': 'fill-tinta-suave' };
const num = (v: number | null | undefined, d = 0) => formatearNumero(v, d);
const diaMes = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;

/**
 * Migración 399 · Viajes › Tablero (maqueta aprobada el 01/12/2026). Arriba la pregunta del mes: ¿llegamos a la meta?
 * La meta es alcanzable (pedido del usuario): lo hecho en las últimas 4 semanas + 10 %, nunca menos que el equilibrio
 * ni más de lo que puede hacer la flota. Todos los números los calcula la base.
 * Migración 425 (03/12/2026): se puede elegir un mes anterior y ver cómo cerró. En un mes cerrado no se muestran la flota
 * de hoy ni los pendientes (son de hoy, no de ese mes).
 */
export function TableroOperaciones() {
  const [mesElegido, setMesElegido] = useState<string | null>(null);
  const actual = useTableroOperaciones(null);
  const pedido = useTableroOperaciones(mesElegido);
  const { data, isPending, isError, error, refetch } = mesElegido ? pedido : actual;
  const hoy = actual.data?.hoy ?? null;
  const elegir = hoy ? <ElegirMes mes={mesElegido} actual={mesDe(hoy)} primero={actual.data?.primerMes ?? null} onCambiar={setMesElegido} /> : null;
  if (isPending) return <Cargando texto="Armando el tablero…" />;
  if (isError) return <ErrorLectura texto="No se pudo armar el tablero de operaciones." error={error} onReintentar={() => void refetch()} />;
  if (!data) {
    return (
      <div className="space-y-3">
        {mesElegido && elegir}
        <p className="rounded-lg border border-alerta/30 bg-alerta-suave p-3 text-sm text-alerta">
          {mesElegido ? (
            <>
              Para ver meses anteriores falta correr la migración <b>20261204100000_tablero_operaciones_por_mes.sql</b>.
            </>
          ) : (
            <>
              El tablero todavía no está en la base: falta correr la migración <b>20261201160000_tablero_operaciones.sql</b>.
            </>
          )}
        </p>
      </div>
    );
  }
  const mes = nombreMes(data.mes);
  // A Operaciones no se le muestran montos: los avisos de la cuenta de Iris que hablan de plata no van acá
  const avisos = data.avisos.filter((x) => !/USD|CLP|\$|dólar/i.test(x));
  const cerrado = data.cerrado;
  return (
    <div className={cn('space-y-5', mesElegido && pedido.isPlaceholderData && 'opacity-60')}>
      <Encabezado titulo="Tablero de operaciones" subtitulo="Viajes">
        {elegir}
      </Encabezado>
      <p className="-mt-3 text-sm text-tinta-suave">
        {mes[0]?.toUpperCase()}
        {mes.slice(1)} ·{' '}
        {cerrado
          ? `mes cerrado (del 1 al ${formatearFechaDia(data.hoy)})`
          : `al ${formatearFechaDia(data.hoy)} · quedan ${data.diasQueQuedan} ${data.diasQueQuedan === 1 ? 'día' : 'días'}`}
      </p>
      {cerrado && (
        <p className="rounded-lg border border-borde bg-fondo p-3 text-xs text-tinta-suave">
          Las operaciones, la eficiencia, los clientes y los km son los de ese mes. Los camiones disponibles son los de hoy: la base no guarda cuántos había
          ese mes.
        </p>
      )}
      <Meta d={data} />
      {cerrado ? (
        <Semanas d={data} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Semanas d={data} />
          <Flota d={data} />
        </div>
      )}
      <Eficiencia d={data} />
      {!cerrado && <Orden d={data} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Clientes d={data} />
        <Camiones d={data} />
      </div>
      {!cerrado && avisos.length > 0 && (
        <section className="rounded-lg border border-alerta/30 bg-alerta-suave p-3 text-sm text-alerta">
          <p className="font-medium">Para que los números sean más justos</p>
          <ul className="mt-1 list-inside list-disc space-y-1">
            {avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Dato({ titulo, valor, detalle, tono }: { titulo: string; valor: string; detalle?: string | null; tono?: 'bien' | 'mal' | 'alerta' }) {
  return (
    <div className={cn(TARJETA, 'p-4')}>
      <p className="text-xs font-medium text-tinta-suave">{titulo}</p>
      <p className={cn('mt-1 text-2xl font-semibold tabular-nums', tono === 'bien' ? 'text-exito' : tono === 'mal' ? 'text-error' : tono === 'alerta' ? 'text-alerta' : 'text-tinta')}>
        {valor}
      </p>
      {detalle && <p className="mt-0.5 text-xs text-tinta-suave">{detalle}</p>}
    </div>
  );
}

/** La barra del mes: hechas, a este ritmo, y las marcas del piso, la meta, el 12 % y lo máximo posible. */
function BarraMeta({ m, cerrado = false }: { m: MetaMes; cerrado?: boolean }) {
  const marcas = [
    m.piso !== null ? { v: m.piso, texto: `Equilibrio ${m.piso}`, color: 'error' as const } : null,
    { v: m.meta, texto: `Meta ${m.meta}`, color: 'exito' as const },
    m.referencia !== null ? { v: m.referencia, texto: m.metaSegun === 'reto' || m.metaSegun === 'escalera' ? `Ideal ${m.referencia}` : `Objetivo de Gerencia: ${m.referencia}`, color: 'tinta-suave' as const } : null,
  ].filter((x): x is { v: number; texto: string; color: ColorTema } => x !== null);
  const max = Math.max(m.capacidad, m.proyeccion, m.meta, m.referencia ?? 0, m.piso ?? 0, m.hechas, 10) * 1.08;
  const W = 1000;
  const x = (v: number) => 10 + (v / max) * (W - 20);
  // Las etiquetas de arriba se alternan en dos alturas para que no se pisen
  const ordenadas = [...marcas].sort((a, b) => a.v - b.v);
  return (
    <svg viewBox={`0 0 ${W} 104`} className="block h-auto w-full" role="img" aria-label="Operaciones del mes contra el equilibrio, la meta y lo máximo posible">
      <rect x={10} y={40} width={W - 20} height={26} rx={5} className="fill-fondo stroke-borde" />
      <rect x={x(0)} y={40} width={Math.max(0, x(m.capacidad) - 10)} height={26} rx={5} className="fill-hover" />
      <rect x={x(0)} y={40} width={Math.max(0, x(m.proyeccion) - 10)} height={26} rx={5} className="fill-marca-suave" />
      <rect x={x(0)} y={40} width={Math.max(0, x(m.hechas) - 10)} height={26} rx={5} className="fill-marca" />
      {m.hechas > 0 && (
        <text x={x(m.hechas) - 6} y={58} fontSize={12} fill="#fff" textAnchor="end" fontWeight={600}>
          {m.hechas} hechas
        </text>
      )}
      {!cerrado && (
        <text x={x(m.proyeccion) + 6} y={58} fontSize={11} className="fill-marca" fontWeight={600}>
          {m.proyeccion} a este ritmo
        </text>
      )}
      {ordenadas.map((k, i) => (
        <g key={k.texto}>
          <line x1={x(k.v)} x2={x(k.v)} y1={i % 2 === 0 ? 30 : 16} y2={72} className={TRAZO[k.color]} strokeWidth={2} strokeDasharray={k.color === 'tinta-suave' ? '4 3' : undefined} />
          <text x={x(k.v)} y={i % 2 === 0 ? 24 : 10} fontSize={12} className={RELLENO[k.color]} textAnchor="middle" fontWeight={600}>
            {k.texto}
          </text>
        </g>
      ))}
      <line x1={x(m.capacidad)} x2={x(m.capacidad)} y1={40} y2={78} className="stroke-tinta-suave" strokeWidth={1.5} />
      <text x={x(m.capacidad)} y={94} fontSize={11} className="fill-tinta-suave" textAnchor="middle">
        Lo máximo posible: {m.capacidad}
      </text>
    </svg>
  );
}

function Meta({ d }: { d: Datos }) {
  const m = d.meta;
  const sit = situacionMeta(m, d.cerrado);
  const tono = sit.tono === 'bien' ? 'border-exito/30 bg-exito/10 text-exito' : sit.tono === 'justo' ? 'border-alerta/30 bg-alerta-suave text-alerta' : 'border-error/30 bg-error-suave text-error';
  return (
    <section className={cn(TARJETA, 'space-y-4 p-4')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-tinta">{d.cerrado ? '¿Se llegó a la meta del mes?' : '¿Llegamos a la meta del mes?'}</h2>
        {m.mesPasado !== null && <p className="text-xs text-tinta-suave">{d.cerrado ? 'El mes anterior' : 'El mes pasado'}: {m.mesPasado} operaciones</p>}
      </div>
      <p role="status" className={cn('flex items-start gap-2 rounded-lg border p-3 text-sm font-medium', tono)}>
        {sit.tono === 'bien' ? <Check className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />} {sit.texto}
      </p>
      <BarraMeta m={m} cerrado={d.cerrado} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Dato
          titulo={d.cerrado ? 'Faltaron para la meta' : 'Faltan para la meta'}
          valor={m.faltan === 0 ? 'Meta cumplida' : `${m.faltan} operaciones`}
          detalle={d.cerrado ? `se hicieron ${m.hechas} de ${m.meta}` : m.faltan > 0 && m.porDia !== null ? `${num(m.porDia, 1)} por día en lo que queda (venimos haciendo ${num(m.ritmoPorDia, 1)})` : null}
          tono={m.faltan === 0 || (!d.cerrado && m.porDia !== null && m.ritmoPorDia !== null && m.ritmoPorDia >= m.porDia) ? 'bien' : 'alerta'}
        />
        <Dato
          titulo={d.cerrado ? 'Lo máximo posible en el mes' : 'Lo máximo posible este mes'}
          valor={`${m.capacidad} operaciones`}
          detalle={`${d.flota.disponibles} camiones disponibles a ${num(d.eficiencia.diasPorOperacion, 1)} días por operación (${m.capacidadPct} %)`}
        />
        <Dato
          titulo="Por camión disponible"
          valor={`${num(m.hechasPorCamion, 1)} operaciones`}
          detalle={m.metaPorCamion !== null ? `la meta pide ${num(m.metaPorCamion, 1)} en el mes` : null}
        />
        <Dato
          titulo="La meta, por semana"
          valor={`${num(m.metaPorSemana, 1)} operaciones`}
          detalle={m.pisoPorSemana !== null ? `para no perder plata, ${num(m.pisoPorSemana, 1)} por semana` : null}
        />
      </div>
      {/* 03/12/2026: a Operaciones se le habla en cantidad de operaciones, no en plata. La plata se usa solo para calcular la meta. */}
      <p className="text-xs text-tinta-suave">
        {m.metaSegun === 'escalera' && m.escalera ? (
          <>
            <b>Equilibrio</b>: las operaciones que hacen falta para que la empresa no pierda plata, con los números reales de{' '}
            {m.metaMesReferencia ? nombreMes(m.metaMesReferencia) : 'el último mes cerrado'} (los mismos del tablero de Finanzas). <b>Meta</b>:{' '}
            {textoEscalera(m.escalera, m.meta, m.capacidad)} Cuando se cumple, el mes siguiente sube un escalón; si no se cumple, se mantiene. Nunca menos que el
            equilibrio ni más de lo máximo posible.
            {m.referencia !== null && (
              <>
                {' '}
                <b>Ideal</b>: con {m.referencia} operaciones la empresa gana {m.idealSobreGastoPct ?? 50} % sobre lo que gasta
                {m.referencia > m.capacidad ? `; con los camiones disponibles hoy se llega a ${m.capacidad}, así que hace falta más flota trabajando o que cada operación deje más.` : '.'}
              </>
            )}
          </>
        ) : m.metaSegun === 'reto' ? (
          <>
            <b>Equilibrio</b>: las operaciones que hacen falta para que la empresa no pierda plata, con los números reales de{' '}
            {m.metaMesReferencia ? nombreMes(m.metaMesReferencia) : 'el último mes cerrado'} (los mismos del tablero de Finanzas). <b>Meta</b>: lo hecho el mes
            anterior{m.mesPasado !== null ? ` (${m.mesPasado})` : ''} + {m.mejoraPct} %: se puede, pero hay que superarse. Nunca menos que el equilibrio ni más de lo
            máximo posible.
            {m.referencia !== null && (
              <>
                {' '}
                <b>Ideal</b>: con {m.referencia} operaciones la empresa gana {m.idealSobreGastoPct ?? 50} % sobre lo que gasta
                {m.referencia > m.capacidad ? `; con los camiones disponibles hoy se llega a ${m.capacidad}, así que hace falta más flota trabajando o que cada operación deje más.` : '.'}
              </>
            )}
          </>
        ) : m.metaSegun === 'contabilidad' ? (
          <>
            <b>Equilibrio</b>: las operaciones que hacen falta para que la empresa no pierda plata. <b>Meta</b>: las que hacen falta para cubrir todo y además ganar
            lo que pide Gerencia. Las dos salen de los números reales de {m.metaMesReferencia ? nombreMes(m.metaMesReferencia) : 'el último mes cerrado'} (los mismos
            del tablero de Finanzas): lo que se facturó, lo que costó hacer las operaciones y los gastos fijos, sueldos y cuotas. Si las operaciones dejan más, hacen
            falta menos; si dejan menos, hacen falta más. Nunca más de lo máximo posible.
          </>
        ) : m.metaSegun === 'rentabilidad' ? (
          <>
            <b>Equilibrio</b>: las operaciones que hacen falta para que la empresa no pierda plata. <b>Meta</b>: las que hacen falta para cubrir todo y además ganar
            lo que pide Gerencia. Las dos salen de la rentabilidad de las operaciones del mes tomadas en conjunto (su precio y el gasto de hacerlas) contra los gastos
            fijos: si las operaciones del mes dejan más, hacen falta menos; si dejan menos, hacen falta más. Nunca más de lo máximo posible.
          </>
        ) : (
          <>
            <b>Equilibrio</b>: las operaciones que hacen falta para que la empresa no pierda plata. <b>Meta</b>: lo hecho en las últimas 4 semanas ({m.ultimas4Semanas},{' '}
            {num(m.porSemanaUltimas4, 1)} por semana) llevado al mes + {m.mejoraPct} %, nunca menos que el equilibrio ni más de lo máximo posible.
          </>
        )}
      </p>
    </section>
  );
}

function Semanas({ d }: { d: Datos }) {
  const m = d.meta;
  const W = 560;
  const H = 220;
  const base = 180;
  const max = Math.max(...d.semanas.map((s) => s.operaciones), m.metaPorSemana, m.pisoPorSemana ?? 0, 5) * 1.15;
  const y = (v: number) => base - (v / max) * (base - 20);
  const paso = (W - 50) / Math.max(d.semanas.length, 1);
  const lineas = [
    { v: m.metaPorSemana, texto: `Meta ${num(m.metaPorSemana, 1)} por semana`, color: 'exito' as const, dash: undefined },
    ...(m.pisoPorSemana !== null ? [{ v: m.pisoPorSemana, texto: `Equilibrio ${num(m.pisoPorSemana, 1)}`, color: 'error' as const, dash: '5 4' }] : []),
  ];
  return (
    <section className={cn(TARJETA, 'space-y-2 p-4')}>
      <h2 className="font-semibold text-tinta">Operaciones por semana</h2>
      <p className="text-xs text-tinta-suave">De lunes a domingo. La última es la semana en curso. Arriba de la línea verde, la semana suma a la meta.</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Operaciones por semana contra la meta y el equilibrio">
        {d.semanas.map((s, i) => {
          const xx = 40 + i * paso + paso * 0.15;
          const w = paso * 0.7;
          return (
            <g key={s.desde}>
              <rect
                x={xx}
                y={y(s.operaciones)}
                width={w}
                height={base - y(s.operaciones)}
                rx={3}
                className={s.enCurso ? 'fill-marca-suave stroke-marca' : 'fill-marca'}
                strokeDasharray={s.enCurso ? '3 2' : undefined}
              />
              <text x={xx + w / 2} y={y(s.operaciones) - 5} fontSize={11} className="fill-tinta" textAnchor="middle" fontWeight={600}>
                {s.operaciones}
              </text>
              <text x={xx + w / 2} y={base + 16} fontSize={10} className="fill-tinta-suave" textAnchor="middle">
                {diaMes(s.desde)}
              </text>
            </g>
          );
        })}
        {lineas.map((l) => (
          <g key={l.texto}>
            <line x1={36} x2={W - 4} y1={y(l.v)} y2={y(l.v)} className={TRAZO[l.color]} strokeWidth={2} strokeDasharray={l.dash} />
            <text x={W - 4} y={y(l.v) - 5} fontSize={10} className={RELLENO[l.color]} textAnchor="end" fontWeight={600}>
              {l.texto}
            </text>
          </g>
        ))}
        <line x1={36} x2={W - 4} y1={base} y2={base} className="stroke-tinta-suave" />
      </svg>
    </section>
  );
}

function Flota({ d }: { d: Datos }) {
  const f = d.flota;
  const total = Math.max(f.total, 1);
  let acc = 0;
  return (
    <section className={cn(TARJETA, 'space-y-3 p-4')}>
      <h2 className="font-semibold text-tinta">
        La flota hoy · {f.trabajando} de {f.total} en ruta ({Math.round((100 * f.trabajando) / total)} %)
      </h2>
      <svg viewBox="0 0 520 28" className="block h-auto w-full" role="img" aria-label="Situación de los camiones">
        {f.estados.map((e) => {
          const w = (e.cantidad / total) * 520;
          const xx = acc;
          acc += w;
          return e.cantidad > 0 ? <rect key={e.situacion} x={xx} y={0} width={Math.max(w - 2, 1)} height={28} fill={COLOR_SITUACION[e.situacion]} /> : null;
        })}
      </svg>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        {f.estados.map((e) => (
          <div key={e.situacion} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: COLOR_SITUACION[e.situacion] }} />
            <span className="flex-1 text-tinta">{ETIQUETA_SITUACION[e.situacion]}</span>
            <b className="tabular-nums">{e.cantidad}</b>
          </div>
        ))}
      </div>
      <div>
        <p className="text-xs font-medium text-tinta-suave">Parados hace 2 días o más</p>
        {f.parados.length === 0 ? (
          <p className="mt-1 text-sm text-tinta">Ninguno.</p>
        ) : (
          <ul className="mt-1 divide-y divide-borde text-sm">
            {f.parados.map((c) => (
              <li key={c.camionId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  <b>{c.patente}</b> · {ETIQUETA_SITUACION[c.situacion].toLowerCase()}
                  {c.chofer ? ` · ${c.chofer}` : ''}
                </span>
                <span className={cn('font-medium tabular-nums', (c.diasParado ?? 99) >= 5 ? 'text-error' : 'text-alerta')}>
                  {c.diasParado === null ? 'sin datos del GPS' : `${c.diasParado} días`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Un indicador de eficiencia con la comparación contra los 30 días anteriores. */
function Indicador({ titulo, valor, unidad, antes, menosEsMejor, decimales = 1, nota, extra }: { titulo: string; valor: number | null; unidad: string; antes: number | null; menosEsMejor: boolean; decimales?: number; nota?: string; extra?: string | null }) {
  const mejora = valor !== null && antes !== null && valor !== antes ? (menosEsMejor ? valor < antes : valor > antes) : null;
  return (
    <div className={cn(TARJETA, 'p-4')}>
      <p className="text-xs font-medium text-tinta-suave">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold text-tinta tabular-nums">{valor === null ? '—' : `${num(valor, decimales)} ${unidad}`}</p>
      <p className={cn('mt-0.5 text-xs', mejora === null ? 'text-tinta-suave' : mejora ? 'text-exito' : 'text-alerta')}>
        {valor === null ? (nota ?? 'sin datos en el sistema') : antes === null ? 'sin datos de los 30 días anteriores' : `antes ${num(antes, decimales)} ${unidad}${mejora === null ? '' : mejora ? ' · mejoró' : ' · empeoró'}`}
      </p>
      {extra && valor !== null && <p className="mt-0.5 text-xs text-tinta-suave">{extra}</p>}
    </div>
  );
}

/** «en 12 cierres de viaje · la telemetría de esos viajes marcó 36,3 · se cargaron 70 L más que lo que midió el motor». */
function textoConsumoFinal(e: Datos['eficiencia']): string | null {
  if (e.consumoFinal === null) return null;
  const partes = [`en ${e.consumoFinalCierres ?? 0} ${e.consumoFinalCierres === 1 ? 'cierre de viaje' : 'cierres de viaje'}`];
  if (e.consumoFinalTelemetria !== null) partes.push(`la telemetría de esos viajes marcó ${num(e.consumoFinalTelemetria, 1)}`);
  if (e.consumoFinalDiferenciaL !== null && e.consumoFinalDiferenciaL !== 0)
    partes.push(`se cargaron ${num(Math.abs(e.consumoFinalDiferenciaL))} L ${e.consumoFinalDiferenciaL > 0 ? 'más' : 'menos'} que lo que midió el motor`);
  return partes.join(' · ');
}

function Eficiencia({ d }: { d: Datos }) {
  const e = d.eficiencia;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-tinta">¿Trabajamos de forma eficiente?</h2>
        <p className="text-xs text-tinta-suave">{d.cerrado ? 'El mes contra el mes anterior' : 'Últimos 30 días contra los 30 anteriores'}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Indicador
          titulo="Días por operación"
          valor={e.diasPorOperacionMedido ? e.diasPorOperacion : null}
          unidad="días"
          antes={e.diasPorOperacionAntes}
          menosEsMejor
          nota="todavía no hay viajes de chofer cerrados para medirlo"
        />
        <Indicador titulo="Km vacíos" valor={e.kmVaciosPct} unidad="%" antes={e.kmVaciosPctAntes} menosEsMejor nota="los tramos no tienen km" />
        <Indicador titulo="Consumo según la telemetría" valor={e.consumo} unidad="L/100 km" antes={e.consumoAntes} menosEsMejor extra="lo que mide el motor, de toda la flota" />
        {/* Migración 439: lo que de verdad se cargó para cada viaje (la telemetría más las diferencias de combustible) */}
        <Indicador
          titulo="Consumo final, con las diferencias"
          valor={e.consumoFinal}
          unidad="L/100 km"
          antes={e.consumoFinalAntes}
          menosEsMejor
          nota="no hay cierres de viaje aprobados en el período"
          extra={textoConsumoFinal(e)}
        />
        <Indicador titulo="Entregas a tiempo" valor={e.aTiempoPct} unidad="%" antes={e.aTiempoPctAntes} menosEsMejor={false} decimales={0} nota="las operaciones no tienen la hora pactada de entrega" />
        <Indicador titulo="Operaciones por camión" valor={e.operacionesPorCamion} unidad="" antes={null} menosEsMejor={false} />
      </div>
    </section>
  );
}

function Orden({ d }: { d: Datos }) {
  const total = d.orden.reduce((t, p) => t + p.cantidad, 0);
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-tinta">¿Estamos ordenados?</h2>
        <p className="text-xs text-tinta-suave">{total === 0 ? 'Nada pendiente' : `${total} pendientes`}</p>
      </div>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {d.orden.map((p) => {
          const cuerpo = (
            <>
              <span className={cn('min-w-10 text-center text-3xl font-bold tabular-nums', p.cantidad === 0 ? 'text-exito' : p.grave ? 'text-error' : 'text-alerta')}>{p.cantidad}</span>
              <span className="flex-1">
                <span className="block text-sm font-medium text-tinta">{p.titulo}</span>
                {p.detalle && <span className="block text-xs text-tinta-suave">{p.detalle}</span>}
              </span>
              {p.href && <ChevronRight className="size-4 text-tinta-suave" />}
            </>
          );
          return p.href ? (
            <Link key={p.clave} href={p.href} className={cn(TARJETA, 'flex items-center gap-3 p-3 hover:bg-hover')}>
              {cuerpo}
            </Link>
          ) : (
            <div key={p.clave} className={cn(TARJETA, 'flex items-center gap-3 p-3')}>
              {cuerpo}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Clientes({ d }: { d: Datos }) {
  // 03/12/2026: en cantidad de operaciones (a Operaciones no se le muestra plata)
  const filas = [...d.clientes].sort((x, y) => Number(x.clienteId === null) - Number(y.clienteId === null) || y.operaciones - x.operaciones);
  const max = Math.max(...filas.map((c) => c.operaciones), 1);
  const total = filas.reduce((t, c) => t + c.operaciones, 0);
  const primero = filas.find((c) => c.clienteId !== null);
  const conc = primero && total > 0 ? Math.round((100 * primero.operaciones) / total) : null;
  return (
    <section className={cn(TARJETA, 'space-y-2 p-4')}>
      <h2 className="font-semibold text-tinta">Operaciones por cliente · {d.cerrado ? 'en el mes' : 'últimos 30 días'}</h2>
      {conc !== null && primero && (
        <p className={cn('text-xs', conc >= 40 ? 'text-alerta' : 'text-tinta-suave')}>
          {primero.cliente} es el {conc} % de las operaciones{conc >= 40 ? ': si se cae, el mes queda corto.' : '.'}
        </p>
      )}
      {filas.length === 0 ? (
        <p className="text-sm text-tinta-suave">{d.cerrado ? 'No hubo operaciones en el mes.' : 'No hay operaciones en los últimos 30 días.'}</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {filas.map((c) => (
            <li key={`${c.clienteId ?? 'otros'}-${c.cliente}`} className="space-y-1">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium text-tinta">{c.cliente}</span>
                <span className="text-tinta-suave tabular-nums">
                  {c.operaciones} {c.operaciones === 1 ? 'operación' : 'operaciones'}
                  {total > 0 ? ` · ${Math.round((100 * c.operaciones) / total)} %` : ''}
                  {c.sinPrecio > 0 ? ` · ${c.sinPrecio} sin precio cargado` : ''}
                </span>
              </div>
              <span className="block h-2 overflow-hidden rounded-full bg-fondo" aria-hidden>
                <span className="block h-full rounded-full bg-marca" style={{ width: `${Math.max(2, Math.round((100 * c.operaciones) / max))}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Camiones({ d }: { d: Datos }) {
  return (
    <section className={cn(TARJETA, 'space-y-2 p-4')}>
      <h2 className="font-semibold text-tinta">Por camión · {d.cerrado ? 'en el mes' : 'últimos 30 días'}</h2>
      <p className="text-xs text-tinta-suave">Primero los que llevan más días parados.</p>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="sticky top-0 bg-panel text-xs text-tinta-suave">
            <tr>
              <th className="px-2 py-1.5 text-left font-medium">Camión</th>
              <th className="px-2 py-1.5 text-right font-medium">Operaciones</th>
              <th className="px-2 py-1.5 text-right font-medium">Km</th>
              <th className="px-2 py-1.5 text-right font-medium">Km vacíos</th>
              <th className="px-2 py-1.5 text-right font-medium">Días parado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {d.camiones.map((c) => (
              <tr key={c.camionId}>
                <td className="px-2 py-1.5">
                  <b>{c.patente}</b> <span className="text-xs text-tinta-suave">{ETIQUETA_SITUACION[c.situacion].toLowerCase()}</span>
                </td>
                <td className="px-2 py-1.5 text-right">{num(c.operaciones)}</td>
                <td className="px-2 py-1.5 text-right">{num(c.km)}</td>
                <td className="px-2 py-1.5 text-right">{c.kmVaciosPct === null ? '—' : `${num(c.kmVaciosPct)} %`}</td>
                <td className={cn('px-2 py-1.5 text-right font-medium', (c.diasParado ?? 0) >= 5 ? 'text-error' : (c.diasParado ?? 0) >= 2 ? 'text-alerta' : 'text-tinta')}>
                  {c.diasParado === null ? '—' : c.diasParado}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
