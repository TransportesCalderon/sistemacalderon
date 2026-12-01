'use client';

import { useState } from 'react';
import { BedDouble, ExternalLink, LoaderCircle, Plus } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo, Chip, ErrorBase } from '@/modules/combustible/components/comun/ui';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { formatearNumero } from '@/shared/lib/numeros';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { ETIQUETA_ESTADO_PARADA, type ParadaNoche, type ParadaSegura, type ParadasNoche } from '../domain/paradas.types';
import { useBajaParada, useDecidirParadaNoche, useGuardarParada, useParadasNoche, useParadasSeguras, useReactivarParada } from '../queries/paradas.hooks';

const hora = (iso: string | null, zona: string) =>
  iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zona }) : '';

/**
 * Migraciones 397 y 398 · En Seguimiento de viajes, debajo del horario de manejo: la parada segura que el sistema le
 * recomienda a cada camión para pasar la noche (la que le queda en la ruta y a la que llega entre el fin del horario y el
 * tope). Telemetría la confirma o elige otra; a la hora del chofer le llega igual. Abajo, el listado de paradas, editable.
 */
export function ParadasSeguras() {
  const { data } = useParadasNoche();
  const [verListado, setVerListado] = useState(false);
  if (!data) return null;
  return (
    <section className={cn(TARJETA, 'space-y-3 p-4')}>
      <p className="flex items-center gap-2 font-semibold text-tinta">
        <BedDouble className="size-5 text-marca" /> Paradas seguras para esta noche
      </p>
      <p className="text-sm text-tinta-suave">
        Desde las {data.desde} el sistema mira la ruta de cada camión que circula y sugiere la parada segura a la que llega cerca del fin del horario. Hasta
        las {data.choferDesde} se puede confirmar o elegir otra; a esa hora le llega al chofer, confirmada o no.
      </p>
      {data.filas.length === 0 ? (
        <p className="text-sm text-tinta">Todavía no hay sugerencias para esta noche: se arman desde las {data.desde} con los camiones que circulan y tienen ruta.</p>
      ) : (
        <ul className="divide-y divide-borde rounded-lg border border-borde text-sm">
          {data.filas.map((f) => (
            <FilaParada key={f.id} f={f} datos={data} />
          ))}
        </ul>
      )}
      <button type="button" className="text-sm text-marca hover:underline" onClick={() => setVerListado(!verListado)}>
        {verListado ? 'Ocultar el listado de paradas seguras' : 'Ver y editar el listado de paradas seguras'}
      </button>
      {verListado && <ListadoParadas puedeEditar={data.puedeDecidir} />}
    </section>
  );
}

function FilaParada({ f, datos }: { f: ParadaNoche; datos: ParadasNoche }) {
  const { zonaHoraria } = useSesion();
  const decidir = useDecidirParadaNoche();
  const envio = useEnvio();
  const [otra, setOtra] = useState<number | ''>('');
  const [motivo, setMotivo] = useState('');
  const [cambiando, setCambiando] = useState(false);
  return (
    <li className="space-y-1.5 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-tinta">{f.patente}</span>
        {f.chofer && <span className="text-tinta-suave">{f.chofer}</span>}
        <Chip tono={f.estado === 'sin_parada' ? 'alerta' : f.estado === 'sugerida' ? 'neutro' : 'exito'}>{ETIQUETA_ESTADO_PARADA[f.estado]}</Chip>
        {f.parada &&
          (f.enviada ? (
            <Chip tono="exito">Enviada al chofer {hora(f.enviadaEn, zonaHoraria)}</Chip>
          ) : (
            <Chip tono="neutro">Le llega al chofer a las {datos.choferDesde}</Chip>
          ))}
      </div>
      {f.parada ? (
        <p className="text-tinta">
          <strong>{f.parada.nombre}</strong>
          {f.km !== null && ` · a unos ${formatearNumero(f.km, 0)} km`}
          {f.eta && ` · llega cerca de las ${hora(f.eta, zonaHoraria)}`}
          {f.estado === 'cambiada' && f.sugerida && <span className="text-tinta-suave"> (el sistema sugería {f.sugerida})</span>}
          {f.parada.link && (
            <a href={f.parada.link} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-marca hover:underline">
              <ExternalLink className="size-3.5" /> Mapa
            </a>
          )}
        </p>
      ) : (
        <p className="text-tinta-suave">{f.aviso ?? 'No hay paradas seguras en lo que le falta de la ruta antes del tope del horario.'}</p>
      )}
      {f.parada && f.aviso && <p className="text-xs text-alerta">{f.aviso}</p>}
      {datos.puedeDecidir && (f.parada || f.candidatas.length > 0) && (
        <div className="flex flex-wrap items-end gap-2">
          {f.estado === 'sugerida' && f.parada && (
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={decidir.isPending}
              onClick={() => void envio.enviar(decidir.mutateAsync({ id: f.id, paradaId: null, motivo: null }), () => undefined)}
            >
              {decidir.isPending && <LoaderCircle className="size-4 animate-spin" />} Confirmar
            </button>
          )}
          {f.candidatas.length > 0 && !cambiando && (
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setCambiando(true)}>
              Elegir otra
            </button>
          )}
          {cambiando && (
            <>
              <Campo label="Parada">
                <select value={otra} onChange={(e) => setOtra(e.target.value === '' ? '' : Number(e.target.value))}>
                  <option value="">Elegí…</option>
                  {f.candidatas.map((c) => (
                    <option key={c.paradaId} value={c.paradaId}>
                      {c.nombre}
                      {c.km !== null ? ` · ${formatearNumero(c.km, 0)} km` : ''}
                      {c.eta ? ` · ${hora(c.eta, zonaHoraria)}` : ''}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo label="Por qué (opcional)">
                <input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} />
              </Campo>
              <button
                type="button"
                className={BOTON_PRIMARIO}
                disabled={decidir.isPending || otra === ''}
                onClick={() =>
                  void envio.enviar(decidir.mutateAsync({ id: f.id, paradaId: otra === '' ? null : otra, motivo: motivo.trim() || null }), () => {
                    setCambiando(false);
                    setOtra('');
                    setMotivo('');
                  })
                }
              >
                Guardar
              </button>
              <button type="button" className="text-sm text-tinta-suave hover:underline" onClick={() => setCambiando(false)}>
                Cancelar
              </button>
            </>
          )}
        </div>
      )}
      <ErrorBase error={envio.error} />
    </li>
  );
}

type Form = { id: number | null; nombre: string; pais: 'AR' | 'CL' | 'UY'; link: string; latitud: string; longitud: string; notas: string };
const VACIO: Form = { id: null, nombre: '', pais: 'AR', link: '', latitud: '', longitud: '', notas: '' };
const numero = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

function ListadoParadas({ puedeEditar }: { puedeEditar: boolean }) {
  const { data, isLoading } = useParadasSeguras(true);
  const guardar = useGuardarParada();
  const baja = useBajaParada();
  const reactivar = useReactivarParada();
  const envio = useEnvio();
  const [form, setForm] = useState<Form | null>(null);
  if (isLoading) return <p className="text-sm text-tinta-suave">Leyendo el listado…</p>;
  if (!data) return null;
  const editar = (p: ParadaSegura) =>
    setForm({
      id: p.id,
      nombre: p.nombre,
      pais: (p.pais === 'CL' || p.pais === 'UY' ? p.pais : 'AR') as Form['pais'],
      link: p.link ?? '',
      latitud: p.latitud === null ? '' : String(p.latitud),
      longitud: p.longitud === null ? '' : String(p.longitud),
      notas: p.notas ?? '',
    });
  return (
    <div className="space-y-2 rounded-lg bg-fondo/40 p-3 text-sm">
      {puedeEditar && !form && (
        <button type="button" className={BOTON_SECUNDARIO} onClick={() => setForm(VACIO)}>
          <Plus className="size-4" /> Agregar una parada segura
        </button>
      )}
      {form && (
        <div className="grid gap-2 rounded-lg border border-borde bg-panel p-3 sm:grid-cols-3">
          <Campo label="Nombre *" error={envio.campo('nombre')}>
            <input value={form.nombre} maxLength={120} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
          </Campo>
          <Campo label="País">
            <select value={form.pais} onChange={(e) => setForm({ ...form, pais: e.target.value as Form['pais'] })}>
              <option value="AR">Argentina</option>
              <option value="CL">Chile</option>
              <option value="UY">Uruguay</option>
            </select>
          </Campo>
          <Campo label="Link de Google Maps" error={envio.campo('link')}>
            <input value={form.link} maxLength={500} placeholder="https://maps.app.goo.gl/…" onChange={(e) => setForm({ ...form, link: e.target.value })} />
          </Campo>
          <Campo label="Latitud (si no hay link)" error={envio.campo('latitud')}>
            <input inputMode="decimal" value={form.latitud} onChange={(e) => setForm({ ...form, latitud: e.target.value })} />
          </Campo>
          <Campo label="Longitud (si no hay link)" error={envio.campo('longitud')}>
            <input inputMode="decimal" value={form.longitud} onChange={(e) => setForm({ ...form, longitud: e.target.value })} />
          </Campo>
          <Campo label="Notas">
            <input value={form.notas} maxLength={500} onChange={(e) => setForm({ ...form, notas: e.target.value })} />
          </Campo>
          <p className="text-xs text-tinta-suave sm:col-span-3">
            Con el link alcanza: el sistema saca las coordenadas. Si cambiás el link de una parada, borrá la latitud y la longitud para que las vuelva a sacar.
          </p>
          <div className="flex flex-wrap gap-2 sm:col-span-3">
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={guardar.isPending}
              onClick={() =>
                void envio.enviar(
                  guardar.mutateAsync({
                    id: form.id,
                    nombre: form.nombre,
                    pais: form.pais,
                    link: form.link.trim() || null,
                    latitud: numero(form.latitud),
                    longitud: numero(form.longitud),
                    notas: form.notas.trim() || null,
                  }),
                  () => setForm(null),
                )
              }
            >
              {guardar.isPending && <LoaderCircle className="size-4 animate-spin" />} Guardar
            </button>
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      <ErrorBase error={envio.error} />
      <ul className="divide-y divide-borde rounded-lg border border-borde bg-panel">
        {data.map((p) => (
          <li key={p.id} className={cn('flex flex-wrap items-center gap-2 p-2', !p.activa && 'opacity-60')}>
            <span className="font-medium text-tinta">{p.nombre}</span>
            <span className="text-xs text-tinta-suave">{p.pais}</span>
            {p.latitud === null && <Chip tono="alerta">Sin coordenadas</Chip>}
            {!p.activa && <Chip tono="neutro">De baja{p.bajaMotivo ? `: ${p.bajaMotivo}` : ''}</Chip>}
            {p.link && (
              <a href={p.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-marca hover:underline">
                <ExternalLink className="size-3.5" /> Mapa
              </a>
            )}
            {puedeEditar && (
              <span className="ml-auto flex flex-wrap items-center gap-2">
                <button type="button" className="text-marca hover:underline" onClick={() => editar(p)}>
                  Editar
                </button>
                {p.activa ? (
                  <AccionConMotivo
                    etiqueta="Dar de baja"
                    titulo={`Dar de baja ${p.nombre}`}
                    explicacion="Deja de recomendarse. Se puede volver a activar."
                    ocupado={baja.isPending}
                    error={envio.error}
                    onConfirmar={async (motivo) => {
                      const r = await baja.mutateAsync({ id: p.id, motivo });
                      if (!r.ok) envio.setError(r.error);
                      return r.ok;
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={BOTON_SECUNDARIO}
                    disabled={reactivar.isPending}
                    onClick={() => void envio.enviar(reactivar.mutateAsync({ id: p.id }), () => undefined)}
                  >
                    Reactivar
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
