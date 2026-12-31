'use client';

import { AvisoCartola } from './aviso-cartola';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, FileText, LoaderCircle, Plus, Save, X } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { useProveedores } from '@/modules/catalogos/queries/hooks';
import { AccionConMotivo, Cargando, Chip, Encabezado, ErrorBase, ErrorLectura, Seccion } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { hoyEnZona } from '@/shared/lib/fechas';
import { useBaseTiene } from '@/shared/hooks/use-version-base';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { cuentasParaGasto, dinero, TIPOS_DOCUMENTO, type CargaCombustible, type Gasto, type TipoDocumento } from '../domain/finanzas.types';
import { leerListadoRemitos, renglonesPdf, type CruceRemitos, type ListadoRemitos } from '../domain/listado-remitos';
import { textosPdf } from '@/shared/lib/pdf-texto';
import { formatearNumero } from '@/shared/lib/numeros';
import { numeroOpc } from '@/modules/ventas/domain/ventas.schemas';
import {
  useAnularGasto,
  useCamionesFinanzas,
  useCargasPorFacturar,
  useVincularCargas,
  useCuentasDinero,
  useGasto,
  useGuardarGasto,
  useGuardarProveedorRapido,
  usePlanCuentas,
  usePagarConRecargos, useRegistrarMovimiento,
  useCruzarRemitos,
} from '../queries/hooks';
import { usePedidoCompra, useUnirFacturaCompra } from '../queries/compras.hooks';
import { fecha, MONEDAS, OpcionesCuentas } from './comun';
import { TrazaContable } from './traza';

interface Form {
  fecha: string;
  vence: string;
  proveedorId: number | null;
  proveedorNombre: string;
  tipoDocumento: TipoDocumento;
  numeroDocumento: string;
  descripcion: string;
  cuentaId: number | null;
  camionId: number | null;
  moneda: string;
  neto: string;
  exento: string;
  total: string;
  /** Migración 408: AAAA-MM o vacío */
  devengado: string;
}

const desdeGasto = (g: Gasto): Form => ({
  fecha: g.fecha,
  vence: g.vence,
  proveedorId: g.proveedorId,
  proveedorNombre: g.proveedorNombre ?? '',
  tipoDocumento: g.tipoDocumento,
  numeroDocumento: g.numeroDocumento ?? '',
  descripcion: g.descripcion,
  cuentaId: g.cuentaId,
  camionId: g.camionId,
  moneda: g.moneda,
  neto: g.tipoDocumento === 'factura' || g.tipoDocumento === 'boleta_honorarios' ? String(g.neto) : '',
  exento: g.tipoDocumento === 'factura' && g.exento > 0 ? String(g.exento) : '',
  total: g.tipoDocumento === 'factura' || g.tipoDocumento === 'boleta_honorarios' ? '' : String(g.total),
  devengado: g.devengado ? g.devengado.slice(0, 7) : '',
});

/** Finanzas › Gastos › nuevo o ficha: el documento, sus pagos y el asiento que armó el sistema. */
export function GastoFicha({ id, compraId = null }: { id: number | null; compraId?: number | null }) {
  const { zonaHoraria } = useSesion();
  const router = useRouter();
  const puede = useCan('finanzas.carga_gastos:editar');
  // «Contado» registra el pago: solo quien puede pagar (Gerencia carga el gasto y Finanzas lo paga)
  const puedePagar = useCan('finanzas.cobros_pagos:editar');
  const puedeAnular = useCan('finanzas.gastos:transicionar');
  const { data: g, isLoading, isError, error, refetch } = useGasto(id);
  const { data: plan } = usePlanCuentas();
  const { data: proveedores } = useProveedores();
  const { data: camiones } = useCamionesFinanzas();
  const guardar = useGuardarGasto();
  const anular = useAnularGasto();
  const envio = useEnvio();
  const hoy = hoyEnZona(zonaHoraria) as string;
  // Migración 406: un gasto nuevo es de cuenta corriente (queda por pagar) o al contado (se pagó en el momento)
  const [contado, setContado] = useState(false);
  const [pagoCuenta, setPagoCuenta] = useState<number | null>(null);
  const [pagoMonto, setPagoMonto] = useState('');
  const { data: cuentasDinero } = useCuentasDinero(!id);
  // Migración 417: los remitos (cargas en cuenta corriente) que entran en la factura nueva
  const [remitos, setRemitos] = useState<number[]>([]);
  // Litros de los remitos tildados (para el «Qué es» automático)
  const [litrosRemitos, setLitrosRemitos] = useState(0);
  const [f, setF] = useState<Form>({
    fecha: hoy,
    vence: '',
    proveedorId: null,
    proveedorNombre: '',
    tipoDocumento: 'factura',
    numeroDocumento: '',
    descripcion: '',
    cuentaId: null,
    camionId: null,
    moneda: 'CLP',
    neto: '',
    exento: '',
    total: '',
    devengado: '',
  });
  useEffect(() => {
    if (g) setF(desdeGasto(g));
  }, [g]);
  // 30/12/2026: la factura de una orden de compra viene completa con lo que se aprobó y queda unida a la orden
  const { data: compra } = usePedidoCompra(id ? null : compraId);
  const unir = useUnirFacturaCompra();
  const orden = compra?.orden && !compra.orden.anulada && !compra.orden.factura && compra.orden.proveedorId !== null ? compra.orden : null;
  const [precargada, setPrecargada] = useState(false);
  useEffect(() => {
    if (!orden || precargada) return;
    const total = orden.total + orden.flete;
    const enPesos = orden.moneda === 'CLP';
    const vence = new Date(Date.parse(`${hoy}T12:00:00Z`) + orden.pagoDias * 86_400_000).toISOString().slice(0, 10);
    setPrecargada(true);
    setContado(puedePagar && orden.pagoDias === 0);
    setF((x) => ({
      ...x,
      vence: orden.pagoDias > 0 ? vence : '',
      proveedorId: orden.proveedorId,
      proveedorNombre: orden.proveedor,
      // En pesos se supone factura con IVA (la cotización es con IVA incluido); en otra moneda, documento por el total
      tipoDocumento: enPesos ? 'factura' : 'otro',
      descripcion: `${orden.numero} · ${orden.descripcion ?? ''}`.slice(0, 200),
      camionId: orden.camionId,
      moneda: orden.moneda,
      neto: enPesos ? String(Math.round(total / 1.19)) : '',
      total: enPesos ? '' : String(total),
    }));
  }, [orden, precargada, hoy, puedePagar]);

  if (id && isLoading) return <Cargando texto="Abriendo el gasto…" />;
  if (id && (isError || !g)) return <ErrorLectura texto="No se pudo abrir el gasto." onReintentar={() => void refetch()} error={error} />;

  const editable = puede && (!g || g.estado === 'vigente');
  const cambiar = (c: Partial<Form>) => setF((x) => ({ ...x, ...c }));
  const doc = TIPOS_DOCUMENTO.find((t) => t.valor === f.tipoDocumento)!;
  const conProveedor = f.tipoDocumento === 'factura' || f.tipoDocumento === 'factura_exenta' || f.tipoDocumento === 'boleta_honorarios';
  const cuentasPago = (cuentasDinero ?? []).filter((c) => c.activa);
  const cuentaPago = cuentasPago.find((c) => c.id === pagoCuenta) ?? null;
  const pagoOtraMoneda = cuentaPago !== null && cuentaPago.moneda !== f.moneda;
  // Facturas y boletas de proveedor: se nombran como tales (no «gasto»)
  const esFactura = f.tipoDocumento === 'factura' || f.tipoDocumento === 'factura_exenta' || f.tipoDocumento === 'boleta_honorarios';
  // El monto que se escribe: neto en la factura con IVA, bruto en la boleta de honorarios, total en el resto
  const campoMonto: 'neto' | 'total' = f.tipoDocumento === 'factura' || f.tipoDocumento === 'boleta_honorarios' ? 'neto' : 'total';

  const enviar = () =>
    void envio.enviar(
      guardar.mutateAsync({
        id: g?.id ?? null,
        version: g?.version ?? null,
        fecha: f.fecha,
        vence: f.vence || null,
        proveedorId: f.proveedorId,
        proveedorNombre: f.proveedorId ? null : f.proveedorNombre,
        tipoDocumento: f.tipoDocumento,
        numeroDocumento: f.numeroDocumento,
        // Factura de combustible sin «Qué es»: se arma sola con los remitos
        descripcion:
          f.descripcion.trim() || (!g && remitos.length > 0 ? `Combustible · ${remitos.length} ${remitos.length === 1 ? 'remito' : 'remitos'} · ${formatearNumero(litrosRemitos, 2)} L` : ''),
        cuentaId: f.cuentaId ?? 0,
        camionId: f.camionId,
        moneda: f.moneda,
        neto: f.neto,
        exento: f.exento,
        total: f.total,
        devengado: f.devengado && f.devengado < f.fecha.slice(0, 7) ? f.devengado : null,
        pago: !g && contado ? { cuentaDineroId: pagoCuenta ?? 0, monto: pagoOtraMoneda ? pagoMonto : null } : null,
        ...(!g && remitos.length > 0 ? { cargas: remitos } : {}),
      }).then(async (r) => {
        if (r.ok && !g) {
          // Con orden de compra se vuelve al pedido: ahí se ve la factura unida (o se une a mano, si no se pudo)
          if (orden) await unir.mutateAsync({ ordenId: orden.id, gastoId: Number(r.data) }).catch(() => undefined);
          router.replace(orden ? `/analisis/gastos?vista=compras&pedido=${compraId}` : `/finanzas/gastos/${r.data}`);
        }
        return r;
      }),
      () => undefined,
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Encabezado titulo={g ? `${esFactura ? 'Factura' : 'Gasto'} ${g.numero}` : 'Nueva factura o gasto'} subtitulo="Finanzas · compras" />
        <Link href="/analisis/gastos" className={BOTON_SECUNDARIO}>
          <ArrowLeft className="size-4" /> Volver
        </Link>
      </div>

      {orden && !g && (
        <p className="rounded-lg border border-marca/30 bg-marca-suave p-3 text-sm text-tinta">
          Factura de la orden de compra {orden.numero} · {orden.proveedor} · {dinero(orden.total + orden.flete, orden.moneda)}. Vino completa con lo aprobado: controlala
          con la factura, poné el número y elegí la categoría.
        </p>
      )}
      {g?.estado === 'anulado' && (
        <p className="rounded-lg border border-borde bg-hover p-3 text-sm text-tinta-suave">Anulado: {g.motivo}</p>
      )}
      {g?.fijo && (
        <p className="text-sm text-tinta-suave">
          Generado por el gasto fijo «{g.fijo}». Si la factura vino por otro monto o con otro número, corregilo acá.
        </p>
      )}

      <Seccion titulo="Documento">
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            enviar();
          }}
        >
          <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Campo label="Tipo de documento" ayuda={doc.ayuda}>
              <select value={f.tipoDocumento} onChange={(e) => cambiar({ tipoDocumento: e.target.value as TipoDocumento })}>
                {TIPOS_DOCUMENTO.map((t) => (
                  <option key={t.valor} value={t.valor}>
                    {t.etiqueta}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo label="Fecha del documento">
              <input type="date" value={f.fecha} onChange={(e) => cambiar({ fecha: e.target.value })} />
            </Campo>
            <Campo label="Vence" ayuda="Vacío = se paga en el día.">
              <input type="date" value={f.vence} onChange={(e) => cambiar({ vence: e.target.value })} />
            </Campo>
            <ElegirProveedor
              proveedores={(proveedores ?? []).map((p) => ({ id: p.id, nombre: p.razonSocial, rut: p.identificadorFiscal }))}
              valor={f.proveedorId}
              texto={f.proveedorNombre}
              obligatorio={conProveedor}
              onCambiar={(proveedorId, proveedorNombre) => (cambiar({ proveedorId, proveedorNombre }), setRemitos([]))}
            />
            <Campo label={conProveedor ? 'N° del documento' : 'N° del documento (si tiene)'} error={envio.campo('numeroDocumento')}>
              <input value={f.numeroDocumento} maxLength={30} onChange={(e) => cambiar({ numeroDocumento: e.target.value })} />
            </Campo>
            <Campo label="Qué es" error={envio.campo('descripcion')} ayuda={!g && remitos.length > 0 && !f.descripcion.trim() ? 'Vacío: se pone «Combustible · remitos · litros».' : undefined}>
              <input value={f.descripcion} maxLength={200} placeholder="Ej.: luz de la oficina de octubre" onChange={(e) => cambiar({ descripcion: e.target.value })} />
            </Campo>
            <Campo label="Categoría (cuenta)" error={envio.campo('cuentaId')}>
              <select value={f.cuentaId ?? ''} onChange={(e) => cambiar({ cuentaId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Elegí…</option>
                <OpcionesCuentas cuentas={cuentasParaGasto(plan ?? [])} />
              </select>
            </Campo>
            <Campo label="Camión (si es de un camión)">
              <select value={f.camionId ?? ''} onChange={(e) => cambiar({ camionId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">— Ninguno —</option>
                {(camiones ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.patente} · {c.codigo}
                  </option>
                ))}
              </select>
            </Campo>
            {/* Migración 408: el costo va al mes en que se produjo */}
            <Campo label="Mes al que corresponde" ayuda="Solo si el costo es de un mes anterior al del documento (la factura de noviembre que llegó en diciembre).">
              <input type="month" value={f.devengado} max={f.fecha.slice(0, 7)} onChange={(e) => cambiar({ devengado: e.target.value })} />
            </Campo>
            <Campo label="Moneda">
              <select value={f.moneda} onChange={(e) => (cambiar({ moneda: e.target.value }), setRemitos([]))}>
                {MONEDAS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Campo>
            {f.tipoDocumento === 'factura' ? (
              <>
                <Campo label="Neto (afecto a IVA)" error={envio.campo('neto')}>
                  <input inputMode="decimal" data-miles value={f.neto} onChange={(e) => cambiar({ neto: e.target.value })} />
                </Campo>
                <Campo label="Exento (si tiene)">
                  <input inputMode="decimal" data-miles value={f.exento} onChange={(e) => cambiar({ exento: e.target.value })} />
                </Campo>
              </>
            ) : f.tipoDocumento === 'boleta_honorarios' ? (
              <Campo label="Bruto de la boleta" error={envio.campo('neto')}>
                <input inputMode="decimal" data-miles value={f.neto} onChange={(e) => cambiar({ neto: e.target.value })} />
              </Campo>
            ) : (
              <Campo label="Total" error={envio.campo('total')}>
                <input inputMode="decimal" data-miles value={f.total} onChange={(e) => cambiar({ total: e.target.value })} />
              </Campo>
            )}
          </fieldset>

          {/* Migración 406: forma de pago del gasto nuevo */}
          {!g && editable && !puedePagar && (
            <p className="rounded-lg border border-borde p-3 text-sm text-tinta-suave">Queda por pagar en la cuenta del proveedor: el pago lo registra Finanzas.</p>
          )}
          {!g && editable && puedePagar && (
            <div className="space-y-3 rounded-lg border border-borde p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-tinta">Forma de pago</span>
                <div role="radiogroup" aria-label="Forma de pago" className="inline-flex overflow-hidden rounded-md border border-borde">
                  {[
                    { v: false, etiqueta: 'Cuenta corriente' },
                    { v: true, etiqueta: 'Contado' },
                  ].map((o) => (
                    <button
                      key={o.etiqueta}
                      type="button"
                      role="radio"
                      aria-checked={contado === o.v}
                      className={cn('px-3 py-1.5', contado === o.v ? 'bg-marca-suave font-medium text-marca' : 'text-tinta-suave hover:bg-hover hover:text-tinta')}
                      onClick={() => setContado(o.v)}
                    >
                      {o.etiqueta}
                    </button>
                  ))}
                </div>
              </div>
              {!contado ? (
                <p className="text-xs text-tinta-suave">Queda por pagar en la cuenta del proveedor hasta que se pague.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Campo label="Se pagó con" ayuda="Se registra el pago del total, con la fecha del documento.">
                    <select value={pagoCuenta ?? ''} onChange={(e) => setPagoCuenta(e.target.value ? Number(e.target.value) : null)}>
                      <option value="">Elegí…</option>
                      {cuentasPago.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre} ({c.moneda})
                        </option>
                      ))}
                    </select>
                  </Campo>
                  <AvisoCartola cuentaId={pagoCuenta} fecha={f.fecha} />
                  {pagoOtraMoneda && (
                    <Campo label={`Cuánto salió (${cuentaPago.moneda})`} ayuda={`El gasto está en ${f.moneda}: lo que cancela se calcula con el tipo de cambio del día.`}>
                      <input inputMode="decimal" data-miles value={pagoMonto} onChange={(e) => setPagoMonto(e.target.value)} />
                    </Campo>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Migración 417: en la factura nueva se eligen los remitos que entran (antes solo se podía después de guardarla) */}
          {!g && editable && f.proveedorId !== null && (
            <RemitosDeLaFacturaNueva
              proveedorId={f.proveedorId}
              moneda={f.moneda}
              esCombustible={(plan ?? []).some((c) => c.id === f.cuentaId && c.uso === 'COMBUSTIBLE')}
              elegidos={remitos}
              onCambiar={setRemitos}
              etiquetaMonto={campoMonto === 'neto' ? (f.tipoDocumento === 'factura' ? 'Neto de la factura' : 'Bruto de la boleta') : 'Total de la factura'}
              monto={campoMonto === 'neto' ? f.neto : f.total}
              onMonto={(v) => cambiar(campoMonto === 'neto' ? { neto: v } : { total: v })}
              onLitros={setLitrosRemitos}
            />
          )}

          {g && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-fondo p-3 text-sm tabular-nums">
              {g.neto > 0 && <span>Neto {dinero(g.neto, g.moneda)}</span>}
              {g.exento > 0 && <span>Exento {dinero(g.exento, g.moneda)}</span>}
              {g.iva > 0 && <span>IVA {dinero(g.iva, g.moneda)}</span>}
              {g.retencion > 0 && <span>Retención {dinero(g.retencion, g.moneda)}</span>}
              <span className="font-semibold">Total {dinero(g.total, g.moneda)}</span>
              {g.moneda !== 'CLP' && <span className="text-tinta-suave">= {dinero(g.totalClp)}</span>}
              <span className={cn('font-semibold', g.saldo > 0 ? 'text-marca' : 'text-exito')}>{g.saldo > 0 ? `Falta pagar ${dinero(g.saldo, g.moneda)}` : 'Pagado'}</span>
            </div>
          )}

          <ErrorBase error={envio.error} onRecargar={() => void refetch()} />
          {editable && (
            <div className="flex flex-wrap gap-3">
              <button type="submit" className={BOTON_PRIMARIO} disabled={guardar.isPending || unir.isPending}>
                {guardar.isPending || unir.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />} {g ? 'Guardar cambios' : `Guardar ${esFactura ? 'la factura' : 'el gasto'}${contado ? (esFactura ? ' pagada' : ' pagado') : ''}`}
              </button>
              {g && puedeAnular && g.pagos.every((p) => p.estado === 'anulado') && (
                <AccionConMotivo
                  etiqueta="Anular"
                  icono={<X className="size-4" />}
                  titulo="Anular el gasto"
                  explicacion="Se borra su asiento. Si ya tiene pagos, anulá primero los pagos."
                  ocupado={anular.isPending}
                  error={envio.error}
                  onConfirmar={async (motivo) => {
                    const r = await anular.mutateAsync({ id: g.id, motivo });
                    if (!r.ok) envio.setError(r.error);
                    return r.ok;
                  }}
                />
              )}
            </div>
          )}
        </form>
      </Seccion>

      {g && (
        <>
          <Seccion titulo="Pagos">
            {g.pagos.length === 0 ? (
              <p className="text-sm text-tinta-suave">Todavía no tiene pagos.</p>
            ) : (
              <ul className="divide-y divide-borde text-sm">
                {g.pagos.map((p) => (
                  <li key={p.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 py-2', p.estado === 'anulado' && 'text-tinta-suave line-through')}>
                    <span className="tabular-nums">{fecha(p.fecha)}</span>
                    <span>{p.cuenta}</span>
                    <span className="font-medium tabular-nums">{dinero(p.monto, p.moneda)}</span>
                    {p.moneda !== g.moneda && <span className="text-xs text-tinta-suave">= {dinero(p.montoDocumento, g.moneda)}</span>}
                    {p.conciliado && <Chip tono="exito">Conciliado</Chip>}
                    <span className="text-xs text-tinta-suave">{p.numero}</span>
                  </li>
                ))}
              </ul>
            )}
            {g.estado === 'vigente' && g.saldo > 0 && <IrAPagar gasto={g} />}
          </Seccion>
          {g.proveedorId && <CargasDeLaFactura gasto={g} />}
          <TrazaContable origen="gasto" id={g.id} />
        </>
      )}
    </div>
  );
}

/** Proveedor de la lista, o alta rápida (razón social y RUT). Sin documento: solo un nombre. */
// Migración 280: también lo usa la cotización de una compra
export function ElegirProveedor({
  proveedores,
  valor,
  texto,
  obligatorio,
  onCambiar,
}: {
  proveedores: { id: number; nombre: string; rut: string | null }[];
  valor: number | null;
  texto: string;
  obligatorio: boolean;
  onCambiar: (id: number | null, texto: string) => void;
}) {
  const [nuevo, setNuevo] = useState(false);
  const [razon, setRazon] = useState('');
  const [rut, setRut] = useState('');
  const crear = useGuardarProveedorRapido();
  const envio = useEnvio();
  if (nuevo) {
    return (
      <div className="space-y-2 rounded-lg border border-borde p-3 sm:col-span-2 lg:col-span-3">
        <p className="text-sm font-medium text-tinta">Nuevo proveedor</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Campo label="Razón social">
            <input value={razon} maxLength={200} onChange={(e) => setRazon(e.target.value)} />
          </Campo>
          <Campo label="RUT" ayuda="Con guion: 76.123.456-7">
            <input value={rut} maxLength={20} onChange={(e) => setRut(e.target.value)} />
          </Campo>
        </div>
        <ErrorBase error={envio.error} />
        <div className="flex gap-2">
          <button
            type="button"
            className={BOTON_PRIMARIO}
            disabled={crear.isPending}
            onClick={() =>
              void envio.enviar(
                crear.mutateAsync({ razonSocial: razon, rut }).then((r) => {
                  if (r.ok) {
                    onCambiar(r.data, '');
                    setNuevo(false);
                  }
                  return r;
                }),
                () => undefined,
              )
            }
          >
            Agregar
          </button>
          <button type="button" className={BOTON_SECUNDARIO} onClick={() => setNuevo(false)}>
            Cancelar
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Campo label={obligatorio ? 'Proveedor' : 'Proveedor (opcional)'}>
        <select value={valor ?? ''} onChange={(e) => onCambiar(e.target.value ? Number(e.target.value) : null, '')}>
          <option value="">{obligatorio ? 'Elegí…' : '— Sin proveedor de la lista —'}</option>
          {proveedores.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
              {p.rut ? ` (${p.rut})` : ''}
            </option>
          ))}
        </select>
      </Campo>
      {!valor && !obligatorio && (
        <input
          className="h-9 w-full rounded-md border border-borde bg-panel px-3 text-sm"
          placeholder="O escribí a quién (ej.: ferretería del barrio)"
          value={texto}
          maxLength={150}
          onChange={(e) => onCambiar(null, e.target.value)}
          aria-label="A quién se le pagó"
        />
      )}
      <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-marca hover:underline" onClick={() => setNuevo(true)}>
        <Plus className="size-3.5" /> Nuevo proveedor
      </button>
    </div>
  );
}

/**
 * 20/11/2026 (plan de simplificación, cambio 3): el pago se registra en un solo lugar, Cobros y pagos › Por pagar. Con
 * proveedor, abre su cuenta con «Pagar» listo (orden de pago: cancela primero las facturas más viejas) y ofrece pagar
 * solo esta factura; sin proveedor (sueldos, gastos sin documento), abre su fila en Facturas por vencimiento.
 */
function IrAPagar({ gasto: g }: { gasto: Gasto }) {
  const puede = useCan('finanzas.cobros_pagos:editar');
  const conCuenta = useBaseTiene(281);
  if (!puede) return null;
  const soloEsta = `/analisis/cobros-pagos?ver=pagar&facturas=1&gasto=${g.id}`;
  if (!g.proveedorId || !conCuenta)
    return (
      <Link href={soloEsta} className={cn(BOTON_PRIMARIO, 'mt-3')}>
        Pagar en Por pagar →
      </Link>
    );
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <Link href={`/analisis/cobros-pagos?ver=pagar&proveedor=${g.proveedorId}&moneda=${g.moneda}&pagar=1`} className={BOTON_PRIMARIO}>
        Pagar en Por pagar →
      </Link>
      <span className="text-sm text-tinta-suave">
        Cancela primero las facturas más viejas del proveedor.{' '}
        <Link href={soloEsta} className="font-medium text-marca hover:underline">
          Pagar solo esta factura
        </Link>
      </span>
    </div>
  );
}

/** Registrar un pago del gasto desde un banco o caja: solo en Por pagar, «Pagar solo esta factura». */
export function PagarGasto({ gastoId, moneda, saldo, onListo }: { gastoId: number; moneda: string; saldo: number; onListo?: () => void }) {
  const { zonaHoraria } = useSesion();
  const puede = useCan('finanzas.cobros_pagos:editar');
  const { data: cuentas } = useCuentasDinero(puede);
  const pagar = useRegistrarMovimiento();
  const pagarRecargos = usePagarConRecargos();
  const envio = useEnvio();
  const [conRecargos, setConRecargos] = useState(false);
  const [mora, setMora] = useState('');
  const [cobranza, setCobranza] = useState('');
  const [otros, setOtros] = useState('');
  const [otrosDetalle, setOtrosDetalle] = useState('');
  const activas = (cuentas ?? []).filter((c) => c.activa);
  const [cuenta, setCuenta] = useState<number | null>(null);
  const [f, setF] = useState(hoyEnZona(zonaHoraria) as string);
  const [monto, setMonto] = useState(String(saldo));
  const [montoDoc, setMontoDoc] = useState('');
  useEffect(() => {
    if (cuenta === null && activas.length > 0) setCuenta((activas.find((c) => c.moneda === moneda) ?? activas[0])!.id);
  }, [activas, cuenta, moneda]);
  if (!puede) return null;
  if (activas.length === 0)
    return (
      <p className="mt-3 text-sm text-tinta-suave">
        Para registrar pagos, primero cargá un banco o caja en{' '}
        <Link href="/conciliacion" className="font-medium text-marca underline">
          Bancos
        </Link>
        .
      </p>
    );
  const cd = activas.find((c) => c.id === cuenta);
  const otraMoneda = cd && cd.moneda !== moneda;
  // «1.234.567», «1234567» o «1234567,5» → número; lo que quedaría pendiente si se paga menos que el saldo
  const aNumero = (v: string) => Number(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  const pagado = monto.trim() === '' ? null : aNumero(monto);
  // 31/12/2026: la cuota y sus recargos salen en un solo pago; se muestra el total para compararlo con el banco
  const recargos = [mora, cobranza, otros].reduce((t, v) => t + (aNumero(v) || 0), 0);
  const resto = pagado !== null && Number.isFinite(pagado) && pagado > 0 ? Math.round((saldo - pagado) * 100) / 100 : null;
  return (
    <div className={cn(TARJETA, 'mt-3 space-y-3 bg-fondo/40 p-3')}>
      <p className="text-sm font-medium text-tinta">Registrar un pago</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo label="Desde">
          <select value={cuenta ?? ''} onChange={(e) => setCuenta(Number(e.target.value))}>
            {activas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.moneda})
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Fecha">
          <input type="date" value={f} onChange={(e) => setF(e.target.value)} />
        </Campo>
        <AvisoCartola cuentaId={cuenta} fecha={f} />
        <Campo label={`Monto pagado${cd ? ` (${cd.moneda})` : ''}`} ayuda={`Falta pagar ${dinero(saldo, moneda)}. Si se paga una parte, escribí solo esa parte.`}>
          <input inputMode="decimal" data-miles value={monto} onChange={(e) => setMonto(e.target.value)} />
        </Campo>
        {otraMoneda && (
          <Campo label={`Cuánto cancela (${moneda})`} ayuda="Vacío = se calcula con el tipo de cambio del día.">
            <input inputMode="decimal" data-miles value={montoDoc} onChange={(e) => setMontoDoc(e.target.value)} />
          </Campo>
        )}
      </div>
      {/* Pago parcial: la base lo acepta; acá se avisa cuánto queda pendiente */}
      {!otraMoneda && resto !== null && resto > 0 && (
        <p className="rounded-md bg-alerta-suave px-3 py-2 text-sm text-alerta">
          Pago parcial: después de este pago quedan <strong>{dinero(resto, moneda)}</strong> por pagar. El gasto sigue en «por pagar» hasta completarlo.
        </p>
      )}
      {/* Recargos por atraso: cada uno queda como un gasto aparte, unido a este y pagado el mismo día */}
      <label className="flex items-center gap-2 text-sm text-tinta">
        <input type="checkbox" className="size-4 accent-marca" checked={conRecargos} onChange={(e) => setConRecargos(e.target.checked)} />
        Se pagó con atraso: cargar interés por mora, gastos de cobranza u otros recargos
      </label>
      {conRecargos && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Campo label={`Interés por mora (${moneda})`}>
            <input inputMode="decimal" data-miles value={mora} onChange={(e) => setMora(e.target.value)} />
          </Campo>
          <Campo label={`Gastos de cobranza (${moneda})`}>
            <input inputMode="decimal" data-miles value={cobranza} onChange={(e) => setCobranza(e.target.value)} />
          </Campo>
          <Campo label={`Otros recargos (${moneda})`}>
            <input inputMode="decimal" data-miles value={otros} onChange={(e) => setOtros(e.target.value)} />
          </Campo>
          <Campo label="De qué son los otros">
            <input value={otrosDetalle} maxLength={120} onChange={(e) => setOtrosDetalle(e.target.value)} />
          </Campo>
        </div>
      )}
      {conRecargos && (
        <p className="text-sm text-tinta-suave">
          En «Monto pagado» va solo la cuota. Los recargos se suman y se registra un solo pago
          {pagado && recargos > 0 && !otraMoneda ? (
            <>
              {' '}
              de <strong className="text-tinta">{dinero(pagado + recargos, moneda)}</strong>
            </>
          ) : null}
          .
        </p>
      )}
      <ErrorBase error={envio.error} />
      <button
        type="button"
        className={BOTON_PRIMARIO}
        disabled={pagar.isPending || pagarRecargos.isPending}
        onClick={() =>
          void envio.enviar(
            conRecargos
              ? pagarRecargos.mutateAsync({
                  gastoId,
                  fecha: f,
                  cuentaDineroId: cuenta ?? 0,
                  monto,
                  montoDocumento: otraMoneda ? montoDoc : null,
                  mora: mora || null,
                  cobranza: cobranza || null,
                  otros: otros || null,
                  otrosDetalle: otrosDetalle.trim() || null,
                })
              : pagar.mutateAsync({
              tipo: 'pago',
              fecha: f,
              cuentaDineroId: cuenta ?? 0,
              monto,
              gastoId,
              facturaId: null,
              cuentaId: null,
              destinoId: null,
              montoDestino: null,
              montoDocumento: otraMoneda ? montoDoc : null,
              descripcion: null,
            }),
            () => onListo?.(),
          )
        }
      >
        {pagar.isPending && <LoaderCircle className="size-4 animate-spin" />} Registrar el pago
      </button>
    </div>
  );
}

/**
 * Migración 417 · Al cargar la factura de combustible se tildan los remitos que entran en ella (las cargas en cuenta
 * corriente de ese proveedor que todavía no tienen factura). Se guardan junto con la factura; la base controla que sean
 * del proveedor y que no estén en otra factura. El listado en PDF de la estación se puede leer después, en la ficha.
 */
function RemitosDeLaFacturaNueva({
  proveedorId,
  moneda,
  esCombustible,
  elegidos,
  onCambiar,
  etiquetaMonto,
  monto,
  onMonto,
  onLitros,
}: {
  proveedorId: number;
  moneda: string;
  esCombustible: boolean;
  elegidos: number[];
  onCambiar: (ids: number[]) => void;
  /** «Total de la factura», «Neto de la factura»…: el campo del formulario que se completa con los remitos. */
  etiquetaMonto: string;
  /** Lo que dice ese campo del formulario (texto, con puntos de miles). */
  monto: string;
  onMonto: (v: string) => void;
  onLitros: (litros: number) => void;
}) {
  const { data, isLoading } = useCargasPorFacturar(proveedorId, null);
  // Cómo se completa el monto: con lo de los remitos (hasta que se escriba otra cosa), por precio por litro o por total
  const [modo, setModo] = useState<'remitos' | 'precio' | 'total'>('remitos');
  const [precioTexto, setPrecioTexto] = useState('');
  const tildados = (data ?? []).filter((c) => c.moneda === moneda && elegidos.includes(c.id));
  const litros = tildados.reduce((s, c) => s + c.litros, 0);
  const suma = tildados.reduce((s, c) => s + c.importe, 0);
  // Al tildar o destildar: con «remitos», el monto es la suma; con precio por litro, litros × precio; con total, queda
  useEffect(() => {
    onLitros(litros);
    if (elegidos.length === 0) return;
    if (modo === 'remitos') onMonto(formatearNumero(suma, 2));
    else if (modo === 'precio') {
      const p = leerNumero(precioTexto);
      if (p !== null) onMonto(formatearNumero(Math.round(litros * p * 100) / 100, 2));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambian los remitos tildados
  }, [litros, suma, elegidos.length]);
  if (isLoading) return null;
  const todas: CargaCombustible[] = data ?? [];
  const lista = todas.filter((c) => c.moneda === moneda);
  const otraMoneda = todas.length - lista.length;
  if (lista.length === 0) {
    if (!esCombustible && otraMoneda === 0) return null;
    return (
      <p className="rounded-lg border border-borde p-3 text-sm text-tinta-suave">
        {otraMoneda > 0
          ? `Este proveedor tiene ${otraMoneda} ${otraMoneda === 1 ? 'remito' : 'remitos'} sin factura en otra moneda: elegí la moneda de la factura para verlos.`
          : 'Este proveedor no tiene remitos sin factura. Los remitos aparecen acá si la carga se registró en cuenta corriente y la estación tiene a este proveedor (Configuración › Estaciones de servicio).'}
      </p>
    );
  }
  const montoFactura = leerNumero(monto);
  // Precio por litro que resulta del monto de la factura (o el que se escribió)
  const precioFactura = modo === 'precio' ? leerNumero(precioTexto) : montoFactura !== null && litros > 0 ? montoFactura / litros : null;
  const diferencia = montoFactura !== null ? montoFactura - suma : null;
  const alternar = (id: number) => onCambiar(elegidos.includes(id) ? elegidos.filter((x) => x !== id) : [...elegidos, id]);
  return (
    <div className="space-y-2 rounded-lg border border-borde p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-tinta">Remitos que entran en esta factura</p>
        <span className="flex gap-3 text-xs">
          {elegidos.length < lista.length && (
            <button type="button" className="text-marca hover:underline" onClick={() => onCambiar(lista.map((c) => c.id))}>
              Tildar todos ({lista.length})
            </button>
          )}
          {elegidos.length > 0 && (
            <button type="button" className="text-tinta-suave hover:underline" onClick={() => onCambiar([])}>
              Destildar todos
            </button>
          )}
        </span>
      </div>
      <p className="text-xs text-tinta-suave">Son las cargas en cuenta corriente de este proveedor que todavía no tienen factura. Tildá las que vienen en esta.</p>
      <div className="max-h-72 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-panel text-xs text-tinta-suave">
            <tr>
              <th className="w-8 py-1" />
              <th className="py-1 text-left font-medium">Fecha</th>
              <th className="py-1 text-left font-medium">Camión</th>
              <th className="py-1 text-left font-medium">Remito</th>
              <th className="py-1 text-right font-medium">Litros</th>
              <th className="py-1 text-right font-medium">Importe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde tabular-nums">
            {lista.map((c) => (
              <tr key={c.id} className={cn('cursor-pointer hover:bg-hover', elegidos.includes(c.id) && 'bg-marca-suave/40')} onClick={() => alternar(c.id)}>
                <td className="py-1" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    className="size-4 accent-marca"
                    checked={elegidos.includes(c.id)}
                    aria-label={`Remito del ${fecha(c.fecha)}`}
                    onChange={() => alternar(c.id)}
                  />
                </td>
                <td className="py-1">{fecha(c.fecha)}</td>
                <td className="py-1">{c.camion ?? '—'}</td>
                <td className="py-1">{c.guia ?? '—'}</td>
                <td className="py-1 text-right">{formatearNumero(c.litros, 2)}</td>
                <td className="py-1 text-right">{dinero(c.importe, c.moneda)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Subtotal de lo tildado: litros, importe de los remitos y precio promedio */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-md bg-fondo px-3 py-2 text-sm tabular-nums">
        <span>
          {elegidos.length} {elegidos.length === 1 ? 'remito tildado' : 'remitos tildados'}
        </span>
        <span>
          Litros <strong>{formatearNumero(litros, 2)}</strong>
        </span>
        <span>
          Según los remitos <strong>{dinero(suma, moneda)}</strong>
        </span>
        {litros > 0 && <span className="text-tinta-suave">{dinero(suma / litros, moneda)} por litro en promedio</span>}
      </div>
      {elegidos.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-tinta-suave">
            Si la factura viene con otro precio (redondeo, aumento), escribí el precio por litro o el total de la factura: el otro se calcula solo. En la cuenta
            corriente manda la factura.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo label={`Precio por litro (${moneda})`}>
              <input
                inputMode="decimal"
                value={modo === 'precio' ? precioTexto : precioFactura !== null ? formatearNumero(precioFactura, 4) : ''}
                onChange={(e) => {
                  setModo('precio');
                  setPrecioTexto(e.target.value);
                  const p = leerNumero(e.target.value);
                  if (p !== null) onMonto(formatearNumero(Math.round(litros * p * 100) / 100, 2));
                }}
              />
            </Campo>
            <Campo label={`${etiquetaMonto} (${moneda})`} ayuda="Es el mismo monto de arriba.">
              <input
                inputMode="decimal"
                data-miles
                value={monto}
                onChange={(e) => {
                  setModo('total');
                  onMonto(e.target.value);
                }}
              />
            </Campo>
            <div className="flex flex-wrap items-end gap-2 pb-1 text-sm">
              {diferencia !== null && Math.abs(diferencia) >= 0.01 ? (
                <span className={cn('tabular-nums', diferencia > 0 ? 'text-alerta' : 'text-exito')}>
                  La factura es {dinero(Math.abs(diferencia), moneda)} {diferencia > 0 ? 'más' : 'menos'} que los remitos
                </span>
              ) : (
                <span className="text-tinta-suave">Igual a los remitos</span>
              )}
              {modo !== 'remitos' && (
                <button
                  type="button"
                  className="text-xs text-marca hover:underline"
                  onClick={() => {
                    setModo('remitos');
                    setPrecioTexto('');
                    onMonto(formatearNumero(suma, 2));
                  }}
                >
                  Usar lo de los remitos
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <p className="text-xs text-tinta-suave">Los remitos tildados se guardan junto con la factura.</p>
    </div>
  );
}

/** Un número escrito como en Argentina («9.945.588,88» o «1520,5»); null si está vacío o no se entiende. */
function leerNumero(t: string): number | null {
  const r = numeroOpc.safeParse(t);
  return r.success && r.data !== null ? r.data : null;
}

/** Cargas de combustible (guías) que cubre esta factura del proveedor (migración 74). */
function CargasDeLaFactura({ gasto: g }: { gasto: Gasto }) {
  const puede = useCan('finanzas.gastos:editar');
  const { data } = useCargasPorFacturar(g.proveedorId, g.id);
  const vincular = useVincularCargas();
  const envio = useEnvio();
  const [marcadas, setMarcadas] = useState<Set<number> | null>(null);
  const lista = data ?? [];
  if (lista.length === 0 && g.cargas.length === 0) return null;
  const actuales = marcadas ?? new Set(lista.filter((c) => c.enEsta).map((c) => c.id));
  const suma = lista.filter((c) => actuales.has(c.id)).reduce((s, c) => s + c.clp, 0);
  const editable = puede && g.estado === 'vigente';
  return (
    <Seccion titulo="Cargas de combustible que cubre esta factura">
      <p className="text-sm text-tinta-suave">
        Son las cargas en cuenta corriente o con tarjeta de este proveedor que todavía no tienen factura. Marcá las que vienen en esta factura (las
        guías): así el combustible queda contado una sola vez y la diferencia (IVA, ajustes de precio) se ve sola.
      </p>
      {editable && <ListadoDeRemitos gasto={g} onMarcar={(ids) => setMarcadas(new Set(ids))} />}
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-panel text-xs text-tinta-suave">
            <tr>
              <th className="w-8 py-1" />
              <th className="py-1 text-left font-medium">Fecha</th>
              <th className="py-1 text-left font-medium">Camión</th>
              <th className="py-1 text-left font-medium">Guía</th>
              <th className="py-1 text-right font-medium">Litros</th>
              <th className="py-1 text-right font-medium">Importe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde tabular-nums">
            {lista.map((c) => (
              <tr key={c.id}>
                <td className="py-1">
                  <input
                    type="checkbox"
                    className="size-4 accent-marca"
                    disabled={!editable}
                    checked={actuales.has(c.id)}
                    aria-label={`Carga del ${fecha(c.fecha)}`}
                    onChange={(e) => {
                      const n = new Set(actuales);
                      if (e.target.checked) n.add(c.id);
                      else n.delete(c.id);
                      setMarcadas(n);
                    }}
                  />
                </td>
                <td className="py-1">{fecha(c.fecha)}</td>
                <td className="py-1">{c.camion ?? '—'}</td>
                <td className="py-1">{c.guia ?? '—'}</td>
                <td className="py-1 text-right">{formatearNumero(c.litros, 2)}</td>
                <td className="py-1 text-right">{dinero(c.clp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm">
        Marcadas: <span className="font-semibold tabular-nums">{dinero(suma)}</span> · Factura: <span className="font-semibold tabular-nums">{dinero(g.totalClp)}</span>
        {actuales.size > 0 && Math.abs(g.totalClp - suma) >= 1 && (
          <span className="text-tinta-suave"> · diferencia {dinero(g.totalClp - suma)} (IVA y ajustes)</span>
        )}
      </p>
      <ErrorBase error={envio.error} />
      {editable && marcadas && (
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={vincular.isPending}
          onClick={() => void envio.enviar(vincular.mutateAsync({ gastoId: g.id, cargas: [...actuales] }), () => setMarcadas(null))}
        >
          {vincular.isPending && <LoaderCircle className="size-4 animate-spin" />} Guardar las cargas de la factura
        </button>
      )}
    </Seccion>
  );
}

const soloDigitos = (s: string | null) => (s ?? '').replace(/\D/g, '').replace(/^0+/, '');

/**
 * Migración 365 · La estación factura eligiendo remitos y manda el «Listado de facturación de remitos» (PDF). Se lee el
 * PDF, la base busca la carga de cada remito (por número; si no, por fecha y litros o importe) y se marcan solas.
 * Las diferencias se muestran y la persona decide: guarda con «Guardar las cargas de la factura».
 */
function ListadoDeRemitos({ gasto: g, onMarcar }: { gasto: Gasto; onMarcar: (cargas: number[]) => void }) {
  const cruzar = useCruzarRemitos();
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listado, setListado] = useState<ListadoRemitos | null>(null);
  const [cruce, setCruce] = useState<CruceRemitos | null>(null);

  const leer = async (archivo: File) => {
    setError(null);
    setListado(null);
    setCruce(null);
    setLeyendo(true);
    try {
      const l = leerListadoRemitos(renglonesPdf(await textosPdf(archivo)));
      if (l.remitos.length === 0) {
        setError('No se encontraron remitos en el PDF. Tiene que ser el «Listado de facturación de remitos» de la estación.');
        return;
      }
      setListado(l);
      const c = await cruzar.mutateAsync({ gastoId: g.id, remitos: l.remitos });
      setCruce(c);
      onMarcar(c.remitos.filter((r) => r.cargaId !== null && r.otraFactura === null).map((r) => r.cargaId as number));
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(/fn_cruzar_remitos/.test(m) ? 'Falta correr la migración 365 en la base.' : `No se pudo leer el listado: ${m}`);
    } finally {
      setLeyendo(false);
    }
  };

  const encontrados = cruce?.remitos.filter((r) => r.cargaId !== null && r.otraFactura === null) ?? [];
  const faltan = cruce?.remitos.filter((r) => r.cargaId === null) ?? [];
  const enOtra = cruce?.remitos.filter((r) => r.otraFactura !== null) ?? [];
  const totalListado = listado?.remitos.reduce((s, r) => s + r.total, 0) ?? 0;
  const totalCargas = encontrados.reduce((s, r) => s + (r.cargaImporte ?? 0), 0);
  const otroNumero = listado?.comprobante && g.numeroDocumento && !soloDigitos(listado.comprobante).endsWith(soloDigitos(g.numeroDocumento));
  const otroTotal = listado?.total !== null && listado?.total !== undefined && Math.abs(listado.total - g.total) > 1;

  return (
    <div className="space-y-2 rounded-lg border border-borde bg-hover/40 p-3">
      <label className={cn(BOTON_SECUNDARIO, 'cursor-pointer', (leyendo || cruzar.isPending) && 'pointer-events-none opacity-60')}>
        {leyendo ? <LoaderCircle className="size-4 animate-spin" /> : <FileText className="size-4" />} Leer el listado de remitos de la estación (PDF)
        <input
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            const a = e.target.files?.[0];
            e.target.value = '';
            if (a) void leer(a);
          }}
        />
      </label>
      {error && <p className="text-sm text-error">{error}</p>}
      {listado && cruce && (
        <div className="space-y-2 text-sm">
          <p className="text-tinta">
            Listado {listado.comprobante ?? 's/n'} del {fecha(listado.fecha)}: {cruce.remitos.length} remitos ({listado.remitos.length} renglones) por{' '}
            <strong>{dinero(totalListado, g.moneda)}</strong>. Se marcaron <strong>{encontrados.length}</strong> cargas por {dinero(totalCargas, g.moneda)}
            {Math.abs(totalListado - totalCargas) >= 0.01 && <> (diferencia {dinero(totalListado - totalCargas, g.moneda)})</>}. Revisá y tocá «Guardar las cargas de la factura».
          </p>
          {otroNumero && <p className="text-alerta">El listado es de la factura {listado.comprobante} y este gasto dice {g.numeroDocumento}.</p>}
          {otroTotal && (
            <p className="text-alerta">
              El listado suma {dinero(listado.total, g.moneda)} y el gasto es de {dinero(g.total, g.moneda)}.
            </p>
          )}
          {faltan.length > 0 && (
            <p className="text-error">
              No están en el sistema: {faltan.map((r) => `${r.numero} (${fecha(r.fecha)}, ${formatearNumero(r.litros, 2)} L)`).join(' · ')}. Registrá esas cargas o
              reclamale a la estación.
            </p>
          )}
          {enOtra.length > 0 && (
            <p className="text-alerta">Ya están en otra factura (no se marcaron): {enOtra.map((r) => `${r.numero} en ${r.otraFactura}`).join(' · ')}.</p>
          )}
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-panel text-tinta-suave">
                <tr>
                  <th className="py-1 text-left font-medium">Remito</th>
                  <th className="py-1 text-left font-medium">Fecha</th>
                  <th className="py-1 text-right font-medium">Litros</th>
                  <th className="py-1 text-right font-medium">Importe</th>
                  <th className="py-1 text-left font-medium">Carga</th>
                  <th className="py-1 text-right font-medium">Diferencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde tabular-nums">
                {cruce.remitos.map((r) => (
                  <tr key={r.numero}>
                    <td className="py-1">
                      {r.numero}
                      {r.renglones > 1 && <span className="text-tinta-suave"> ({r.renglones} renglones)</span>}
                    </td>
                    <td className="py-1">{fecha(r.fecha)}</td>
                    <td className="py-1 text-right">{formatearNumero(r.litros, 2)}</td>
                    <td className="py-1 text-right">{dinero(r.total, g.moneda)}</td>
                    <td className="py-1">
                      {r.cargaId === null ? (
                        <span className="text-error">No está</span>
                      ) : (
                        <>
                          #{r.cargaId} · {r.patente ?? '—'}
                          <span className="text-tinta-suave">
                            {' '}
                            · {r.como === 'numero' ? 'por número' : r.como === 'litros' ? 'por fecha y litros' : 'por fecha e importe'}
                          </span>
                          {r.otraFactura && <span className="text-alerta"> · ya en {r.otraFactura}</span>}
                        </>
                      )}
                    </td>
                    <td className={cn('py-1 text-right', r.difImporte !== null && Math.abs(r.difImporte) >= 10 && 'font-semibold text-alerta')}>
                      {r.difImporte === null
                        ? '—'
                        : Math.abs(r.difImporte) < 0.01 && Math.abs(r.difLitros ?? 0) < 0.01
                          ? 'coincide'
                          : `${r.difLitros ? `${formatearNumero(r.difLitros, 2)} L · ` : ''}${dinero(r.difImporte, g.moneda)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cruce.sinRemito.length > 0 && (
            <p className="text-tinta-suave">
              Cargas sin factura de esas fechas que el listado no trae (van en otra factura):{' '}
              {cruce.sinRemito.map((c) => `#${c.cargaId} ${c.patente ?? ''} ${fecha(c.fecha)} ${formatearNumero(c.litros, 2)} L`).join(' · ')}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
