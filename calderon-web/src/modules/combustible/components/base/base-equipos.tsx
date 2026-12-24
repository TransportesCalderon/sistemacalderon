'use client';

import { useState } from 'react';
import { Camera, CheckCircle2, Forklift, LoaderCircle, Pencil, Plus, TriangleAlert, Truck, X } from 'lucide-react';
import type { ErrorAccion } from '@/server/actions/result';
import { useSesion } from '@/modules/core/session/session-provider';
import { idAleatorio, prepararArchivo, sha256Hex, TAMANO_MAXIMO_BYTES } from '@/shared/lib/archivo';
import { cn } from '@/shared/lib/cn';
import { formatearFechaHora, horaLocalAIso, isoAHoraLocal } from '@/shared/lib/fechas';
import { formatearNumero } from '@/shared/lib/numeros';
import { browserDb } from '@/shared/supabase/browser';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { BUCKET_DOCUMENTOS } from '../../domain/documento.types';
import { MAX_FOTOS_DESCARGA, rutaFotoDescarga } from '../../domain/movimiento.types';
import { ETIQUETA_TIPO_EQUIPO, type EquipoBase, type TipoEquipoBase } from '../../domain/orden-bomba.types';
import { useCamionesCombustible } from '../../queries/hooks';
import { useCargarEquipoDesdeCamion, useCargasEquipo, useEquiposBase, useGuardarEquipoBase } from '../../queries/orden-bomba.hooks';
import { Chip, ErrorBase, Seccion } from '../comun/ui';
import { aDecimal, VerFoto } from '../ordenes/ordenes-bomba';

type Abierto = { que: 'nuevo' } | { que: 'editar'; e: EquipoBase } | { que: 'camion'; e: EquipoBase | null } | { que: 'cargas'; e: EquipoBase } | null;

/**
 * Migración 507 · Equipos de la base que usan gasoil (autoelevador, grupo electrógeno…). Se cargan SIEMPRE en la bomba,
 * con una orden de la bomba (Órdenes › Bomba del transporte › Equipo de la base). Migración 510: cargarlo con gasoil de
 * un camión queda como excepción, con el motivo obligatorio. Todo va a la cuenta «Combustible de equipos de la base».
 */
export function EquiposBase() {
  const { data, isPending } = useEquiposBase();
  const zona = useSesion().zonaHoraria;
  const [abierto, setAbierto] = useState<Abierto>(null);
  if (isPending || data === undefined) return null;
  if (data === null) return null; // la base todavía no tiene la migración 507
  const activos = data.equipos.filter((e) => e.activo);
  return (
    <Seccion
      titulo="Equipos de la base"
      acciones={
        <div className="flex flex-wrap gap-2">
          {data.puedoEditar && (
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setAbierto({ que: 'nuevo' })}>
              <Plus className="size-4" /> Agregar equipo
            </button>
          )}
        </div>
      }
    >
      {abierto?.que === 'nuevo' && <FormEquipo equipo={null} onCerrar={() => setAbierto(null)} />}
      {abierto?.que === 'editar' && <FormEquipo equipo={abierto.e} onCerrar={() => setAbierto(null)} />}
      {abierto?.que === 'camion' && <CargaDesdeCamion equipos={activos} inicial={abierto.e} zona={zona} onCerrar={() => setAbierto(null)} />}
      {activos.length > 0 && (
        <p className="text-xs text-tinta-suave">
          Se cargan en la bomba: Órdenes › Bomba del transporte › «Equipo de la base».{' '}
          <button type="button" className="inline-flex items-center gap-1 underline" onClick={() => setAbierto({ que: 'camion', e: null })}>
            <Truck className="size-3" /> Excepción: se cargó desde un camión
          </button>
        </p>
      )}
      {data.equipos.length === 0 ? (
        <p className="text-sm text-tinta-suave">
          Dá de alta el autoelevador (y cualquier otro equipo que use gasoil de la base). Después, quien autoriza cargas lo habilita en la bomba
          como a un camión.
        </p>
      ) : (
        <ul className="divide-y divide-borde">
          {data.equipos.map((e) => (
            <li key={e.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <Forklift className="size-4 text-tinta-suave" />
                    <span className="font-semibold text-tinta">{e.nombre}</span>
                    <span className="font-mono text-xs text-tinta-suave">{e.codigo}</span>
                    <Chip tono="neutro">{ETIQUETA_TIPO_EQUIPO[e.tipo]}</Chip>
                    {!e.activo && <Chip tono="neutro">Inactivo</Chip>}
                    {e.consumoAlto && (
                      <Chip tono="alerta" title="Más de 30 % sobre los litros por hora de referencia">
                        <TriangleAlert className="size-3" /> Consumo alto
                      </Chip>
                    )}
                  </p>
                  <p className="text-xs text-tinta-suave">
                    Últimos 30 días: <strong className="text-tinta">{formatearNumero(e.litros30d ?? 0)} L</strong> en {e.cargas30d}{' '}
                    {e.cargas30d === 1 ? 'carga' : 'cargas'}
                    {e.litrosHora !== null && (
                      <>
                        {' · '}
                        <strong className={e.consumoAlto ? 'text-alerta' : 'text-tinta'}>{formatearNumero(e.litrosHora, 1)} L/h</strong>
                        {e.litrosHoraRef !== null && ` (referencia ${formatearNumero(e.litrosHoraRef, 1)} L/h)`}
                      </>
                    )}
                    {e.capacidadL !== null && ` · tanque de ${formatearNumero(e.capacidadL, 0)} L`}
                  </p>
                  {e.ultima && (
                    <p className="text-xs text-tinta-suave">
                      Última: {formatearNumero(e.ultima.litros)} L el {formatearFechaHora(e.ultima.fechaHora, zona)}{' '}
                      {e.ultima.desde === 'camion' ? `del camión ${e.ultima.camion ?? ''}` : 'de la bomba'}
                      {e.ultima.horometro !== null && ` · horómetro ${formatearNumero(e.ultima.horometro, 1)}`}
                      {e.ultima.registro && ` · registró ${e.ultima.registro}`}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={BOTON_SECUNDARIO}
                    onClick={() => setAbierto(abierto?.que === 'cargas' && abierto.e.id === e.id ? null : { que: 'cargas', e })}
                  >
                    Cargas
                  </button>
                  {data.puedoEditar && (
                    <button type="button" className={BOTON_SECUNDARIO} onClick={() => setAbierto({ que: 'editar', e })}>
                      <Pencil className="size-4" /> Editar
                    </button>
                  )}
                </div>
              </div>
              {abierto?.que === 'cargas' && abierto.e.id === e.id && <CargasEquipo equipoId={e.id} zona={zona} />}
            </li>
          ))}
        </ul>
      )}
    </Seccion>
  );
}

function CargasEquipo({ equipoId, zona }: { equipoId: number; zona: string }) {
  const { data, isPending, isError } = useCargasEquipo(equipoId);
  if (isPending) return <p className="text-sm text-tinta-suave">Leyendo las cargas…</p>;
  if (isError || !data) return <p className="text-sm text-error">No se pudieron leer las cargas.</p>;
  if (data.length === 0) return <p className="text-sm text-tinta-suave">Sin cargas en los últimos 120 días.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-borde">
      <table className="w-full text-sm">
        <thead className="bg-hover text-left text-xs text-tinta-suave">
          <tr>
            <th className="px-3 py-2 font-medium">Fecha</th>
            <th className="px-3 py-2 text-right font-medium">Litros</th>
            <th className="px-3 py-2 text-right font-medium">Horómetro</th>
            <th className="px-3 py-2 font-medium">De dónde</th>
            <th className="px-3 py-2 font-medium">Registró</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">
          {data.map((c, i) => (
            <tr key={`${c.fechaHora}-${i}`}>
              <td className="px-3 py-2 whitespace-nowrap">{formatearFechaHora(c.fechaHora, zona)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatearNumero(c.litros)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{c.horometro !== null ? formatearNumero(c.horometro, 1) : '—'}</td>
              <td className="px-3 py-2">
                {c.desde === 'camion' ? `Camión ${c.camion ?? ''}` : 'Bomba'}
                {c.foto && <VerFoto ruta={c.foto} texto="Foto" />}
              </td>
              <td className="px-3 py-2">{c.registro ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const aLitros = (s: string): number | null => {
  const v = s.trim() === '' ? null : Number(s.trim().replace(/\./g, '').replace(',', '.'));
  return v !== null && Number.isFinite(v) ? v : null;
};

function FormEquipo({ equipo, onCerrar }: { equipo: EquipoBase | null; onCerrar: () => void }) {
  const guardar = useGuardarEquipoBase();
  const [codigo, setCodigo] = useState(equipo?.codigo ?? '');
  const [nombre, setNombre] = useState(equipo?.nombre ?? '');
  const [tipo, setTipo] = useState<TipoEquipoBase>(equipo?.tipo ?? 'autoelevador');
  const [capacidad, setCapacidad] = useState(equipo?.capacidadL != null ? String(equipo.capacidadL).replace('.', ',') : '');
  const [conHorometro, setConHorometro] = useState(equipo?.conHorometro ?? false);
  const [ref, setRef] = useState(equipo?.litrosHoraRef != null ? String(equipo.litrosHoraRef).replace('.', ',') : '');
  const [activo, setActivo] = useState(equipo?.activo ?? true);
  const [obs, setObs] = useState(equipo?.observacion ?? '');
  const [error, setError] = useState<ErrorAccion | null>(null);
  return (
    <div className="space-y-4 rounded-lg border border-borde bg-fondo/40 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-tinta">{equipo ? `Editar ${equipo.nombre}` : 'Nuevo equipo de la base'}</p>
        <button type="button" aria-label="Cerrar" className="rounded-full p-1 text-tinta-suave hover:bg-hover" onClick={onCerrar}>
          <X className="size-4" />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo label="Código *">
          <input maxLength={20} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="AE-01" />
        </Campo>
        <Campo label="Nombre *">
          <input maxLength={80} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Autoelevador" />
        </Campo>
        <Campo label="Tipo">
          <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoEquipoBase)}>
            {(Object.keys(ETIQUETA_TIPO_EQUIPO) as TipoEquipoBase[]).map((t) => (
              <option key={t} value={t}>
                {ETIQUETA_TIPO_EQUIPO[t]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Capacidad del tanque (L)" ayuda="Para avisar si los litros no entran.">
          <input inputMode="decimal" value={capacidad} onChange={(e) => setCapacidad(e.target.value)} placeholder="60" />
        </Campo>
        <Campo label="Litros por hora de referencia" ayuda="Opcional. Si el consumo pasa 30 % de esto, avisa.">
          <input inputMode="decimal" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="3,5" disabled={!conHorometro} />
        </Campo>
        <Campo label="Observación">
          <input maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} />
        </Campo>
      </div>
      <div className="flex flex-wrap gap-4 text-sm text-tinta">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={conHorometro} onChange={(e) => setConHorometro(e.target.checked)} />
          Tiene horómetro (se pide en cada carga)
        </label>
        {equipo && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
            Activo
          </label>
        )}
      </div>
      <ErrorBase error={error} />
      <button
        type="button"
        className={BOTON_PRIMARIO}
        disabled={guardar.isPending}
        onClick={async () => {
          setError(null);
          const r = await guardar.mutateAsync({
            id: equipo?.id ?? null,
            codigo: codigo.trim(),
            nombre: nombre.trim(),
            tipo,
            capacidadL: aDecimal(capacidad),
            conHorometro,
            litrosHoraRef: conHorometro ? aDecimal(ref) : null,
            activo,
            observacion: obs.trim() || null,
          });
          if (!r.ok) setError(r.error);
          else onCerrar();
        }}
      >
        {guardar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Guardar
      </button>
    </div>
  );
}

/** El equipo se cargó con gasoil de un camión: sale del camión (cuenta en su cierre como salida registrada). */
function CargaDesdeCamion({ equipos, inicial, zona, onCerrar }: { equipos: EquipoBase[]; inicial: EquipoBase | null; zona: string; onCerrar: () => void }) {
  const camiones = useCamionesCombustible();
  const cargar = useCargarEquipoDesdeCamion();
  const [equipo, setEquipo] = useState(inicial ? String(inicial.id) : equipos.length === 1 ? String(equipos[0]!.id) : '');
  const [camion, setCamion] = useState('');
  const [litros, setLitros] = useState('');
  const [horometro, setHorometro] = useState('');
  const [hora, setHora] = useState(isoAHoraLocal(new Date().toISOString(), zona).slice(0, 16));
  const [obs, setObs] = useState('');
  const [fotos, setFotos] = useState<File[]>([]);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const e = equipos.find((x) => String(x.id) === equipo) ?? null;
  const ocupado = subiendo || cargar.isPending;

  if (hecho) {
    return (
      <div className="space-y-2 rounded-lg border-2 border-exito p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-exito">
          <CheckCircle2 className="size-5" /> {hecho}
        </p>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    );
  }

  const enviar = async () => {
    setError(null);
    const litrosNum = aLitros(litros);
    const horometroNum = aDecimal(horometro);
    const fechaHora = horaLocalAIso(hora, zona);
    if (!e) return setError({ codigo: 'validacion', mensaje: 'Elegí el equipo.' });
    if (!camion) return setError({ codigo: 'validacion', mensaje: 'Elegí el camión.' });
    if (litrosNum === null || litrosNum <= 0) return setError({ codigo: 'validacion', mensaje: 'Escribí los litros.' });
    if (e.conHorometro && horometroNum === null) return setError({ codigo: 'validacion', mensaje: 'Escribí el horómetro del equipo.' });
    if (!fechaHora) return setError({ codigo: 'validacion', mensaje: 'Indicá la hora.' });
    if (obs.trim().length < 5) return setError({ codigo: 'validacion', mensaje: 'Escribí por qué no se cargó en la bomba.' });
    setSubiendo(true);
    try {
      const subidas: { uri: string; hash: string }[] = [];
      for (const [i, foto] of fotos.entries()) {
        const { blob, extension, tipo } = await prepararArchivo(foto);
        if (blob.size > TAMANO_MAXIMO_BYTES) throw new Error(`La foto ${i + 1} supera los 10 MB.`);
        const hash = await sha256Hex(blob);
        if (subidas.some((x) => x.hash === hash)) continue;
        const ruta = rutaFotoDescarga(extension, idAleatorio());
        const subida = await browserDb().storage.from(BUCKET_DOCUMENTOS).upload(ruta, blob, { contentType: tipo, upsert: false });
        if (subida.error) throw new Error(`No se pudo subir la foto ${i + 1}: ${subida.error.message}`);
        subidas.push({ uri: ruta, hash });
      }
      setSubiendo(false);
      const r = await cargar.mutateAsync({
        camionId: Number(camion),
        equipoId: e.id,
        litros: litrosNum,
        fechaHora,
        horometro: horometroNum,
        choferId: null,
        motivo: obs.trim(),
        fotos: subidas,
      });
      if (!r.ok) return setError(r.error);
      setHecho(`Listo: ${formatearNumero(litrosNum)} L del camión a ${e.nombre}`);
    } catch (x) {
      setError({ codigo: 'desconocido', mensaje: x instanceof Error ? x.message : 'No se pudo leer la foto.' });
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <div className="space-y-4 rounded-lg border border-borde bg-fondo/40 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-tinta">Excepción: equipo cargado con gasoil de un camión</p>
        <button type="button" aria-label="Cerrar" className="rounded-full p-1 text-tinta-suave hover:bg-hover" onClick={onCerrar}>
          <X className="size-4" />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo label="Equipo *">
          <select className="h-12 text-base" value={equipo} onChange={(x) => setEquipo(x.target.value)}>
            <option value="">Elegí…</option>
            {equipos.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nombre} ({x.codigo})
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Camión del que salió *">
          <select className="h-12 text-base" value={camion} onChange={(x) => setCamion(x.target.value)}>
            <option value="">Elegí…</option>
            {camiones.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.patente}
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Litros *">
          <input inputMode="decimal" className="h-12 text-base" value={litros} onChange={(x) => setLitros(x.target.value)} placeholder="40" />
        </Campo>
        <Campo label={`Horómetro${e?.conHorometro ? ' *' : ' (si tiene)'}`}>
          <input inputMode="decimal" className="h-12 text-base" value={horometro} onChange={(x) => setHorometro(x.target.value)} placeholder="1234,5" />
        </Campo>
        <Campo label="Fecha y hora *" ayuda={`Hora de ${zona}.`}>
          <input type="datetime-local" className="h-12 text-base" value={hora} onChange={(x) => setHora(x.target.value)} />
        </Campo>
        <Campo label="Por qué no se cargó en la bomba *">
          <input maxLength={500} value={obs} onChange={(x) => setObs(x.target.value)} placeholder="Ej.: la bomba estaba sin gasoil" />
        </Campo>
      </div>
      <div className="space-y-1">
        <label className={cn(BOTON_SECUNDARIO, 'cursor-pointer', fotos.length > 0 && 'border-exito text-exito')}>
          <Camera className="size-4" /> {fotos.length === 0 ? 'Fotos (opcional)' : `${fotos.length} ${fotos.length === 1 ? 'foto' : 'fotos'}`}
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            disabled={ocupado}
            onChange={(x) => {
              const nuevas = x.target.files ? Array.from(x.target.files) : [];
              setFotos((f) => [...f, ...nuevas].slice(0, MAX_FOTOS_DESCARGA));
              x.target.value = '';
            }}
          />
        </label>
        <p className="text-xs text-tinta-suave">Sale del camión (en su cierre cuenta como salida registrada) y va a «Combustible de equipos de la base».</p>
      </div>
      <ErrorBase error={error} />
      <button type="button" className={cn(BOTON_PRIMARIO, 'h-12 justify-center text-base')} disabled={ocupado} onClick={() => void enviar()}>
        {ocupado ? <LoaderCircle className="size-5 animate-spin" /> : <CheckCircle2 className="size-5" />} Registrar
      </button>
    </div>
  );
}
