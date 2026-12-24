'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Fuel, LoaderCircle, Send } from 'lucide-react';
import { useSesion } from '@/modules/core/session/session-provider';
import { usePedirCargaCamion } from '@/modules/telemetria/queries/hooks';
import { cn } from '@/shared/lib/cn';
import { formatearNumero } from '@/shared/lib/numeros';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { NuevaOrden, type DatosFormularioOrden } from './ordenes-carga';

/**
 * Migración 503 · Solicitar una carga para cualquier camión, tenga o no viaje y chofer. Antes solo se pedía desde
 * Seguimiento de viajes (atada a un viaje en curso). Usa el mismo formulario de la orden; la solicitud queda pendiente
 * arriba de Órdenes de carga y la aprueba quien tiene «Autoriza cargas», que elige el chofer si el camión no tiene.
 */

/** Piden los mismos que en Seguimiento de viajes: Telemetría (Analista de control) y TI. La base lo vuelve a controlar. */
export function usePuedePedirCarga(): boolean {
  const { rolesApp } = useSesion();
  return rolesApp.some((r) => r === 'analista_control' || r === 'ti');
}

const aNumero = (s: string): number | null => {
  const v = s.trim() === '' ? null : Number(s.replace(/\./g, '').replace(',', '.'));
  return v !== null && Number.isFinite(v) ? v : null;
};

export function SolicitarCarga({ camionFijo, onCerrar }: { camionFijo?: number; onCerrar: () => void }) {
  const [enviada, setEnviada] = useState<{ sinChofer: boolean; sinViaje: boolean } | null>(null);
  if (enviada) {
    return (
      <div className="space-y-2 rounded-lg border-2 border-exito p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-exito">
          <CheckCircle2 className="size-5" /> Solicitud enviada
        </p>
        <p className="text-tinta">
          Queda pendiente arriba de Órdenes de carga y le llegó el aviso a quien autoriza cargas.
          {enviada.sinChofer && ' El camión no tiene chofer: lo elige quien la aprueba.'}
        </p>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    );
  }
  return (
    <NuevaOrden
      onCerrar={onCerrar}
      {...(camionFijo ? { camionFijo } : {})}
      titulo="Solicitar carga"
      sinChofer
      pie={(f) => <Pie f={f} onListo={setEnviada} />}
    />
  );
}

function Pie({ f, onListo }: { f: DatosFormularioOrden; onListo: (r: { sinChofer: boolean; sinViaje: boolean }) => void }) {
  const pedir = usePedirCargaCamion();
  const [litrosTxt, setLitrosTxt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Los litros aproximados: los que calcula el formulario, salvo que se escriban a mano
  const texto = litrosTxt ?? (f.aproximadoL !== null ? String(Math.round(f.aproximadoL)) : '');
  const litros = aNumero(texto);
  const listo = f.listo && f.camionId !== null && f.estacionId !== null && f.detalle !== null && litros !== null && litros > 0;

  return (
    <div className="space-y-3">
      <label className="block text-sm">
        <span className="font-medium text-tinta">Litros aproximados a cargar</span>
        <input
          className="mt-1 h-12 w-full rounded-md border border-borde bg-panel px-3 text-base outline-none focus:border-marca sm:w-48"
          inputMode="decimal"
          data-miles
          value={texto}
          onChange={(e) => setLitrosTxt(e.target.value)}
          placeholder="Ej.: 300"
        />
        {f.aproximadoL !== null && litrosTxt === null && (
          <span className="mt-0.5 block text-xs text-tinta-suave">El sistema calcula ≈ {formatearNumero(f.aproximadoL, 0)} L. Podés corregirlo.</span>
        )}
      </label>
      <p className="text-xs text-tinta-suave">
        Es un pedido: queda pendiente arriba de Órdenes de carga y la orden la decide quien tiene «Autoriza cargas». No hace falta que el camión tenga
        viaje ni chofer; si no tiene chofer, lo elige quien aprueba.
      </p>
      {error && <p className="text-sm text-error">{error}</p>}
      <button
        type="button"
        className={cn(BOTON_PRIMARIO, 'h-12 w-full justify-center text-base')}
        disabled={pedir.isPending || !listo}
        onClick={async () => {
          setError(null);
          const r = await pedir.mutateAsync({
            camionId: f.camionId ?? 0,
            estacionId: f.estacionId ?? 0,
            litros: litros ?? 0,
            detalle: { ...(f.detalle ?? { destino: 'tanques' as const }) },
            observacion: f.observacion,
          });
          if (!r.ok) setError(r.error.mensaje);
          else onListo(r.data);
        }}
      >
        {pedir.isPending ? <LoaderCircle className="size-5 animate-spin" /> : <Send className="size-5" />} Enviar la solicitud
      </button>
    </div>
  );
}

/**
 * Atajo desde la Pizarra y el Mapa: abre «Solicitar carga» con ese camión ya elegido. Solo lo ve quien puede pedir.
 * Sin precarga (prefetch) para no gastar procesamiento.
 */
export function EnlaceSolicitarCarga({ camionId, className, conTexto = false }: { camionId: number; className?: string; conTexto?: boolean }) {
  const puede = usePuedePedirCarga();
  if (!puede) return null;
  return (
    <Link
      prefetch={false}
      href={`/combustible/cargas?vista=ordenes&solicitar=${camionId}`}
      title="Solicitar carga de combustible para este camión"
      aria-label="Solicitar carga de combustible"
      className={cn('inline-flex items-center gap-1 text-marca hover:underline', className)}
    >
      <Fuel className="size-3.5" />
      {conTexto && 'Solicitar carga'}
    </Link>
  );
}
