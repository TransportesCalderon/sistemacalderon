'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, EyeOff, FileSpreadsheet, LoaderCircle, Undo2, Upload } from 'lucide-react';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { Cargando, Chip, Encabezado, ErrorBase, ErrorLectura, Seccion, Vacio } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { hoyEnZona } from '@/shared/lib/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CONTROL_FILTRO, TARJETA } from '@/shared/ui/clases';
import {
  buscarTitulos,
  ETIQUETA_COLUMNA,
  filasParaImportar,
  leerCsv,
  mapeoCompleto,
  textoCelda,
  type Celda,
  type Columna,
  type Mapeo,
} from '../domain/cartola';
import { desdeHace, entroYSalio, ultimosMovimientos } from '../domain/bancos';
import { cuentasParaMovimiento, dinero, type CuentaDinero, type LineaCartola, type ResultadoImportacion } from '../domain/finanzas.types';
import {
  useCartola,
  useConciliar,
  useConciliarConRecibo,
  useCrearDesdeLinea,
  useCuentasDinero,
  useDesconciliar,
  useIgnorarLinea,
  useImportarCartola,
  useMovimientos,
  usePlanCuentas,
  useRecibosParaLinea,
  useSinCartola,
} from '../queries/hooks';
import { cuentaDeGastosBancarios } from '../domain/recibo-linea';
import { fecha, OpcionesCuentas } from './comun';
import { unionPosible } from '../domain/union';
import { SinCartola } from './sin-cartola';
import { UnirVarias } from './unir-varias';

/**
 * Bancos › cuenta: importar la cartola y conciliar cada línea.
 * 20/11/2026 (plan de simplificación, cambio 5): conciliación en cadena, con el paso a la siguiente cuenta que tiene
 * líneas por conciliar (en el orden de Bancos › Cuentas, dando la vuelta).
 * 03/12/2026 (migración 422): de un lado lo pendiente de conciliar y del otro los últimos movimientos de la cuenta;
 * la cadena no pasa por las cuentas internas de ajustes.
 */
export function CartolaPantalla({ cuentaId }: { cuentaId: number }) {
  const { data: cuentas, isLoading } = useCuentasDinero();
  const c = cuentas?.find((x) => x.id === cuentaId);
  const puede = useCan('finanzas.bancos:editar');
  const [todas, setTodas] = useState(false);
  // 30/12/2026: dos pestañas; lo que no está en la cartola tiene la suya (antes quedaba al final de la página)
  const [vista, setVista] = useState<'pendientes' | 'sin-cartola'>('pendientes');
  const { data: sinCartola } = useSinCartola(cuentaId, puede && c?.tipo === 'banco' && !c.deAjuste);
  const cuantosSin = sinCartola?.length ?? 0;
  if (isLoading) return <Cargando texto="Abriendo la cuenta…" />;
  if (!c) return <ErrorLectura texto="La cuenta no existe." onReintentar={() => undefined} />;
  const lista = cuentas ?? [];
  const i = lista.findIndex((x) => x.id === cuentaId);
  const conLineas = (x: CuentaDinero) => x.id !== cuentaId && x.activa && !x.deAjuste && x.porConciliar > 0;
  const siguiente = lista.slice(i + 1).find(conLineas) ?? lista.slice(0, i).find(conLineas);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Encabezado titulo={c.nombre} subtitulo="Bancos" />
        <div className="flex flex-wrap gap-2">
          {siguiente && (
            <Link href={`/conciliacion/${siguiente.id}`} className={BOTON_SECUNDARIO}>
              Siguiente cuenta con líneas por conciliar: {siguiente.nombre} <ArrowRight className="size-4" />
            </Link>
          )}
          <Link href="/conciliacion" className={BOTON_SECUNDARIO}>
            <ArrowLeft className="size-4" /> Volver
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap gap-6 text-sm">
        <span>
          Saldo según el sistema: <span className="font-semibold tabular-nums">{dinero(c.saldo, c.moneda)}</span>
        </span>
        {c.cartolaSaldo !== null && (
          <span>
            Según la cartola ({fecha(c.cartolaFecha)}): <span className="font-semibold tabular-nums">{dinero(c.cartolaSaldo, c.moneda)}</span>
          </span>
        )}
      </div>
      {puede && c.tipo === 'banco' && <Importar cuenta={c} />}
      {puede && c.tipo === 'banco' && !c.deAjuste && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Qué revisar">
          {(
            [
              ['pendientes', `Líneas por conciliar (${c.porConciliar})`],
              ['sin-cartola', `No están en la cartola (${cuantosSin})`],
            ] as const
          ).map(([clave, texto]) => (
            <button
              key={clave}
              type="button"
              role="tab"
              aria-selected={vista === clave}
              className={cn(vista === clave ? BOTON_PRIMARIO : BOTON_SECUNDARIO, 'h-9 px-4 text-sm')}
              onClick={() => setVista(clave)}
            >
              {texto}
            </button>
          ))}
        </div>
      )}
      {vista === 'sin-cartola' ? (
        <SinCartola key={c.id} cuenta={c} />
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Seccion
            titulo={todas ? 'Todas las líneas de la cartola' : 'Pendientes de conciliar'}
            acciones={
              <label className="flex items-center gap-2 text-sm text-tinta-suave">
                <input type="checkbox" className="size-4 accent-marca" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Ver también las conciliadas
              </label>
            }
          >
            <Lineas cuenta={c} todas={todas} />
          </Seccion>
          <UltimosMovimientos cuenta={c} onSinCartola={cuantosSin > 0 ? () => setVista('sin-cartola') : undefined} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Últimos movimientos: qué pasó con la plata de esta cuenta
// ---------------------------------------------------------------------------
const DIAS_ULTIMOS = 60;
const CUANTOS_ULTIMOS = 25;

function UltimosMovimientos({ cuenta, onSinCartola }: { cuenta: CuentaDinero; onSinCartola?: () => void }) {
  const { zonaHoraria } = useSesion();
  const desde = desdeHace(hoyEnZona(zonaHoraria) as string, DIAS_ULTIMOS);
  const { data, isLoading, isError, error, refetch } = useMovimientos(cuenta.id, desde, null);
  const ultimos = ultimosMovimientos(data ?? [], CUANTOS_ULTIMOS);
  const { entro, salio } = entroYSalio(ultimos);
  return (
    <Seccion
      titulo="Últimos movimientos"
      acciones={
        <Link href={`/conciliacion?vista=movimientos&cuenta=${cuenta.id}`} className="text-sm font-medium text-marca hover:underline">
          Ver todos →
        </Link>
      }
    >
      {isLoading ? (
        <Cargando texto="Leyendo los movimientos…" />
      ) : isError ? (
        <ErrorLectura texto="No se pudieron leer los movimientos." onReintentar={() => void refetch()} error={error} />
      ) : ultimos.length === 0 ? (
        <p className="text-sm text-tinta-suave">No hubo movimientos en los últimos {DIAS_ULTIMOS} días.</p>
      ) : (
        <>
          <p className="text-xs text-tinta-suave">
            En estos {ultimos.length}: entró <span className="font-medium text-exito tabular-nums">{dinero(entro, cuenta.moneda)}</span> y salió{' '}
            <span className="font-medium text-tinta tabular-nums">{dinero(salio, cuenta.moneda)}</span>.
          </p>
          <ul className="divide-y divide-borde text-sm">
            {ultimos.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-tinta">{m.detalle || m.numero}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-tinta-suave">
                    <span className="tabular-nums">{fecha(m.fecha)}</span>
                    <span>{m.numero}</span>
                    {cuenta.tipo === 'banco' && cuenta.cartolaFecha !== null && !m.conciliado && (
                      <>
                        <Chip tono="alerta">{m.fecha > cuenta.cartolaFecha ? 'Posterior a la cartola' : 'No está en la cartola'}</Chip>
                        {onSinCartola && m.fecha <= cuenta.cartolaFecha && (
                          <button type="button" className="font-medium text-marca hover:underline" onClick={onSinCartola}>
                            Buscar en otro banco
                          </button>
                        )}
                      </>
                    )}
                  </span>
                </span>
                <span className={cn('shrink-0 font-medium tabular-nums', m.monto > 0 ? 'text-exito' : 'text-tinta')}>{dinero(m.monto, cuenta.moneda)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Seccion>
  );
}

// ---------------------------------------------------------------------------
// Importación
// ---------------------------------------------------------------------------
function Importar({ cuenta }: { cuenta: CuentaDinero }) {
  const importar = useImportarCartola();
  const envio = useEnvio();
  const [filas, setFilas] = useState<Celda[][] | null>(null);
  const [titulos, setTitulos] = useState(0);
  const [mapeo, setMapeo] = useState<Mapeo>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);
  const [leyendo, setLeyendo] = useState(false);

  const leer = async (archivo: File) => {
    setAviso(null);
    setResultado(null);
    setFilas(null);
    setLeyendo(true);
    try {
      let datos: Celda[][];
      const nombre = archivo.name.toLowerCase();
      if (nombre.endsWith('.csv') || nombre.endsWith('.txt')) {
        datos = leerCsv(await archivo.text());
      } else if (nombre.endsWith('.xlsx')) {
        const { readSheet } = await import('read-excel-file/universal');
        datos = (await readSheet(await archivo.arrayBuffer())) as unknown as Celda[][];
      } else {
        setAviso('Ese formato no se puede leer. Abrí el archivo en Excel y guardalo como «Libro de Excel (.xlsx)» o como CSV.');
        return;
      }
      const t = buscarTitulos(datos);
      setFilas(datos);
      setTitulos(t ? t.fila : 0);
      setMapeo(t ? t.mapeo : {});
      if (!t) setAviso('No encontré la fila de títulos: elegí a mano qué columna es cada dato.');
    } catch {
      setAviso('No se pudo leer el archivo. Si es un .xls viejo, guardalo como .xlsx o CSV desde Excel.');
    } finally {
      setLeyendo(false);
    }
  };

  const columnas = filas ? Math.max(...filas.slice(titulos, titulos + 30).map((f) => f.length), 0) : 0;
  const nombreCol = (j: number) => textoCelda(filas?.[titulos]?.[j]) || `Columna ${j + 1}`;
  const aImportar = filas && mapeoCompleto(mapeo) ? filasParaImportar(filas, titulos + 1, mapeo) : [];

  return (
    <Seccion titulo="Importar la cartola">
      <p className="text-sm text-tinta-suave">
        Bajá la cartola del banco en Excel (.xlsx) o CSV y subila acá. Las líneas que ya estaban importadas no se repiten.
      </p>
      <label className={cn(BOTON_SECUNDARIO, 'cursor-pointer')}>
        {leyendo ? <LoaderCircle className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />} Elegir el archivo
        <input
          type="file"
          accept=".xlsx,.csv,.txt"
          className="sr-only"
          onChange={(e) => {
            const a = e.target.files?.[0];
            if (a) void leer(a);
            e.target.value = '';
          }}
        />
      </label>
      {aviso && <p className="text-sm text-alerta">{aviso}</p>}
      {filas && (
        <div className={cn(TARJETA, 'space-y-3 p-3')}>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm">
              <span className="block text-tinta-suave">Fila de títulos</span>
              <select className={CONTROL_FILTRO} value={titulos} onChange={(e) => setTitulos(Number(e.target.value))}>
                {filas.slice(0, 20).map((f, i) => (
                  <option key={i} value={i}>
                    {i + 1}: {f.map(textoCelda).filter(Boolean).join(' · ').slice(0, 60) || '(vacía)'}
                  </option>
                ))}
              </select>
            </label>
            {(Object.keys(ETIQUETA_COLUMNA) as Columna[]).map((col) => (
              <label key={col} className="space-y-1 text-sm">
                <span className="block text-tinta-suave">{ETIQUETA_COLUMNA[col]}</span>
                <select
                  className={CONTROL_FILTRO}
                  value={mapeo[col] ?? ''}
                  onChange={(e) => setMapeo({ ...mapeo, [col]: e.target.value === '' ? undefined : Number(e.target.value) })}
                >
                  <option value="">—</option>
                  {Array.from({ length: columnas }, (_, j) => (
                    <option key={j} value={j}>
                      {nombreCol(j)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {!mapeoCompleto(mapeo) ? (
            <p className="text-sm text-alerta">Falta elegir la fecha y el monto (o cargos y abonos).</p>
          ) : (
            <>
              <p className="text-sm text-tinta-suave">Así se van a leer las primeras líneas ({aImportar.length} en total):</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-xs">
                  <thead className="text-tinta-suave">
                    <tr>
                      <th className="px-2 py-1 text-left">Fecha</th>
                      <th className="px-2 py-1 text-left">Descripción</th>
                      <th className="px-2 py-1 text-right">Cargo</th>
                      <th className="px-2 py-1 text-right">Abono</th>
                      <th className="px-2 py-1 text-right">Monto</th>
                      <th className="px-2 py-1 text-right">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borde">
                    {aImportar.slice(0, 6).map((f, i) => (
                      <tr key={i}>
                        <td className="px-2 py-1">{f.fecha}</td>
                        <td className="px-2 py-1">{f.descripcion}</td>
                        <td className="px-2 py-1 text-right">{f.cargo}</td>
                        <td className="px-2 py-1 text-right">{f.abono}</td>
                        <td className="px-2 py-1 text-right">{f.monto}</td>
                        <td className="px-2 py-1 text-right">{f.saldo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className={BOTON_PRIMARIO}
                disabled={importar.isPending || aImportar.length === 0}
                onClick={() =>
                  void envio.enviar(
                    importar.mutateAsync({ cuentaId: cuenta.id, filas: aImportar }).then((r) => {
                      if (r.ok) {
                        setResultado(r.data);
                        setFilas(null);
                      }
                      return r;
                    }),
                    () => undefined,
                  )
                }
              >
                {importar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />} Importar {aImportar.length} líneas
              </button>
            </>
          )}
          <ErrorBase error={envio.error} />
        </div>
      )}
      {resultado && (
        <div className="rounded-lg border border-exito/30 bg-exito/5 p-3 text-sm">
          <p className="text-exito">
            Se importaron {resultado.nuevas} líneas nuevas{resultado.repetidas > 0 && ` (${resultado.repetidas} ya estaban)`}.
          </p>
          {resultado.errores.length > 0 && (
            <ul className="mt-1 list-inside list-disc text-alerta">
              {resultado.errores.slice(0, 10).map((e) => (
                <li key={e.fila}>
                  Fila {e.fila}: {e.motivo}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Seccion>
  );
}

// ---------------------------------------------------------------------------
// Conciliación
// ---------------------------------------------------------------------------
function Lineas({ cuenta, todas }: { cuenta: CuentaDinero; todas: boolean }) {
  const { data, isLoading, isError, error, refetch } = useCartola(cuenta.id, !todas);
  const [err, setErr] = useState<ErrorAccion | null>(null);
  // 31/12/2026: marcar varias líneas y unirlas con varios pagos que suman lo mismo
  const puede = useCan('finanzas.bancos:editar') && cuenta.tipo === 'banco';
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const { data: movs } = useMovimientos(cuenta.id, null, null);
  const sueltos = useMemo(
    () => (movs ?? []).filter((m) => m.estado === 'vigente' && !m.conciliado && m.tipo !== 'transferencia').sort((a, b) => b.fecha.localeCompare(a.fecha)),
    [movs],
  );
  const propuesta = useMemo(() => {
    const libres = (data ?? []).filter((l) => !l.movimientoId && !l.ignorada && !l.sugerencias.some((s) => s.clase === 'movimiento'));
    return puede ? unionPosible(libres, sueltos) : null;
  }, [data, sueltos, puede]);
  if (isLoading) return <Cargando texto="Leyendo la cartola…" />;
  if (isError || !data) return <ErrorLectura texto="No se pudo leer la cartola." onReintentar={() => void refetch()} error={error} />;
  if (data.length === 0)
    return <Vacio icono={<Check className="size-6" />} texto={todas ? 'Todavía no hay cartola importada.' : 'No queda nada por conciliar.'} />;
  const lineasMarcadas = data.filter((l) => marcadas.includes(l.id) && !l.movimientoId && !l.ignorada);
  return (
    <div className="space-y-3">
      <ErrorBase error={err} />
      {puede && lineasMarcadas.length > 0 ? (
        <UnirVarias
          key={lineasMarcadas.map((l) => l.id).join('-')}
          cuenta={cuenta}
          lineas={lineasMarcadas}
          movs={sueltos}
          onSacar={() => setMarcadas([])}
          onListo={() => setMarcadas([])}
        />
      ) : propuesta ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-marca/40 bg-marca/5 p-3 text-sm text-tinta">
          <span>
            {propuesta.lineas.length === 1 ? '1 línea suma' : `${propuesta.lineas.length} líneas suman`} lo mismo que{' '}
            {propuesta.movimientos.length === 1 ? '1 movimiento registrado' : `${propuesta.movimientos.length} movimientos registrados`}:{' '}
            {propuesta.movimientos.map((m) => m.numero).join(' y ')}.
          </span>
          <button type="button" className={cn(BOTON_PRIMARIO, 'h-8 px-3 text-xs')} onClick={() => setMarcadas(propuesta.lineas.map((l) => l.id))}>
            Revisar y unir
          </button>
        </div>
      ) : puede && sueltos.length > 0 ? (
        <p className="text-xs text-tinta-suave">¿Un pago salió en varias transferencias, o una transferencia pagó varias cosas? Marcá las líneas y uní.</p>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-sm">
          <thead className="border-y border-borde bg-fondo">
            <tr>
              {puede && (
                <th className={TH}>
                  <span className="sr-only">Marcar</span>
                </th>
              )}
              <th className={TH}>Fecha</th>
              <th className={TH}>Descripción</th>
              <th className={cn(TH, 'text-right')}>Monto</th>
              <th className={TH}>Qué es</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {data.map((l) => (
              <FilaLinea
                key={l.id}
                l={l}
                cuenta={cuenta}
                onError={setErr}
                marcada={puede ? marcadas.includes(l.id) : null}
                onMarcar={(si) => setMarcadas((x) => (si ? [...x, l.id] : x.filter((y) => y !== l.id)))}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilaLinea({
  l,
  cuenta,
  onError,
  marcada,
  onMarcar,
}: {
  l: LineaCartola;
  cuenta: CuentaDinero;
  onError: (e: ErrorAccion | null) => void;
  marcada: boolean | null;
  onMarcar: (si: boolean) => void;
}) {
  const puede = useCan('finanzas.bancos:editar');
  const conciliar = useConciliar();
  const crear = useCrearDesdeLinea();
  const ignorar = useIgnorarLinea();
  const soltar = useDesconciliar();
  const [otro, setOtro] = useState(false);
  const ocupado = conciliar.isPending || crear.isPending || ignorar.isPending || soltar.isPending;
  const correr = async (p: Promise<{ ok: boolean; error?: ErrorAccion }>) => {
    onError(null);
    const r = await p;
    if (!r.ok && r.error) onError(r.error);
  };
  const base = { facturaId: null, gastoId: null, cuentaId: null, destinoId: null, montoDestino: null, descripcion: null };

  return (
    <tr className={cn(l.ignorada && 'text-tinta-suave', marcada && 'bg-marca/5')}>
      {marcada !== null && (
        <td className={TD}>
          {!l.movimientoId && !l.ignorada && (
            <input
              type="checkbox"
              className="size-4 accent-marca"
              checked={marcada}
              onChange={(e) => onMarcar(e.target.checked)}
              aria-label={`Marcar la línea del ${fecha(l.fecha)} por ${dinero(l.monto, cuenta.moneda)}`}
            />
          )}
        </td>
      )}
      <td className={cn(TD, 'tabular-nums')}>{fecha(l.fecha)}</td>
      <td className={TD}>
        {l.descripcion}
        {l.documento && <span className="block text-xs text-tinta-suave">Doc. {l.documento}</span>}
      </td>
      <td className={cn(TD, 'text-right font-medium tabular-nums', l.monto > 0 ? 'text-exito' : 'text-tinta')}>{dinero(l.monto, cuenta.moneda)}</td>
      <td className={cn(TD, 'min-w-[280px]')}>
        {l.movimientoId ? (
          <div className="flex flex-wrap items-center gap-2">
            <Chip tono="exito">Conciliada con {l.movimiento}</Chip>
            {puede && (
              <button type="button" className="text-xs text-marca hover:underline" disabled={ocupado} onClick={() => void correr(soltar.mutateAsync({ lineaId: l.id }))}>
                Soltar
              </button>
            )}
          </div>
        ) : l.ignorada ? (
          <div className="flex flex-wrap items-center gap-2">
            <Chip tono="neutro">Ignorada</Chip>
            {puede && (
              <button type="button" className="inline-flex items-center gap-1 text-xs text-marca hover:underline" onClick={() => void correr(ignorar.mutateAsync({ lineaId: l.id, ignorar: false }))}>
                <Undo2 className="size-3" /> Volver a pendiente
              </button>
            )}
          </div>
        ) : !puede ? (
          <span className="text-xs text-tinta-suave">Sin conciliar</span>
        ) : (
          <div className="space-y-2">
            {l.sugerencias.map((s) => (
              <button
                key={`${s.clase}-${s.id}`}
                type="button"
                disabled={ocupado}
                className="flex w-full items-center gap-2 rounded-md border border-marca/30 bg-marca-suave px-2 py-1.5 text-left text-xs text-marca hover:bg-marca-suave/70"
                onClick={() =>
                  void correr(
                    s.clase === 'movimiento'
                      ? conciliar.mutateAsync({ lineaId: l.id, movimientoId: s.id })
                      : crear.mutateAsync({ ...base, lineaId: l.id, tipo: s.clase === 'gasto' ? 'pago' : 'cobro', gastoId: s.clase === 'gasto' ? s.id : null, facturaId: s.clase === 'factura' ? s.id : null }),
                  )
                }
              >
                <Check className="size-3.5 shrink-0" />
                <span>
                  {s.clase === 'movimiento' ? 'Es ' : s.clase === 'gasto' ? 'Pago de ' : 'Cobro de '}
                  {s.texto}
                </span>
              </button>
            ))}
            {otro ? (
              <OtroMovimiento linea={l} cuenta={cuenta} onListo={() => setOtro(false)} onError={onError} />
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="text-xs font-medium text-marca hover:underline" onClick={() => setOtro(true)}>
                  {l.sugerencias.length ? 'Es otra cosa…' : 'Decir qué es…'}
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-tinta-suave hover:underline"
                  disabled={ocupado}
                  onClick={() => void correr(ignorar.mutateAsync({ lineaId: l.id, ignorar: true }))}
                >
                  <EyeOff className="size-3" /> Ignorar
                </button>
              </div>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

/**
 * La línea es otra cosa: un movimiento ya cargado, otro ingreso/egreso o una transferencia.
 * 20/11/2026 (plan de simplificación, cambio 5): si hay un movimiento sin conciliar por el mismo monto, «Un movimiento que
 * ya cargué» va primero y ya elegido (el más cercano en fecha). Mientras no se cambie nada, manda esa propuesta.
 */
function OtroMovimiento({ linea, cuenta, onListo, onError }: { linea: LineaCartola; cuenta: CuentaDinero; onListo: () => void; onError: (e: ErrorAccion | null) => void }) {
  const { data: plan } = usePlanCuentas();
  const { data: cuentas } = useCuentasDinero();
  const { data: movs } = useMovimientos(cuenta.id, null, null);
  const crear = useCrearDesdeLinea();
  const conciliar = useConciliar();
  const entra = linea.monto > 0;
  const [tipoElegido, setTipo] = useState<'mov' | 'recibo' | 'ingreso' | 'egreso' | 'transferencia' | null>(null);
  // 29/12/2026: la línea puede ser un recibo de cobranza entero (varias facturas), con lo que descontó el banco
  const { data: recibos } = useRecibosParaLinea(linea.id, entra);
  const conRecibo = useConciliarConRecibo();
  const [reciboElegido, setRecibo] = useState<number | null | undefined>(undefined);
  const [cuentaDescElegida, setCuentaDesc] = useState<number | null | undefined>(undefined);
  const [cuentaId, setCuentaId] = useState<number | null>(null);
  const [destino, setDestino] = useState<number | null>(null);
  const [movElegido, setMovId] = useState<number | null | undefined>(undefined);
  const [desc, setDesc] = useState(linea.descripcion);
  const sueltos = (movs ?? []).filter((m) => m.estado === 'vigente' && !m.conciliado);
  const lejania = (f: string) => Math.abs(Date.parse(f) - Date.parse(linea.fecha));
  const mismoMonto = sueltos.filter((m) => Math.abs(m.monto - linea.monto) < 0.005).sort((a, b) => lejania(a.fecha) - lejania(b.fecha))[0];
  const hayRecibos = entra && (recibos?.length ?? 0) > 0;
  // 30/12/2026: se propone «recibo» solo si la línea sola lo cubre; si entró en varios depósitos, se elige a mano
  const hayReciboDirecto = entra && (recibos ?? []).some((r) => r.directo);
  const tipo = tipoElegido ?? (mismoMonto ? 'mov' : hayReciboDirecto ? 'recibo' : entra ? 'ingreso' : 'egreso');
  const reciboId = reciboElegido !== undefined ? reciboElegido : (recibos?.[0]?.id ?? null);
  const recibo = (recibos ?? []).find((r) => r.id === reciboId) ?? null;
  // 30/12/2026: los otros depósitos del mismo recibo (valen para el recibo elegido)
  const [otrasMarcadas, setOtras] = useState<{ recibo: number | null; ids: number[] }>({ recibo: null, ids: [] });
  const otrasIds = otrasMarcadas.recibo === reciboId ? otrasMarcadas.ids : [];
  const otrasDelRecibo = recibo?.otras ?? [];
  const acreditado = linea.monto + otrasDelRecibo.filter((o) => otrasIds.includes(o.id)).reduce((s, o) => s + o.monto, 0);
  const descuentoRecibo = recibo ? recibo.total - acreditado : 0;
  const cuentasMov = cuentasParaMovimiento(plan ?? []);
  const cuentaDesc = cuentaDescElegida !== undefined ? cuentaDescElegida : cuentaDeGastosBancarios(cuentasMov);
  const movId = movElegido !== undefined ? movElegido : (mismoMonto?.id ?? null);
  const yaCargado = <option value="mov">Un movimiento que ya cargué</option>;
  return (
    <div className="space-y-2 rounded-md border border-borde p-2">
      <select className={cn(CONTROL_FILTRO, 'w-full')} value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} aria-label="Qué es">
        {mismoMonto && yaCargado}
        {hayRecibos && <option value="recibo">Un recibo de cobranza (el total, algo menos o en varios depósitos)</option>}
        {entra ? (
          <option value="ingreso">Otro ingreso (no es una transferencia entre nuestras cuentas)</option>
        ) : (
          <option value="egreso">Otro egreso (comisión, impuesto, retiro…)</option>
        )}
        {!entra && <option value="transferencia">Transferencia a otra cuenta mía</option>}
        {!mismoMonto && yaCargado}
      </select>
      {tipo === 'mov' ? (
        <select className={cn(CONTROL_FILTRO, 'w-full')} value={movId ?? ''} onChange={(e) => setMovId(e.target.value ? Number(e.target.value) : null)} aria-label="Movimiento">
          <option value="">Elegí…</option>
          {sueltos.map((m) => (
            <option key={m.id} value={m.id}>
              {fecha(m.fecha)} · {dinero(m.monto, m.moneda)} · {m.detalle}
            </option>
          ))}
        </select>
      ) : tipo === 'recibo' ? (
        <>
          <select className={cn(CONTROL_FILTRO, 'w-full')} value={reciboId ?? ''} onChange={(e) => setRecibo(e.target.value ? Number(e.target.value) : null)} aria-label="Recibo">
            <option value="">Elegí el recibo…</option>
            {(recibos ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.numero} · {fecha(r.fecha)} · {r.cliente} · {dinero(r.total, cuenta.moneda)} ({r.facturas} {r.facturas === 1 ? 'factura' : 'facturas'})
              </option>
            ))}
          </select>
          {recibo && recibo.descuento >= 0.005 && otrasDelRecibo.length > 0 && (
            <div className="space-y-1 rounded-md border border-borde p-2">
              <p className="text-xs text-tinta-suave">¿Entró en más de un depósito? Marcá los otros:</p>
              {otrasDelRecibo.map((o) => (
                <label key={o.id} className="flex items-center gap-2 text-xs text-tinta">
                  <input
                    type="checkbox"
                    checked={otrasIds.includes(o.id)}
                    onChange={(e) => setOtras({ recibo: reciboId, ids: e.target.checked ? [...otrasIds, o.id] : otrasIds.filter((x) => x !== o.id) })}
                  />
                  <span>
                    {fecha(o.fecha)} · {dinero(o.monto, cuenta.moneda)} · {o.descripcion}
                  </span>
                </label>
              ))}
            </div>
          )}
          {recibo && descuentoRecibo <= -0.005 && (
            <p className="text-xs text-alerta">
              Lo marcado suma {dinero(acreditado, cuenta.moneda)}, más que el recibo ({dinero(recibo.total, cuenta.moneda)}): sacá algún depósito.
            </p>
          )}
          {recibo && descuentoRecibo >= 0.005 && (
            <>
              <p className="text-xs text-tinta-suave">
                El recibo suma {dinero(recibo.total, cuenta.moneda)} y el banco acreditó {dinero(acreditado, cuenta.moneda)}: los{' '}
                <span className="font-medium text-tinta">{dinero(descuentoRecibo, cuenta.moneda)}</span> que descontó el banco van a esta cuenta:
              </p>
              <select className={cn(CONTROL_FILTRO, 'w-full')} value={cuentaDesc ?? ''} onChange={(e) => setCuentaDesc(e.target.value ? Number(e.target.value) : null)} aria-label="Cuenta contable del descuento del banco">
                <option value="">Cuenta contable del descuento…</option>
                <OpcionesCuentas cuentas={cuentasMov} />
              </select>
            </>
          )}
          {recibo && Math.abs(descuentoRecibo) < 0.005 && <p className="text-xs text-tinta-suave">El banco acreditó el total del recibo.</p>}
        </>
      ) : tipo === 'transferencia' ? (
        <select className={cn(CONTROL_FILTRO, 'w-full')} value={destino ?? ''} onChange={(e) => setDestino(e.target.value ? Number(e.target.value) : null)} aria-label="Hacia">
          <option value="">Hacia…</option>
          {(cuentas ?? [])
            .filter((c) => c.id !== cuenta.id && c.activa && c.moneda === cuenta.moneda)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
        </select>
      ) : (
        <>
          <select className={cn(CONTROL_FILTRO, 'w-full')} value={cuentaId ?? ''} onChange={(e) => setCuentaId(e.target.value ? Number(e.target.value) : null)} aria-label="Cuenta contable">
            <option value="">Cuenta contable…</option>
            <OpcionesCuentas cuentas={cuentasMov} />
          </select>
          <input className={cn(CONTROL_FILTRO, 'w-full')} value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} aria-label="Descripción" />
        </>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className={cn(BOTON_PRIMARIO, 'h-8 px-3 text-xs')}
          disabled={crear.isPending || conciliar.isPending || conRecibo.isPending}
          onClick={async () => {
            onError(null);
            const r =
              tipo === 'mov'
                ? await conciliar.mutateAsync({ lineaId: linea.id, movimientoId: movId ?? 0 })
                : tipo === 'recibo'
                  ? await conRecibo.mutateAsync({ lineaId: linea.id, reciboId: reciboId ?? 0, cuentaId: recibo && descuentoRecibo >= 0.005 ? (cuentaDesc ?? null) : null, otrasLineas: otrasIds })
                  : await crear.mutateAsync({
                    lineaId: linea.id,
                    tipo,
                    facturaId: null,
                    gastoId: null,
                    cuentaId: tipo === 'transferencia' ? null : cuentaId,
                    destinoId: tipo === 'transferencia' ? destino : null,
                    montoDestino: null,
                    descripcion: tipo === 'transferencia' ? null : desc,
                  });
            if (r.ok) onListo();
            else onError(r.error);
          }}
        >
          Listo
        </button>
        <button type="button" className={cn(BOTON_SECUNDARIO, 'h-8 px-3 text-xs')} onClick={onListo}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
