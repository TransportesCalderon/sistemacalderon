'use client';

import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, LoaderCircle, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import type { ActionResult } from '@/server/actions/result';
import { Cargando, Chip, Encabezado, ErrorBase, ErrorLectura, type Tono } from '@/modules/combustible/components/comun/ui';
import { cn } from '@/shared/lib/cn';
import { invalidar } from '@/shared/query/invalidar';
import { browserDb } from '@/shared/supabase/browser';
import { BOTON_ICONO, BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { anularVencimientoAdmin, guardarVencimientoAdmin, renovarVencimientoAdmin } from '../actions/vencimientos-admin.actions';
import {
  ETIQUETA_VENC_ADMIN,
  porCategoria,
  resumenVencAdmin,
  type EstadoVencAdmin,
  type VencimientoAdmin,
  type VencimientosAdminDatos,
} from '../domain/vencimientos-admin';
import { vencimientosAdminRepository } from '../repositories/vencimientos-admin.repository';

const TONO: Record<EstadoVencAdmin, Tono> = { vencido: 'error', por_vencer: 'alerta', al_dia: 'exito' };
const CONTROL = 'w-full rounded-md border border-borde bg-panel px-3 py-2 text-sm outline-none focus:border-marca';
const fechaDia = (f: string) => (/^\d{4}-\d{2}-\d{2}$/.test(f) ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
function textoDias(dias: number): string {
  if (dias === 0) return 'vence hoy';
  if (dias === 1) return 'vence mañana';
  if (dias > 0) return `vence en ${dias} días`;
  return dias === -1 ? 'venció ayer' : `venció hace ${-dias} días`;
}

function useEscritura<I, T>(accion: (input: I) => Promise<ActionResult<T>>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: accion, onSuccess: (r) => (r.ok ? invalidar(qc, 'vencimientoAdmin') : undefined) });
}

/**
 * Migración 444 · Administración › Vencimientos: lo que vence y no es de un camión ni de una operación (carnets de conducir,
 * dominios web, revisión técnica de los rodados particulares, seguros…). Los de camiones y semis siguen en Mantenimiento.
 * Rojo = vencido, amarillo = por vencer, verde = al día. Iris avisa al responsable y a Gerencia antes de que venza.
 */
export function VencimientosAdmin() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['finanzas', 'vencimientos-admin'] as const,
    queryFn: () => vencimientosAdminRepository(browserDb()).lista(),
    refetchInterval: 10 * 60_000,
  });
  const [abierto, setAbierto] = useState<{ modo: 'nuevo' } | { modo: 'editar' | 'renovar' | 'quitar'; id: number } | null>(null);

  if (isLoading) return <Cargando texto="Buscando los vencimientos…" />;
  if (isError || !data)
    return (
      <div className="space-y-2">
        <ErrorLectura texto="No se pudieron leer los vencimientos administrativos." onReintentar={() => void refetch()} error={error} />
        <p className="text-sm text-tinta-suave">
          Los ven Gerencia, Finanzas y TI. Si dice que la función no existe, falta correr la migración <b>vencimientos_administrativos</b>.
        </p>
      </div>
    );

  const r = resumenVencAdmin(data.items);
  const cerrar = () => setAbierto(null);

  return (
    <div className="space-y-5">
      <Encabezado titulo="Vencimientos administrativos" subtitulo="Administración">
        <button type="button" className={BOTON_PRIMARIO} onClick={() => setAbierto({ modo: 'nuevo' })}>
          <Plus className="size-4" /> Nuevo vencimiento
        </button>
      </Encabezado>
      <p className="text-sm text-tinta-suave">
        Lo que vence y no es de un camión ni de una operación: carnets de conducir, dominios web, revisión técnica de los rodados particulares, seguros y lo
        que haga falta. Iris avisa al responsable y a Gerencia cuando entra en el plazo de aviso, a los 7 días y el día que vence. Los de camiones y semis
        siguen en Mantenimiento › Vencimientos.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        {(['vencido', 'por_vencer', 'al_dia'] as const).map((e) => (
          <div key={e} className={cn(TARJETA, 'p-4')}>
            <p className="text-sm text-tinta-suave">{e === 'vencido' ? 'Vencidos' : e === 'por_vencer' ? 'Por vencer' : 'Al día'}</p>
            <p className={cn('text-3xl font-semibold tabular-nums', e === 'vencido' ? 'text-error' : e === 'por_vencer' ? 'text-alerta' : 'text-exito')}>{r[e]}</p>
          </div>
        ))}
      </div>

      {abierto?.modo === 'nuevo' && <Formulario datos={data} v={null} onListo={cerrar} />}

      {data.items.length === 0 ? (
        <div className={cn(TARJETA, 'flex items-center gap-3 p-5 text-sm text-tinta-suave')}>
          <CalendarClock className="size-6" /> Todavía no hay vencimientos cargados. Empezá con «Nuevo vencimiento».
        </div>
      ) : (
        <div className={cn(TARJETA, 'overflow-x-auto')}>
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-borde bg-fondo text-left text-xs uppercase text-tinta-suave">
              <tr>
                <th className="px-3 py-2 font-semibold">Qué vence</th>
                <th className="px-3 py-2 font-semibold">Vence</th>
                <th className="px-3 py-2 font-semibold">Estado</th>
                <th className="px-3 py-2 font-semibold">Responsable</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {porCategoria(data.items).map((g) => (
                <Fragment key={g.categoria}>
                  <tr className="bg-fondo">
                    <td colSpan={5} className="px-3 py-1.5 text-xs font-semibold uppercase text-tinta-suave">
                      {g.categoria} · {g.items.length}
                    </td>
                  </tr>
                  {g.items.map((v) => (
                    <Fragment key={v.id}>
                      <tr>
                        <td className="px-3 py-2 align-top">
                          <span className="font-medium text-tinta">{v.nombre}</span>
                          {(v.titular || v.observacion) && <span className="block text-xs text-tinta-suave">{[v.titular, v.observacion].filter(Boolean).join(' · ')}</span>}
                          {v.historial.length > 0 && (
                            <span className="block text-xs text-tinta-suave">
                              Antes: {v.historial.slice(0, 3).map((h) => fechaDia(h.vence)).join(', ')}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 align-top tabular-nums">
                          {fechaDia(v.vence)}
                          <span className={cn('block text-xs', v.estado === 'vencido' ? 'text-error' : v.estado === 'por_vencer' ? 'text-alerta' : 'text-tinta-suave')}>
                            {textoDias(v.dias)}
                          </span>
                        </td>
                        <td className="px-3 py-2 align-top">
                          <Chip tono={TONO[v.estado]}>{ETIQUETA_VENC_ADMIN[v.estado]}</Chip>
                          <span className="block text-xs text-tinta-suave">avisa {v.diasAviso} días antes</span>
                        </td>
                        <td className="px-3 py-2 align-top">{v.responsable ?? <span className="text-tinta-suave">Gerencia</span>}</td>
                        <td className="px-3 py-2 text-right align-top">
                          <span className="inline-flex items-center gap-1">
                            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setAbierto({ modo: 'renovar', id: v.id })}>
                              <RefreshCw className="size-4" /> Renovar
                            </button>
                            <button type="button" className={BOTON_ICONO} aria-label="Corregir" title="Corregir" onClick={() => setAbierto({ modo: 'editar', id: v.id })}>
                              <Pencil className="size-4" />
                            </button>
                            <button type="button" className={BOTON_ICONO} aria-label="Quitar" title="Quitar" onClick={() => setAbierto({ modo: 'quitar', id: v.id })}>
                              <Trash2 className="size-4" />
                            </button>
                          </span>
                        </td>
                      </tr>
                      {abierto && abierto.modo !== 'nuevo' && abierto.id === v.id && (
                        <tr>
                          <td colSpan={5} className="bg-fondo px-3 py-3">
                            {abierto.modo === 'editar' && <Formulario datos={data} v={v} onListo={cerrar} />}
                            {abierto.modo === 'renovar' && <Renovar v={v} onListo={cerrar} />}
                            {abierto.modo === 'quitar' && <Quitar v={v} onListo={cerrar} />}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Formulario({ datos, v, onListo }: { datos: VencimientosAdminDatos; v: VencimientoAdmin | null; onListo: () => void }) {
  const guardar = useEscritura(guardarVencimientoAdmin);
  const envio = useEnvio();
  const [categoria, setCategoria] = useState(v?.categoria ?? '');
  const [nombre, setNombre] = useState(v?.nombre ?? '');
  const [titular, setTitular] = useState(v?.titular ?? '');
  const [vence, setVence] = useState(v?.vence ?? '');
  const [diasAviso, setDiasAviso] = useState(String(v?.diasAviso ?? 30));
  const [responsable, setResponsable] = useState(v?.responsableId ? String(v.responsableId) : '');
  const [observacion, setObservacion] = useState(v?.observacion ?? '');
  return (
    <div className={cn(v ? '' : cn(TARJETA, 'p-4'), 'space-y-3')}>
      <p className="text-sm font-semibold text-tinta">{v ? 'Corregir' : 'Nuevo vencimiento'}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Campo label="Tipo" ayuda="Elegí uno de la lista o escribí uno nuevo">
          <input className={CONTROL} list="venc-admin-categorias" value={categoria} maxLength={60} onChange={(e) => setCategoria(e.target.value)} placeholder="Carnet de conducir, Dominio web…" />
        </Campo>
        <Campo label="Qué es lo que vence">
          <input className={CONTROL} value={nombre} maxLength={120} onChange={(e) => setNombre(e.target.value)} placeholder="irontrack.cl, carnet de…, RTO de la camioneta…" />
        </Campo>
        <Campo label="De quién o de qué (opcional)">
          <input className={CONTROL} value={titular} maxLength={120} onChange={(e) => setTitular(e.target.value)} placeholder="Persona, patente o proveedor" />
        </Campo>
        <Campo label="Vence el">
          <input className={CONTROL} type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
        </Campo>
        <Campo label="Avisar con estos días de anticipación">
          <input className={CONTROL} inputMode="numeric" value={diasAviso} onChange={(e) => setDiasAviso(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </Campo>
        <Campo label="Responsable" ayuda="A quién le avisa Iris (además de Gerencia)">
          <select className={CONTROL} value={responsable} onChange={(e) => setResponsable(e.target.value)}>
            <option value="">Solo Gerencia</option>
            {datos.responsables.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <Campo label="Nota (opcional)">
        <input className={CONTROL} value={observacion} maxLength={500} onChange={(e) => setObservacion(e.target.value)} placeholder="Dónde se renueva, cuánto cuesta, con quién hablar…" />
      </Campo>
      <datalist id="venc-admin-categorias">
        {datos.categorias.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <ErrorBase error={envio.error} />
      <div className="flex gap-2">
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={guardar.isPending}
          onClick={() =>
            void envio.enviar(
              guardar.mutateAsync({
                id: v?.id ?? null,
                categoria,
                nombre,
                titular: titular.trim() || null,
                vence,
                diasAviso: Number(diasAviso) || 30,
                responsableId: responsable ? Number(responsable) : null,
                observacion: observacion.trim() || null,
              }),
              onListo,
            )
          }
        >
          {guardar.isPending && <LoaderCircle className="size-4 animate-spin" />} Guardar
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onListo}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function Renovar({ v, onListo }: { v: VencimientoAdmin; onListo: () => void }) {
  const renovar = useEscritura(renovarVencimientoAdmin);
  const envio = useEnvio();
  const [vence, setVence] = useState('');
  const [observacion, setObservacion] = useState('');
  return (
    <div className="space-y-3">
      <p className="text-sm text-tinta">
        Renovar <strong>{v.nombre}</strong> (vencía el {fechaDia(v.vence)}). La fecha anterior queda en el historial.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo label="Nuevo vencimiento">
          <input className={CONTROL} type="date" value={vence} min={v.vence} onChange={(e) => setVence(e.target.value)} />
        </Campo>
        <Campo label="Nota (opcional)">
          <input className={CONTROL} value={observacion} maxLength={500} onChange={(e) => setObservacion(e.target.value)} />
        </Campo>
      </div>
      <ErrorBase error={envio.error} />
      <div className="flex gap-2">
        <button type="button" className={BOTON_PRIMARIO} disabled={renovar.isPending} onClick={() => void envio.enviar(renovar.mutateAsync({ id: v.id, vence, observacion: observacion.trim() || null }), onListo)}>
          {renovar.isPending && <LoaderCircle className="size-4 animate-spin" />} Renovar
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onListo}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function Quitar({ v, onListo }: { v: VencimientoAdmin; onListo: () => void }) {
  const anular = useEscritura(anularVencimientoAdmin);
  const envio = useEnvio();
  const [motivo, setMotivo] = useState('');
  return (
    <div className="space-y-3">
      <p className="text-sm text-tinta">
        Quitar <strong>{v.nombre}</strong> de la lista: deja de avisar. Si solo cambió la fecha, usá «Renovar».
      </p>
      <Campo label="Por qué se quita">
        <input className={CONTROL} value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ya no se usa, se vendió el vehículo…" />
      </Campo>
      <ErrorBase error={envio.error} />
      <div className="flex gap-2">
        <button type="button" className={BOTON_PRIMARIO} disabled={anular.isPending} onClick={() => void envio.enviar(anular.mutateAsync({ id: v.id, motivo }), onListo)}>
          {anular.isPending && <LoaderCircle className="size-4 animate-spin" />} Quitar
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onListo}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
