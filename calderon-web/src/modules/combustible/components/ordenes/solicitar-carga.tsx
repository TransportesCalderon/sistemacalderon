'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Forklift, Fuel, LoaderCircle, Send, X } from 'lucide-react';
import { useSesion } from '@/modules/core/session/session-provider';
import { usePedirCargaCamion } from '@/modules/telemetria/queries/hooks';
import { cn } from '@/shared/lib/cn';
import { formatearNumero } from '@/shared/lib/numeros';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { conMayuscula } from '../../domain/orden-bomba.types';
import { useEquiposBase, useSolicitarOrdenBombaEquipo } from '../../queries/orden-bomba.hooks';
import { Litros, NuevaOrden, Opcion, Paso, type DatosFormularioOrden } from './ordenes-carga';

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
  // Migración 511: también se pide la carga de un equipo de la base (autoelevador…), que va por la bomba
  const [para, setPara] = useState<'camion' | 'equipo'>('camion');
  const selector = camionFijo ? null : (
    <div className={cn(TARJETA, 'grid grid-cols-2 gap-2 p-3')}>
      <Opcion activa={para === 'camion'} onClick={() => setPara('camion')} titulo="Un camión" detalle="Orden de carga" />
      <Opcion activa={para === 'equipo'} onClick={() => setPara('equipo')} titulo="Equipo de la base" detalle="Autoelevador u otro, en la bomba" />
    </div>
  );
  if (para === 'equipo')
    return (
      <div className="space-y-3">
        {selector}
        <SolicitarEquipo onCerrar={onCerrar} />
      </div>
    );
  return (
    <div className="space-y-3">
      {selector}
      <SolicitarCamion {...(camionFijo ? { camionFijo } : {})} onCerrar={onCerrar} />
    </div>
  );
}

function SolicitarCamion({ camionFijo, onCerrar }: { camionFijo?: number; onCerrar: () => void }) {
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

/** Migración 511 · Pedir la carga de un equipo de la base en la bomba. Queda «pedida» hasta que la autoricen. */
function SolicitarEquipo({ onCerrar }: { onCerrar: () => void }) {
  const lista = useEquiposBase();
  const pedir = useSolicitarOrdenBombaEquipo();
  const [equipo, setEquipo] = useState('');
  const [modo, setModo] = useState<'llenar' | 'litros' | null>(null);
  const [litros, setLitros] = useState('');
  const [obs, setObs] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<{ numero: string; texto: string } | null>(null);
  const activos = lista.data?.equipos.filter((e) => e.activo) ?? [];
  const e = activos.find((x) => String(x.id) === equipo) ?? null;
  const litrosNum = aNumero(litros);
  const listo = e !== null && modo !== null && (modo !== 'litros' || (litrosNum !== null && litrosNum > 0));

  if (hecha) {
    return (
      <div className="space-y-2 rounded-lg border-2 border-exito p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-exito">
          <CheckCircle2 className="size-5" /> Pedido {hecha.numero} enviado
        </p>
        <p className="text-tinta">{conMayuscula(hecha.texto)} en la bomba. Le llegó el aviso a quien autoriza cargas; cuando la autorice, la base la registra.</p>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    );
  }

  return (
    <div className={cn(TARJETA, 'space-y-5 p-5')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-tinta">Solicitar carga · Equipo de la base</h2>
          <p className="text-sm text-tinta-suave">Se carga en la bomba del transporte. La autoriza quien tiene «Autoriza cargas».</p>
        </div>
        <button type="button" aria-label="Cerrar" className="rounded-full p-1.5 text-tinta-suave hover:bg-hover" onClick={onCerrar}>
          <X className="size-5" />
        </button>
      </div>
      {lista.isPending && <p className="text-sm text-tinta-suave">Leyendo los equipos…</p>}
      {lista.data === null && <p className="text-sm text-alerta">Falta actualizar la base (migración 507).</p>}
      {lista.data && activos.length === 0 && <p className="text-sm text-tinta-suave">No hay equipos dados de alta (Base Mendoza › Equipos de la base).</p>}
      {activos.length > 0 && (
        <Paso numero={1} titulo="Equipo">
          <Campo label="Equipo">
            <select className="h-12 text-base" value={equipo} onChange={(ev) => setEquipo(ev.target.value)}>
              <option value="">Elegí…</option>
              {activos.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nombre} ({x.codigo})
                </option>
              ))}
            </select>
          </Campo>
        </Paso>
      )}
      {e && (
        <Paso numero={2} titulo="¿Cuánto?">
          <div className="grid grid-cols-2 gap-2">
            <Opcion
              activa={modo === 'llenar'}
              onClick={() => setModo('llenar')}
              titulo="Hasta llenar"
              detalle={e.capacidadL !== null ? `≈ ${formatearNumero(e.capacidadL, 0)} L` : 'sin dato'}
            />
            <Opcion activa={modo === 'litros'} onClick={() => setModo('litros')} titulo="Litros" detalle="Una cantidad fija" />
          </div>
          {modo === 'litros' && <Litros valor={litros} onCambiar={setLitros} etiqueta="Litros a cargar" ejemplo="40" />}
        </Paso>
      )}
      {e && (
        <Campo label="Observación (opcional)">
          <input maxLength={500} value={obs} onChange={(ev) => setObs(ev.target.value)} />
        </Campo>
      )}
      {error && <p className="text-sm text-error">{error}</p>}
      {e && (
        <button
          type="button"
          className={cn(BOTON_PRIMARIO, 'h-12 w-full justify-center text-base')}
          disabled={!listo || pedir.isPending}
          onClick={async () => {
            setError(null);
            const r = await pedir.mutateAsync({ equipoId: e.id, modo: modo!, litros: modo === 'litros' ? litrosNum : null, observacion: obs.trim() || null });
            if (!r.ok) setError(r.error.mensaje);
            else setHecha({ numero: r.data.numero, texto: r.data.texto });
          }}
        >
          {pedir.isPending ? <LoaderCircle className="size-5 animate-spin" /> : <Forklift className="size-5" />} Enviar la solicitud
        </button>
      )}
    </div>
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
