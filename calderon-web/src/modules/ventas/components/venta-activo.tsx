'use client';

import { useState } from 'react';
import { Check, LoaderCircle, Truck, X } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo, ErrorBase } from '@/modules/combustible/components/comun/ui';
import { cn } from '@/shared/lib/cn';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { ETIQUETA_TIPO_ACTIVO, montoFactura, unidadesPorTipo, type ActivosVenta, type VentaActivo, type VentaHecha } from '../domain/venta-activo';
import { useActivosVenta, useAnularVentaActivo, useRegistrarVentaActivo } from '../queries/venta-activo.hooks';

const PAISES = [
  ['CL', 'Chile'],
  ['AR', 'Argentina'],
  ['UY', 'Uruguay'],
  ['BR', 'Brasil'],
  ['PY', 'Paraguay'],
] as const;

/** Botón «Venta de un activo» para el encabezado de Facturación: solo si la base deja vender a este usuario. */
export function BotonVentaActivo({ onClick }: { onClick: () => void }) {
  const { data } = useActivosVenta();
  if (!data?.puede) return null;
  return (
    <button type="button" className={BOTON_SECUNDARIO} onClick={onClick}>
      <Truck className="size-4" /> Venta de un activo
    </button>
  );
}

/**
 * Migración 400 · Venta de un tractor, semirremolque, generador o vehículo. La factura se hace por fuera; acá se registra
 * y queda en Facturación para cobrarla como cualquier otra. La unidad queda dada de baja en Flota.
 */
export function VentaActivoForm({ onCreada, onCerrar }: { onCreada: (facturaId: number) => void; onCerrar: () => void }) {
  const { data } = useActivosVenta();
  if (!data) return null;
  return <Formulario datos={data} onCreada={onCreada} onCerrar={onCerrar} />;
}

function Formulario({ datos, onCreada, onCerrar }: { datos: ActivosVenta; onCreada: (facturaId: number) => void; onCerrar: () => void }) {
  const registrar = useRegistrarVentaActivo();
  const envio = useEnvio();
  const [unidad, setUnidad] = useState('');
  const [comprador, setComprador] = useState('');
  const [nuevo, setNuevo] = useState({ razonSocial: '', identificadorFiscal: '', pais: 'CL' });
  const [fecha, setFecha] = useState(datos.hoy);
  const [vence, setVence] = useState('');
  const [moneda, setMoneda] = useState<'CLP' | 'USD'>('CLP');
  const [precio, setPrecio] = useState('');
  const [iva, setIva] = useState('');
  const [numero, setNumero] = useState('');
  const [obs, setObs] = useState('');
  const [hecha, setHecha] = useState<VentaHecha | null>(null);
  const elegida = datos.unidades.find((u) => `${u.tipo}:${u.id}` === unidad);
  const esNuevo = comprador === 'nuevo';

  if (hecha) {
    return (
      <section role="status" className={cn(TARJETA, 'space-y-2 border-exito/40 p-4 text-sm')}>
        <p className="flex items-start gap-2 text-tinta">
          <Check className="mt-0.5 size-4 shrink-0 text-exito" />
          <span>
            Venta registrada: {hecha.resumen}. Factura {hecha.factura}, por cobrar.
          </span>
        </p>
        {hecha.avisos.map((a) => (
          <p key={a} className="pl-6 text-alerta">
            {a}
          </p>
        ))}
        <div className="flex flex-wrap gap-3 pl-6">
          <button type="button" className={BOTON_PRIMARIO} onClick={() => onCreada(hecha.facturaId)}>
            Ver la factura
          </button>
          <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
            Cerrar
          </button>
        </div>
      </section>
    );
  }

  return (
    <form
      noValidate
      className={cn(TARJETA, 'space-y-3 border-marca/40 p-4')}
      onSubmit={(e) => {
        e.preventDefault();
        envio.setError(null);
        void registrar
          .mutateAsync({
            tipo: elegida?.tipo ?? ('' as never),
            unidadId: elegida?.id ?? 0,
            clienteId: !esNuevo && comprador ? Number(comprador) : null,
            compradorNuevo: esNuevo ? nuevo : null,
            fecha,
            vence: vence || null,
            moneda,
            precio,
            iva: iva || null,
            numeroFiscal: numero,
            observacion: obs,
          })
          .then((r) => (r.ok ? setHecha(r.data) : envio.setError(r.error)));
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-tinta">Venta de un activo</h2>
          <p className="text-sm text-tinta-suave">
            Tractor, semirremolque, generador o camioneta. La factura se hace por fuera; acá queda registrada para cobrarla como cualquier otra. La unidad
            queda dada de baja en Flota.
          </p>
        </div>
        <button type="button" onClick={onCerrar} className="rounded-md p-1 text-tinta-suave hover:bg-hover" aria-label="Cerrar">
          <X className="size-4" />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Campo label="Qué se vende" error={envio.campo('unidadId') ?? envio.campo('tipo')} ayuda={elegida?.detalle ?? undefined}>
          <select value={unidad} onChange={(e) => setUnidad(e.target.value)}>
            <option value="">Elegí…</option>
            {unidadesPorTipo(datos.unidades).map((g) => (
              <optgroup key={g.tipo} label={ETIQUETA_TIPO_ACTIVO[g.tipo]}>
                {g.unidades.map((u) => (
                  <option key={`${u.tipo}:${u.id}`} value={`${u.tipo}:${u.id}`} disabled={!!u.traba}>
                    {u.nombre}
                    {u.traba ? ` — ${u.traba}` : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Campo>
        <Campo label="Comprador" error={envio.campo('clienteId')}>
          <select value={comprador} onChange={(e) => setComprador(e.target.value)}>
            <option value="">Elegí…</option>
            <option value="nuevo">Comprador nuevo…</option>
            {datos.compradores.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Fecha de la venta" error={envio.campo('fecha')}>
          <input type="date" value={fecha} max={datos.hoy} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
        {esNuevo && (
          <>
            <Campo label="Razón social del comprador" error={envio.campo('compradorNuevo.razonSocial')}>
              <input value={nuevo.razonSocial} maxLength={200} onChange={(e) => setNuevo({ ...nuevo, razonSocial: e.target.value })} />
            </Campo>
            <Campo label="RUT o CUIT" error={envio.campo('compradorNuevo.identificadorFiscal')}>
              <input value={nuevo.identificadorFiscal} maxLength={30} onChange={(e) => setNuevo({ ...nuevo, identificadorFiscal: e.target.value })} />
            </Campo>
            <Campo label="País">
              <select value={nuevo.pais} onChange={(e) => setNuevo({ ...nuevo, pais: e.target.value })}>
                {PAISES.map(([c, n]) => (
                  <option key={c} value={c}>
                    {n}
                  </option>
                ))}
              </select>
            </Campo>
          </>
        )}
        <Campo label="Moneda">
          <select value={moneda} onChange={(e) => setMoneda(e.target.value as 'CLP' | 'USD')}>
            <option value="CLP">Pesos chilenos (CLP)</option>
            <option value="USD">Dólares (USD)</option>
          </select>
        </Campo>
        <Campo label={`Total de la factura (${moneda})`} error={envio.campo('precio')}>
          <input inputMode="decimal" data-miles value={precio} placeholder={moneda === 'CLP' ? 'Ej.: 45.000.000' : 'Ej.: 48.000'} onChange={(e) => setPrecio(e.target.value)} />
        </Campo>
        <Campo label={`IVA de la factura (${moneda}, si lleva)`} error={envio.campo('iva')} ayuda="Dejalo vacío si la factura no lleva IVA.">
          <input inputMode="decimal" data-miles value={iva} onChange={(e) => setIva(e.target.value)} />
        </Campo>
        <Campo label="N° de la factura (si ya lo tenés)" error={envio.campo('numeroFiscal')}>
          <input value={numero} maxLength={40} placeholder="Se puede cargar después" onChange={(e) => setNumero(e.target.value)} />
        </Campo>
        <Campo label="Se cobra el" error={envio.campo('vence')} ayuda="Si se deja vacío, el mismo día de la venta.">
          <input type="date" value={vence} min={fecha} onChange={(e) => setVence(e.target.value)} />
        </Campo>
        <Campo label="Observación (opcional)" error={envio.campo('observacion')}>
          <input value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} />
        </Campo>
      </div>
      {elegida?.conCompra && (
        <p className="text-xs text-tinta-suave">
          Esta unidad se cargó en «Compra de vehículos con documentos»: sale del activo con su depreciación y la diferencia queda como resultado de la
          venta. Los documentos que falten pagar siguen en Por pagar.
        </p>
      )}
      <ErrorBase error={envio.error} />
      <button type="submit" className={BOTON_PRIMARIO} disabled={registrar.isPending}>
        {registrar.isPending && <LoaderCircle className="size-4 animate-spin" />} Registrar la venta
      </button>
    </form>
  );
}

/** En la ficha de la factura: qué se vendió y «Anular la venta» (la factura de una venta no se anula suelta). */
export function VentaEnFactura({ venta, sinCobros }: { venta: VentaActivo; sinCobros: boolean }) {
  const { data } = useActivosVenta();
  const anular = useAnularVentaActivo();
  const envio = useEnvio();
  return (
    <div className="space-y-2 rounded-lg border border-borde bg-fondo/40 p-3 text-sm">
      <p className="text-tinta">
        <Truck className="mr-1 inline size-4 text-tinta-suave" /> Venta de {venta.unidad} a {venta.comprador} · {montoFactura(venta.precio, venta.moneda)}
        {venta.iva > 0 && ` (IVA ${montoFactura(venta.iva, venta.moneda)})`}
        {venta.estado === 'anulada' && ` · anulada: ${venta.motivo ?? ''}`}
      </p>
      {venta.estado === 'vigente' && data?.puede && sinCobros && (
        <AccionConMotivo
          etiqueta="Anular la venta"
          icono={<X className="size-4" />}
          titulo="Anular la venta"
          explicacion="Se anula la factura y la unidad vuelve a Flota como estaba."
          ocupado={anular.isPending}
          error={envio.error}
          onConfirmar={async (motivo) => {
            envio.setError(null);
            const r = await anular.mutateAsync({ id: venta.id, motivo });
            if (!r.ok) envio.setError(r.error);
            return r.ok;
          }}
        />
      )}
      {venta.estado === 'vigente' && !sinCobros && <p className="text-xs text-tinta-suave">Ya tiene cobros: para anular la venta, primero anulá los cobros.</p>}
    </div>
  );
}
