'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Cargando, Encabezado, ErrorLectura, Seccion } from '@/modules/combustible/components/comun/ui';
import { TD, TH } from '@/modules/catalogos/components/comun';
import { cn } from '@/shared/lib/cn';
import { dinero, mesCorto, type TableroFinanzas as Tablero } from '../domain/finanzas.types';
import { useEstimadoChoferes, usePorCobrar, useTableroFinanzas } from '../queries/hooks';
import { principalesConEstimado } from '../domain/estimado-choferes';
import { fecha } from './comun';
import { formatearNumero } from '@/shared/lib/numeros';
import { Aviso, Indicador } from './comun';
import { GraficoIngresosGastos, GraficoPrincipales, GraficoResultado } from './graficos';
import { dolarDeCadaMes, dolarDelMes, tableroEn, type MonedaTablero } from '../domain/tablero-moneda';
import { mesDe } from '@/shared/lib/meses';
import { ElegirMes } from '@/shared/ui/elegir-mes';
import Image from 'next/image';
import irisLogo from '@/modules/ia/asistente/iris-logo.png';
import type { ConsejoIris } from '../domain/iris-caja';
import { OPCIONES_PLAN_INICIAL, situacionPlan, type PlanCaja } from '../domain/plan-caja';
import { OPCIONES_REPARTO_INICIAL } from '../domain/reparto-caja';
import { antiguedadPorCobrar, cascadaDelMes, mayoresDeudores, mesInicialCascada, resumenSinRitmo, separarRitmo } from '../domain/tablero-financiero';
import { useIrisCaja, usePlanCaja, useRepartoCaja } from '../queries/plan-caja.hooks';
import { EjercicioMes } from './ejercicio-mes';
import { BarrasAntiguedad, GraficoCajaSemanas, GraficoCascada } from './graficos-tablero';

/**
 * Finanzas › Tablero financiero. Maqueta aprobada el 01/12/2026: la frase de la caja (Iris), caja hoy, lo que se puede usar, nos deben y
 * debemos; la caja de 13 semanas; quién nos debe y hace cuánto; del ingreso al resultado; 6 meses; y qué falta para que sea real.
 * (Antes «Resumen»; 20/11/2026, cambio 8): plata disponible, lo que nos deben y lo que
 * debemos, y cómo vienen los meses. Cambio 10: los avisos llevan a la dirección vigente (no a la vieja que redirige).
 */
export function TableroFinanzas() {
  const { data: t, isLoading, isError, error, refetch } = useTableroFinanzas();
  const estimado = useEstimadoChoferes();
  // Migración 372: ver el tablero en pesos chilenos o en dólares
  const [moneda, setMoneda] = useState<MonedaTablero>('CLP');
  // Tablero nuevo (maqueta del 01/12/2026): la caja que viene, lo que se puede usar, quién nos debe y el consejo de Iris
  const plan = usePlanCaja({ ...OPCIONES_PLAN_INICIAL, moneda, semanas: 13 });
  const reparto = useRepartoCaja(OPCIONES_REPARTO_INICIAL);
  const iris = useIrisCaja(null);
  const porCobrar = usePorCobrar();
  const [mesElegido, setMesElegido] = useState<number | null>(null);
  // Pedido del 03/12/2026: revisar el ejercicio de un mes anterior (null = el tablero de hoy)
  const [mesTablero, setMesTablero] = useState<string | null>(null);
  if (isLoading) return <Cargando texto="Armando el tablero…" />;
  if (isError || !t) return <ErrorLectura texto="No se pudo leer el tablero financiero." onReintentar={() => void refetch()} error={error} />;

  const tv = tableroEn(t, moneda);
  const m: MonedaTablero = tv === t ? 'CLP' : 'USD';
  const din = (x: number) => dinero(x, m);
  /** Pesos chilenos de hoy → la moneda del tablero. */
  const aMoneda = (x: number) => (m === 'USD' && t.tcUsd ? x / t.tcUsd : x);
  const dolarMes = m === 'USD' ? (dolarDeCadaMes(t).at(-1) ?? t.tcUsd ?? 1) : 1;
  const est = estimado.data
    ? { ...estimado.data, total: estimado.data.total / dolarMes, bono: estimado.data.bono / dolarMes, adicionalKm: estimado.data.adicionalKm / dolarMes }
    : estimado.data;
  const egresos = tv.costos.map((c, i) => c + (tv.gastos[i] ?? 0));
  const sinDatos = tv.bancos.length === 0 && tv.ingresos.every((v) => v === 0) && egresos.every((v) => v === 0);
  const seis = Math.max(t.meses.length - 6, 0);
  const iMes = mesElegido ?? mesInicialCascada(t.hoy, t.meses);
  // 04/12/2026: lo cargado por un lado y «si seguimos como venimos» (estimados de las 433 y 434) en una línea aparte
  const ritmo = separarRitmo(plan.data && plan.data.moneda === m ? plan.data.plan : [], plan.data?.partidas ?? []);
  const semanas = ritmo.semanas;
  const finRitmo = semanas.at(-1)?.saldoRitmo ?? 0;
  const rojoRitmo = semanas.find((s) => s.saldoRitmo < 0) ?? null;
  const disponible = reparto.data?.disponible ?? null;
  const deben = mayoresDeudores(porCobrar.data ?? []);
  const mayor = deben.deudores[0];
  const avisosPlan = (plan.data?.avisos ?? []).filter((a) => /cartola|sin conciliar|todavía no están en el plan|a cuenta/i.test(a));
  const hayAvisos =
    t.fijosSinGenerar > 0 || t.porConciliar > 0 || t.facturasSinAsiento > 0 || t.pendientesContables > 0 || tv.cobrosSinCuentaClp !== 0 || avisosPlan.length > 0 || deben.sinCambio > 0;

  return (
    <div className="space-y-5">
      <Encabezado titulo="Tablero financiero" subtitulo="Finanzas">
        <div className="flex flex-wrap items-start justify-end gap-3">
          <ElegirMes mes={mesTablero} actual={mesDe(t.hoy)} onCambiar={setMesTablero} />
          <ElegirMoneda moneda={moneda} onCambiar={setMoneda} t={t} />
        </div>
      </Encabezado>

      {mesTablero ? (
        <EjercicioMes mes={mesTablero} dolar={m === 'USD' ? dolarDelMes(t, mesTablero) : null} />
      ) : (
        <>

      {sinDatos && (
        <Aviso>
          Para empezar: cargá tus cuentas en{' '}
          <Link href="/conciliacion" className="font-medium underline">
            Bancos
          </Link>{' '}
          (con el saldo de hoy), los gastos que se repiten en{' '}
          <Link href="/ajustes/gastos-fijos" className="font-medium underline">
            Gastos fijos
          </Link>{' '}
          y los gastos del mes en{' '}
          <Link href="/analisis/gastos" className="font-medium underline">
            Gastos
          </Link>
          .
        </Aviso>
      )}

      {/* 1 · La frase: cómo está la caja y qué hacer primero (Iris, migración 418; si no está, la del plan de caja) */}
      <FraseCaja iris={iris.data ?? null} plan={plan.data ?? null} />

      {/* 2 · Los cuatro números */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador titulo="Caja hoy" valor={din(tv.disponibleClp)} detalle={`${t.bancos.length} cuentas, en ${m === 'USD' ? 'dólares' : 'pesos'} de hoy`} href="/conciliacion" />
        <Indicador
          titulo={disponible && disponible.monto < 0 ? 'Podés usar hoy: nada' : 'Podés usar hoy'}
          valor={disponible ? (disponible.monto < 0 ? `Faltan ${din(aMoneda(-disponible.monto))}` : din(aMoneda(disponible.monto))) : '—'}
          detalle={
            disponible
              ? `la caja menos cuotas (${din(aMoneda(disponible.cuotas))}), sueldos (${din(aMoneda(disponible.sueldos))}) y la reserva para operar (${din(aMoneda(disponible.espalda))})`
              : reparto.isLoading
                ? 'calculando…'
                : 'falta el planificador de caja'
          }
          tono={disponible && disponible.monto < 0 ? 'error' : 'normal'}
          href="/analisis/cobros-pagos?ver=plan"
        />
        <Indicador
          titulo="Nos deben"
          valor={din(tv.porCobrarClp)}
          detalle={t.facturasVencidas > 0 ? `${din(tv.porCobrarVencidoClp)} vencido en ${t.facturasVencidas} facturas` : 'nada vencido'}
          tono={t.facturasVencidas > 0 ? 'error' : 'normal'}
          href="/analisis/cobros-pagos"
        />
        <Indicador
          titulo="Debemos (facturas por pagar)"
          valor={din(tv.porPagarClp)}
          detalle={
            t.gastosVencidos > 0
              ? `${din(tv.porPagarVencidoClp)} vencido en ${t.gastosVencidos === 1 ? 'una factura' : `${t.gastosVencidos} facturas`}`
              : `${din(tv.porPagar7DiasClp)} vence en los próximos 7 días`
          }
          tono={t.gastosVencidos > 0 ? 'error' : 'normal'}
          href="/analisis/cobros-pagos?ver=pagar&facturas=1"
        />
      </div>

      {/* 3 · La caja de las próximas 13 semanas (migración 367) */}
      <Seccion
        titulo="La caja de las próximas 13 semanas"
        acciones={
          <Link href="/analisis/cobros-pagos?ver=plan" className="text-sm font-medium text-marca hover:underline">
            Ver el planificador de caja →
          </Link>
        }
      >
        {plan.isLoading ? (
          <p className="text-sm text-tinta-suave">Armando el plan de caja…</p>
        ) : !plan.data ? (
          <p className="text-sm text-tinta-suave">El planificador de caja todavía no está disponible.</p>
        ) : (
          <>
            <p className="text-sm text-tinta">{situacionPlan({ ...plan.data, resumen: resumenSinRitmo(plan.data.resumen, semanas) }).texto}</p>
            {ritmo.hayRitmo && (
              <p className="text-sm text-tinta">
                Si seguimos trabajando como venimos,{' '}
                {rojoRitmo
                  ? `la caja queda en rojo la semana del ${fecha(rojoRitmo.desde).slice(0, 5)} (faltan ${din(-rojoRitmo.saldoRitmo)}).`
                  : `la caja llega al final de las ${semanas.length} semanas con ${din(finRitmo)}.`}
              </p>
            )}
            <GraficoCajaSemanas semanas={semanas} moneda={m} ritmo={ritmo.hayRitmo ? semanas.map((s) => s.saldoRitmo) : null} />
            <p className="text-xs text-tinta-suave">
              Las barras y las dos primeras líneas cuentan lo cargado: lo facturado, los viajes sin facturar y todo lo que hay que pagar. La línea cortada no
              cuenta los cobros que no son seguros.
              {ritmo.hayRitmo &&
                ' La línea de puntos suma lo que pasaría si se sigue operando al ritmo del último mes cerrado: los cobros de las operaciones nuevas, menos su combustible, peajes y canon, y los sueldos de los choferes.'}
            </p>
          </>
        )}
      </Seccion>

      {/* 4 · Quién nos debe y hace cuánto */}
      <div className="grid gap-5 xl:grid-cols-2">
        <Seccion titulo="Lo que nos deben: hace cuánto venció">
          {porCobrar.isLoading ? (
            <p className="text-sm text-tinta-suave">Leyendo lo por cobrar…</p>
          ) : deben.total === 0 ? (
            <p className="text-sm text-tinta-suave">No hay facturas por cobrar.</p>
          ) : (
            <BarrasAntiguedad tramos={antiguedadPorCobrar(porCobrar.data ?? [])} moneda={m} aMoneda={aMoneda} />
          )}
        </Seccion>
        <Seccion
          titulo="Quiénes nos deben más"
          acciones={
            <Link href="/analisis/cobros-pagos" className="text-sm font-medium text-marca hover:underline">
              Ir a Por cobrar →
            </Link>
          }
        >
          {deben.deudores.length === 0 ? (
            <p className="text-sm text-tinta-suave">{porCobrar.isLoading ? 'Leyendo lo por cobrar…' : 'Nadie nos debe.'}</p>
          ) : (
            <>
              <ul className="divide-y divide-borde text-sm">
                {deben.deudores.map((d) => (
                  <li key={d.cliente} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="min-w-0 text-tinta">
                      {d.cliente}
                      <span className="block text-xs text-tinta-suave">
                        {d.facturas === 1 ? '1 factura' : `${d.facturas} facturas`}
                        {d.vencido > 0 && <span className="text-error"> · {din(aMoneda(d.vencido))} vencido</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="font-medium text-tinta">{din(aMoneda(d.monto))}</span>
                      <span className="block text-xs text-tinta-suave">{d.pct} % del total</span>
                    </span>
                  </li>
                ))}
              </ul>
              {mayor && mayor.pct >= 40 && deben.deudores.length > 1 && (
                <p className="mt-2 text-xs text-alerta">
                  Ojo: {mayor.cliente} es el {mayor.pct} % de todo lo que nos deben. Si se atrasa, la caja lo siente.
                </p>
              )}
            </>
          )}
        </Seccion>
      </div>

      {/* 5 · Del ingreso al resultado, y cómo vienen los meses */}
      <div className="grid gap-5 xl:grid-cols-2">
        <Seccion
          titulo={`Del ingreso al resultado · ${t.meses[iMes] ? mesCorto(t.meses[iMes]) : 'este mes'}`}
          acciones={
            t.meses.length > 1 && (
              <div className="inline-flex rounded-lg border border-borde bg-panel p-0.5 text-xs" role="group" aria-label="Mes">
                {[t.meses.length - 2, t.meses.length - 1].map((i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={iMes === i}
                    onClick={() => setMesElegido(i)}
                    className={cn('rounded-md px-2.5 py-1 font-medium', iMes === i ? 'bg-marca text-white' : 'text-tinta-suave hover:bg-hover')}
                  >
                    {mesCorto(t.meses[i] ?? '')}
                  </button>
                ))}
              </div>
            )
          }
        >
          <GraficoCascada pasos={cascadaDelMes(tv, iMes)} moneda={m} />
          <p className="text-xs text-tinta-suave">
            {(tv.resultado[iMes] ?? 0) >= 0 ? 'Quedó ganancia' : 'Quedó pérdida'} de {din(Math.abs(tv.resultado[iMes] ?? 0))}
            {(tv.ingresos[iMes] ?? 0) > 0 && ` (${formatearNumero(((tv.resultado[iMes] ?? 0) / (tv.ingresos[iMes] ?? 1)) * 100, 0)} % de lo ingresado)`}. Sale de la contabilidad:
            cuenta lo cargado hasta hoy.
          </p>
        </Seccion>
        <Seccion titulo="Ingresos y gastos de los últimos 6 meses">
          <GraficoIngresosGastos meses={t.meses.slice(seis)} ingresos={tv.ingresos.slice(seis)} egresos={egresos.slice(seis)} moneda={m} />
        </Seccion>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Seccion titulo="Resultado de cada mes">
          <GraficoResultado meses={t.meses.slice(seis)} resultado={tv.resultado.slice(seis)} moneda={m} />
        </Seccion>
        <Seccion titulo="En qué se fue la plata este mes">
          {tv.principalesGastos.length === 0 && !est?.total ? (
            <p className="text-sm text-tinta-suave">Todavía no hay gastos cargados este mes.</p>
          ) : (
            <GraficoPrincipales items={principalesConEstimado(tv.principalesGastos, est)} moneda={m} />
          )}
          {/* Migración 366: bono y km de los choferes, hasta que se apruebe la liquidación */}
          {estimado.isLoading && <p className="mt-3 text-xs text-tinta-suave">Calculando el bono y los km de los choferes…</p>}
          {est && est.total > 0 && (
            <p className="mt-3 text-xs text-tinta-suave">
              Choferes (en claro): bono por tramo {din(est.bono)} y {din(est.adicionalKm)} por {formatearNumero(est.km, 0)} km de línea, de{' '}
              {est.choferes} chofer{est.choferes === 1 ? '' : 'es'}, con los movimientos de Operaciones del {fecha(est.desde)} al{' '}
              {fecha(est.hasta)}. Es un estimado: cuando se aprueba la liquidación pasa a «Remuneraciones de choferes» con el monto real.
            </p>
          )}
        </Seccion>
      </div>

      {/* 6 · Plata en camino que todavía no es factura ni pago */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador
          titulo="Fletes entregados sin facturar"
          valor={din(tv.fletesPorFacturarClp)}
          detalle="ya son ingreso; falta emitir la factura"
          href="/analisis/informes"
        />
        {/* 20/11/2026 (plan de simplificación, cambio 1): el detalle está en Por pagar › Detalle por estación */}
        <Indicador
          titulo="Combustible sin factura del proveedor"
          valor={din(tv.combustiblePorFacturarClp)}
          detalle="cargas en cuenta corriente o tarjeta"
          href="/analisis/cobros-pagos?ver=pagar&estaciones=1"
        />
        <Indicador titulo="Fondos de choferes por rendir" valor={din(tv.fondosChoferesClp)} detalle="plata entregada que falta rendir" href="/liquidaciones/fondos" />
        <Indicador titulo="Sueldos y leyes sociales por pagar" valor={din(tv.sueldosPorPagarClp)} detalle="liquidaciones aprobadas sin pagar" href="/liquidaciones" />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Seccion titulo="Saldos por cuenta">
          {tv.bancos.length === 0 ? (
            <p className="text-sm text-tinta-suave">Todavía no hay bancos ni cajas.</p>
          ) : (
            <ul className="divide-y divide-borde text-sm">
              {tv.bancos.map((b) => (
                <li key={b.nombre} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="text-tinta">{b.nombre}</span>
                  <span className="text-right tabular-nums">
                    <span className={cn('font-medium', b.saldo < 0 ? 'text-error' : 'text-tinta')}>{dinero(b.saldo, b.moneda)}</span>
                    {b.moneda !== m && b.saldoClp !== null && <span className="block text-xs text-tinta-suave">≈ {din(b.saldoClp)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Seccion>

        {/* 7 · Lo que hace que estos números no sean del todo reales */}
        <Seccion titulo="Para que estos números sean reales">
          {!hayAvisos ? (
            <p className="text-sm text-exito">Todo al día: no hay nada pendiente que cambie estos números.</p>
          ) : (
            <ul className="list-disc space-y-2 pl-5 text-sm text-tinta">
              {t.fijosSinGenerar > 0 && (
                <li>
                  Faltan generar {t.fijosSinGenerar === 1 ? '1 gasto fijo' : `${t.fijosSinGenerar} gastos fijos`} de este mes.{' '}
                  <Link href="/ajustes/gastos-fijos" className="font-medium text-marca underline">
                    Generarlos
                  </Link>
                </li>
              )}
              {t.porConciliar > 0 && (
                <li>
                  Hay {t.porConciliar} {t.porConciliar === 1 ? 'línea' : 'líneas'} de la cartola sin conciliar.{' '}
                  <Link href="/conciliacion" className="font-medium text-marca underline">
                    Conciliar
                  </Link>
                </li>
              )}
              {t.facturasSinAsiento > 0 && (
                <li>
                  {t.facturasSinAsiento === 1 ? 'Una factura emitida no tiene' : `${t.facturasSinAsiento} facturas emitidas no tienen`} asiento porque falta el tipo de cambio
                  del día. Cargalo en{' '}
                  <Link href="/ajustes/monedas/tipos-cambio" className="font-medium text-marca underline">
                    Monedas y tipos de cambio
                  </Link>{' '}
                  y después tocá «Rehacer asientos» en el Plan de cuentas.
                </li>
              )}
              {t.pendientesContables > 0 && (
                <li>
                  {t.pendientesContables === 1 ? 'Un documento no entró' : `${t.pendientesContables} documentos no entraron`} a la contabilidad.{' '}
                  <Link href="/ajustes/plan-cuentas" className="font-medium text-marca underline">
                    Ver por qué
                  </Link>
                </li>
              )}
              {tv.cobrosSinCuentaClp !== 0 && (
                <li>
                  Hay {din(tv.cobrosSinCuentaClp)} de facturas cobradas sin decir a qué banco entraron.{' '}
                  <Link href="/analisis/cobros-pagos?ver=cobrar" className="font-medium text-marca underline">
                    Decir el banco
                  </Link>
                </li>
              )}
              {deben.sinCambio > 0 && (
                <li>
                  {deben.sinCambio === 1 ? 'Una factura por cobrar está' : `${deben.sinCambio} facturas por cobrar están`} en otra moneda sin tipo de cambio: no{' '}
                  {deben.sinCambio === 1 ? 'entra' : 'entran'} en «Nos deben».{' '}
                  <Link href="/ajustes/monedas/tipos-cambio" className="font-medium text-marca underline">
                    Cargar el tipo de cambio
                  </Link>
                </li>
              )}
              {avisosPlan.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </Seccion>
      </div>

      <details className="rounded-lg border border-borde bg-panel p-3 text-sm">
        <summary className="cursor-pointer font-medium text-tinta">Ver los números de los últimos 12 meses como tabla</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead className="border-b border-borde">
              <tr>
                <th className={TH}>Mes</th>
                <th className={cn(TH, 'text-right')}>Ingresos</th>
                <th className={cn(TH, 'text-right')}>Costos</th>
                <th className={cn(TH, 'text-right')}>Gastos</th>
                <th className={cn(TH, 'text-right')}>Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde tabular-nums">
              {t.meses.map((m, i) => (
                <tr key={m}>
                  <td className={TD}>{mesCorto(m)}</td>
                  <td className={cn(TD, 'text-right')}>{din(tv.ingresos[i] ?? 0)}</td>
                  <td className={cn(TD, 'text-right')}>{din(tv.costos[i] ?? 0)}</td>
                  <td className={cn(TD, 'text-right')}>{din(tv.gastos[i] ?? 0)}</td>
                  <td className={cn(TD, 'text-right font-medium', (tv.resultado[i] ?? 0) < 0 && 'text-error')}>{din(tv.resultado[i] ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
        </>
      )}
    </div>
  );
}

/** La frase de arriba: el consejo de Iris (418) o, si la base no lo tiene, la situación del plan de caja. */
function FraseCaja({ iris, plan }: { iris: ConsejoIris | null; plan: PlanCaja | null }) {
  const tono: 'mal' | 'justo' | 'bien' | null = iris ? (iris.estado === 'rojo' ? 'mal' : iris.estado === 'ambar' ? 'justo' : 'bien') : plan ? situacionPlan(plan).tono : null;
  const texto = iris?.titulo ?? (plan ? situacionPlan(plan).texto : null);
  if (!tono || !texto) return null;
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-lg border p-3',
        tono === 'mal' ? 'border-error/30 bg-error-suave' : tono === 'justo' ? 'border-alerta/30 bg-alerta-suave' : 'border-exito/30 bg-exito/10',
      )}
    >
      {iris && <Image src={irisLogo} alt="" aria-hidden className="size-9 shrink-0 object-contain" />}
      <p className="min-w-0 flex-1 text-base font-semibold text-tinta">
        {iris && <span className="block text-xs font-semibold tracking-wide text-tinta-suave uppercase">Iris recomienda</span>}
        {texto}
      </p>
      <Link href="/analisis/cobros-pagos?ver=plan" className="shrink-0 text-sm font-medium text-marca hover:underline">
        {iris ? 'Ver qué pagar primero →' : 'Ver el planificador de caja →'}
      </Link>
    </div>
  );
}

/**
 * Las cuatro tarjetas de números del resumen: plata en bancos, lo por cobrar, lo por pagar y
 * el resultado del mes. Sprint 4: se muestran también en «Hoy» de Finanzas y Gerencia.
 */
export function IndicadoresFinanzas({ t, moneda = 'CLP' }: { t: Tablero; moneda?: MonedaTablero }) {
  const din = (x: number) => dinero(x, moneda);
  const n = t.meses.length - 1;
  const resMes = t.resultado[n] ?? 0;
  const resAnt = t.resultado[n - 1] ?? 0;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Indicador titulo="Plata en bancos y cajas" valor={din(t.disponibleClp)} detalle={`${t.bancos.length} cuentas, en ${moneda === 'USD' ? 'dólares' : 'pesos'} de hoy`} href="/conciliacion" />
      <Indicador
        titulo="Por cobrar (clientes)"
        valor={din(t.porCobrarClp)}
        detalle={t.facturasVencidas > 0 ? `${din(t.porCobrarVencidoClp)} vencido en ${t.facturasVencidas} facturas` : 'nada vencido'}
        tono={t.facturasVencidas > 0 ? 'error' : 'normal'}
        href="/analisis/cobros-pagos"
      />
      {/* 20/11/2026 (plan de simplificación, cambio 2): son las facturas; el total de lo que se debe es la cuenta de proveedores */}
      <Indicador
        titulo="Facturas por pagar"
        valor={din(t.porPagarClp)}
        detalle={
          t.gastosVencidos > 0
            ? `${din(t.porPagarVencidoClp)} vencido en ${t.gastosVencidos === 1 ? 'una factura' : `${t.gastosVencidos} facturas`}`
            : `${din(t.porPagar7DiasClp)} vence en los próximos 7 días`
        }
        tono={t.gastosVencidos > 0 ? 'error' : 'normal'}
        href="/analisis/cobros-pagos?ver=pagar&facturas=1"
      />
      <Indicador
        titulo={`Resultado de ${t.meses[n] ? mesCorto(t.meses[n]) : 'este mes'}`}
        valor={din(resMes)}
        detalle={`${mesCorto(t.meses[n - 1] ?? t.hoy)}: ${din(resAnt)}`}
        tono={resMes < 0 ? 'alerta' : 'normal'}
        href="/analisis/informes"
      />
    </div>
  );
}

/** Sprint 4: las tarjetas de números para «Hoy», con su propia lectura del resumen. */
export function TarjetasFinanzas() {
  const { data: t, isLoading, isError, error, refetch } = useTableroFinanzas();
  if (isLoading) return <Cargando texto="Leyendo los números…" />;
  if (isError || !t) return <ErrorLectura texto="No se pudo leer el tablero financiero." onReintentar={() => void refetch()} error={error} />;
  return <IndicadoresFinanzas t={t} />;
}

/** Migración 372 · Pesos chilenos o dólares (al dólar de hoy los saldos; al promedio de cada mes los meses). */
function ElegirMoneda({ moneda, onCambiar, t }: { moneda: MonedaTablero; onCambiar: (m: MonedaTablero) => void; t: Tablero }) {
  const hay = !!t.tcUsd && t.tcUsd > 0;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="inline-flex rounded-lg border border-borde bg-panel p-0.5 text-sm" role="group" aria-label="Moneda del tablero">
        {(['CLP', 'USD'] as const).map((x) => (
          <button
            key={x}
            type="button"
            disabled={x === 'USD' && !hay}
            aria-pressed={moneda === x}
            onClick={() => onCambiar(x)}
            className={cn('rounded-md px-3 py-1 font-medium', moneda === x ? 'bg-marca text-white' : 'text-tinta-suave hover:bg-hover disabled:opacity-50')}
          >
            {x === 'CLP' ? 'Pesos (CLP)' : 'Dólares (USD)'}
          </button>
        ))}
      </div>
      <p className="text-xs text-tinta-suave">
        {hay
          ? moneda === 'USD'
            ? `Dólar de hoy ${dinero(t.tcUsd ?? 0)}${t.tcUsdFecha ? ` (${fecha(t.tcUsdFecha)})` : ''}; cada mes, con el dólar promedio del mes`
            : `Dólar de hoy ${dinero(t.tcUsd ?? 0)}`
          : 'Sin dólar cargado: cargalo en Monedas y tipos de cambio'}
      </p>
    </div>
  );
}
