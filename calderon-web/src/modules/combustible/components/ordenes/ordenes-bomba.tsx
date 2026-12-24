'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Camera, CheckCircle2, ExternalLink, Forklift, Fuel, Images, LoaderCircle, PackageMinus, X } from 'lucide-react';
import type { ErrorAccion } from '@/server/actions/result';
import { useSesion } from '@/modules/core/session/session-provider';
import { idAleatorio, prepararArchivo, sha256Hex, TAMANO_MAXIMO_BYTES } from '@/shared/lib/archivo';
import { cn } from '@/shared/lib/cn';
import { formatearFechaHora, horaLocalAIso, isoAHoraLocal } from '@/shared/lib/fechas';
import { formatearNumero } from '@/shared/lib/numeros';
import { browserDb } from '@/shared/supabase/browser';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { BUCKET_DOCUMENTOS } from '../../domain/documento.types';
import {
  conMayuscula,
  ETIQUETA_ESTADO_BOMBA,
  MAX_FOTOS_BOMBA,
  rutaFotoBomba,
  type CreadaBomba,
  type EstadoOrdenBomba,
  type ModoOrdenBomba,
  type OrdenBomba,
  type TipoOrdenBomba,
} from '../../domain/orden-bomba.types';
import { useCamionesCombustible, useChoferesCombustible } from '../../queries/hooks';
import {
  useAgregarFotosOrdenBomba,
  useAnularOrdenBomba,
  useAutorizarOrdenBomba,
  useCrearOrdenBomba,
  useCrearOrdenBombaEquipo,
  useEquiposBase,
  useOrdenesBomba,
  usePrepararBomba,
  useTerminarOrdenBomba,
} from '../../queries/orden-bomba.hooks';
import { AccionConMotivo, Chip, ErrorBase, Seccion, type Tono } from '../comun/ui';
import { Litros, Opcion, Paso } from './ordenes-carga';

const TONO: Record<EstadoOrdenBomba, Tono> = { solicitada: 'alerta', autorizada: 'alerta', vencida: 'neutro', hecha: 'exito', anulada: 'neutro' };
const aNumero = (s: string): number | null => {
  const v = s.trim() === '' ? null : Number(s.replace(/\./g, '').replace(',', '.'));
  return v !== null && Number.isFinite(v) ? v : null;
};
/** Horómetro: la coma o el punto son decimales (no miles). */
export const aDecimal = (s: string): number | null => {
  const v = s.trim() === '' ? null : Number(s.trim().replace(',', '.'));
  return v !== null && Number.isFinite(v) ? v : null;
};
const aprox = (v: number | null) => (v === null ? 'sin dato' : `≈ ${formatearNumero(v, 0)} L`);

/**
 * Migración 496 · Habilitar una carga o una descarga en la bomba del transporte. Sin QR, sin mail, sin ticket: el chofer
 * lo ve en «Mi viaje» y el encargado de la base la registra con la foto de la bomba.
 */
export function NuevaOrdenBomba({ onCerrar }: { onCerrar: () => void }) {
  // Migración 507: la bomba también carga equipos de la base (autoelevador…)
  const [para, setPara] = useState<'camion' | 'equipo'>('camion');
  const selector = (
    <div className="grid grid-cols-2 gap-2">
      <Opcion activa={para === 'camion'} onClick={() => setPara('camion')} titulo="Un camión" detalle="Carga o descarga" />
      <Opcion activa={para === 'equipo'} onClick={() => setPara('equipo')} titulo="Equipo de la base" detalle="Autoelevador u otro" />
    </div>
  );
  return para === 'camion' ? <NuevaOrdenCamion onCerrar={onCerrar} selector={selector} /> : <NuevaOrdenEquipo onCerrar={onCerrar} selector={selector} />;
}

function NuevaOrdenCamion({ onCerrar, selector }: { onCerrar: () => void; selector: ReactNode }) {
  const camiones = useCamionesCombustible();
  const choferes = useChoferesCombustible();
  const crear = useCrearOrdenBomba();
  const [camion, setCamion] = useState('');
  const [tipo, setTipo] = useState<Exclude<TipoOrdenBomba, 'equipo'> | null>(null);
  const [modo, setModo] = useState<ModoOrdenBomba | null>(null);
  const [litros, setLitros] = useState('');
  const [chofer, setChofer] = useState('');
  const [obs, setObs] = useState('');
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [creada, setCreada] = useState<CreadaBomba | null>(null);
  const prep = usePrepararBomba(camion ? Number(camion) : null);
  const p = prep.data;
  const zona = useSesionZona();

  if (creada) {
    return (
      <div className={cn(TARJETA, 'space-y-3 border-2 border-exito p-5')}>
        <p className="flex items-center gap-2 text-lg font-semibold text-exito">
          <CheckCircle2 className="size-6" /> Orden {creada.numero} habilitada
        </p>
        <p className="text-sm text-tinta">{conMayuscula(creada.texto)} en la bomba del transporte.</p>
        <p className="text-sm text-tinta-suave">
          {creada.choferAvisado ? 'Al chofer le llegó el aviso en «Mi viaje».' : 'El chofer no tiene usuario: avisale vos.'} El encargado de la base la
          registra con la foto de la bomba. Vence el {formatearFechaHora(creada.venceEn, zona)}.
        </p>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
          Listo
        </button>
      </div>
    );
  }

  const elegir = (t: Exclude<TipoOrdenBomba, 'equipo'>) => {
    setTipo(t);
    setModo(null);
    setLitros('');
  };
  const litrosNum = aNumero(litros);
  const listo = camion !== '' && tipo !== null && modo !== null && (modo !== 'litros' || (litrosNum !== null && litrosNum > 0)) && !p?.abierta;

  return (
    <div className={cn(TARJETA, 'space-y-5 p-5')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-tinta">Bomba del transporte</h2>
          <p className="text-sm text-tinta-suave">Habilita la carga o la descarga. No hay QR ni ticket: la registra el encargado de la base con la foto de la bomba.</p>
        </div>
        <button type="button" aria-label="Cerrar" className="rounded-full p-1.5 text-tinta-suave hover:bg-hover" onClick={onCerrar}>
          <X className="size-5" />
        </button>
      </div>
      {selector}

      <Paso numero={1} titulo="Camión">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Camión">
            <select className="h-12 text-base" value={camion} onChange={(e) => setCamion(e.target.value)}>
              <option value="">Elegí…</option>
              {camiones.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.patente}
                </option>
              ))}
            </select>
          </Campo>
          {p && (
            <Campo label="Chofer (lo ve en «Mi viaje»)">
              <select className="h-12 text-base" value={chofer} onChange={(e) => setChofer(e.target.value)}>
                <option value="">{p.chofer ? `${p.chofer} (el de la Pizarra)` : 'Elegí… (no tiene chofer en la Pizarra)'}</option>
                {choferes.data
                  ?.filter((c) => c.id !== p.choferId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
              </select>
            </Campo>
          )}
        </div>
        {camion && prep.isFetching && !p && <p className="text-sm text-tinta-suave">Leyendo el camión…</p>}
        {prep.isError && <p className="text-sm text-error">{prep.error instanceof Error ? prep.error.message : 'No se pudo leer el camión.'}</p>}
        {p && (
          <div className="space-y-1 rounded-lg bg-hover p-3 text-sm text-tinta">
            <p>
              Tanques: <strong>{p.tanquesL !== null ? `${formatearNumero(p.tanquesL, 0)} L` : 'sin dato'}</strong>
              {p.capacidadTanquesL !== null && <span className="text-tinta-suave"> de {formatearNumero(p.capacidadTanquesL, 0)} L</span>}
              {p.tieneMochila && (
                <>
                  {' · '}Mochila: <strong>{p.mochilaL !== null ? `${formatearNumero(p.mochilaL, 0)} L` : 'sin dato'}</strong>
                  {p.capacidadMochilaL !== null && <span className="text-tinta-suave"> de {formatearNumero(p.capacidadMochilaL, 0)} L</span>}
                </>
              )}
            </p>
            {p.aviso && <p className="text-xs text-tinta-suave">{p.aviso}</p>}
            {p.bombaSaldoL !== null && (
              <p className="text-xs text-tinta-suave">
                En la bomba hay ≈ {formatearNumero(p.bombaSaldoL, 0)} L (según el libro de la base).
              </p>
            )}
            {p.abierta && (
              <p className="font-medium text-alerta">
                Ya tiene la orden {p.abierta.numero}: {p.abierta.texto}. Terminala o anulala antes de hacer otra.
              </p>
            )}
          </div>
        )}
      </Paso>

      {p && !p.abierta && (
        <Paso numero={2} titulo="¿Carga o descarga?">
          <div className="grid grid-cols-2 gap-2">
            <Opcion activa={tipo === 'carga'} onClick={() => elegir('carga')} titulo="Cargar" detalle="De la bomba al camión" />
            <Opcion activa={tipo === 'descarga'} onClick={() => elegir('descarga')} titulo="Descargar" detalle="Del camión a la bomba" />
          </div>
        </Paso>
      )}

      {p && !p.abierta && tipo === 'carga' && (
        <Paso numero={3} titulo="¿Cuánto?">
          <div className="grid grid-cols-2 gap-2">
            <Opcion activa={modo === 'llenar'} onClick={() => setModo('llenar')} titulo="Hasta llenar" detalle={aprox(p.estimado.llenar)} />
            <Opcion activa={modo === 'litros'} onClick={() => setModo('litros')} titulo="Litros" detalle="Una cantidad fija" />
          </div>
          {modo === 'litros' && <Litros valor={litros} onCambiar={setLitros} etiqueta="Litros a cargar" ejemplo="300" />}
        </Paso>
      )}

      {p && !p.abierta && tipo === 'descarga' && (
        <Paso numero={3} titulo="¿Qué se descarga?">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Opcion activa={modo === 'tanques'} onClick={() => setModo('tanques')} titulo="Tanques completos" detalle={aprox(p.estimado.tanques)} />
            <Opcion
              activa={modo === 'mochila'}
              deshabilitada={!p.tieneMochila}
              onClick={() => setModo('mochila')}
              titulo="Mochila completa"
              detalle={p.tieneMochila ? aprox(p.estimado.mochila) : 'No tiene mochila'}
            />
            <Opcion
              activa={modo === 'todo'}
              deshabilitada={!p.tieneMochila}
              onClick={() => setModo('todo')}
              titulo="Tanques y mochila"
              detalle={p.tieneMochila ? aprox(p.estimado.todo) : 'No tiene mochila'}
            />
            <Opcion activa={modo === 'litros'} onClick={() => setModo('litros')} titulo="Litros" detalle="Una cantidad fija" />
          </div>
          {modo === 'litros' && <Litros valor={litros} onCambiar={setLitros} etiqueta="Litros a descargar" ejemplo="200" />}
          {modo && modo !== 'litros' && (
            <p className="text-xs text-tinta-suave">
              Los litros los calcula el sistema con lo que tiene el camión ahora. El encargado de la base anota lo que marcó la bomba.
            </p>
          )}
        </Paso>
      )}

      {p && !p.abierta && tipo && (
        <Campo label="Observación (opcional)">
          <input maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} />
        </Campo>
      )}

      <ErrorBase error={error} />
      {p && !p.abierta && (
        <button
          type="button"
          className={cn(BOTON_PRIMARIO, 'h-12 w-full justify-center text-base sm:w-auto')}
          disabled={!listo || crear.isPending}
          onClick={async () => {
            setError(null);
            const r = await crear.mutateAsync({
              camionId: Number(camion),
              tipo: tipo!,
              modo: modo!,
              litros: modo === 'litros' ? litrosNum : null,
              choferId: chofer ? Number(chofer) : (p.choferId ?? null),
              observacion: obs.trim() || null,
            });
            if (!r.ok) setError(r.error);
            else setCreada(r.data);
          }}
        >
          {crear.isPending ? <LoaderCircle className="size-5 animate-spin" /> : <Fuel className="size-5" />} Habilitar en la bomba
        </button>
      )}
    </div>
  );
}

/** Migración 507 · Habilitar una carga de la bomba a un equipo de la base (autoelevador…). */
function NuevaOrdenEquipo({ onCerrar, selector }: { onCerrar: () => void; selector: ReactNode }) {
  const lista = useEquiposBase();
  const crear = useCrearOrdenBombaEquipo();
  const zona = useSesionZona();
  const [equipo, setEquipo] = useState('');
  const [modo, setModo] = useState<'llenar' | 'litros' | null>(null);
  const [litros, setLitros] = useState('');
  const [obs, setObs] = useState('');
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [creada, setCreada] = useState<CreadaBomba | null>(null);
  const activos = lista.data?.equipos.filter((e) => e.activo) ?? [];
  const e = activos.find((x) => String(x.id) === equipo) ?? null;
  const litrosNum = aNumero(litros);
  const listo = e !== null && modo !== null && (modo !== 'litros' || (litrosNum !== null && litrosNum > 0));

  if (creada) {
    return (
      <div className={cn(TARJETA, 'space-y-3 border-2 border-exito p-5')}>
        <p className="flex items-center gap-2 text-lg font-semibold text-exito">
          <CheckCircle2 className="size-6" /> Orden {creada.numero} habilitada
        </p>
        <p className="text-sm text-tinta">{conMayuscula(creada.texto)}.</p>
        <p className="text-sm text-tinta-suave">
          El encargado de la base la registra con la foto de la bomba{e?.conHorometro ? ' y el horómetro' : ''}. Vence el {formatearFechaHora(creada.venceEn, zona)}.
        </p>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
          Listo
        </button>
      </div>
    );
  }

  return (
    <div className={cn(TARJETA, 'space-y-5 p-5')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-tinta">Bomba del transporte</h2>
          <p className="text-sm text-tinta-suave">Combustible de la bomba para un equipo de la base. Va a la cuenta «Combustible de equipos de la base».</p>
        </div>
        <button type="button" aria-label="Cerrar" className="rounded-full p-1.5 text-tinta-suave hover:bg-hover" onClick={onCerrar}>
          <X className="size-5" />
        </button>
      </div>
      {selector}
      {lista.data === null && <p className="text-sm text-alerta">Falta actualizar la base (migración 507) para cargar equipos.</p>}
      {lista.data && activos.length === 0 && (
        <p className="text-sm text-tinta-suave">No hay equipos dados de alta. Agregalos en Base Mendoza › Equipos de la base.</p>
      )}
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
          {e && (
            <p className="text-xs text-tinta-suave">
              {e.capacidadL !== null ? `Tanque de ${formatearNumero(e.capacidadL, 0)} L. ` : ''}
              {e.ultima ? `Última carga: ${formatearNumero(e.ultima.litros)} L el ${formatearFechaHora(e.ultima.fechaHora, zona)}.` : 'Todavía no tiene cargas.'}
            </p>
          )}
        </Paso>
      )}
      {e && (
        <Paso numero={2} titulo="¿Cuánto?">
          <div className="grid grid-cols-2 gap-2">
            <Opcion activa={modo === 'llenar'} onClick={() => setModo('llenar')} titulo="Hasta llenar" detalle={aprox(e.capacidadL)} />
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
      <ErrorBase error={error} />
      {e && (
        <button
          type="button"
          className={cn(BOTON_PRIMARIO, 'h-12 w-full justify-center text-base sm:w-auto')}
          disabled={!listo || crear.isPending}
          onClick={async () => {
            setError(null);
            const r = await crear.mutateAsync({ equipoId: e.id, modo: modo!, litros: modo === 'litros' ? litrosNum : null, observacion: obs.trim() || null });
            if (!r.ok) setError(r.error);
            else setCreada(r.data);
          }}
        >
          {crear.isPending ? <LoaderCircle className="size-5 animate-spin" /> : <Forklift className="size-5" />} Habilitar en la bomba
        </button>
      )}
    </div>
  );
}

function useSesionZona(): string {
  return useSesion().zonaHoraria;
}

/**
 * Migración 496 · Órdenes de la bomba del transporte: las habilitadas arriba (el encargado de la base las termina)
 * y las de los últimos días. Se usa en Órdenes de carga y en Base Mendoza.
 */
export function OrdenesBomba({ titulo = 'Bomba del transporte', soloAbiertas = false }: { titulo?: string; soloAbiertas?: boolean }) {
  const { data, isPending } = useOrdenesBomba(true);
  const zona = useSesionZona();
  if (isPending || !data) return null;
  const ordenes = soloAbiertas ? data.ordenes.filter((o) => o.estado === 'autorizada' || o.estado === 'solicitada') : data.ordenes;
  if (ordenes.length === 0) return null;
  return (
    <Seccion titulo={titulo}>
      <ul className="divide-y divide-borde">
        {ordenes.map((o) => (
          <FilaBomba
            key={o.id}
            o={o}
            zona={zona}
            puedoTerminar={data.puedoTerminar}
            puedoAnular={data.puedoAutorizar || data.puedoTerminar}
            puedoAutorizar={data.puedoAutorizar}
          />
        ))}
      </ul>
    </Seccion>
  );
}

function FilaBomba({
  o,
  zona,
  puedoTerminar,
  puedoAnular,
  puedoAutorizar,
}: {
  o: OrdenBomba;
  zona: string;
  puedoTerminar: boolean;
  puedoAnular: boolean;
  puedoAutorizar: boolean;
}) {
  const [terminando, setTerminando] = useState(false);
  // Migración 511: la pidió Telemetría y falta que la autoricen
  const autorizar = useAutorizarOrdenBomba();
  const [errorAutorizar, setErrorAutorizar] = useState<ErrorAccion | null>(null);
  const pedida = o.estado === 'solicitada';
  const anular = useAnularOrdenBomba();
  const [errorAnular, setErrorAnular] = useState<ErrorAccion | null>(null);
  const abierta = o.estado === 'autorizada';
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono font-semibold text-tinta">{o.numero}</span>
            <span className="font-mono text-base font-semibold text-tinta">{o.patente}</span>
            <Chip tono={TONO[o.estado]}>{ETIQUETA_ESTADO_BOMBA[o.estado]}</Chip>
            <Chip tono={o.tipo === 'descarga' ? 'neutro' : 'marca'}>{o.tipo === 'carga' ? 'Carga' : o.tipo === 'equipo' ? 'Equipo de la base' : 'Descarga'}</Chip>
          </p>
          <p className="text-base font-medium text-tinta">{conMayuscula(o.texto)}</p>
          <p className="text-xs text-tinta-suave">
            {o.tipo === 'equipo' ? 'Equipo de la base' : (o.chofer ?? 'Sin chofer')}
            {o.solicitadaPor && ` · pidió ${o.solicitadaPor}`}
            {pedida ? ' · falta que la autorice quien autoriza cargas' : ` · habilitó ${o.autorizadaPor ?? '—'} el ${formatearFechaHora(o.autorizadaEn, zona)}`}
            {abierta && ` · vence el ${formatearFechaHora(o.venceEn, zona)}`}
          </p>
          {o.observacion && <p className="text-xs text-tinta-suave">«{o.observacion}»</p>}
          {o.estado === 'hecha' && (
            <p className="text-sm text-tinta">
              {o.tipo === 'descarga' ? 'Descargó' : 'Cargó'} <strong>{formatearNumero(o.litrosHechos ?? 0)} L</strong>
              {o.fechaHora && ` el ${formatearFechaHora(o.fechaHora, zona)}`} · registró {o.hechaPor ?? '—'}
              {o.cargaId && (
                <Link href={`/combustible/cargas/${o.cargaId}`} className="ml-2 text-marca hover:underline">
                  Carga #{o.cargaId}
                </Link>
              )}
              {o.foto && <VerFoto ruta={o.foto} />}
              {o.fotosExtra.map((f, i) => (
                <VerFoto key={f} ruta={f} texto={`Foto ${i + 2}`} />
              ))}
            </p>
          )}
          {o.estado === 'anulada' && o.motivoAnulacion && <p className="text-xs text-tinta-suave">Anulada: {o.motivoAnulacion}</p>}
        </div>
        {pedida && puedoAutorizar && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={autorizar.isPending}
              onClick={async () => {
                setErrorAutorizar(null);
                const r = await autorizar.mutateAsync({ id: o.id });
                if (!r.ok) setErrorAutorizar(r.error);
              }}
            >
              {autorizar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Autorizar
            </button>
            <AccionConMotivo
              etiqueta="Rechazar"
              titulo={`Rechazar el pedido ${o.numero}`}
              ocupado={anular.isPending}
              error={errorAnular}
              onConfirmar={async (motivo) => {
                setErrorAnular(null);
                const r = await anular.mutateAsync({ id: o.id, motivo });
                if (!r.ok) setErrorAnular(r.error);
                return r.ok;
              }}
            />
          </div>
        )}
        {abierta && !terminando && (
          <div className="flex flex-wrap gap-2">
            {puedoTerminar && (
              <button type="button" className={BOTON_PRIMARIO} onClick={() => setTerminando(true)}>
                {o.tipo === 'descarga' ? <PackageMinus className="size-4" /> : <Fuel className="size-4" />} Registrar {o.tipo === 'descarga' ? 'la descarga' : 'la carga'}
              </button>
            )}
            {puedoAnular && (
              <AccionConMotivo
                etiqueta="Anular"
                titulo={`Anular la orden ${o.numero}`}
                ocupado={anular.isPending}
                error={errorAnular}
                onConfirmar={async (motivo) => {
                  setErrorAnular(null);
                  const r = await anular.mutateAsync({ id: o.id, motivo });
                  if (!r.ok) setErrorAnular(r.error);
                  return r.ok;
                }}
              />
            )}
          </div>
        )}
      </div>
      <ErrorBase error={errorAutorizar} />
      {terminando && <TerminarBomba o={o} zona={zona} onCerrar={() => setTerminando(false)} />}
    </li>
  );
}

export function VerFoto({ ruta, texto = 'Foto de la bomba' }: { ruta: string; texto?: string }) {
  return (
    <button
      type="button"
      className="ml-2 inline-flex items-center gap-1 text-marca hover:underline"
      onClick={async () => {
        const ventana = window.open('', '_blank');
        const { data } = await browserDb().storage.from(BUCKET_DOCUMENTOS).createSignedUrl(ruta, 300);
        if (data && ventana) ventana.location.href = data.signedUrl;
        else ventana?.close();
      }}
    >
      <ExternalLink className="size-3.5" /> {texto}
    </button>
  );
}

/**
 * El encargado de la base: litros que marcó la bomba, la hora y las fotos. La carga o la descarga se registran solas.
 * Migración 502: se puede subir más de una foto (sacándolas de a una o eligiendo varias de la galería). La primera es
 * «la foto de la bomba» que exige la base; las demás se suman después de registrar.
 */
function TerminarBomba({ o, zona, onCerrar }: { o: OrdenBomba; zona: string; onCerrar: () => void }) {
  const terminar = useTerminarOrdenBomba();
  const [litros, setLitros] = useState(o.modo === 'litros' && o.litrosPedidos !== null ? String(o.litrosPedidos).replace('.', ',') : '');
  const [hora, setHora] = useState(isoAHoraLocal(new Date().toISOString(), zona).slice(0, 16));
  const agregarFotos = useAgregarFotosOrdenBomba();
  const [fotos, setFotos] = useState<File[]>([]);
  const [avisoFotos, setAvisoFotos] = useState<string | null>(null);
  const [lleno, setLleno] = useState(o.modo === 'llenar');
  // Migración 507: el horómetro del equipo de la base (obligatorio si el equipo lo tiene)
  const [horometro, setHorometro] = useState('');
  const [obs, setObs] = useState('');
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [hecho, setHecho] = useState<{ cargaId: number | null; litros: number } | null>(null);
  const ocupado = subiendo || terminar.isPending || agregarFotos.isPending;
  const sumarFotos = (lista: FileList | null) => {
    // Se copian YA: después se vacía el campo (e.target.value = '') y la FileList queda vacía antes de que React
    // aplique el cambio. Por eso «no tomaba» la foto.
    const nuevas = lista ? Array.from(lista) : [];
    if (nuevas.length === 0) return;
    setFotos((f) => {
      const todas = [...f];
      for (const n of nuevas) {
        if (!todas.some((x) => x.name === n.name && x.size === n.size && x.lastModified === n.lastModified)) todas.push(n);
      }
      return todas.slice(0, MAX_FOTOS_BOMBA);
    });
  };
  const litrosNum = aNumero(litros);

  if (hecho) {
    return (
      <div className="space-y-2 rounded-lg border-2 border-exito p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-exito">
          <CheckCircle2 className="size-5" /> Listo: {o.tipo === 'descarga' ? 'descarga' : 'carga'} de {formatearNumero(hecho.litros)} L registrada
        </p>
        {hecho.cargaId && (
          <Link href={`/combustible/cargas/${hecho.cargaId}`} className="text-marca hover:underline">
            Ver la carga #{hecho.cargaId}
          </Link>
        )}
        {avisoFotos && <p className="text-alerta">{avisoFotos}</p>}
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    );
  }

  const enviar = async () => {
    setError(null);
    const fechaHora = horaLocalAIso(hora, zona);
    if (fotos.length === 0) return setError({ codigo: 'validacion', mensaje: 'Sacale una foto a la bomba (que se vean los litros).' });
    if (litrosNum === null || litrosNum <= 0) return setError({ codigo: 'validacion', mensaje: 'Escribí los litros que marcó la bomba.' });
    if (!fechaHora) return setError({ codigo: 'validacion', mensaje: 'Indicá la hora.' });
    const horometroNum = aDecimal(horometro);
    if (o.tipo === 'equipo' && o.conHorometro && horometroNum === null) return setError({ codigo: 'validacion', mensaje: 'Escribí el horómetro del equipo.' });
    setSubiendo(true);
    try {
      // Se suben todas primero: si una falla, no queda la orden registrada a medias
      const subidas: { uri: string; hash: string }[] = [];
      for (const [i, foto] of fotos.entries()) {
        const { blob, extension, tipo } = await prepararArchivo(foto);
        if (blob.size > TAMANO_MAXIMO_BYTES) throw new Error(`La foto ${i + 1} supera los 10 MB.`);
        const hash = await sha256Hex(blob);
        if (subidas.some((x) => x.hash === hash)) continue; // la misma foto elegida dos veces
        const ruta = rutaFotoBomba(o.id, extension, idAleatorio());
        const subida = await browserDb().storage.from(BUCKET_DOCUMENTOS).upload(ruta, blob, { contentType: tipo, upsert: false });
        if (subida.error) throw new Error(`No se pudo subir la foto ${i + 1}: ${subida.error.message}`);
        subidas.push({ uri: ruta, hash });
      }
      const [primera, ...demas] = subidas;
      if (!primera) throw new Error('No se pudo leer la foto.');
      setSubiendo(false);
      const r = await terminar.mutateAsync({
        id: o.id,
        litros: litrosNum,
        fechaHora,
        foto: primera.uri,
        hash: primera.hash,
        lleno: o.tipo === 'carga' ? lleno : null,
        odometroKm: o.tipo === 'equipo' ? horometroNum : null,
        observacion: obs.trim() || null,
      });
      if (!r.ok) return setError(r.error);
      if (demas.length > 0) {
        const mas = await agregarFotos.mutateAsync({ id: o.id, fotos: demas });
        if (!mas.ok) setAvisoFotos(`Quedó registrada con la primera foto. Las otras ${demas.length} no se guardaron: ${mas.error.mensaje}`);
        else if (mas.data === null) setAvisoFotos(`Quedó registrada con la primera foto. Para guardar las demás falta actualizar la base (migración 502).`);
      }
      setHecho({ cargaId: r.data.carga_id, litros: litrosNum });
    } catch (e) {
      setError({ codigo: 'desconocido', mensaje: e instanceof Error ? e.message : 'No se pudo leer la foto.' });
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <div className="space-y-4 rounded-lg border border-borde bg-fondo/40 p-4">
      <p className="text-sm font-semibold text-tinta">
        {o.tipo === 'descarga' ? 'Registrar la descarga' : 'Registrar la carga'} · {o.patente}
        {o.litrosEstimados !== null && o.modo !== 'litros' && (
          <span className="font-normal text-tinta-suave"> (el sistema calcula ≈ {formatearNumero(o.litrosEstimados, 0)} L)</span>
        )}
      </p>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <label className={cn(BOTON_SECUNDARIO, 'h-12 flex-1 cursor-pointer justify-center text-base sm:flex-none', fotos.length > 0 && 'border-exito text-exito')}>
            <Camera className="size-5" /> {fotos.length === 0 ? 'Sacar foto de la bomba' : 'Sacar otra foto'}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={ocupado || fotos.length >= MAX_FOTOS_BOMBA}
              onChange={(e) => {
                sumarFotos(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <label className={cn(BOTON_SECUNDARIO, 'h-12 flex-1 cursor-pointer justify-center text-base sm:flex-none')}>
            <Images className="size-5" /> Elegir varias de la galería
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              disabled={ocupado || fotos.length >= MAX_FOTOS_BOMBA}
              onChange={(e) => {
                sumarFotos(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {fotos.length === 0 ? (
          <p className="text-xs text-tinta-suave">Que en una se vean los litros de la bomba. Podés subir hasta {MAX_FOTOS_BOMBA} fotos.</p>
        ) : (
          <ul className="space-y-1">
            {fotos.map((f, i) => (
              <li key={`${f.name}-${f.lastModified}-${f.size}`} className="flex items-center gap-2 rounded-md border border-borde bg-panel px-2 py-1 text-sm">
                <span className="w-5 shrink-0 text-right text-xs font-semibold text-tinta-suave tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-tinta">{f.name}</span>
                {i === 0 && <span className="shrink-0 text-xs text-exito">la de la bomba</span>}
                <button type="button" disabled={ocupado} onClick={() => setFotos((x) => x.filter((_, k) => k !== i))} className="rounded p-1 text-tinta-suave hover:bg-hover" aria-label={`Quitar la foto ${i + 1}`}>
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo label="Litros que marcó la bomba *">
          <Litros valor={litros} onCambiar={setLitros} etiqueta="Litros" ejemplo="300" />
        </Campo>
        <Campo label="Fecha y hora *" ayuda={`Hora de ${zona}.`}>
          <input type="datetime-local" className="h-12 text-base" value={hora} onChange={(e) => setHora(e.target.value)} />
        </Campo>
      </div>
      {o.tipo === 'equipo' && (
        <Campo label={`Horómetro del equipo${o.conHorometro ? ' *' : ' (si tiene)'}`} ayuda="Las horas que marca el equipo: con eso se calculan los litros por hora.">
          <input inputMode="decimal" className="h-12 text-base" value={horometro} onChange={(e) => setHorometro(e.target.value)} placeholder="1234,5" />
        </Campo>
      )}
      {o.tipo === 'carga' && (
        <label className="flex items-center gap-2 text-sm text-tinta">
          <input type="checkbox" checked={lleno} onChange={(e) => setLleno(e.target.checked)} />
          Quedó lleno (tanque lleno)
        </label>
      )}
      <Campo label="Observación (opcional)">
        <input maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} />
      </Campo>
      {o.tipo === 'descarga' && <p className="text-xs text-tinta-suave">La descarga entra sola al libro de la bomba.</p>}
      {o.tipo === 'equipo' && <p className="text-xs text-tinta-suave">Sale del libro de la bomba al costo promedio y va a «Combustible de equipos de la base».</p>}
      {o.tipo === 'carga' && <p className="text-xs text-tinta-suave">La carga queda registrada con la foto de la bomba (no lleva ticket); el precio es el costo promedio de la bomba.</p>}
      <ErrorBase error={error} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={cn(BOTON_PRIMARIO, 'h-12 justify-center text-base')} disabled={ocupado} onClick={() => void enviar()}>
          {ocupado ? <LoaderCircle className="size-5 animate-spin" /> : <CheckCircle2 className="size-5" />} Registrar
        </button>
        <button type="button" className={BOTON_SECUNDARIO} disabled={ocupado} onClick={onCerrar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
