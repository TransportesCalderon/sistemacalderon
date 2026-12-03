'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FilePlus2, LoaderCircle, Plus, Receipt, Save, Trash2, X } from 'lucide-react';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo, Cargando, Encabezado, ErrorBase, ErrorLectura, Vacio } from '@/modules/combustible/components/comun/ui';
import { useAbrirFicha } from '@/modules/core/fichas/contexto';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia, hoyEnZona } from '@/shared/lib/fechas';
import { leerNumero } from '@/shared/lib/numeros';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { ESTADO_OPERACION_FAC, ETIQUETA_ESTADO_FAC, ETIQUETA_UNIDAD, usd, type EstadoFactura, type PorFacturar } from '../domain/ventas.types';
import {
  useAnularFactura,
  useCambiarFechaCobro,
  useCrearFactura,
  useEmitirFactura,
  useFactura,
  useFacturas,
  useGuardarFactura,
  useNumeroFactura,
  usePorFacturar,
  useRearmarDetalle,
  useResumenFacturacion,
} from '../queries/hooks';
import { ChipFactura } from './comun';
import { FacturaSii } from './factura-sii';
import { ElegirDetalle } from './detalle-factura';
import { FacturaLibre } from './factura-libre';
import { ComprobanteCobro } from './comprobante-cobro';
import { CambiarFechaCobro } from './cambiar-fecha-cobro';
import { ConformeDescarga } from '@/modules/logistica/components/conforme-descarga';
import type { FechaISO } from '@/shared/types/dominio';
import { FilaDesplegable } from '@/shared/ui/fila-desplegable';
import { montoFactura, ventasPorFactura } from '../domain/venta-activo';
import { useActivosVenta } from '../queries/venta-activo.hooks';
import { BotonVentaActivo, VentaActivoForm, VentaEnFactura } from './venta-activo';
import { MonedaFactura } from './moneda-factura';

/** Migración 101: «por cobrar» = emitidas sin cobrar (con las vencidas). */
type FiltroFactura = EstadoFactura | 'por_cobrar' | null;
const FILTROS: FiltroFactura[] = ['borrador', 'por_cobrar', 'vencida', 'cobrada', 'anulada', null];
const ETIQUETA_FILTRO = (f: FiltroFactura) =>
  f === null ? 'Todas' : f === 'borrador' ? 'Prefacturas' : f === 'por_cobrar' ? 'Por cobrar' : `${ETIQUETA_ESTADO_FAC[f]}s`;

/**
 * Finanzas › Facturación (migración 101; antes Ventas › Facturación): lo que falta facturar
 * (también lo que todavía no se entregó), las prefacturas, lo facturado sin cobrar y lo cobrado.
 */
export function FacturacionPantalla() {
  const params = useSearchParams();
  const inicial = Number(params.get('factura')) || null;
  const [vista, setVista] = useState<'por_facturar' | 'facturas'>(inicial ? 'facturas' : 'por_facturar');
  const [abierta, setAbierta] = useState<number | null>(inicial);
  const [estado, setEstado] = useState<FiltroFactura>(inicial ? null : 'borrador');
  const verFacturas = (f: FiltroFactura) => {
    setEstado(f);
    setVista('facturas');
  };
  // Migración 144: factura sin operación (gastos extra)
  const puedeEditarFac = useCan('ventas.facturacion:editar');
  const puedeLibre = puedeEditarFac;
  const [libre, setLibre] = useState(false);
  // Migración 400: venta de un activo (la factura se hace por fuera y se cobra como cualquier otra)
  const [venta, setVenta] = useState(false);
  return (
    <div className="space-y-4">
      <Encabezado titulo="Facturación" subtitulo="Finanzas">
        <div className="flex flex-wrap gap-2">
          {!venta && <BotonVentaActivo onClick={() => setVenta(true)} />}
          {puedeLibre && !libre && (
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setLibre(true)}>
              <FilePlus2 className="size-4" /> Factura sin operación
            </button>
          )}
        </div>
      </Encabezado>
      {venta && (
        <VentaActivoForm
          onCerrar={() => setVenta(false)}
          onCreada={(id) => {
            setVenta(false);
            setAbierta(id);
            setEstado(null);
            setVista('facturas');
          }}
        />
      )}
      {libre && (
        <FacturaLibre
          onCerrar={() => setLibre(false)}
          onCreada={(id) => {
            setLibre(false);
            setAbierta(id);
            setEstado('borrador');
            setVista('facturas');
          }}
        />
      )}
      <p className="text-sm text-tinta-suave">
        El sistema arma la prefactura con las operaciones y el precio de la tarifa. Desde la prefactura se emite la factura electrónica en el SII
        (Facturacion.cl); si se hizo por fuera, se marca emitida (el número se puede cargar después). El cobro se registra en Cobros y pagos › Por cobrar.
      </p>
      <ResumenFacturacion onPorFacturar={() => setVista('por_facturar')} onFacturas={verFacturas} />
      <div className="flex gap-1 border-b border-borde">
        {(
          [
            ['por_facturar', 'Por facturar'],
            ['facturas', 'Prefacturas y facturas'],
            // 19/11/2026: la cuenta corriente pasó a Cobros y pagos, junto a Por cobrar
          ] as const
        ).map(([id, t]) => (
          <button
            key={id}
            type="button"
            onClick={() => setVista(id)}
            className={cn('-mb-px border-b-2 px-3 py-2 text-sm', vista === id ? 'border-marca font-medium text-marca' : 'border-transparent text-tinta-suave')}
          >
            {t}
          </button>
        ))}
      </div>
      {vista === 'por_facturar' ? (
        <PorFacturarVista
          onCreada={(id) => {
            setAbierta(id);
            setVista('facturas');
          }}
        />
      ) : (
        <FacturasVista abierta={abierta} onAbrir={setAbierta} estado={estado} onEstado={setEstado} />
      )}
    </div>
  );
}

const facturas = (n: number) => `${n} ${n === 1 ? 'factura' : 'facturas'}`;

/** Los números de arriba: tocar uno abre esa lista. */
function ResumenFacturacion({ onPorFacturar, onFacturas }: { onPorFacturar: () => void; onFacturas: (f: FiltroFactura) => void }) {
  const { data: r } = useResumenFacturacion();
  // 19/11/2026: «Por cobrar» lleva a la pantalla donde se cobra (si el rol la ve)
  const router = useRouter();
  const veCobros = useCan('finanzas.cobros_pagos:ver');
  if (!r) return null;
  const tarjetas: { titulo: string; valor: string; detalle?: string; tono?: string; onClick: () => void }[] = [
    {
      titulo: 'Para facturar',
      valor: String(r.porFacturarEntregadas),
      detalle: r.porFacturarEnCurso ? `entregadas · y ${r.porFacturarEnCurso} sin entregar` : 'entregadas',
      tono: r.porFacturarEntregadas ? 'text-[#b54708]' : undefined,
      onClick: onPorFacturar,
    },
    { titulo: 'Prefacturas', valor: String(r.prefacturas), detalle: 'por emitir', onClick: () => onFacturas('borrador') },
    { titulo: 'Por cobrar', valor: usd(r.porCobrarUsd), detalle: facturas(r.porCobrar), onClick: () => (veCobros ? router.push('/analisis/cobros-pagos') : onFacturas('por_cobrar')) },
    {
      titulo: 'Vencidas',
      valor: usd(r.vencidasUsd),
      detalle: facturas(r.vencidas),
      tono: r.vencidas ? 'text-error' : undefined,
      onClick: () => onFacturas('vencida'),
    },
    { titulo: 'Cobrado este mes', valor: usd(r.cobradoMesUsd), onClick: () => onFacturas('cobrada') },
  ];
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {tarjetas.map((t) => (
          <button key={t.titulo} type="button" onClick={t.onClick} className={cn(TARJETA, 'p-3 text-left hover:bg-hover')}>
            <span className="block text-xs text-tinta-suave">{t.titulo}</span>
            <span className={cn('block text-xl font-semibold tabular-nums', t.tono ?? 'text-tinta')}>{t.valor}</span>
            {t.detalle && <span className="block text-xs text-tinta-suave">{t.detalle}</span>}
          </button>
        ))}
      </div>
      {r.sinNumero > 0 && (
        <p className="text-sm text-[#b54708]">
          {r.sinNumero === 1 ? 'Hay 1 factura emitida' : `Hay ${r.sinNumero} facturas emitidas`} sin el número de la factura electrónica: abrila para cargarlo.
        </p>
      )}
    </div>
  );
}

function PorFacturarVista({ onCreada }: { onCreada: (id: number) => void }) {
  const { data, isLoading, isError, error, refetch } = usePorFacturar();
  const { zonaHoraria } = useSesion();
  // Migración 176: columna del conforme de descarga
  const conConforme = (data ?? []).some((o) => o.conConforme);
  const puede = useCan('ventas.facturacion:editar');
  const crear = useCrearFactura();
  const abrirFicha = useAbrirFicha();
  const envio = useEnvio();
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  // Migración 125: qué datos van en cada renglón, por cliente
  const [campos, setCampos] = useState<Record<number, string[]>>({});
  const grupos = useMemo(() => {
    const m = new Map<number, { cliente: string; ops: PorFacturar[] }>();
    for (const o of data ?? []) {
      const g = m.get(o.clienteId) ?? { cliente: o.cliente, ops: [] };
      g.ops.push(o);
      m.set(o.clienteId, g);
    }
    return [...m.entries()];
  }, [data]);
  // Pedido de Facturación (16/11/2026): no viene ninguna marcada; se marca lo que va en la prefactura (hay clientes con una
  // factura por operación). Al refrescar la lista se conserva lo marcado que siga pendiente.
  useEffect(() => {
    const vigentes = new Set((data ?? []).map((o) => o.servicioId));
    setMarcadas((m) => new Set([...m].filter((id) => vigentes.has(id))));
  }, [data]);

  if (isLoading) return <Cargando texto="Buscando lo que falta facturar…" />;
  if (isError || !data) return <ErrorLectura texto="No se pudo leer lo pendiente de facturar." onReintentar={() => void refetch()} error={error} />;
  if (data.length === 0) return <Vacio icono={<Receipt className="size-6" />} texto="No hay operaciones sin facturar." />;
  const alternar = (id: number) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // Migración 166: cuánto dinero hay sin facturar (precio cargado en la operación o tarifa de la línea)
  const conPrecio = data.filter((o) => o.precio.importe !== null);
  const totalSinFacturar = conPrecio.reduce((t, o) => t + (o.precio.importe ?? 0), 0);
  const totalEntregadas = conPrecio.filter((o) => o.entregada).reduce((t, o) => t + (o.precio.importe ?? 0), 0);
  const sinPrecio = data.length - conPrecio.length;
  return (
    <div className="space-y-4">
      <div className={cn(TARJETA, 'flex flex-wrap items-end gap-x-8 gap-y-2 p-4')}>
        <div>
          <p className="text-xs font-semibold tracking-wide text-tinta-suave uppercase">Sin facturar</p>
          <p className="text-2xl font-semibold text-tinta tabular-nums">{usd(totalSinFacturar)}</p>
          <p className="text-xs text-tinta-suave">{data.length} operación(es) abiertas o entregadas</p>
        </div>
        <div>
          <p className="text-xs font-semibold tracking-wide text-tinta-suave uppercase">De eso, ya entregado</p>
          <p className="text-xl font-semibold text-[#b54708] tabular-nums">{usd(totalEntregadas)}</p>
        </div>
        {sinPrecio > 0 && <p className="text-sm text-alerta">{sinPrecio} operación(es) sin precio: cargalo en la operación o en la tarifa de la línea.</p>}
      </div>
      <ErrorBase error={envio.error} />
      {grupos.map(([clienteId, g]) => {
        const elegidas = g.ops.filter((o) => marcadas.has(o.servicioId));
        const total = elegidas.reduce((t, o) => t + (o.precio.importe ?? 0), 0);
        return (
          <section key={clienteId} className={cn(TARJETA, 'space-y-2 p-4')}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold text-tinta">
                {g.cliente} <span className="text-sm font-normal text-tinta-suave">({g.ops.length})</span>
              </h2>
              {puede && g.ops.some((o) => o.entregada) && (
                <button
                  type="button"
                  className="ml-auto text-sm text-marca underline-offset-2 hover:underline"
                  onClick={() =>
                    setMarcadas((m) => {
                      const n = new Set(m);
                      const entregadas = g.ops.filter((o) => o.entregada);
                      const todas = entregadas.every((o) => n.has(o.servicioId));
                      for (const o of todas ? g.ops : entregadas) {
                        if (todas) n.delete(o.servicioId);
                        else n.add(o.servicioId);
                      }
                      return n;
                    })
                  }
                >
                  {g.ops.filter((o) => o.entregada).every((o) => marcadas.has(o.servicioId)) ? 'Desmarcar todas' : 'Marcar las entregadas'}
                </button>
              )}
              {puede && (
                <button
                  type="button"
                  className={BOTON_PRIMARIO}
                  disabled={crear.isPending || elegidas.length === 0}
                  onClick={async () => {
                    envio.setError(null);
                    const r = await crear.mutateAsync({ clienteId, servicios: elegidas.map((o) => o.servicioId), campos: campos[clienteId] });
                    if (!r.ok) return envio.setError(r.error);
                    onCreada(r.data);
                  }}
                >
                  {crear.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <FilePlus2 className="size-4" />} Armar prefactura ({elegidas.length} ·{' '}
                  {usd(total)})
                </button>
              )}
            </div>
            {puede && (
              <ElegirDetalle
                clienteId={clienteId}
                servicioId={(elegidas[0] ?? g.ops[0])?.servicioId ?? null}
                onCambiar={(c) => setCampos((m) => ({ ...m, [clienteId]: c }))}
              />
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-borde">
                    <th className={cn(TH, 'w-8')} />
                    <th className={TH}>Operación</th>
                    <th className={TH}>Estado · fecha</th>
                    <th className={TH}>Ruta</th>
                    {conConforme && <th className={cn(TH, 'text-center')} title="Llegó el conforme de descarga">Conforme</th>}
                    <th className={cn(TH, 'text-right')}>Precio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borde">
                  {g.ops.map((o) => (
                    <tr key={o.servicioId}>
                      <td className={TD}>
                        <input
                          type="checkbox"
                          className="size-4 accent-marca"
                          checked={marcadas.has(o.servicioId)}
                          onChange={() => alternar(o.servicioId)}
                          aria-label={`Marcar operación ${o.numeroOperacion}`}
                        />
                      </td>
                      <td className={TD}>
                        N° {o.numeroOperacion}
                        <span className="block text-xs text-tinta-suave">{[o.contenedor, o.referenciaCliente && `ref. ${o.referenciaCliente}`].filter(Boolean).join(' · ')}</span>
                      </td>
                      <td className={cn(TD, 'tabular-nums')}>
                        <span className={cn('block text-xs font-medium', o.entregada ? 'text-exito' : 'text-tinta-suave')}>
                          {ESTADO_OPERACION_FAC[o.estado] ?? o.estado}
                        </span>
                        {formatearFechaDia(o.fecha)}
                      </td>
                      <td className={TD}>{o.linea ?? '—'}</td>
                      {conConforme && (
                        <td className={cn(TD, 'text-center')}>
                          <ConformeDescarga servicioId={o.servicioId} conformeEn={o.conformeEn as FechaISO | null} zona={zonaHoraria} compacto />
                        </td>
                      )}
                      <td className={cn(TD, 'text-right tabular-nums')}>
                        {o.precio.importe !== null ? (
                          <>
                            {usd(o.precio.importe)}
                            {o.precio.unidad && o.precio.unidad !== 'viaje' && (
                              <span className="block text-xs text-tinta-suave">
                                {o.precio.cantidad} × {usd(o.precio.precio)} {ETIQUETA_UNIDAD[o.precio.unidad]}
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="block text-xs text-alerta">{o.precio.falta}</span>
                            {/* Para completar lo que falta (la línea, el peso) sin salir de la pantalla */}
                            <button type="button" onClick={() => abrirFicha('operacion', o.servicioId)} className="text-xs font-medium text-marca hover:underline">
                              Completar en la operación
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function FacturasVista({
  abierta,
  onAbrir,
  estado,
  onEstado,
}: {
  abierta: number | null;
  onAbrir: (id: number | null) => void;
  estado: FiltroFactura;
  onEstado: (f: FiltroFactura) => void;
}) {
  const { data, isLoading, isError, error, refetch } = useFacturas(estado);
  const ventas = ventasPorFactura(useActivosVenta().data);
  return (
    <div className="space-y-4">
      {/* Abierta desde otro lado (por ejemplo, la cuenta corriente) y fuera de este filtro: arriba de la lista */}
      {abierta && data && !data.some((f) => f.id === abierta) && <FichaFactura id={abierta} onCerrar={() => onAbrir(null)} />}
      <div className="flex flex-wrap gap-2">
        {FILTROS.map((f) => (
          <button
            key={f ?? 'todas'}
            type="button"
            onClick={() => onEstado(f)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-sm',
              estado === f ? 'border-marca bg-marca-suave font-medium text-marca' : 'border-borde text-tinta-suave hover:bg-hover',
            )}
          >
            {ETIQUETA_FILTRO(f)}
          </button>
        ))}
      </div>
      {isLoading ? (
        <Cargando texto="Leyendo las facturas…" />
      ) : isError || !data ? (
        <ErrorLectura texto="No se pudieron leer las facturas." onReintentar={() => void refetch()} error={error} />
      ) : data.length === 0 ? (
        <Vacio icono={<Receipt className="size-6" />} texto="No hay facturas en este grupo." />
      ) : (
        <div className={cn(TARJETA, 'overflow-x-auto')}>
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-borde">
                <th className={TH}>Número</th>
                <th className={TH}>Cliente</th>
                <th className={TH}>Emitida · vence</th>
                <th className={TH}>Estado</th>
                <th className={cn(TH, 'text-right')}>Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {data.map((f) => (
                <FilaDesplegable
                  key={f.id}
                  abierta={abierta === f.id}
                  onAlternar={() => onAbrir(abierta === f.id ? null : f.id)}
                  columnas={5}
                  detalle={<FichaFactura id={f.id} onCerrar={() => onAbrir(null)} />}
                >
                  <td className={TD}>
                    <span className="font-medium text-marca">{f.numeroFiscal ?? f.numero}</span>
                    {f.numeroFiscal && <span className="block text-xs text-tinta-suave">{f.numero}</span>}
                    {!f.numeroFiscal && f.estado !== 'borrador' && f.estado !== 'anulada' && (
                      <span className="block text-xs text-[#b54708]">sin N° de factura</span>
                    )}
                  </td>
                  <td className={TD}>
                    {f.cliente}
                    {ventas.has(f.id) && <span className="block text-xs text-tinta-suave">Venta de {ventas.get(f.id)?.unidad}</span>}
                  </td>
                  <td className={cn(TD, 'text-xs tabular-nums')}>
                    {f.fechaEmision ? formatearFechaDia(f.fechaEmision) : '—'}
                    {f.vence && <span className={cn('block', f.estado === 'vencida' ? 'font-medium text-error' : 'text-tinta-suave')}>{formatearFechaDia(f.vence)}</span>}
                  </td>
                  <td className={TD}>
                    <ChipFactura estado={f.estado} />
                  </td>
                  <td className={cn(TD, 'text-right font-medium tabular-nums')}>{montoFactura(f.total, f.moneda)}</td>
                </FilaDesplegable>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

interface FilaEdit {
  clave: string;
  servicioId: number | null;
  descripcion: string;
  cantidad: string;
  precio: string;
}
let k = 0;

/** Sprint 1: se exporta para la ficha de la factura en el panel (factura-ficha.tsx). */
export function FichaFactura({ id, onCerrar }: { id: number; onCerrar: () => void }) {
  const { zonaHoraria } = useSesion();
  const { data: f, isLoading } = useFactura(id);
  const puedeEditar = useCan('ventas.facturacion:editar');
  const puedeEstado = useCan('ventas.facturacion:transicionar');
  const guardar = useGuardarFactura();
  const emitir = useEmitirFactura();
  // Migración 273: corregir la fecha de un cobro ya registrado
  const cambiarFecha = useCambiarFechaCobro();
  const anular = useAnularFactura();
  const numero = useNumeroFactura();
  const rearmar = useRearmarDetalle();
  // Migración 400: si es la factura de la venta de un activo, se anula la venta (no la factura suelta)
  const venta = ventasPorFactura(useActivosVenta().data).get(id);
  // Migración 125: datos del detalle de la prefactura
  const [numeroDespues, setNumeroDespues] = useState('');
  const envio = useEnvio();
  const [filas, setFilas] = useState<FilaEdit[]>([]);
  const [obs, setObs] = useState('');
  const [emision, setEmision] = useState({ numero: '', fecha: hoyEnZona(zonaHoraria) as string });
  useEffect(() => {
    if (!f) return;
    setFilas(f.renglones.map((r) => ({ clave: `r${++k}`, servicioId: r.servicioId, descripcion: r.descripcion, cantidad: String(r.cantidad), precio: String(r.precio) })));
    setObs(f.observacion ?? '');
  }, [f]);

  if (isLoading || !f) return <Cargando texto="Abriendo la factura…" />;
  const borrador = f.estado === 'borrador' && puedeEditar;
  const cambiar = (clave: string, c: Partial<FilaEdit>) => setFilas((fs) => fs.map((x) => (x.clave === clave ? { ...x, ...c } : x)));
  // Migración 401: la moneda se cambia sobre lo guardado; si hay renglones sin guardar, primero se guardan
  const hayCambios =
    obs !== (f.observacion ?? '') ||
    filas.length !== f.renglones.length ||
    filas.some((x, i) => {
      const r = f.renglones[i];
      return !r || x.servicioId !== r.servicioId || x.descripcion !== r.descripcion || leerNumero(x.cantidad) !== r.cantidad || leerNumero(x.precio) !== r.precio;
    });

  return (
    <section className={cn(TARJETA, 'space-y-4 p-4')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-tinta">
            {f.numeroFiscal ? `Factura ${f.numeroFiscal}` : f.estado === 'borrador' || f.estado === 'anulada' ? `Prefactura ${f.numero}` : `Factura ${f.numero} (sin N°)`}{' '}
            <ChipFactura estado={f.estado} />
          </h2>
          <p className="text-sm text-tinta-suave">
            {f.cliente}
            {f.identificadorFiscal && ` · ${f.identificadorFiscal}`} · paga a {f.condicionPagoDias} días
            {f.fechaEmision && ` · emitida ${formatearFechaDia(f.fechaEmision)}`}
            {f.vence && ` · vence ${formatearFechaDia(f.vence)}`}
            {f.cobradaEn && ` · cobrada ${formatearFechaDia(f.cobradaEn)}`}
          </p>
          {f.motivo && <p className="text-sm text-tinta-suave">Motivo: {f.motivo}</p>}
        </div>
        <button type="button" className="text-sm text-tinta-suave hover:underline" onClick={onCerrar}>
          Cerrar
        </button>
      </div>

      {/* Migración 401: facturar en pesos chilenos (la venta de un activo ya eligió su moneda) */}
      {borrador && !venta && <MonedaFactura id={f.id} version={f.version} moneda={f.moneda} hayCambios={hayCambios} onError={envio.setError} />}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-borde">
            <th className={TH}>Detalle</th>
            <th className={cn(TH, 'w-24 text-right')}>Cantidad</th>
            <th className={cn(TH, 'w-32 text-right')}>Precio {f.moneda}</th>
            <th className={cn(TH, 'w-32 text-right')}>Importe</th>
            {borrador && <th className={cn(TH, 'w-8')} />}
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">
          {borrador
            ? filas.map((r) => (
                <tr key={r.clave}>
                  <td className={TD}>
                    <input className="h-9 w-full rounded-md border border-borde bg-panel px-2" value={r.descripcion} onChange={(e) => cambiar(r.clave, { descripcion: e.target.value })} />
                  </td>
                  <td className={TD}>
                    <input className="h-9 w-full rounded-md border border-borde bg-panel px-2 text-right" inputMode="decimal" data-miles value={r.cantidad} onChange={(e) => cambiar(r.clave, { cantidad: e.target.value })} />
                  </td>
                  <td className={TD}>
                    <input
                      className={cn('h-9 w-full rounded-md border bg-panel px-2 text-right', leerNumero(r.precio) === 0 ? 'border-alerta' : 'border-borde')}
                      inputMode="decimal" data-miles
                      value={r.precio}
                      onChange={(e) => cambiar(r.clave, { precio: e.target.value })}
                    />
                  </td>
                  <td className={cn(TD, 'text-right text-tinta-suave')}>{r.servicioId ? 'operación' : 'cargo'}</td>
                  <td className={TD}>
                    <button type="button" aria-label="Quitar" className="text-tinta-suave hover:text-error" onClick={() => setFilas(filas.filter((x) => x.clave !== r.clave))}>
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))
            : f.renglones.map((r) => (
                <tr key={r.id}>
                  <td className={TD}>{r.descripcion}</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{r.cantidad.toLocaleString('es-AR')}</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{f.moneda === 'USD' ? usd(r.precio, false) : montoFactura(r.precio, f.moneda)}</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{f.moneda === 'USD' ? usd(r.importe, false) : montoFactura(r.importe, f.moneda)}</td>
                </tr>
              ))}
          <tr className="font-semibold">
            <td className={TD} colSpan={3}>
              Total {borrador && <span className="text-xs font-normal text-tinta-suave">(se recalcula al guardar)</span>}
            </td>
            <td className={cn(TD, 'text-right tabular-nums')}>{montoFactura(f.total, f.moneda)}</td>
          </tr>
        </tbody>
      </table>
      {borrador && (
        <div className="space-y-3">
          <button
            type="button"
            className="inline-flex items-center gap-1 text-sm text-marca hover:underline"
            onClick={() => setFilas([...filas, { clave: `r${++k}`, servicioId: null, descripcion: '', cantidad: '1', precio: '' }])}
          >
            <Plus className="size-4" /> Agregar un cargo (estadía, sobrepeso…)
          </button>
          {/* Migración 144 */}
          <p className="text-xs text-tinta-suave">Un cargo sale en la factura con el título tal cual lo escribís (sin «Servicio de transporte…»).</p>
          {f.renglones.some((r) => r.servicioId) && (
            <div className="space-y-2">
              {/* Al tildar se guarda para el cliente y se rearma el detalle de la prefactura (sin otro botón) */}
              <ElegirDetalle
                clienteId={f.clienteId}
                servicioId={f.renglones.find((r) => r.servicioId)?.servicioId ?? null}
                onElegir={(c) => void envio.enviar(rearmar.mutateAsync({ facturaId: f.id, campos: c }), () => undefined)}
                nota={
                  <p className="text-xs text-tinta-suave">
                    {rearmar.isPending ? (
                      <>
                        <LoaderCircle className="mr-1 inline size-3.5 animate-spin" /> Guardando y actualizando el detalle…
                      </>
                    ) : (
                      'Se guarda al tildar: actualiza el detalle de esta prefactura y queda para las próximas de este cliente.'
                    )}
                  </p>
                }
              />
            </div>
          )}
          <Campo label="Observación">
            <input value={obs} onChange={(e) => setObs(e.target.value)} />
          </Campo>
          <button
            type="button"
            className={BOTON_SECUNDARIO}
            disabled={guardar.isPending}
            onClick={() =>
              void envio.enviar(
                guardar.mutateAsync({
                  id: f.id,
                  version: f.version,
                  observacion: obs,
                  renglones: filas.map((r) => ({ servicioId: r.servicioId, descripcion: r.descripcion, cantidad: r.cantidad, precio: r.precio })),
                }),
                () => undefined,
              )
            }
          >
            <Save className="size-4" /> Guardar cambios
          </button>
        </div>
      )}
      <ErrorBase error={envio.error} />

      {venta && <VentaEnFactura venta={venta} sinCobros={f.estado !== 'cobrada' && venta.saldo >= venta.precio} />}

      <ComprobanteCobro f={f} puede={puedeEstado} />

      {/* Migración 124: emitir en el SII con Facturacion.cl */}
      <FacturaSii facturaId={f.id} version={f.version} estado={f.estado} fecha={emision.fecha} />

      <div className="flex flex-wrap items-end gap-3 border-t border-borde pt-3">
        {f.estado === 'borrador' && puedeEstado && (
          <>
            <Campo label="N° de la factura electrónica (si ya lo tenés)">
              <input value={emision.numero} placeholder="Se puede cargar después" onChange={(e) => setEmision({ ...emision, numero: e.target.value })} />
            </Campo>
            <Campo label="Fecha de la factura">
              <input type="date" value={emision.fecha} onChange={(e) => setEmision({ ...emision, fecha: e.target.value })} />
            </Campo>
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={emitir.isPending}
              onClick={() => void envio.enviar(emitir.mutateAsync({ id: f.id, version: f.version, numeroFiscal: emision.numero, fecha: emision.fecha }), () => undefined)}
            >
              <Receipt className="size-4" /> Marcar como emitida
            </button>
          </>
        )}
        {/* Migración 101: el N° se carga cuando se tenga */}
        {!f.numeroFiscal && (f.estado === 'emitida' || f.estado === 'vencida' || f.estado === 'cobrada') && puedeEstado && (
          <>
            <Campo label="N° de la factura electrónica">
              <input value={numeroDespues} placeholder="0001-00000123" onChange={(e) => setNumeroDespues(e.target.value)} />
            </Campo>
            <button
              type="button"
              className={BOTON_SECUNDARIO}
              disabled={numero.isPending}
              onClick={() => void envio.enviar(numero.mutateAsync({ id: f.id, numeroFiscal: numeroDespues }), () => setNumeroDespues(''))}
            >
              <Save className="size-4" /> Guardar el número
            </button>
          </>
        )}
        {/* 19/11/2026: el cobro se registra solo en Cobros y pagos › Por cobrar, que pide el banco */}
        {(f.estado === 'emitida' || f.estado === 'vencida') && puedeEstado && (
          <Link href="/analisis/cobros-pagos" className={BOTON_PRIMARIO} onClick={onCerrar}>
            <Receipt className="size-4" /> Cobrar en Cobros y pagos
          </Link>
        )}
        {f.estado === 'cobrada' && f.cobradaEn && puedeEstado && (
          <CambiarFechaCobro
            fechaActual={f.cobradaEn.slice(0, 10)}
            ocupado={cambiarFecha.isPending}
            onGuardar={async (fecha, motivo) => {
              const r = await cambiarFecha.mutateAsync({ id: f.id, fecha, motivo });
              return r.ok ? null : r.error;
            }}
          />
        )}
        {(f.estado === 'borrador' || f.estado === 'emitida' || f.estado === 'vencida') && puedeEstado && !venta && (
          <AccionConMotivo
            etiqueta="Anular"
            icono={<X className="size-4" />}
            titulo={f.estado === 'borrador' ? 'Descartar la prefactura' : 'Anular la factura'}
            explicacion="Las operaciones vuelven a quedar para facturar."
            ocupado={anular.isPending}
            error={envio.error}
            onConfirmar={async (motivo) => {
              const r = await anular.mutateAsync({ id: f.id, motivo });
              if (!r.ok) envio.setError(r.error);
              return r.ok;
            }}
          />
        )}
      </div>
    </section>
  );
}

