'use client';

import { useFaltaEnOperacion } from '@/modules/hoy/components/aviso-operaciones-incompletas';
import { QuienLaLlevo } from './historial/historial';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, ClipboardList, Copy, LoaderCircle, Plus, Repeat, Search, Snowflake, Undo2, X } from 'lucide-react';
import { Panel, TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { Cargando, Encabezado, ErrorBase, ErrorLectura, Vacio } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { diaHora } from '@/modules/pizarra/components/formato';
import { normalizar } from '@/modules/pizarra/domain/pizarra.filtros';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia, horaLocalAIso, hoyEnZona, isoAHoraLocal } from '@/shared/lib/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CONTROL_FILTRO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { SelectTipoCarga } from '@/modules/catalogos/components/tipos-carga';
import type { FechaDia } from '@/shared/types/dominio';
import type { AltaEntrada } from '../domain/operacion.schemas';
import {
  ESTADO_INFO,
  FACTURACION_OP_INFO,
  GRUPOS_FILTRO,
  HITO_ETIQUETA,
  PASOS_CON_ODOMETRO,
  PASOS_CON_PANEL,
  PASO_OPERACION_ETIQUETA,
  TIPO_OPERACION_ETIQUETA,
  TIPOS_OPERACION,
  esAbierta,
  etiquetaTipo,
  type GrupoFiltro,
  type Operacion,
  type PasoOperacion,
} from '../domain/operacion.types';
import {
  useAltaOperaciones,
  useAnularHito,
  useAsignarEquipo,
  useAsignarGenset,
  useAsignarTercero,
  useAvanzarOperacion,
  useBasesOperativas,
  useCambiarChofer,
  useCambiarTractorEnRuta,
  useChoferDeTractor,
  usePasarAFletero,
  useCancelarOperacion,
  useDejarEnBase,
  useGensetsOperacion,
  useAgentesTransporte,
  useGuardarOperacion,
  usePrecioOperacion,
  useLineas,
  useOperaciones,
  useOpcionesViaje,
  useQuitarEquipo,
  useSeguirConOtroTractor,
  useSugerenciaCliente,
  useTramosOperacion,
  useTransportistas,
  useViajesEnVivo,
  useVolverPaso,
} from '../queries/hooks';
import { Lista } from './viajes-pantalla';
import { SeguimientoOperacion } from '@/modules/chofer/components/seguimiento-operacion';
import { CompartirSeguimiento } from './compartir-seguimiento';
import { NombreEnlazado } from '@/shared/ui/nombre-enlazado';
import { ConformeDescarga } from './conforme-descarga';

const RELEVO_PASOS: readonly PasoOperacion[] = ['en_base', 'seguir'];
const MONEDAS_COSTO = ['USD', 'CLP', 'ARS'] as const;
const MONEDAS_PRECIO = ['USD', 'CLP', 'ARS'] as const;

export type Abierto =
  | { tipo: 'nueva'; base?: Operacion }
  | { tipo: 'detalle' | 'modificar' | 'equipo' | 'tercero' | 'cancelar' | 'en_base' | 'seguir' | 'relevo'; o: Operacion }
  | { tipo: 'paso'; o: Operacion; paso: PasoOperacion; error?: ErrorAccion | null }
  | null;

const aIso = (local: string, zona: string) => (local ? (horaLocalAIso(local, zona) ?? local) : '');
const aLocal = (iso: string | null, zona: string) => (iso ? isoAHoraLocal(iso, zona) : '');
const primeroDelMes = (hoy: FechaDia) => `${hoy.slice(0, 8)}01` as FechaDia;

/**
 * Operación > Operaciones (Logística, migraciones 41 y 42). Todo desde una pantalla: alta corta,
 * y en cada fila el botón con el paso que sigue (un clic, ahora). Qué sigue lo decide la base
 * (ops.fn_pasos); acá solo se muestra y sus mensajes se ven tal cual.
 */
export function OperacionesPantalla({ opInicial, nueva = false }: { opInicial?: number; nueva?: boolean }) {
  const { zonaHoraria } = useSesion();
  const puede = useCan('operacion.servicios:editar');
  const vivo = useViajesEnVivo();
  const hoy = hoyEnZona(zonaHoraria);
  const [desde, setDesde] = useState<string>(primeroDelMes(hoy));
  const [hasta, setHasta] = useState<string>(hoy);
  const [texto, setTexto] = useState(opInicial ? String(opInicial) : '');
  const [grupo, setGrupo] = useState<GrupoFiltro>('todos');
  // 07/11/2026: las que tienen datos incompletos (línea, precio…; quedaron así de la importación de Redline)
  const [incompletas, setIncompletas] = useState(false);
  // Migración 101: de entrada solo las activas; las entregadas y canceladas quedan en «Históricas».
  const [vista, setVista] = useState<'activas' | 'historicas'>('activas');
  const [abierto, setAbiertoEstado] = useState<Abierto>(nueva && puede ? { tipo: 'nueva' } : null);
  // ?op=<nro>: la ficha de esa operación se abre sola hasta que se toque otra cosa.
  const [auto, setAuto] = useState(!!opInicial);
  const setAbierto = (a: Abierto) => {
    setAuto(false);
    setAbiertoEstado(a);
  };
  const { data, isPending, isError, refetch } = useOperaciones((desde || null) as FechaDia | null, (hasta || null) as FechaDia | null);

  const buscadas = useMemo(() => {
    const t = normalizar(texto);
    return (data ?? []).filter(
      (o) =>
        o.activa === (vista === 'activas') &&
        (!incompletas || o.faltan.length > 0) &&
        (!t ||
        [String(o.numero), o.redline ? String(o.redline.numero) : null, o.cliente, o.linea, o.contenedor, o.chofer, o.tractor, o.semi, o.booking, o.crt, o.mic, o.guia, o.transportista, o.facturacion?.conNumero ? o.facturacion.numero : null].some(
          (c) => normalizar(c).includes(t),
        )),
    );
  }, [data, texto, vista, incompletas]);
  const cantIncompletas = (data ?? []).filter((o) => o.activa === (vista === 'activas') && o.faltan.length > 0).length;
  const totalActivas = (data ?? []).filter((o) => o.activa).length;
  const grupos = GRUPOS_FILTRO.filter((g) => g.id === 'todos' || (vista === 'historicas') === (g.id === 'entregado' || g.id === 'cancelado'));
  const cambiarVista = (v: 'activas' | 'historicas') => {
    setVista(v);
    setGrupo('todos');
  };
  const cuenta = (g: (typeof GRUPOS_FILTRO)[number]) =>
    g.estados === null ? buscadas.length : buscadas.filter((o) => (g.estados as readonly string[]).includes(o.estadoLogistica)).length;
  const actual = grupos.find((g) => g.id === grupo) ?? GRUPOS_FILTRO[0];
  const filas = actual.estados === null ? buscadas : buscadas.filter((o) => (actual.estados as readonly string[]).includes(o.estadoLogistica));
  const abrirDe = (o: Operacion): Abierto => {
    if (abierto && 'o' in abierto && abierto.o.servicioId === o.servicioId) return { ...abierto, o } as Abierto;
    return auto && opInicial === o.numero ? { tipo: 'detalle', o } : null;
  };

  return (
    <div className="space-y-4">
      <Encabezado titulo="Operaciones" subtitulo="Operación · Logística">
        <span className="flex items-center gap-1.5 text-xs text-tinta-suave">
          <span className={cn('size-2 rounded-full', vivo === 'en_vivo' ? 'bg-exito' : 'bg-[#fdb022]')} />
          {vivo === 'en_vivo' ? 'En vivo' : 'Actualiza cada minuto'}
        </span>
        <Link href="/pizarra" className={BOTON_SECUNDARIO}>
          Pizarra Azul
        </Link>
        {puede && (
          <button type="button" className={BOTON_PRIMARIO} onClick={() => setAbierto({ tipo: 'nueva' })}>
            <Plus className="size-4" /> Nueva operación
          </button>
        )}
      </Encabezado>

      {abierto?.tipo === 'nueva' && <FormOperacion base={abierto.base} duplicar zona={zonaHoraria} onCerrar={() => setAbierto(null)} />}

      <div className="flex gap-1 border-b border-borde" role="tablist" aria-label="Activas o históricas">
        {(
          [
            ['activas', `Activas (${totalActivas})`],
            ['historicas', 'Históricas'],
          ] as const
        ).map(([id, t]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={vista === id}
            onClick={() => cambiarVista(id)}
            className={cn('-mb-px border-b-2 px-3 py-2 text-sm', vista === id ? 'border-marca font-medium text-marca' : 'border-transparent text-tinta-suave hover:text-tinta')}
          >
            {t}
          </button>
        ))}
      </div>

      <section className="flex flex-wrap items-center gap-2">
        <label className="relative block w-full max-w-xs">
          <span className="sr-only">Buscar</span>
          <Search className="absolute top-2.5 left-2.5 size-4 text-tinta-suave" />
          <input
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Nro., cliente, contenedor, chofer, factura…"
            className={cn(CONTROL_FILTRO, 'w-full pl-8')}
          />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por estado">
          {grupos.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={grupo === g.id}
              onClick={() => setGrupo(g.id)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold',
                g.clase,
                grupo === g.id ? 'ring-2 ring-tinta ring-offset-1' : 'opacity-80 hover:opacity-100',
              )}
            >
              {g.etiqueta} <span className="tabular-nums">{cuenta(g)}</span>
            </button>
          ))}
        </div>
        {(cantIncompletas > 0 || incompletas) && (
          <button
            type="button"
            aria-pressed={incompletas}
            onClick={() => setIncompletas(!incompletas)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md border border-alerta/50 bg-alerta-suave px-3 text-xs font-semibold text-alerta',
              incompletas ? 'ring-2 ring-tinta ring-offset-1' : 'opacity-80 hover:opacity-100',
            )}
          >
            Datos incompletos <span className="tabular-nums">{cantIncompletas}</span>
          </button>
        )}
        {vista === 'historicas' && (
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-tinta-suave">
            Fecha de la operación entre
            <input type="date" aria-label="Desde" className={CONTROL_FILTRO} value={desde} onChange={(e) => setDesde(e.target.value)} />
            <span>y</span>
            <input type="date" aria-label="Hasta" className={CONTROL_FILTRO} value={hasta} onChange={(e) => setHasta(e.target.value)} />
          </div>
        )}
      </section>

      <div className={cn(TARJETA, 'overflow-x-auto')}>
        {isPending ? (
          <Cargando texto="Cargando operaciones…" />
        ) : isError ? (
          <ErrorLectura texto="No se pudieron cargar las operaciones." onReintentar={() => refetch()} />
        ) : filas.length === 0 ? (
          <Vacio
            icono={<ClipboardList className="size-5" />}
            texto={
              buscadas.length > 0 || texto
                ? 'Ninguna operación coincide con el filtro.'
                : vista === 'activas'
                  ? 'No hay operaciones activas.'
                  : 'No hay operaciones entregadas ni canceladas en esas fechas.'
            }
          />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-borde bg-fondo">
              <tr>
                <th className={TH}>Nro. Op.</th>
                <th className={TH}>Cliente</th>
                <th className={TH}>Línea</th>
                <th className={TH}>Presentación</th>
                <th className={TH}>Estado</th>
                <th className={TH}>Chofer · equipo</th>
                <th className={TH}>Contenedor</th>
                {puede && <th className={TH}>Siguiente paso</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {filas.map((o) => (
                <FilaOperacion key={o.servicioId} o={o} zona={zonaHoraria} puede={puede} abierto={abrirDe(o)} onAbrir={setAbierto} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/** Migración 101: facturada o cobrada (aparte del estado del viaje). Las entregadas sin facturar lo dicen. */
function FacturacionMarca({ o }: { o: Operacion }) {
  if (o.facturacion) {
    const f = FACTURACION_OP_INFO[o.facturacion.estado];
    // Pedido de Gerencia (17/11/2026): al lado del estado, el número de la factura
    const nro = o.facturacion.conNumero ? ` · N° ${o.facturacion.numero}` : o.facturacion.estado !== 'prefactura' ? ' · sin número' : '';
    return (
      <span className={cn('mt-0.5 block text-[11px] font-medium whitespace-nowrap', f.clase)}>
        {f.etiqueta}
        {nro}
      </span>
    );
  }
  if (o.estado === 'entregado') return <span className="mt-0.5 block text-[11px] font-medium whitespace-nowrap text-[#b54708]">Sin facturar</span>;
  return null;
}

function EstadoChip({ o }: { o: Operacion }) {
  const e = ESTADO_INFO[o.estadoLogistica];
  return (
    <span className={cn('inline-flex h-5 items-center rounded-[3px] px-1.5 text-xs font-semibold whitespace-nowrap', e.clase)}>{e.etiqueta}</span>
  );
}

/**
 * Hace un paso con un clic (ahora). Si la base pide algo más (el odómetro sin telemetría, el motivo de
 * la demora) abre el panel del paso con su mensaje para completarlo.
 */
function useUnClic(o: Operacion, onAbrir: (a: Abierto) => void) {
  const avanzar = useAvanzarOperacion();
  const [enCurso, setEnCurso] = useState<PasoOperacion | null>(null);
  const hacer = async (paso: PasoOperacion) => {
    if (paso === 'equipo') return onAbrir({ tipo: 'equipo', o });
    // Migración 125: el cambio de tractor pide la base, o el tractor y el chofer
    if (paso === 'en_base' || paso === 'seguir') return onAbrir({ tipo: paso, o });
    if (paso === 'demora') return onAbrir({ tipo: 'paso', o, paso });
    setEnCurso(paso);
    const r = await avanzar.mutateAsync({ servicioId: o.servicioId, paso, momento: '', odometroKm: '', detalle: '' });
    setEnCurso(null);
    if (!r.ok) onAbrir({ tipo: 'paso', o, paso, error: r.error });
  };
  return { hacer, enCurso };
}

function BotonPaso({ paso, principal, enCurso, onClick }: { paso: PasoOperacion; principal?: boolean; enCurso: PasoOperacion | null; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={enCurso !== null}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold whitespace-nowrap disabled:opacity-60',
        principal ? 'bg-marca text-white hover:bg-marca/90' : 'border border-borde bg-panel text-tinta hover:bg-hover',
      )}
    >
      {enCurso === paso && <LoaderCircle className="size-3.5 animate-spin" />}
      {PASO_OPERACION_ETIQUETA[paso]}
    </button>
  );
}

function FilaOperacion({
  o,
  zona,
  puede,
  abierto,
  onAbrir,
}: {
  o: Operacion;
  zona: string;
  puede: boolean;
  abierto: Abierto;
  onAbrir: (a: Abierto) => void;
}) {
  const { hacer, enCurso } = useUnClic(o, onAbrir);
  const sinEquipo = !o.tramoId && !o.transportistaId;
  const abiertoAqui = !!abierto;
  const falta = useFaltaEnOperacion(o.numero);
  return (
    <>
      <tr
        className={cn('cursor-pointer hover:bg-hover/60', abiertoAqui && 'bg-marca-suave/50', falta && !abiertoAqui && 'bg-error-suave')}
        onClick={() => onAbrir(abiertoAqui ? null : { tipo: 'detalle', o })}
      >
        <td className={cn(TD, 'whitespace-nowrap')}>
          <span className="inline-flex items-center gap-1 font-mono font-semibold text-marca">
            {abiertoAqui ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            {o.numero}
          </span>
          <span className="block pl-[18px] text-[11px] text-tinta-suave">{etiquetaTipo(o.tipo)}</span>
          {o.redline && <span className="block pl-[18px] text-[11px] text-tinta-suave">Redline {o.redline.numero}</span>}
        </td>
        <td className={cn(TD, 'font-medium text-tinta')}>
          {o.cliente}
          {falta && <span className="block text-xs font-semibold text-error">{falta}</span>}
          {o.producto && <span className="block text-xs font-normal text-tinta-suave">{o.producto}</span>}
        </td>
        <td className={cn(TD, 'font-mono text-xs whitespace-nowrap')}>
          {o.linea ?? (
            <span className="font-sans">
              {o.origen} → {o.destino}
            </span>
          )}
          {o.faltan.length > 0 && <span className="block font-sans text-[11px] text-alerta">Falta: {o.faltan.join(', ')}</span>}
        </td>
        <td className={cn(TD, 'whitespace-nowrap')}>{diaHora(o.fechaPresentacion, zona)}</td>
        <td className={TD}>
          <EstadoChip o={o} />
          <FacturacionMarca o={o} />
        </td>
        <td className={cn(TD, 'text-xs')}>
          {sinEquipo ? (
            <span className="font-medium text-[#b54708]">Sin equipo</span>
          ) : (
            <>
              <span className="font-medium text-tinta">{o.chofer ?? '—'}</span>
              <span className="block font-mono text-tinta-suave">
                {[o.tractor, o.semi].filter(Boolean).join(' · ')}
                {o.transportista && <span className="font-sans"> · {o.transportista}</span>}
              </span>
            </>
          )}
          {o.genset && (
            <span className="mt-0.5 flex items-center gap-1 font-mono text-[#0b4a85]">
              <Snowflake className="size-3" /> {o.genset}
            </span>
          )}
        </td>
        <td className={cn(TD, 'font-mono text-xs')}>
          {o.contenedor ?? '—'}
          {o.tipoContenedor && <span className="block font-sans text-tinta-suave">{o.tipoContenedor}</span>}
          {o.contenedorVacio && <span className="block font-sans text-[#b54708]">Contenedor vacío</span>}
        </td>
        {puede && (
          <td className={cn(TD, 'whitespace-nowrap')}>
            {o.siguiente ? (
              <BotonPaso paso={o.siguiente} principal enCurso={enCurso} onClick={() => void hacer(o.siguiente as PasoOperacion)} />
            ) : (
              <span className="text-xs text-tinta-suave">—</span>
            )}
          </td>
        )}
      </tr>
      {abierto && (
        <tr>
          <td colSpan={puede ? 8 : 7} className="px-3 pb-4">
            <Detalle o={o} zona={zona} puede={puede} abierto={abierto} onAbrir={onAbrir} />
          </td>
        </tr>
      )}
    </>
  );
}

// ------------------------------------------------------------------ ficha

function Dato({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-tinta-suave">{label}</dt>
      <dd className={cn('text-sm text-tinta', mono && 'font-mono')}>{children}</dd>
    </div>
  );
}

/** Sprint 1: se exporta para la ficha de la operación en el panel (operacion-ficha.tsx). */
export function Detalle({ o, zona, puede, abierto, onAbrir }: { o: Operacion; zona: string; puede: boolean; abierto: Abierto; onAbrir: (a: Abierto) => void }) {
  const { hacer, enCurso } = useUnClic(o, onAbrir);
  const anular = useAnularHito();
  const envioAnular = useEnvio();
  const cerrar = () => onAbrir({ tipo: 'detalle', o });
  const tipo = abierto?.tipo;
  const abiertaOp = esAbierta(o);
  const cerrada = ['entregado', 'facturado', 'cancelado'].includes(o.estado);
  // Migración 172: la tara del contenedor (se lee aparte, como el precio)
  const { data: extra } = usePrecioOperacion(o.servicioId, true);
  // Relevo de chofer desde la operación (el mismo de Viajes; la base controla todo)
  const puedeRelevo = useCan('operacion.tramos:editar') && !!o.tramoId && !o.transportistaId && o.estado === 'en_curso';
  // Todos los relevos (chofer, tractor, base, fletero) se hacen desde «Relevo»: no van como botones sueltos
  const pasosVisibles = o.posibles.filter((p) => !RELEVO_PASOS.includes(p));
  const enBase = o.posibles.includes('seguir');

  // Solo lo que tiene dato: la ficha corta se lee de un vistazo.
  const datos: [string, ReactNode, boolean?][] = (
    [
      ['Retiro', o.lugarRetiro],
      ['Carga', o.origen],
      ['Aduana', o.lugarAduana],
      ['Entrega', o.destino],
      ['Presentación', o.fechaPresentacion && diaHora(o.fechaPresentacion, zona)],
      ['Entrega programada', o.fechaEntrega && diaHora(o.fechaEntrega, zona)],
      ['Salió / cargó', o.inicioReal && diaHora(o.inicioReal, zona)],
      ['Entregó', o.finReal && diaHora(o.finReal, zona)],
      ['Booking · BL', o.booking, true],
      ['Nro. PO', o.referenciaCliente],
      ['Buque', o.buque],
      ['Precinto', o.precinto, true],
      ['Peso bruto', o.pesoKg !== null && `${o.pesoKg.toLocaleString('es-AR')} kg`],
      ['Tara CNTR', extra?.tara != null && `${extra.tara.toLocaleString('es-AR')} kg`],
      ['Tara que pide', o.taraMaxDias && `${o.taraMaxDias} días`],
      ['CRT', o.crt, true],
      ['MIC', o.mic, true],
      ['N° de guía', o.guia, true],
      ['Agente de transporte', o.agenteTransporte],
      ['Transportista', o.transportista],
      ['Fecha de la operación', formatearFechaDia(o.fecha)],
      [
        'Facturación',
        o.facturacion && (
          <NombreEnlazado tipo="factura" id={o.facturacion.facturaId} className="text-marca hover:underline">
            {FACTURACION_OP_INFO[o.facturacion.estado].etiqueta}
            {o.facturacion.conNumero ? ` · ${o.facturacion.numero}` : o.facturacion.estado !== 'prefactura' ? ' · sin número' : ''}
          </NombreEnlazado>
        ),
      ],
    ] as [string, ReactNode, boolean?][]
  ).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false);

  const acciones: { id: 'modificar' | 'tercero' | 'cancelar' | 'relevo'; etiqueta: string }[] = [
    ...(puedeRelevo ? [{ id: 'relevo' as const, etiqueta: 'Relevo' }] : []),
    ...(puede
    ? [
        // Migración 137: se modifica mientras no esté facturada ni cancelada
        ...(!['facturado', 'cancelado'].includes(o.estado) ? [{ id: 'modificar' as const, etiqueta: 'Modificar' }] : []),
        ...(!o.tramoId && ['sin_confirmar', 'planificado', 'en_curso'].includes(o.estado)
          ? [{ id: 'tercero' as const, etiqueta: o.transportistaId ? 'Transportista externo' : 'La hace un externo' }]
          : []),
        ...(abiertaOp ? [{ id: 'cancelar' as const, etiqueta: 'Cancelar' }] : []),
      ]
    : []),
  ];

  return (
    <div className="space-y-3 rounded-lg border border-borde bg-fondo/40 p-4" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-tinta">
            Operación {o.numero} · {etiquetaTipo(o.tipo)} <EstadoChip o={o} />
          </h3>
          <p className="text-sm text-tinta-suave">
            {o.cliente}
            {o.linea && ` · ${o.linea}`}
            {o.motivoCancelacion && ` · Cancelada: ${o.motivoCancelacion}`}
          </p>
          {o.redline && (
            <p className="text-xs text-tinta-suave">
              Traída de Redline: N° {o.redline.numero} · {o.redline.estado}
              {[o.redline.camion && `camión ${o.redline.camion}`, o.redline.semi && `semi ${o.redline.semi}`, o.redline.chofer && `chofer ${o.redline.chofer}`]
                .filter(Boolean)
                .map((t) => ` · ${t}`)
                .join('')}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {acciones.map((a) => (
            <button
              key={a.id}
              type="button"
              className="font-medium text-marca hover:underline"
              onClick={() => onAbrir(tipo === a.id ? { tipo: 'detalle', o } : { tipo: a.id, o })}
            >
              {a.etiqueta}
            </button>
          ))}
          {puede && (
            <button type="button" className="inline-flex items-center gap-1 font-medium text-marca hover:underline" onClick={() => onAbrir({ tipo: 'nueva', base: o })}>
              <Copy className="size-3.5" /> Duplicar
            </button>
          )}
          {o.tramoId && (
            <Link href={`/operacion/viajes?tramo=${o.tramoId}`} className="text-tinta-suave hover:underline">
              Ver el viaje
            </Link>
          )}
        </div>
      </div>

      {/* Migración 153: quién la llevó y quién la trajo */}
      <QuienLaLlevo servicioId={o.servicioId} />
      <TramosDeLaOperacion servicioId={o.servicioId} />

      {puedeRelevo && enBase && tipo !== 'relevo' && (
        <p className="text-sm text-tinta">
          El semi está en la base esperando otro tractor.{' '}
          <button type="button" className="font-medium text-marca hover:underline" onClick={() => onAbrir({ tipo: 'relevo', o })}>
            Relevo: elegir el tractor que sigue
          </button>
        </p>
      )}
      {puede && pasosVisibles.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {pasosVisibles.map((p) => (
            <BotonPaso key={p} paso={p} principal={p === o.siguiente} enCurso={enCurso} onClick={() => void hacer(p)} />
          ))}
          {o.posibles.some((p) => !PASOS_CON_PANEL.includes(p)) && (
            <button
              type="button"
              className="text-xs text-marca hover:underline"
              onClick={() =>
                onAbrir({
                  tipo: 'paso',
                  o,
                  paso: o.siguiente && !PASOS_CON_PANEL.includes(o.siguiente) ? o.siguiente : (o.posibles.find((p) => !PASOS_CON_PANEL.includes(p)) as PasoOperacion),
                })
              }
            >
              …con otra fecha u hora
            </button>
          )}
        </div>
      )}
      {/*
        23/12/2026 · Cambiar el equipo (chofer, tractor, semi y genset) antes de que la operación salga. Va fuera de los
        botones de pasos para que se vea siempre; cuando no se puede, dice por qué y qué usar en su lugar.
      */}
      {puede && !cerrada && tipo !== 'equipo' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {o.transportistaId ? (
            <span className="text-tinta-suave">La lleva un fletero: el equipo se cambia en «Asignar a un tercero».</span>
          ) : esAbierta(o) && (o.tramoId || (o.estado === 'planificado' && !pasosVisibles.includes('equipo'))) ? (
            <>
              <button
                type="button"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-marca bg-panel px-3 text-sm font-medium text-marca hover:bg-marca-suave"
                title="Chofer, tractor, semi y genset: todo junto o una sola cosa"
                onClick={() => onAbrir({ tipo: 'equipo', o })}
              >
                <Repeat className="size-4" /> {o.tramoId ? 'Cambiar equipo' : 'Asignar equipo'}
              </button>
              <span className="text-tinta-suave">Chofer, tractor, semi y genset.</span>
            </>
          ) : o.estado === 'en_curso' ? (
            <span className="text-tinta-suave">La operación ya salió: el chofer o el tractor se cambian con «Relevo»; el genset, en el renglón de abajo.</span>
          ) : null}
        </div>
      )}

      {/* Migración 176: la tilde del conforme de descarga */}
      {extra && o.estado !== 'cancelado' && o.estado !== 'sin_confirmar' && (
        <ConformeDescarga servicioId={o.servicioId} conformeEn={extra.conformeEn} conformePor={extra.conformePor} historial={extra.conformeHistorial} zona={zona} />
      )}
      {puede && (o.estado !== 'cancelado' || o.gensetId) && <GensetOperacion o={o} />}
      {puede && o.puedeVolver && <VolverPaso o={o} />}

      {tipo === 'paso' && abierto?.tipo === 'paso' && <PanelPaso o={o} paso={abierto.paso} errorInicial={abierto.error ?? null} zona={zona} onCerrar={cerrar} />}
      {tipo === 'modificar' && <FormOperacion base={o} zona={zona} onCerrar={cerrar} />}
      {tipo === 'equipo' && <PanelEquipo o={o} onCerrar={cerrar} />}
      {tipo === 'en_base' && <PanelEnBase o={o} zona={zona} onCerrar={cerrar} />}
      {tipo === 'seguir' && <PanelSeguir o={o} zona={zona} onCerrar={cerrar} />}
      {tipo === 'tercero' && <PanelTercero o={o} onCerrar={cerrar} />}
      {tipo === 'cancelar' && <PanelCancelar o={o} onCerrar={cerrar} />}
      {tipo === 'relevo' &&
        (enBase ? (
          <PanelSeguir o={o} zona={zona} onCerrar={cerrar} />
        ) : (
          <PanelRelevo o={o} zona={zona} onCerrar={cerrar} onTractor={() => onAbrir({ tipo: 'en_base', o })} />
        ))}

      {o.hitos.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {o.hitos.map((h) => (
            <li key={h.id} className="inline-flex items-center gap-1 rounded-full border border-borde bg-panel px-2 py-0.5">
              <span className="font-medium text-tinta">{HITO_ETIQUETA[h.tipo]}</span>
              <span className="text-tinta-suave">
                {diaHora(h.ts, zona)}
                {h.tipo === 'demora' && (h.hasta ? ` → ${diaHora(h.hasta, zona)}` : ' · sigue')}
                {h.detalle && ` · ${h.detalle}`}
              </span>
              {puede && !cerrada && (
                <button
                  type="button"
                  aria-label={`Anular ${HITO_ETIQUETA[h.tipo]}`}
                  title="Anular (cargado por error)"
                  className="text-tinta-suave hover:text-error"
                  disabled={anular.isPending}
                  onClick={() => void envioAnular.enviar(anular.mutateAsync({ hitoId: h.id }), () => undefined)}
                >
                  <X className="size-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ErrorBase error={envioAnular.error} />

      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-3 lg:grid-cols-6">
        {datos.map(([l, v, mono]) => (
          <Dato key={l} label={l} mono={mono}>
            {v}
          </Dato>
        ))}
      </dl>
      {o.observacion && <p className="text-sm text-tinta">{o.observacion}</p>}
      {!o.transportistaId && o.estado !== 'sin_confirmar' && (
        <SeguimientoOperacion servicioId={o.servicioId} abierta={['planificado', 'en_curso'].includes(o.estado)} />
      )}
      {/* Migración 486: enlace para que el cliente siga su carga sin usuario (no en las de fleteros: no tenemos su GPS) */}
      {!o.transportistaId && !cerrada && o.estado !== 'sin_confirmar' && <CompartirSeguimiento servicioId={o.servicioId} zona={zona} />}
    </div>
  );
}

/** Migración 101: deshace el último paso (cuál, lo decide la base). Pide confirmar con un segundo clic. */
function VolverPaso({ o }: { o: Operacion }) {
  const volver = useVolverPaso();
  const envio = useEnvio();
  const [seguro, setSeguro] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {!seguro ? (
        <button
          type="button"
          className="inline-flex items-center gap-1 font-medium text-tinta-suave hover:text-tinta hover:underline"
          onClick={() => {
            setHecho(null);
            envio.setError(null);
            setSeguro(true);
          }}
        >
          <Undo2 className="size-3.5" /> Volver al paso anterior
        </button>
      ) : (
        <>
          <span className="text-tinta">¿Deshacer el último paso de la operación {o.numero}?</span>
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-marca px-2.5 font-semibold text-white disabled:opacity-60"
            disabled={volver.isPending}
            onClick={async () => {
              const r = await volver.mutateAsync({ servicioId: o.servicioId });
              setSeguro(false);
              if (!r.ok) return envio.setError(r.error);
              setHecho(r.data);
            }}
          >
            {volver.isPending && <LoaderCircle className="size-3.5 animate-spin" />} Sí, volver
          </button>
          <button type="button" className="text-tinta-suave hover:underline" onClick={() => setSeguro(false)}>
            No
          </button>
        </>
      )}
      {hecho && <span className="text-exito">Se deshizo «{hecho}».</span>}
      <ErrorBase error={envio.error} />
    </div>
  );
}

/** Migración 101: genset de las operaciones con frío (no todas lo llevan). */
function GensetOperacion({ o }: { o: Operacion }) {
  const [editando, setEditando] = useState(false);
  const { data: gensets, isLoading } = useGensetsOperacion(o.servicioId, editando);
  const asignar = useAsignarGenset();
  const envio = useEnvio();
  const guardar = (id: number | null) =>
    void envio.enviar(asignar.mutateAsync({ servicioId: o.servicioId, gensetId: id }), () => setEditando(false));
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <Snowflake className="size-3.5 text-[#0b4a85]" />
      <span className="text-tinta-suave">Genset:</span>
      {!editando ? (
        <>
          <span className="font-mono font-medium text-tinta">{o.genset ?? 'sin genset'}</span>
          {o.estado !== 'cancelado' && (
            <button type="button" className="font-medium text-marca hover:underline" onClick={() => setEditando(true)}>
              {o.genset ? 'Cambiar' : 'Agregar genset'}
            </button>
          )}
          {o.genset && (
            <button type="button" className="text-tinta-suave hover:text-error hover:underline" disabled={asignar.isPending} onClick={() => guardar(null)}>
              Quitar
            </button>
          )}
        </>
      ) : isLoading ? (
        <LoaderCircle className="size-3.5 animate-spin text-tinta-suave" />
      ) : (
        <>
          <select
            aria-label="Genset"
            className={CONTROL_FILTRO}
            defaultValue={o.gensetId ?? ''}
            disabled={asignar.isPending}
            onChange={(e) => e.target.value && guardar(Number(e.target.value))}
          >
            <option value="">Elegí el genset…</option>
            {(gensets ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.codigo}
                {g.detalle ? ` · ${g.detalle}` : ''}
                {g.enSemi ? ' ★ instalado en el semi de este viaje' : g.semi ? ` (en el semi ${g.semi})` : ''}
                {g.enOperacion ? ` · en la Op. ${g.enOperacion}` : ''}
              </option>
            ))}
          </select>
          {/* Migración 106: el del semi del viaje, a un clic (en la lista va en su lugar por código) */}
          {(gensets ?? [])
            .filter((g) => g.enSemi && g.id !== o.gensetId)
            .map((g) => (
              <button
                key={g.id}
                type="button"
                className="inline-flex h-7 items-center rounded-md border border-marca px-2.5 font-medium text-marca hover:bg-marca-suave disabled:opacity-60"
                disabled={asignar.isPending}
                onClick={() => guardar(g.id)}
              >
                Usar {g.codigo} (está en el semi)
              </button>
            ))}
          <button type="button" className="text-tinta-suave hover:underline" onClick={() => setEditando(false)}>
            Cancelar
          </button>
        </>
      )}
      <ErrorBase error={envio.error} />
    </div>
  );
}

function PanelPaso({
  o,
  paso: pasoInicial,
  errorInicial,
  zona,
  onCerrar,
}: {
  o: Operacion;
  paso: PasoOperacion;
  errorInicial: ErrorAccion | null;
  zona: string;
  onCerrar: () => void;
}) {
  const avanzar = useAvanzarOperacion();
  const { error, setError, enviar, campo } = useEnvio();
  const mostrado = error ?? errorInicial;
  const [f, setF] = useState({ paso: pasoInicial, momento: '', odometroKm: '', detalle: '', odometroSalidaKm: '' });
  const pasos = o.posibles.filter((p) => !PASOS_CON_PANEL.includes(p));
  const pideOdometro = !!o.tramoId && PASOS_CON_ODOMETRO.includes(f.paso);
  // Migración 217: si la llegada dio menor que la salida, se puede corregir la salida
  const [corrigeSalida, setCorrigeSalida] = useState(false);
  const muestraSalida = pideOdometro && f.paso === 'entrego' && (corrigeSalida || (mostrado?.mensaje.includes('Odómetro de salida') ?? false));
  return (
    <Panel
      titulo={`${PASO_OPERACION_ETIQUETA[f.paso]} · Op. ${o.numero}`}
      explicacion={errorInicial ? undefined : 'Para registrarlo con otra fecha u hora. Vacío = ahora.'}
      error={mostrado}
      ocupado={avanzar.isPending}
      textoBoton="Registrar"
      onCerrar={onCerrar}
      onConfirmar={() => {
        setError(null);
        void enviar(avanzar.mutateAsync({ servicioId: o.servicioId, ...f, momento: aIso(f.momento, zona) }), onCerrar);
      }}
    >
      <Campo label="Paso" error={campo('paso')}>
        <select value={f.paso} onChange={(e) => setF({ ...f, paso: e.target.value as PasoOperacion })}>
          {pasos.map((p) => (
            <option key={p} value={p}>
              {PASO_OPERACION_ETIQUETA[p]}
            </option>
          ))}
        </select>
      </Campo>
      <Campo label="Fecha y hora" error={campo('momento')} ayuda="Vacío = ahora.">
        <input type="datetime-local" value={f.momento} onChange={(e) => setF({ ...f, momento: e.target.value })} />
      </Campo>
      {pideOdometro && (
        <Campo label="Odómetro del tractor (km)" error={campo('odometroKm')} ayuda="Solo si no hay telemetría.">
          <input inputMode="decimal" data-miles value={f.odometroKm} onChange={(e) => setF({ ...f, odometroKm: e.target.value })} />
        </Campo>
      )}
      {muestraSalida && (
        <Campo label="Odómetro de salida (km)" error={campo('odometroSalidaKm')} ayuda="Solo si el de salida está mal: lo corrige.">
          <input
            inputMode="decimal" data-miles
            value={f.odometroSalidaKm}
            onChange={(e) => {
              setCorrigeSalida(true);
              setF({ ...f, odometroSalidaKm: e.target.value });
            }}
          />
        </Campo>
      )}
      <Campo label={f.paso === 'demora' ? 'Motivo' : 'Nota'} error={campo('detalle')}>
        <input maxLength={500} value={f.detalle} onChange={(e) => setF({ ...f, detalle: e.target.value })} />
      </Campo>
    </Panel>
  );
}

// -------------------------------------------------------------- formulario

const vacioForm = (zona: string) => ({
  sinConfirmar: false,
  cantidad: '1',
  semiId: '',
  camionId: '',
  choferId: '',
  tipoOperacion: '',
  fechaOperacion: hoyEnZona(zona) as string,
  clienteId: '',
  lineaId: '',
  lugarRetiroId: '',
  origenId: '',
  lugarAduanaId: '',
  destinoId: '',
  fechaPresentacion: '',
  fechaEntrega: '',
  producto: '',
  pesoKg: '',
  tipoContenedor: '',
  contenedor: '',
  contenedorVacio: false,
  precinto: '',
  taraMaxDias: '',
  booking: '',
  referenciaCliente: '',
  buque: '',
  crt: '',
  mic: '',
  guia: '',
  agenteTransporteId: '',
  observacion: '',
  // Migración 166
  precioViaje: '',
  precioMoneda: 'USD',
  // Migración 172
  taraContenedorKg: '',
});
type Form = ReturnType<typeof vacioForm>;
const MAS_DATOS: (keyof Form)[] = [
  'lugarRetiroId',
  'origenId',
  'lugarAduanaId',
  'destinoId',
  'fechaOperacion',
  'fechaEntrega',
  'booking',
  'referenciaCliente',
  'buque',
  'precinto',
  'pesoKg',
  'taraContenedorKg',
  'taraMaxDias',
  'crt',
  'mic',
  'guia',
  'agenteTransporteId',
  'observacion',
];

/**
 * Alta corta (cliente, tipo, línea, presentación, mercadería, contenedor y, si ya se sabe, el equipo);
 * el resto en «Más datos». Al elegir el cliente se propone lo de su última operación. «Cantidad» crea
 * varias iguales. Sirve también para modificar y duplicar.
 */
export function FormOperacion({ base, duplicar, zona, onCerrar }: { base?: Operacion; duplicar?: boolean; zona: string; onCerrar: () => void }) {
  const alta = useAltaOperaciones();
  const guardar = useGuardarOperacion();
  const { data: op } = useOpcionesViaje();
  const { data: lineas } = useLineas();
  const { error, enviar, campo } = useEnvio();
  const editar = !!base && !duplicar;
  // Migración 137: se modifica todo mientras no esté facturada ni cancelada (la base lo controla)
  const { data: agentes } = useAgentesTransporte();
  const opAgentes = (agentes ?? []).map((a) => ({ id: a.id, nombre: a.nombre }));
  if (base?.agenteTransporteId && base.agenteTransporte && !opAgentes.some((a) => a.id === base.agenteTransporteId)) {
    opAgentes.push({ id: base.agenteTransporteId, nombre: `${base.agenteTransporte} (inactivo)` });
  }
  const [f, setF] = useState<Form>(() => {
    const v = vacioForm(zona);
    if (!base) return v;
    const s = (x: string | number | null) => (x === null ? '' : String(x));
    return {
      ...v,
      tipoOperacion: s(base.tipo),
      fechaOperacion: editar ? base.fecha : v.fechaOperacion,
      clienteId: s(base.clienteId),
      lineaId: s(base.lineaId),
      lugarRetiroId: s(base.lugarRetiroId),
      origenId: s(base.origenId),
      lugarAduanaId: s(base.lugarAduanaId),
      destinoId: s(base.destinoId),
      fechaPresentacion: aLocal(base.fechaPresentacion, zona),
      fechaEntrega: aLocal(base.fechaEntrega, zona),
      producto: s(base.producto),
      pesoKg: s(base.pesoKg),
      tipoContenedor: s(base.tipoContenedor),
      contenedorVacio: base.contenedorVacio ?? false,
      contenedor: editar ? s(base.contenedor) : '',
      precinto: editar ? s(base.precinto) : '',
      taraMaxDias: s(base.taraMaxDias),
      booking: s(base.booking),
      referenciaCliente: s(base.referenciaCliente),
      buque: s(base.buque),
      crt: editar ? s(base.crt) : '',
      mic: editar ? s(base.mic) : '',
      guia: editar ? s(base.guia) : '',
      agenteTransporteId: s(base.agenteTransporteId),
      observacion: s(base.observacion),
    };
  });
  const [mas, setMas] = useState(editar);
  // Migración 166: precio del viaje (al modificar o duplicar se trae el cargado)
  const { data: precio } = usePrecioOperacion(base?.servicioId ?? null, true);
  const precioCargado = useRef(false);
  useEffect(() => {
    if (!precio || precioCargado.current) return;
    precioCargado.current = true;
    setF((p) => ({
      ...p,
      ...(precio.precio !== null ? { precioViaje: p.precioViaje || precio.precio.replace('.', ','), precioMoneda: precio.moneda } : {}),
      // Migración 172: la tara del contenedor (al duplicar, la misma)
      ...(precio.tara !== null ? { taraContenedorKg: p.taraContenedorKg || String(precio.tara).replace('.', ',') } : {}),
    }));
  }, [precio]);
  const set = (k: keyof Form) => (val: string) => setF((p) => ({ ...p, [k]: val }));
  const ev = (k: keyof Form) => (e: { target: { value: string } }) => set(k)(e.target.value);

  /** Elegir la línea completa los lugares (la base hace lo mismo con los que queden vacíos). */
  const conLinea = (p: Form, id: string): Form => {
    const l = lineas?.find((x) => String(x.id) === id);
    return l
      ? {
          ...p,
          lineaId: id,
          lugarRetiroId: String(l.lugarRetiroId),
          origenId: String(l.lugarRetiroId),
          lugarAduanaId: l.lugarAduanaId ? String(l.lugarAduanaId) : '',
          destinoId: String(l.lugarEntregaId),
        }
      : { ...p, lineaId: id };
  };

  // Sugerencia del cliente: solo en el alta nueva y solo en los campos vacíos.
  const nueva = !base;
  const clienteNum = nueva && f.clienteId ? Number(f.clienteId) : null;
  const { data: sug } = useSugerenciaCliente(clienteNum);
  const aplicada = useRef<number | null>(null);
  const [sugerido, setSugerido] = useState(false);
  useEffect(() => {
    if (!sug || !clienteNum || aplicada.current === clienteNum) return;
    aplicada.current = clienteNum;
    setF((p) => {
      let n = { ...p };
      if (!n.tipoOperacion && sug.tipoOperacion) n.tipoOperacion = sug.tipoOperacion;
      if (!n.lineaId && sug.lineaId) n = conLinea(n, String(sug.lineaId));
      else if (!n.lineaId) {
        if (!n.lugarRetiroId && sug.lugarRetiroId) n.lugarRetiroId = String(sug.lugarRetiroId);
        if (!n.origenId && sug.origenId) n.origenId = String(sug.origenId);
        if (!n.lugarAduanaId && sug.lugarAduanaId) n.lugarAduanaId = String(sug.lugarAduanaId);
        if (!n.destinoId && sug.destinoId) n.destinoId = String(sug.destinoId);
      }
      if (!n.producto && sug.producto) n.producto = sug.producto;
      if (!n.tipoContenedor && sug.tipoContenedor) n.tipoContenedor = sug.tipoContenedor;
      if (!n.taraMaxDias && sug.taraMaxDias) n.taraMaxDias = String(sug.taraMaxDias);
      return n;
    });
    setSugerido(true);
    // conLinea depende de las líneas ya cargadas; se aplica una vez por cliente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sug, clienteNum]);

  // Un error en un campo de «Más datos» lo abre, para que se vea.
  useEffect(() => {
    if (MAS_DATOS.some((k) => campo(k))) setMas(true);
  }, [error]); // eslint-disable-line react-hooks/exhaustive-deps

  const opLineas = lineas?.filter((l) => l.activa || String(l.id) === f.lineaId).map((l) => ({ id: l.id, nombre: l.codigo }));
  const varias = !editar && Number(f.cantidad) > 1;
  const conEquipo = !editar && !varias && !f.sinConfirmar;
  const ocupado = alta.isPending || guardar.isPending;

  const enviarForm = () => {
    const { precioViaje, precioMoneda, taraContenedorKg, ...resto } = f;
    const comun = {
      ...resto,
      precioViaje,
      precioMoneda,
      taraContenedorKg,
      tipoOperacion: f.tipoOperacion as AltaEntrada['tipoOperacion'],
      fechaPresentacion: aIso(f.fechaPresentacion, zona),
      fechaEntrega: aIso(f.fechaEntrega, zona),
    };
    return editar
      ? enviar(guardar.mutateAsync({ ...comun, servicioId: base.servicioId, versionFila: base.versionFila }), onCerrar)
      : enviar(
          alta.mutateAsync({
            ...comun,
            servicioId: null,
            versionFila: null,
            semiId: conEquipo ? f.semiId : '',
            camionId: conEquipo ? f.camionId : '',
            choferId: conEquipo ? f.choferId : '',
          }),
          onCerrar,
        );
  };

  return (
    <form
      noValidate
      className="space-y-3 rounded-lg border border-borde bg-panel p-4 shadow-sm"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        void enviarForm();
      }}
    >
      <div>
        <h3 className="font-medium text-tinta">
          {editar ? `Modificar la operación ${base.numero}` : base ? `Duplicar la operación ${base.numero}` : 'Nueva operación'}
        </h3>
        {sugerido && <p className="text-sm text-tinta-suave">Se completó con lo de la última operación del cliente; cambiá lo que haga falta.</p>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Campo label="Cliente *" error={campo('clienteId')}>
          <Lista valor={f.clienteId} opciones={op?.clientes} onCambiar={set('clienteId')} />
        </Campo>
        <Campo label="Tipo *" error={campo('tipoOperacion')}>
          <select value={f.tipoOperacion} onChange={ev('tipoOperacion')}>
            <option value="">Elegí…</option>
            {TIPOS_OPERACION.map((t) => (
              <option key={t} value={t}>
                {TIPO_OPERACION_ETIQUETA[t]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo label="Línea" error={campo('lineaId')} ayuda="Completa retiro, aduana y entrega.">
          <Lista valor={f.lineaId} opciones={opLineas} onCambiar={(id) => setF((p) => conLinea(p, id))} vacio="Sin línea" />
        </Campo>
        <Campo label="Presentación" error={campo('fechaPresentacion')} ayuda="Cuándo se presenta a cargar.">
          <input type="datetime-local" value={f.fechaPresentacion} onChange={ev('fechaPresentacion')} />
        </Campo>
        <Campo label="Mercadería" error={campo('producto')}>
          <input maxLength={200} value={f.producto} onChange={ev('producto')} placeholder="Banana, vino, madera…" />
        </Campo>
        <Campo label="Tipo de carga" error={campo('tipoContenedor')} ayuda="A granel, pallet, contenedor 40 RF…">
          <SelectTipoCarga value={f.tipoContenedor} onValor={(v) => setF((p) => ({ ...p, tipoContenedor: v }))} />
        </Campo>
        <Campo
          label="Precio del viaje"
          error={campo('precioViaje')}
          ayuda={varias ? 'Para cada una de las operaciones. Vacío: se usa la tarifa de la línea.' : 'Vacío: se usa la tarifa de la línea.'}
        >
          <div className="flex gap-2">
            <input
              inputMode="decimal" data-miles
              className="min-w-0 flex-1"
              value={f.precioViaje}
              onChange={ev('precioViaje')}
              placeholder="Ej.: 1.850"
            />
            <select className="w-24" value={f.precioMoneda} onChange={ev('precioMoneda')} aria-label="Moneda del precio">
              {MONEDAS_PRECIO.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </Campo>
        <label className="flex items-center gap-2 self-center text-sm text-tinta">
          <input type="checkbox" checked={f.contenedorVacio} onChange={(e) => setF((p) => ({ ...p, contenedorVacio: e.target.checked }))} />
          Va con el contenedor vacío (sin mercadería)
        </label>
        {!editar ? (
          <>
            <Campo label="Cantidad" error={campo('cantidad')} ayuda="Crea esa cantidad de operaciones iguales (una por contenedor).">
              <input inputMode="numeric" value={f.cantidad} onChange={ev('cantidad')} />
            </Campo>
            {!varias && (
              <Campo label="Nº de contenedor" error={campo('contenedor')} ayuda="4 letras y 7 números.">
                <input className="uppercase" maxLength={20} value={f.contenedor} onChange={ev('contenedor')} />
              </Campo>
            )}
            <label className="flex items-center gap-2 self-center text-sm text-tinta">
              <input type="checkbox" checked={f.sinConfirmar} onChange={(e) => setF((p) => ({ ...p, sinConfirmar: e.target.checked }))} />
              Sin confirmar (el cliente todavía no la confirmó)
            </label>
          </>
        ) : (
          <Campo label="Nº de contenedor" error={campo('contenedor')} ayuda="4 letras y 7 números.">
            <input className="uppercase" maxLength={20} value={f.contenedor} onChange={ev('contenedor')} />
          </Campo>
        )}
        {conEquipo && (
          <>
            <Campo label="Semi" error={campo('semiId')} ayuda="Opcional: si ya se sabe quién va.">
              <Lista valor={f.semiId} opciones={op?.semis} onCambiar={set('semiId')} vacio="Después" />
            </Campo>
            <Campo label="Tractor" error={campo('camionId')}>
              <Lista valor={f.camionId} opciones={op?.tractores} onCambiar={set('camionId')} vacio="Después" />
            </Campo>
            <Campo label="Chofer" error={campo('choferId')}>
              <Lista valor={f.choferId} opciones={op?.choferes} onCambiar={set('choferId')} vacio="Después" />
            </Campo>
          </>
        )}
      </div>

      <details open={mas} onToggle={(e) => setMas((e.target as HTMLDetailsElement).open)} className="rounded-md border border-borde">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-tinta select-none">
          Más datos <span className="font-normal text-tinta-suave">— lugares, agente, Booking, buque, precinto, peso, CRT, MIC, observaciones</span>
        </summary>
        <div className="grid gap-3 border-t border-borde p-3 sm:grid-cols-2 lg:grid-cols-4">
          <Campo label="Lugar retiro" error={campo('lugarRetiroId')}>
            <Lista valor={f.lugarRetiroId} opciones={op?.lugares} onCambiar={set('lugarRetiroId')} vacio="—" />
          </Campo>
          <Campo label="Lugar carga" error={campo('origenId')} ayuda="Vacío = el de retiro.">
            <Lista valor={f.origenId} opciones={op?.lugares} onCambiar={set('origenId')} vacio="—" />
          </Campo>
          {/* Migración 137: entre el lugar de carga y la aduana, como en RedLine */}
          <Campo label="Agente transporte" error={campo('agenteTransporteId')}>
            <Lista valor={f.agenteTransporteId} opciones={opAgentes} onCambiar={set('agenteTransporteId')} vacio="—" />
          </Campo>
          <Campo label="Lugar aduana" error={campo('lugarAduanaId')}>
            <Lista valor={f.lugarAduanaId} opciones={op?.lugares} onCambiar={set('lugarAduanaId')} vacio="—" />
          </Campo>
          <Campo label="Lugar entrega" error={campo('destinoId')}>
            <Lista valor={f.destinoId} opciones={op?.lugares} onCambiar={set('destinoId')} vacio="—" />
          </Campo>
          <Campo label="Fecha de la operación" error={campo('fechaOperacion')}>
            <input type="date" value={f.fechaOperacion} onChange={ev('fechaOperacion')} />
          </Campo>
          <Campo label="Entrega programada" error={campo('fechaEntrega')}>
            <input type="datetime-local" value={f.fechaEntrega} onChange={ev('fechaEntrega')} />
          </Campo>
          <Campo label="Booking · BL" error={campo('booking')}>
            <input className="uppercase" maxLength={60} value={f.booking} onChange={ev('booking')} />
          </Campo>
          <Campo label="Nro. PO · JO" error={campo('referenciaCliente')}>
            <input maxLength={60} value={f.referenciaCliente} onChange={ev('referenciaCliente')} />
          </Campo>
          <Campo label="Buque" error={campo('buque')}>
            <input className="uppercase" maxLength={100} value={f.buque} onChange={ev('buque')} />
          </Campo>
          <Campo label="Precinto" error={campo('precinto')}>
            <input className="uppercase" maxLength={60} value={f.precinto} onChange={ev('precinto')} />
          </Campo>
          <Campo label="Peso bruto (kg)" error={campo('pesoKg')}>
            <input inputMode="decimal" data-miles value={f.pesoKg} onChange={ev('pesoKg')} />
          </Campo>
          <Campo label="Tara CNTR (kg)" error={campo('taraContenedorKg')} ayuda="Tara del contenedor.">
            <input inputMode="decimal" data-miles value={f.taraContenedorKg} onChange={ev('taraContenedorKg')} />
          </Campo>
          <Campo label="Tara que pide (días)" error={campo('taraMaxDias')} ayuda="Vacío si no pide.">
            <input inputMode="numeric" value={f.taraMaxDias} onChange={ev('taraMaxDias')} />
          </Campo>
          <Campo label="CRT" error={campo('crt')}>
            <input className="uppercase" maxLength={60} value={f.crt} onChange={ev('crt')} />
          </Campo>
          <Campo label="MIC" error={campo('mic')}>
            <input className="uppercase" maxLength={60} value={f.mic} onChange={ev('mic')} />
          </Campo>
          <Campo label="N° de guía" error={campo('guia')}>
            <input className="uppercase" maxLength={60} value={f.guia} onChange={ev('guia')} />
          </Campo>
          <div className="sm:col-span-2">
            <Campo label="Observaciones" error={campo('observacion')}>
              <input maxLength={2000} value={f.observacion} onChange={ev('observacion')} />
            </Campo>
          </div>
        </div>
      </details>

      <ErrorBase error={error} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={BOTON_PRIMARIO} disabled={ocupado}>
          {ocupado && <LoaderCircle className="size-4 animate-spin" />}{' '}
          {editar ? 'Guardar cambios' : varias ? `Crear ${f.cantidad} operaciones` : 'Crear operación'}
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCerrar} disabled={ocupado}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ paneles

/**
 * Asignar o cambiar el equipo de una operación que todavía no salió. 23/12/2026: chofer, tractor, semi y genset en el
 * mismo panel. Se puede cambiar todo junto o una sola cosa: lo que no se toca queda igual y solo se guarda lo que cambió
 * (el equipo con fn_asignar_equipo; el genset con fn_asignar_genset). La base valida todo.
 */
function PanelEquipo({ o, onCerrar }: { o: Operacion; onCerrar: () => void }) {
  const asignar = useAsignarEquipo();
  const quitar = useQuitarEquipo();
  const asignarGenset = useAsignarGenset();
  const { data: op } = useOpcionesViaje();
  const { data: gensets } = useGensetsOperacion(o.servicioId, true);
  const { error, setError, enviar, campo } = useEnvio();
  const inicial = {
    semiId: o.semiId ? String(o.semiId) : '',
    camionId: o.camionId ? String(o.camionId) : '',
    choferId: o.choferId ? String(o.choferId) : '',
    gensetId: o.gensetId ? String(o.gensetId) : '',
  };
  const [f, setF] = useState({ ...inicial, observacion: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const cambioEquipo = !o.tramoId || f.semiId !== inicial.semiId || f.camionId !== inicial.camionId || f.choferId !== inicial.choferId;
  const cambioGenset = f.gensetId !== inicial.gensetId;
  const cambios = [
    f.choferId !== inicial.choferId && 'chofer',
    f.camionId !== inicial.camionId && 'tractor',
    f.semiId !== inicial.semiId && 'semi',
    cambioGenset && 'genset',
  ].filter(Boolean) as string[];
  const ocupado = asignar.isPending || quitar.isPending || asignarGenset.isPending;

  const guardar = async () => {
    setError(null);
    if (!cambioEquipo && !cambioGenset) return onCerrar();
    if (cambioEquipo) {
      const r = await asignar.mutateAsync({ servicioId: o.servicioId, semiId: f.semiId, camionId: f.camionId, choferId: f.choferId, observacion: f.observacion });
      if (!r.ok) return setError(r.error);
    }
    if (cambioGenset) {
      const g = await asignarGenset.mutateAsync({ servicioId: o.servicioId, gensetId: f.gensetId ? Number(f.gensetId) : null });
      if (!g.ok) {
        return setError(cambioEquipo ? { ...g.error, mensaje: `El chofer, el tractor y el semi se guardaron. El genset no: ${g.error.mensaje}` } : g.error);
      }
    }
    onCerrar();
  };

  return (
    <Panel
      titulo={o.tramoId ? `Cambiar equipo · Op. ${o.numero}` : `Asignar equipo · Op. ${o.numero}`}
      explicacion={
        o.tramoId
          ? 'Cambiá lo que haga falta: una sola cosa o todo junto. Lo que no toques queda igual. En la Pizarra el semi pasa a «Asignado».'
          : 'En la Pizarra el semi pasa a «Asignado». El genset es opcional.'
      }
      error={error}
      ocupado={ocupado}
      textoBoton={o.tramoId ? (cambios.length > 0 ? `Guardar (${cambios.join(', ')})` : 'Guardar') : 'Asignar'}
      onCerrar={onCerrar}
      onConfirmar={() => void guardar()}
    >
      <Campo label="Chofer *" error={campo('choferId')}>
        <Lista valor={f.choferId} opciones={op?.choferes} onCambiar={set('choferId')} />
      </Campo>
      <Campo label="Tractor *" error={campo('camionId')}>
        <Lista valor={f.camionId} opciones={op?.tractores} onCambiar={set('camionId')} />
      </Campo>
      <Campo label="Semi *" error={campo('semiId')}>
        <Lista valor={f.semiId} opciones={op?.semis} onCambiar={set('semiId')} />
      </Campo>
      <Campo label="Genset (si lleva frío)" error={campo('gensetId')}>
        <select value={f.gensetId} onChange={(e) => set('gensetId')(e.target.value)}>
          <option value="">Sin genset</option>
          {/* El que ya tiene la operación, aunque todavía no haya llegado la lista */}
          {o.gensetId && !(gensets ?? []).some((g) => g.id === o.gensetId) && <option value={o.gensetId}>{o.genset ?? `Genset ${o.gensetId}`}</option>}
          {(gensets ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.codigo}
              {g.detalle ? ` · ${g.detalle}` : ''}
              {g.enSemi ? ' ★ instalado en el semi de este viaje' : g.semi ? ` (en el semi ${g.semi})` : ''}
              {g.enOperacion ? ` · en la Op. ${g.enOperacion}` : ''}
            </option>
          ))}
        </select>
      </Campo>
      {o.tramoId && (
        <div className="self-end pb-1">
          <button
            type="button"
            className="text-sm text-marca hover:underline"
            disabled={ocupado}
            onClick={() => void enviar(quitar.mutateAsync({ servicioId: o.servicioId, motivo: '' }), onCerrar)}
          >
            Quitar equipo
          </button>
        </div>
      )}
    </Panel>
  );
}

/**
 * Migración 125 · Cambio de tractor: el tractor que trae la carga deja el semi en la base operativa
 * (su viaje termina ahí y queda libre). Después otro tractor con su chofer lo engancha y sigue.
 */
function PanelEnBase({ o, zona, onCerrar }: { o: Operacion; zona: string; onCerrar: () => void }) {
  const dejar = useDejarEnBase();
  const { data: lugares } = useBasesOperativas();
  const { error, enviar, campo } = useEnvio();
  // Migración 176: el semi queda en una base o en una aduana
  const [donde, setDonde] = useState<'base' | 'aduana'>('base');
  const bases = lugares?.filter((b) => b.tipo === donde);
  const [f, setF] = useState({ baseId: '', momento: '', odometroKm: '' });
  useEffect(() => {
    if (bases?.length === 1 && !f.baseId) setF((p) => ({ ...p, baseId: String(bases[0]!.id) }));
  }, [bases, f.baseId]);
  const enAduana = donde === 'aduana';
  return (
    <Panel
      titulo={`Dejar el semi ${enAduana ? 'en una aduana' : 'en la base'} · Op. ${o.numero}`}
      explicacion={`El tractor ${o.tractor ?? ''} deja el semi ${o.semi ?? ''} ${enAduana ? 'en la aduana' : 'en la base'} y queda libre. Después, en «Relevo», elegís el tractor y el chofer que siguen el viaje.`}
      error={error}
      ocupado={dejar.isPending}
      textoBoton={enAduana ? 'Dejar en la aduana' : 'Dejar en la base'}
      onCerrar={onCerrar}
      onConfirmar={() =>
        enviar(dejar.mutateAsync({ servicioId: o.servicioId, baseId: Number(f.baseId) || 0, momento: aIso(f.momento, zona), odometroKm: f.odometroKm }), onCerrar)
      }
    >
      <div className="flex flex-wrap gap-4 text-sm sm:col-span-full">
        {(['base', 'aduana'] as const).map((d) => (
          <label key={d} className="inline-flex items-center gap-2">
            <input
              type="radio"
              name={`donde-${o.servicioId}`}
              checked={donde === d}
              onChange={() => {
                setDonde(d);
                setF((p) => ({ ...p, baseId: '' }));
              }}
            />
            {d === 'base' ? 'En la base' : 'En una aduana'}
          </label>
        ))}
      </div>
      <Campo label={enAduana ? 'Aduana *' : 'Base operativa *'} error={campo('baseId')}>
        <select value={f.baseId} onChange={(e) => setF({ ...f, baseId: e.target.value })}>
          <option value="">{enAduana ? 'Elegí la aduana…' : 'Elegí la base…'}</option>
          {(bases ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.nombre}
            </option>
          ))}
        </select>
      </Campo>
      <Campo label={enAduana ? 'Fecha y hora de llegada a la aduana' : 'Fecha y hora de llegada a la base'} error={campo('momento')} ayuda="Vacío = ahora.">
        <input type="datetime-local" value={f.momento} onChange={(e) => setF({ ...f, momento: e.target.value })} />
      </Campo>
      <Campo label="Odómetro del tractor (km)" error={campo('odometroKm')} ayuda="Solo si no hay telemetría.">
        <input inputMode="decimal" data-miles value={f.odometroKm} onChange={(e) => setF({ ...f, odometroKm: e.target.value })} />
      </Campo>
    </Panel>
  );
}

function PanelSeguir({ o, zona, onCerrar }: { o: Operacion; zona: string; onCerrar: () => void }) {
  const seguir = useSeguirConOtroTractor();
  const { data: op } = useOpcionesViaje();
  const { error, enviar, campo } = useEnvio();
  const [f, setF] = useState({ camionId: '', choferId: '', momento: '', odometroKm: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  return (
    <Panel
      titulo={`Seguir con otro tractor · Op. ${o.numero}`}
      explicacion={`El semi ${o.semi ?? ''} está en la base. El tractor y el chofer que elijas lo enganchan y siguen hasta ${o.destino ?? 'el destino'}.`}
      error={error}
      ocupado={seguir.isPending}
      textoBoton="Seguir viaje"
      onCerrar={onCerrar}
      onConfirmar={() =>
        enviar(
          seguir.mutateAsync({
            servicioId: o.servicioId,
            camionId: Number(f.camionId) || 0,
            choferId: Number(f.choferId) || 0,
            momento: aIso(f.momento, zona),
            odometroKm: f.odometroKm,
          }),
          onCerrar,
        )
      }
    >
      <Campo label="Tractor *" error={campo('camionId')}>
        <Lista valor={f.camionId} opciones={op?.tractores} onCambiar={set('camionId')} />
      </Campo>
      <Campo label="Chofer *" error={campo('choferId')}>
        <Lista valor={f.choferId} opciones={op?.choferes} onCambiar={set('choferId')} />
      </Campo>
      <Campo label="Fecha y hora de salida de la base" error={campo('momento')} ayuda="Vacío = ahora.">
        <input type="datetime-local" value={f.momento} onChange={(e) => setF({ ...f, momento: e.target.value })} />
      </Campo>
      <Campo label="Odómetro del tractor (km)" error={campo('odometroKm')} ayuda="Solo si no hay telemetría.">
        <input inputMode="decimal" data-miles value={f.odometroKm} onChange={(e) => setF({ ...f, odometroKm: e.target.value })} />
      </Campo>
    </Panel>
  );
}

/**
 * Relevo desde la operación, dos formas:
 *  · Solo el chofer: sigue el mismo tractor con otro chofer (ops.fn_cambiar_chofer; queda quién manejó cada parte).
 *  · Pasa a otro tractor: el semi pasa directo de un tractor a otro (y su chofer) en cualquier lugar, sin
 *    dejarlo en la base (migración 173, ops.fn_cambiar_tractor_en_ruta). Cada chofer cobra su parte.
 * La base decide si se puede y con qué datos; acá solo se muestra su mensaje.
 */
function PanelRelevo({ o, zona, onCerrar, onTractor }: { o: Operacion; zona: string; onCerrar: () => void; onTractor: () => void }) {
  const chofer = useCambiarChofer();
  const tractor = useCambiarTractorEnRuta();
  const fletero = usePasarAFletero();
  const { data: transportistas } = useTransportistas();
  const { data: op } = useOpcionesViaje();
  const { error, enviar, campo, setError } = useEnvio();
  const [modo, setModo] = useState<'chofer' | 'tractor' | 'fletero' | 'base'>('chofer');
  const [f, setF] = useState({ choferId: '', desde: '', camionId: '', lugarId: '', odometroSale: '', odometroEntra: '' });
  // Migración 174: el fletero que sigue y los costos
  const [x, setX] = useState({ transportistaId: '', chofer: '', tractor: '', semi: '', costoTrasbordo: '', monedaTrasbordo: 'USD', costoFletero: '', monedaFletero: 'USD' });
  const setx = (k: keyof typeof x) => (v: string) => setX((p) => ({ ...p, [k]: v }));
  const aFletero = modo === 'fletero';
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const cambiaTractor = modo === 'tractor';
  // Migración 176: al elegir el tractor nuevo se propone su chofer asignado (se puede cambiar)
  const { data: choferDelTractor } = useChoferDeTractor(cambiaTractor && f.camionId ? Number(f.camionId) : null);
  useEffect(() => {
    if (cambiaTractor && choferDelTractor) setF((p) => ({ ...p, choferId: String(choferDelTractor) }));
  }, [cambiaTractor, choferDelTractor, f.camionId]);
  const opTransportistas = transportistas?.filter((t) => t.activo).map((t) => ({ id: t.id, nombre: t.razonSocial }));
  const puedeTractor = o.posibles.includes('en_base');
  return (
    <Panel
      titulo={`Relevo · Op. ${o.numero}`}
      explicacion={
        aFletero
          ? `La carga se trasborda al semi del fletero y la operación sigue a su nombre hasta la entrega. Nuestro tractor ${o.tractor ?? ''} termina su parte ahí (semi, tractor y chofer quedan libres). El trasbordo y lo que cobra el fletero quedan como costos de la operación.`
          : cambiaTractor
          ? `El semi ${o.semi ?? ''} pasa del tractor ${o.tractor ?? ''} al tractor nuevo, con su chofer, en el lugar y momento que indiques. Cada chofer cobra su parte.`
          : `Sigue el mismo tractor ${o.tractor ?? ''} con otro chofer. Queda registrado quién manejó cada parte del viaje (y cada uno cobra la suya).`
      }
      error={error}
      ocupado={chofer.isPending || tractor.isPending || fletero.isPending}
      textoBoton="Hacer el relevo"
      onCerrar={onCerrar}
      onConfirmar={() =>
        aFletero
          ? enviar(
              fletero.mutateAsync({
                servicioId: o.servicioId,
                lugarId: f.lugarId,
                transportistaId: x.transportistaId,
                chofer: x.chofer,
                tractor: x.tractor,
                semi: x.semi,
                momento: aIso(f.desde, zona),
                odometroKm: f.odometroSale,
                costoTrasbordo: x.costoTrasbordo,
                monedaTrasbordo: x.monedaTrasbordo,
                costoFletero: x.costoFletero,
                monedaFletero: x.monedaFletero,
              }),
              onCerrar,
            )
          : cambiaTractor
          ? enviar(
              tractor.mutateAsync({
                servicioId: o.servicioId,
                lugarId: f.lugarId,
                camionId: f.camionId,
                choferId: f.choferId,
                momento: aIso(f.desde, zona),
                odometroSale: f.odometroSale,
                odometroEntra: f.odometroEntra,
              }),
              onCerrar,
            )
          : enviar(chofer.mutateAsync({ tramoId: o.tramoId ?? 0, choferId: f.choferId, desde: aIso(f.desde, zona) }), onCerrar)
      }
    >
      <div className="flex flex-wrap gap-4 text-sm sm:col-span-full">
        <label className="inline-flex items-center gap-2">
          <input type="radio" name={`relevo-${o.servicioId}`} checked={modo === 'chofer'} onChange={() => (setModo('chofer'), setError(null))} />
          Solo el chofer (mismo tractor)
        </label>
        <label className={cn('inline-flex items-center gap-2', !puedeTractor && 'text-tinta-suave')}>
          <input
            type="radio"
            name={`relevo-${o.servicioId}`}
            checked={modo === 'tractor'}
            disabled={!puedeTractor}
            onChange={() => (setModo('tractor'), setError(null))}
          />
          Pasa el semi a otro tractor
          {!puedeTractor && <span className="text-xs">(después de que cargó)</span>}
        </label>
        <label className={cn('inline-flex items-center gap-2', !puedeTractor && 'text-tinta-suave')}>
          <input
            type="radio"
            name={`relevo-${o.servicioId}`}
            checked={modo === 'fletero'}
            disabled={!puedeTractor}
            onChange={() => (setModo('fletero'), setError(null))}
          />
          Pasa a un fletero (trasbordo)
        </label>
        <label className={cn('inline-flex items-center gap-2', !puedeTractor && 'text-tinta-suave')}>
          <input
            type="radio"
            name={`relevo-${o.servicioId}`}
            checked={modo === 'base'}
            disabled={!puedeTractor}
            onChange={() => {
              setModo('chofer');
              setError(null);
              onTractor();
            }}
          />
          Deja el semi en la base o en una aduana (otro tractor sigue después)
        </label>
      </div>
      {aFletero ? (
        <>
          <Campo label="Transportista *" error={campo('transportistaId')}>
            <Lista valor={x.transportistaId} opciones={opTransportistas} onCambiar={setx('transportistaId')} />
          </Campo>
          <Campo label="Chofer del fletero" error={campo('chofer')}>
            <input className="uppercase" maxLength={120} value={x.chofer} onChange={(e) => setx('chofer')(e.target.value)} />
          </Campo>
          <Campo label="Patente camión del fletero" error={campo('tractor')}>
            <input className="uppercase" maxLength={20} value={x.tractor} onChange={(e) => setx('tractor')(e.target.value)} />
          </Campo>
          <Campo label="Patente remolque del fletero" error={campo('semi')}>
            <input className="uppercase" maxLength={20} value={x.semi} onChange={(e) => setx('semi')(e.target.value)} />
          </Campo>
          <Campo label="Dónde se hace el trasbordo *" error={campo('lugarId')}>
            <Lista valor={f.lugarId} opciones={op?.lugares} onCambiar={set('lugarId')} />
          </Campo>
          <Campo label="Fecha y hora del trasbordo" error={campo('momento')} ayuda="Vacío = ahora.">
            <input type="datetime-local" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} />
          </Campo>
          <Campo label={`Odómetro de nuestro tractor ${o.tractor ?? ''} (km)`} error={campo('odometroKm')} ayuda="Solo si no hay telemetría.">
            <input inputMode="decimal" data-miles value={f.odometroSale} onChange={(e) => setF({ ...f, odometroSale: e.target.value })} />
          </Campo>
          <Campo label="Costo del trasbordo" error={campo('costoTrasbordo')} ayuda="Vacío si no tuvo costo.">
            <span className="flex gap-2">
              <input inputMode="decimal" data-miles className="min-w-0 flex-1" value={x.costoTrasbordo} onChange={(e) => setx('costoTrasbordo')(e.target.value)} />
              <select className="w-24" value={x.monedaTrasbordo} onChange={(e) => setx('monedaTrasbordo')(e.target.value)} aria-label="Moneda del trasbordo">
                {MONEDAS_COSTO.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </span>
          </Campo>
          <Campo label="Lo que cobra el fletero" error={campo('costoFletero')} ayuda="Por su parte del viaje.">
            <span className="flex gap-2">
              <input inputMode="decimal" data-miles className="min-w-0 flex-1" value={x.costoFletero} onChange={(e) => setx('costoFletero')(e.target.value)} />
              <select className="w-24" value={x.monedaFletero} onChange={(e) => setx('monedaFletero')(e.target.value)} aria-label="Moneda del fletero">
                {MONEDAS_COSTO.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </span>
          </Campo>
        </>
      ) : (
      <>
      <Campo label={cambiaTractor ? 'Tractor y chofer que vienen' : 'Chofer que maneja ahora'}>
        <input value={cambiaTractor ? `${o.tractor ?? '—'} · ${o.chofer ?? '—'}` : (o.chofer ?? '—')} readOnly disabled />
      </Campo>
      {cambiaTractor && (
        <Campo label="Tractor nuevo *" error={campo('camionId')}>
          <Lista valor={f.camionId} opciones={op?.tractores.filter((t) => t.id !== o.camionId)} onCambiar={set('camionId')} />
        </Campo>
      )}
      <Campo label="Chofer nuevo *" error={campo('choferId')}>
        <Lista valor={f.choferId} opciones={op?.choferes.filter((c) => c.id !== o.choferId)} onCambiar={set('choferId')} />
      </Campo>
      {cambiaTractor && (
        <Campo label="Dónde se hace el cambio *" error={campo('lugarId')}>
          <Lista valor={f.lugarId} opciones={op?.lugares} onCambiar={set('lugarId')} />
        </Campo>
      )}
      <Campo label={cambiaTractor ? 'Fecha y hora del cambio' : 'Desde'} error={campo(cambiaTractor ? 'momento' : 'desde')} ayuda="Vacío = ahora.">
        <input type="datetime-local" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} />
      </Campo>
      {cambiaTractor && (
        <>
          <Campo label="Odómetro del tractor que viene (km)" error={campo('odometroSale')} ayuda="Solo si no hay telemetría.">
            <input inputMode="decimal" data-miles value={f.odometroSale} onChange={(e) => setF({ ...f, odometroSale: e.target.value })} />
          </Campo>
          <Campo label="Odómetro del tractor nuevo (km)" error={campo('odometroEntra')} ayuda="Solo si no hay telemetría.">
            <input inputMode="decimal" data-miles value={f.odometroEntra} onChange={(e) => setF({ ...f, odometroEntra: e.target.value })} />
          </Campo>
        </>
      )}
      </>
      )}
    </Panel>
  );
}

function PanelTercero({ o, onCerrar }: { o: Operacion; onCerrar: () => void }) {
  const asignar = useAsignarTercero();
  const { data: transportistas } = useTransportistas();
  const { error, enviar, campo } = useEnvio();
  const [f, setF] = useState({
    transportistaId: o.transportistaId ? String(o.transportistaId) : '',
    chofer: o.terceroChofer ?? '',
    tractor: o.terceroTractor ?? '',
    semi: o.terceroSemi ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const opciones = transportistas
    ?.filter((t) => t.activo || String(t.id) === f.transportistaId)
    .map((t) => ({ id: t.id, nombre: t.razonSocial }));
  return (
    <Panel
      titulo={`Transportista externo · Op. ${o.numero}`}
      explicacion={
        <>
          Para cuando la hace un fletero (no aparece en la Pizarra). Sin transportista, vuelve a ser de Calderón. Se cargan en{' '}
          <Link href="/operacion/transportistas" className="text-marca hover:underline">
            Transportistas
          </Link>
          .
        </>
      }
      error={error}
      ocupado={asignar.isPending}
      textoBoton="Guardar"
      onCerrar={onCerrar}
      onConfirmar={() => enviar(asignar.mutateAsync({ servicioId: o.servicioId, ...f }), onCerrar)}
    >
      <Campo label="Transportista" error={campo('transportistaId')}>
        <Lista valor={f.transportistaId} opciones={opciones} onCambiar={set('transportistaId')} vacio="Ninguno (Calderón)" />
      </Campo>
      <Campo label="Chofer" error={campo('chofer')}>
        <input className="uppercase" maxLength={120} value={f.chofer} onChange={(e) => set('chofer')(e.target.value)} disabled={!f.transportistaId} />
      </Campo>
      <Campo label="Patente camión" error={campo('tractor')}>
        <input className="uppercase" maxLength={20} value={f.tractor} onChange={(e) => set('tractor')(e.target.value)} disabled={!f.transportistaId} />
      </Campo>
      <Campo label="Patente remolque" error={campo('semi')}>
        <input className="uppercase" maxLength={20} value={f.semi} onChange={(e) => set('semi')(e.target.value)} disabled={!f.transportistaId} />
      </Campo>
    </Panel>
  );
}

function PanelCancelar({ o, onCerrar }: { o: Operacion; onCerrar: () => void }) {
  const cancelar = useCancelarOperacion();
  const { error, enviar, campo } = useEnvio();
  const [motivo, setMotivo] = useState('');
  return (
    <Panel
      titulo={`Cancelar la operación ${o.numero}`}
      explicacion="Solo si todavía no salió. Si tenía equipo, el semi queda libre."
      error={error}
      ocupado={cancelar.isPending}
      textoBoton="Cancelar operación"
      onCerrar={onCerrar}
      onConfirmar={() => enviar(cancelar.mutateAsync({ servicioId: o.servicioId, motivo }), onCerrar)}
    >
      <Campo label="Motivo *" error={campo('motivo')}>
        <input maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </Campo>
    </Panel>
  );
}

/** Migración 81: qué tramo de la operación hizo cada chofer, en qué viaje. */
function TramosDeLaOperacion({ servicioId }: { servicioId: number }) {
  const { data } = useTramosOperacion(servicioId);
  if (!data || data.tramos.length === 0) return null;
  const km = data.tramos.reduce((t, x) => t + (x.km ?? 0), 0);
  return (
    <div className="text-sm">
      <p className="text-xs font-medium text-tinta-suave uppercase">Viajes de chofer</p>
      <ul className="mt-1 space-y-0.5">
        {data.tramos.map((t) => (
          <li key={`${t.viajeId}-${t.linea}`}>
            <NombreEnlazado tipo="viaje" id={t.viajeId} className="font-mono text-marca hover:underline">
              {t.viaje}
            </NombreEnlazado>{' '}
            · {t.linea ?? 'sin tramo'}
            {t.km !== null && ` · ${t.km.toLocaleString('es-AR')} km`}
            {t.chofer && ` · ${t.chofer}`}
            {t.camion && <span className="font-mono text-tinta-suave"> · {t.camion}</span>}
          </li>
        ))}
      </ul>
      {data.tramos.length > 1 && (
        <p className="mt-1 text-xs text-tinta-suave">
          {data.tramos.length} tramos · {km.toLocaleString('es-AR')} km
          {data.kmOperacion !== null && ` (la operación ${data.lineaOperacion ?? ''} tiene ${data.kmOperacion.toLocaleString('es-AR')} km)`}
        </p>
      )}
    </div>
  );
}
