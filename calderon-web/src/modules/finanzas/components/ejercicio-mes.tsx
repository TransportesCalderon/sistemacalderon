'use client';

import Link from 'next/link';
import { Cargando, ErrorLectura, Seccion } from '@/modules/combustible/components/comun/ui';
import { finDeMes, nombreMes, sumarMeses } from '@/shared/lib/meses';
import { formatearNumero } from '@/shared/lib/numeros';
import { cajaDelMes, contraElMesAnterior, ejercicioDelMes } from '../domain/ejercicio-mes';
import { dinero } from '../domain/finanzas.types';
import { cascadaDelMes } from '../domain/tablero-financiero';
import { useEstadoResultados, useFlujoCaja } from '../queries/hooks';
import { Indicador } from './comun';
import { GraficoPrincipales } from './graficos';
import { GraficoCascada } from './graficos-tablero';

/**
 * Tablero financiero › un mes anterior (pedido del 03/12/2026: «revisar ejercicios mensuales anteriores»).
 * Muestra cómo cerró ese mes: ingresos, costos, gastos y resultado contra el mes anterior, en qué se fue la plata y la
 * caja del mes. La caja de hoy, lo que nos deben y el plan de 13 semanas son de hoy: no van acá.
 * `dolar`: el dólar de ese mes cuando el tablero está en dólares; null = pesos.
 */
export function EjercicioMes({ mes, dolar }: { mes: string; dolar: number | null }) {
  const anterior = sumarMeses(mes, -1);
  const hasta = finDeMes(mes);
  const er = useEstadoResultados(anterior, hasta);
  const flujo = useFlujoCaja(mes, hasta);
  const moneda = dolar ? 'USD' : 'CLP';
  const din = (x: number) => dinero(x, moneda);
  if (er.isLoading) return <Cargando texto={`Armando ${nombreMes(mes)}…`} />;
  if (er.isError || !er.data) return <ErrorLectura texto="No se pudo leer el resultado de ese mes." onReintentar={() => void er.refetch()} error={er.error} />;
  const e = ejercicioDelMes(er.data, mes, dolar ?? 1);
  if (!e) return <p className="text-sm text-tinta-suave">No hay datos de {nombreMes(mes)}.</p>;
  const caja = flujo.data ? cajaDelMes(flujo.data, mes, dolar ?? 1) : null;
  const sinDatos = e.ingresos === 0 && e.costos === 0 && e.gastos === 0;
  const contra = (actual: number, antes: number | undefined) => contraElMesAnterior(actual, antes, anterior) ?? 'sin mes anterior para comparar';
  const cascada = cascadaDelMes({ ingresos: [e.ingresos], costos: [e.costos], gastos: [e.gastos], resultado: [e.resultado] }, 0);

  return (
    <div className="space-y-5">
      <p className="rounded-lg border border-borde bg-fondo p-3 text-sm text-tinta">
        <b className="font-semibold">Ejercicio de {nombreMes(mes)}.</b>{' '}
        {sinDatos
          ? 'No hay ingresos ni gastos cargados en la contabilidad para ese mes.'
          : `${e.resultado >= 0 ? 'Quedó ganancia' : 'Quedó pérdida'} de ${din(Math.abs(e.resultado))}${
              e.margenPct !== null ? ` (${formatearNumero(e.margenPct, 0)} % de lo ingresado)` : ''
            }.`}{' '}
        <span className="text-tinta-suave">Sale de la contabilidad: cuenta todo lo cargado hasta hoy con fecha de ese mes.</span>
      </p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador titulo="Ingresos" valor={din(e.ingresos)} detalle={contra(e.ingresos, e.anterior?.ingresos)} />
        <Indicador titulo="Costos de operar" valor={din(e.costos)} detalle={contra(e.costos, e.anterior?.costos)} />
        <Indicador titulo="Gastos de administración" valor={din(e.gastos)} detalle={contra(e.gastos, e.anterior?.gastos)} />
        <Indicador
          titulo={e.resultado >= 0 ? 'Resultado: ganancia' : 'Resultado: pérdida'}
          valor={din(e.resultado)}
          detalle={e.anterior ? `el mes anterior: ${din(e.anterior.resultado)}` : 'sin mes anterior para comparar'}
          tono={e.resultado < 0 ? 'error' : 'normal'}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Seccion titulo="Del ingreso al resultado">
          <GraficoCascada pasos={cascada} moneda={moneda} />
        </Seccion>
        <Seccion titulo="En qué se fue la plata">
          {e.principales.length === 0 ? (
            <p className="text-sm text-tinta-suave">No hay gastos cargados en ese mes.</p>
          ) : (
            <GraficoPrincipales items={e.principales} moneda={moneda} />
          )}
        </Seccion>
      </div>

      <Seccion
        titulo="La caja del mes"
        acciones={
          <Link href="/analisis/informes" className="text-sm font-medium text-marca hover:underline">
            Ver los informes completos →
          </Link>
        }
      >
        {flujo.isLoading ? (
          <p className="text-sm text-tinta-suave">Leyendo la caja del mes…</p>
        ) : !caja ? (
          <p className="text-sm text-tinta-suave">No se pudo leer la caja de ese mes.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Indicador titulo="Había al empezar" valor={din(caja.inicial)} />
              <Indicador titulo="Entró" valor={din(caja.entro)} />
              <Indicador titulo="Salió" valor={din(caja.salio)} />
              <Indicador titulo="Quedó al cerrar" valor={din(caja.final)} tono={caja.final < 0 ? 'error' : 'normal'} detalle={caja.final < 0 ? 'en negativo' : undefined} />
            </div>
            {(caja.entradas.length > 0 || caja.salidas.length > 0) && (
              <div className="grid gap-5 text-sm md:grid-cols-2">
                <Lista titulo="De dónde entró" items={caja.entradas} din={din} />
                <Lista titulo="A dónde salió" items={caja.salidas} din={din} />
              </div>
            )}
            <p className="text-xs text-tinta-suave">Es la plata que se movió por bancos y cajas en el mes{dolar ? ', pasada a dólares con el dólar de ese mes' : ''}.</p>
          </>
        )}
      </Seccion>
    </div>
  );
}

function Lista({ titulo, items, din }: { titulo: string; items: { concepto: string; valor: number }[]; din: (x: number) => string }) {
  return (
    <div>
      <p className="mb-1 font-medium text-tinta">{titulo}</p>
      {items.length === 0 ? (
        <p className="text-tinta-suave">Nada en el mes.</p>
      ) : (
        <ul className="divide-y divide-borde">
          {items.map((i) => (
            <li key={i.concepto} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="min-w-0 text-tinta">{i.concepto}</span>
              <span className="shrink-0 font-medium tabular-nums">{din(i.valor)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
