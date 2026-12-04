'use client';

import { useState } from 'react';
import { formatearFechaDia } from '@/shared/lib/fechas';
import { dinero, dineroCorto } from '../domain/finanzas.types';
import type { SemanaPlan } from '../domain/plan-caja';
import type { PasoCascada, TramoAntiguedad } from '../domain/tablero-financiero';
import { AZUL, Ayuda, barra, escala, Leyenda, NARANJA, ROJO } from './graficos';

/**
 * Gráficos nuevos del Tablero financiero (maqueta del 01/12/2026), con el mismo estilo que los de graficos.tsx:
 * SVG propio, colores validados para daltonismo y ayuda al pasar el mouse o con el teclado.
 */
const AN = 560;
const AL = 250;
const M = { izq: 62, der: 10, arr: 14, aba: 28 };
const VERDE = '#1f9d6b';
const diaMes = (iso: string) => formatearFechaDia(iso).slice(0, 5);

/** La caja semana por semana: lo que entra y lo que sale (barras), y cómo queda el saldo (líneas). */
export function GraficoCajaSemanas({ semanas, moneda = 'CLP', ritmo = null }: { semanas: SemanaPlan[]; moneda?: string; ritmo?: number[] | null }) {
  const [foco, setFoco] = useState<number | null>(null);
  if (semanas.length === 0) return <p className="text-sm text-tinta-suave">Todavía no hay semanas para mostrar.</p>;
  // 04/12/2026: tercera línea, de puntos: la caja si se sigue trabajando al ritmo del último mes
  const conRitmo = ritmo !== null && ritmo.length === semanas.length;
  const valores = [...semanas.flatMap((s) => [s.saldo, s.saldoPrudente, s.entradas, s.salidas]), ...(conRitmo ? ritmo : [])];
  const { desde, hasta, marcas } = escala(Math.min(...valores, 0), Math.max(...valores, 1));
  const y = (v: number) => M.arr + ((hasta - v) / (hasta - desde)) * (AL - M.arr - M.aba);
  const paso = (AN - M.izq - M.der) / semanas.length;
  const ancho = Math.max(3, Math.min(10, (paso - 8) / 2));
  const xc = (i: number) => M.izq + i * paso + paso / 2;
  const linea = (f: (s: SemanaPlan) => number) => semanas.map((s, i) => `${i === 0 ? 'M' : 'L'}${xc(i)},${y(f(s))}`).join(' ');
  const rojo = semanas.findIndex((s) => s.saldo < 0);
  return (
    <div className="space-y-2">
      <Leyenda
        items={[
          { color: AZUL, texto: 'Entra' },
          { color: NARANJA, texto: 'Sale' },
          { color: '#1b2330', texto: 'Cómo queda la caja (lo esperado)' },
          { color: '#8a94a3', texto: 'Si solo entra lo seguro (línea cortada)' },
          ...(conRitmo ? [{ color: VERDE, texto: 'Si seguimos trabajando como venimos (línea de puntos)' }] : []),
        ]}
      />
      <div className="relative" onMouseLeave={() => setFoco(null)}>
        <svg viewBox={`0 0 ${AN} ${AL}`} className="h-auto w-full" role="img" aria-label="La caja de las próximas semanas">
          {marcas.map((m) => (
            <g key={m}>
              <line x1={M.izq} x2={AN - M.der} y1={y(m)} y2={y(m)} stroke="currentColor" className={m === 0 ? 'text-tinta-suave' : 'text-borde'} strokeWidth={m === 0 ? 1.4 : 0.6} />
              <text x={M.izq - 8} y={y(m) + 4} textAnchor="end" className="fill-tinta-suave text-[13px]">
                {dineroCorto(m, moneda)}
              </text>
            </g>
          ))}
          {semanas.map((s, i) => (
            <g key={s.n}>
              {foco === i && <rect x={M.izq + i * paso + 1} y={M.arr} width={paso - 2} height={AL - M.arr - M.aba} className="fill-hover" />}
              <path d={barra(xc(i) - ancho - 1, y(0), y(s.entradas), ancho)} fill={AZUL} opacity={0.85} />
              <path d={barra(xc(i) + 1, y(0), y(s.salidas), ancho)} fill={NARANJA} opacity={0.85} />
              {(i % 2 === 0 || semanas.length <= 8) && (
                <text x={xc(i)} y={AL - 8} textAnchor="middle" className="fill-tinta-suave text-[12px]">
                  {i === 0 ? 'Hoy' : diaMes(s.desde)}
                </text>
              )}
            </g>
          ))}
          <path d={linea((s) => s.saldoPrudente)} fill="none" stroke="#8a94a3" strokeWidth={2} strokeDasharray="5 4" />
          {conRitmo && (
            <path d={ritmo.map((v, i) => `${i === 0 ? 'M' : 'L'}${xc(i)},${y(v)}`).join(' ')} fill="none" stroke={VERDE} strokeWidth={2.5} strokeDasharray="1 5" strokeLinecap="round" />
          )}
          <path d={linea((s) => s.saldo)} fill="none" stroke="currentColor" className="text-tinta" strokeWidth={2.5} strokeLinejoin="round" />
          {semanas.map((s, i) => (
            <circle key={s.n} cx={xc(i)} cy={y(s.saldo)} r={i === rojo ? 5 : 2.5} fill={s.saldo < 0 ? ROJO : 'currentColor'} className="text-tinta" />
          ))}
          {semanas.map((s, i) => (
            <rect
              key={s.n}
              x={M.izq + i * paso}
              y={0}
              width={paso}
              height={AL}
              fill="transparent"
              tabIndex={0}
              onMouseEnter={() => setFoco(i)}
              onFocus={() => setFoco(i)}
              aria-label={`Semana del ${diaMes(s.desde)}: entra ${dinero(s.entradas, moneda)}, sale ${dinero(s.salidas, moneda)}, la caja queda en ${dinero(s.saldo, moneda)}`}
            />
          ))}
        </svg>
        {foco !== null && semanas[foco] && (
          <Ayuda x={xc(foco)}>
            <p className="font-medium text-tinta">
              {foco === 0 ? 'Esta semana' : `Semana del ${diaMes(semanas[foco].desde)}`} (hasta el {diaMes(semanas[foco].hasta)})
            </p>
            <p className="text-tinta-suave">
              Entra <span className="font-medium text-tinta tabular-nums">{dinero(semanas[foco].entradas, moneda)}</span> · sale{' '}
              <span className="font-medium text-tinta tabular-nums">{dinero(semanas[foco].salidas, moneda)}</span>
            </p>
            <p className="text-tinta-suave">
              La caja queda en <span className={`font-medium tabular-nums ${semanas[foco].saldo < 0 ? 'text-error' : 'text-tinta'}`}>{dinero(semanas[foco].saldo, moneda)}</span>
            </p>
            <p className="text-tinta-suave">
              Si solo entra lo seguro:{' '}
              <span className={`font-medium tabular-nums ${semanas[foco].saldoPrudente < 0 ? 'text-error' : 'text-tinta'}`}>{dinero(semanas[foco].saldoPrudente, moneda)}</span>
            </p>
            {conRitmo && (
              <p className="text-tinta-suave">
                Si seguimos como venimos:{' '}
                <span className={`font-medium tabular-nums ${(ritmo[foco] ?? 0) < 0 ? 'text-error' : 'text-tinta'}`}>{dinero(ritmo[foco] ?? 0, moneda)}</span>
              </p>
            )}
          </Ayuda>
        )}
      </div>
    </div>
  );
}

/** Del ingreso al resultado del mes: cada barra arranca donde terminó la anterior. */
export function GraficoCascada({ pasos, moneda = 'CLP' }: { pasos: PasoCascada[]; moneda?: string }) {
  const valores = pasos.flatMap((p) => [p.desde, p.hasta]);
  const { desde, hasta, marcas } = escala(Math.min(...valores, 0), Math.max(...valores, 1));
  const alto = 220;
  const y = (v: number) => M.arr + ((hasta - v) / (hasta - desde)) * (alto - M.arr - 44);
  const paso = (AN - M.izq - M.der) / Math.max(pasos.length, 1);
  const ancho = Math.min(70, paso - 26);
  const color = (p: PasoCascada) => (p.tipo === 'ingreso' ? AZUL : p.tipo === 'resta' ? NARANJA : p.valor >= 0 ? VERDE : ROJO);
  return (
    <svg viewBox={`0 0 ${AN} ${alto}`} className="h-auto w-full" role="img" aria-label={pasos.map((p) => `${p.titulo}: ${dinero(p.valor, moneda)}`).join('; ')}>
      {marcas.map((m) => (
        <g key={m}>
          <line x1={M.izq} x2={AN - M.der} y1={y(m)} y2={y(m)} stroke="currentColor" className={m === 0 ? 'text-tinta-suave' : 'text-borde'} strokeWidth={m === 0 ? 1.2 : 0.6} />
          <text x={M.izq - 8} y={y(m) + 4} textAnchor="end" className="fill-tinta-suave text-[13px]">
            {dineroCorto(m, moneda)}
          </text>
        </g>
      ))}
      {pasos.map((p, i) => {
        const x0 = M.izq + i * paso + (paso - ancho) / 2;
        const arriba = Math.min(y(p.desde), y(p.hasta));
        const h = Math.max(Math.abs(y(p.desde) - y(p.hasta)), 1.5);
        const sig = pasos[i + 1];
        return (
          <g key={p.titulo}>
            <rect x={x0} y={arriba} width={ancho} height={h} rx={4} fill={color(p)} />
            {sig && sig.tipo !== 'resultado' && (
              <line x1={x0 + ancho} x2={x0 + paso} y1={y(p.hasta)} y2={y(p.hasta)} stroke="currentColor" className="text-tinta-suave" strokeWidth={0.8} strokeDasharray="3 3" />
            )}
            <text x={x0 + ancho / 2} y={arriba - 6} textAnchor="middle" className="fill-tinta text-[13px] font-medium">
              {p.tipo === 'resta' && p.valor !== 0 ? '−' : ''}
              {dineroCorto(Math.abs(p.valor), moneda)}
              {p.tipo === 'resultado' && p.valor < 0 ? ' (pérdida)' : ''}
            </text>
            {p.titulo.split(' de ').map((t, k, todos) => (
              <text key={t} x={x0 + ancho / 2} y={alto - 24 + k * 14} textAnchor="middle" className="fill-tinta-suave text-[12px]">
                {k < todos.length - 1 ? `${t} de` : t}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** Lo que nos deben, por cuánto hace que venció (barras acostadas; lo más viejo en rojo). */
export function BarrasAntiguedad({ tramos, moneda = 'CLP', aMoneda = (v: number) => v }: { tramos: TramoAntiguedad[]; moneda?: string; aMoneda?: (v: number) => number }) {
  const mayor = Math.max(...tramos.map((t) => t.monto), 1);
  const color: Record<TramoAntiguedad['codigo'], string> = { por_vencer: AZUL, d30: '#e0a11b', d60: NARANJA, d90: ROJO, mas: '#9f1d1d' };
  return (
    <ul className="space-y-2 text-sm">
      {tramos.map((t) => (
        <li key={t.codigo}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-tinta">
              {t.titulo} <span className="text-xs text-tinta-suave">· {t.facturas === 1 ? '1 factura' : `${t.facturas} facturas`}</span>
            </span>
            <span className="font-medium text-tinta tabular-nums">{dinero(aMoneda(t.monto), moneda)}</span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-hover" aria-hidden>
            <div className="h-full rounded-full" style={{ width: `${Math.max((t.monto / mayor) * 100, t.monto > 0 ? 1.5 : 0)}%`, background: color[t.codigo] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
