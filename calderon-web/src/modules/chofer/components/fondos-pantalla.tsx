'use client';

import { AvisoCartola } from '@/modules/finanzas/components/aviso-cartola';
import { ElegirCuentaDinero } from '@/modules/finanzas/components/elegir-cuenta';
import { useCuentasParaElegir } from '@/modules/finanzas/queries/hooks';
import { useMemo, useState } from 'react';
import { ChevronDown, AlertTriangle, Check, ExternalLink, LoaderCircle, Lock, Unlock, Wallet, X } from 'lucide-react';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { AccionConMotivo, Cargando, Chip, Encabezado, ErrorBase, ErrorLectura, Vacio } from '@/modules/combustible/components/comun/ui';
import { useMonedas } from '@/modules/combustible/queries/hooks';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia, hoyEnZona } from '@/shared/lib/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import {
  dinero,
  esCambioDeMoneda,
  ETIQUETA_ESTADO,
  ETIQUETA_MOVIMIENTO,
  nombrePeriodo,
  periodoACerrar,
  periodoAnterior,
  periodoSiguiente,
  sePuedeCambiarPeriodo,
  type FondoDeChofer,
  agruparGastosPorChofer,
  type GastoPorRevisar,
  type Movimiento,
  type Saldo,
} from '../domain/chofer.types';
import {
  useAnularMovimiento,
  useCargarGastoOficina,
  useCategoriasGasto,
  useCambiarPeriodoFondo,
  useCerrarFondo,
  useCubrirFondoPrevia,
  useCuentaChofer,
  useMarcarClaseFondo,
  useCorregirMonedaFondo,
  useDescuentosEntrega,
  useMarcarDescuentoEntrega,
  usePeriodosFondo,
  usePeriodoDe,
  useFondos,
  useGastosPorRevisar,
  useReabrirFondo,
  useRegistrarEntrega,
  useRevisarGasto,
  useCambiarMonedaGasto,
} from '../queries/hooks';
import type { DescuentoEntrega } from '../domain/fondo-al-costo';
import { abrirArchivo, borrarArchivo, subirArchivo } from './archivos';
import { IntentosRepetidos, useIntentosRepetidos } from './intentos-repetidos';
import { CuentaParaEntrega, CuentasChoferOficina } from './cuentas-chofer';
import { CargosChofer } from './cargos-chofer';
import { TONO_ESTADO } from './mis-gastos';
import { FilaDesplegable } from '@/shared/ui/fila-desplegable';
import { clasesDeEntregas, esDePeriodoAbierto, ETIQUETA_CLASE, type ClaseEntrega } from '../domain/fondo-periodos';
import { ResumenPeriodo } from './fondo-resumen-periodo';
import { hayMonedasCruzadas, type CubrirFondo } from '../domain/fondo-cubrir';

const Saldos = ({ saldos }: { saldos: Saldo[] }) =>
  saldos.filter((s) => s.saldo !== 0).length === 0 ? (
    <span className="text-tinta-suave">0</span>
  ) : (
    <span className="flex flex-col">
      {saldos
        .filter((s) => s.saldo !== 0)
        .map((s) => (
          <span key={s.moneda} className={cn('tabular-nums', s.saldo < 0 && 'text-exito')} title={s.saldo > 0 ? 'Tiene para rendir' : 'Se le debe'}>
            {dinero(s.saldo, s.moneda)}
          </span>
        ))}
    </span>
  );

/** El período anterior a uno dado («2026-10-01» → «2026-09-01»). */
/** Administración › Fondos de choferes: gastos por revisar, saldo de cada chofer y su cuenta. */
export function FondosPantalla() {
  const fondos = useFondos();
  const [elegido, setElegido] = useState<number | null>(null);
  // 09/12/2026: tres pestañas en vez de una sola página larga (había que bajar y bajar para llegar a los saldos)
  const [pestana, setPestana] = useState<'saldos' | 'revisar' | 'repetidos'>('saldos');
  const porRevisar = useGastosPorRevisar().data?.length ?? 0;
  const repetidos = useIntentosRepetidos().data ?? [];
  const repetidosSinRevisar = repetidos.filter((i) => !i.revisado).length;
  const pestanas = [
    { id: 'saldos' as const, texto: 'Saldo de cada chofer', cuenta: 0, tono: 'alerta' as const },
    { id: 'revisar' as const, texto: 'Gastos por revisar', cuenta: porRevisar, tono: 'alerta' as const },
    { id: 'repetidos' as const, texto: 'Comprobantes repetidos', cuenta: repetidosSinRevisar, tono: 'error' as const },
  ];

  return (
    <div className="space-y-4">
      <Encabezado titulo="Fondos de choferes" subtitulo="Administración" />
      <div role="tablist" aria-label="Partes de Fondos de choferes" className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-borde bg-fondo pt-1">
        {pestanas.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={pestana === p.id}
            onClick={() => setPestana(p.id)}
            className={cn(
              '-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm',
              pestana === p.id ? 'border-marca font-semibold text-marca' : 'border-transparent text-tinta-suave hover:text-tinta',
            )}
          >
            {p.texto}
            {p.cuenta > 0 && <Chip tono={p.tono}>{p.cuenta}</Chip>}
          </button>
        ))}
      </div>
      {pestana === 'revisar' && <GastosPorRevisar />}
      {/* Migración 257: intentos de cargar un comprobante que ya estaba cargado */}
      {pestana === 'repetidos' &&
        (repetidos.length > 0 ? (
          <IntentosRepetidos />
        ) : (
          <div className={cn(TARJETA, 'flex items-center gap-2 p-4 text-sm text-tinta-suave')}>
            <Check className="size-5 text-exito" /> No hubo intentos de cargar un comprobante repetido en los últimos 60 días.
          </div>
        ))}
      {pestana === 'saldos' && (
      <section className={cn(TARJETA, 'overflow-x-auto')}>
        <h2 className="px-4 pt-4 font-semibold text-tinta">Saldo de cada chofer</h2>
        <p className="px-4 pb-2 text-sm text-tinta-suave">
          Positivo: tiene dinero de la empresa para rendir (al cerrar el período se descuenta). Negativo: gastó de más (se le reintegra).
        </p>
        {fondos.isLoading ? (
          <Cargando texto="Leyendo los fondos…" />
        ) : fondos.isError ? (
          <ErrorLectura texto="No se pudieron leer los fondos." onReintentar={() => void fondos.refetch()} />
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-borde">
                <th className={TH}>Chofer</th>
                <th className={TH}>Saldo</th>
                <th className={TH}>Por revisar</th>
                <th className={TH}>Último movimiento</th>
                <th className={TH}>Último cierre</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {(fondos.data ?? []).map((f) => (
                <FilaDesplegable
                  key={f.choferId}
                  abierta={elegido === f.choferId}
                  onAlternar={() => setElegido(elegido === f.choferId ? null : f.choferId)}
                  columnas={5}
                  detalle={<CuentaChofer f={f} onCerrar={() => setElegido(null)} />}
                >
                  <td className={cn(TD, 'font-medium text-tinta')}>{f.chofer}</td>
                  <td className={TD}>
                    <Saldos saldos={f.saldos} />
                  </td>
                  <td className={TD}>{f.porRevisar > 0 ? <Chip tono="alerta">{f.porRevisar}</Chip> : '—'}</td>
                  <td className={TD}>{f.ultimoMovimiento ? formatearFechaDia(f.ultimoMovimiento) : '—'}</td>
                  <td className={TD}>{f.ultimoCierre ? nombrePeriodo(f.ultimoCierre) : '—'}</td>
                </FilaDesplegable>
              ))}
            </tbody>
          </table>
        )}
      </section>
      )}
    </div>
  );
}

function GastosPorRevisar() {
  const { data, isLoading } = useGastosPorRevisar();
  // undefined: el primero de la lista; null: todos cerrados
  const [elegido, setElegido] = useState<number | null | undefined>(undefined);
  if (isLoading) return null;
  if (!data || data.length === 0)
    return (
      <div className={cn(TARJETA, 'flex items-center gap-2 p-4 text-sm text-tinta-suave')}>
        <Check className="size-5 text-exito" /> No hay gastos de choferes por revisar.
      </div>
    );
  const grupos = agruparGastosPorChofer(data);
  // Si el chofer abierto ya no tiene gastos, se abre el primero
  const abierto = elegido === null ? null : (grupos.find((c) => c.choferId === elegido) ?? grupos[0])?.choferId;
  return (
    <section className={cn(TARJETA, 'space-y-3 p-4')}>
      <h2 className="font-semibold text-tinta">Gastos por revisar ({data.length})</h2>
      {/* 30/12/2026: por chofer; adentro, por fecha y hora */}
      <div className="divide-y divide-borde">
        {grupos.map((c) => {
          const esta = c.choferId === abierto;
          return (
            <div key={c.choferId}>
              <button
                type="button"
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-3 text-left hover:bg-fondo"
                aria-expanded={esta}
                onClick={() => setElegido(esta ? null : c.choferId)}
              >
                <ChevronDown className={cn('size-4 shrink-0 text-tinta-suave transition-transform', !esta && '-rotate-90')} />
                <span className="font-semibold text-tinta">{c.chofer}</span>
                <Chip tono="alerta">{c.gastos.length}</Chip>
                <span className="ml-auto text-sm font-medium tabular-nums text-tinta">{c.totales.map((x) => dinero(x.importe, x.moneda)).join(' · ')}</span>
              </button>
              {esta && (
                <ul className="divide-y divide-borde border-t border-borde pl-7">
                  {c.gastos.map((g) => (
                    <FilaRevisar key={g.id} g={g} />
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Migración 296: el gasto se cargó en otra moneda (por ejemplo un peaje de Chile en ARS): se reemplaza por uno con la moneda correcta. */
function CambiarMoneda({ g, onError }: { g: GastoPorRevisar; onError: (e: ErrorAccion | null) => void }) {
  const cambiar = useCambiarMonedaGasto();
  const monedas = useMonedas();
  const [abierto, setAbierto] = useState(false);
  const [moneda, setMoneda] = useState(g.monedaSugerida ?? '');
  const confirmar = async (m: string) => {
    onError(null);
    const r = await cambiar.mutateAsync({ gastoId: g.id, moneda: m });
    if (!r.ok) onError(r.error);
    else setAbierto(false);
  };
  if (g.monedaSugerida && !abierto)
    return (
      <button type="button" className={BOTON_SECUNDARIO} disabled={cambiar.isPending} onClick={() => confirmar(g.monedaSugerida!)}>
        {cambiar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : null} Pasar a {g.monedaSugerida}
      </button>
    );
  if (!abierto)
    return (
      <button type="button" className="text-xs text-marca hover:underline" onClick={() => setAbierto(true)}>
        Cambiar moneda
      </button>
    );
  return (
    <span className="inline-flex items-center gap-1">
      <select className="rounded-md border border-borde px-2 py-1 text-sm" value={moneda} onChange={(e) => setMoneda(e.target.value)}>
        <option value="">Moneda…</option>
        {(monedas.data ?? [])
          .filter((m) => m.codigo !== g.moneda)
          .map((m) => (
            <option key={m.codigo} value={m.codigo}>
              {m.codigo}
            </option>
          ))}
      </select>
      <button type="button" className={BOTON_SECUNDARIO} disabled={!moneda || cambiar.isPending} onClick={() => confirmar(moneda)}>
        {cambiar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />} Cambiar
      </button>
      <button type="button" className="text-xs text-tinta-suave hover:underline" onClick={() => setAbierto(false)}>
        Cancelar
      </button>
    </span>
  );
}

function FilaRevisar({ g }: { g: GastoPorRevisar }) {
  const puede = useCan('rrhh.fondos:transicionar');
  const revisar = useRevisarGasto();
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-2 py-3 text-sm">
      <div className="min-w-48 flex-1">
        <p className="font-medium text-tinta">{g.categoria}</p>
        <p className="text-xs text-tinta-suave">
          {formatearFechaDia(g.fecha)}
          {g.hora && `, ${g.hora}`}
          {g.lugar && ` · ${g.lugar}`}
          {g.operacion && ` · Operación ${g.operacion}`}
          {g.tractor && ` · ${g.tractor}`} · {g.numero}
        </p>
        {g.detalle && <p className="text-tinta-suave">{g.detalle}</p>}
        {/* Migración 164: el chofer apeló el rechazo */}
        {g.apelado && (
          <div className="mt-1 space-y-0.5 rounded-md bg-alerta-suave px-2 py-1.5 text-xs">
            <p className="font-semibold text-alerta">Apelado por el chofer</p>
            {g.motivoRechazo && <p className="text-tinta-suave">Se rechazó por: {g.motivoRechazo}</p>}
            <p className="text-tinta">Explicación: «{g.apelacion}»</p>
          </div>
        )}
        {/* Migración 257: números leídos por la IA y control de comprobante repetido */}
        {(g.comprobanteNro || g.operacionNro || g.emisor) && (
          <p className="text-xs text-tinta-suave">
            {[g.emisor, g.comprobanteNro && `Comprobante n.º ${g.comprobanteNro}`, g.operacionNro && `Operación de pago n.º ${g.operacionNro}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        {g.verificacion === 'sin_ia' && <p className="mt-1 text-xs text-alerta">Iris no pudo leer el comprobante: revisalo con cuidado.</p>}
        {g.verificacion === 'ia_sin_numero' && <p className="mt-1 text-xs text-alerta">Iris no encontró el número del comprobante: revisalo con cuidado.</p>}
        {/* Migración 276: comprobante sin número (estacionamiento): Iris controló que la patente y la fecha no estén en otro gasto */}
        {g.verificacion === 'ia_patente' && (
          <p className="mt-1 text-xs text-tinta-suave">
            Comprobante sin número: Iris controló que la patente {g.patenteComprobante} y la fecha no estén en otro gasto.
            {g.tractor && g.patenteComprobante && g.tractor.replace(/[^A-Za-z0-9]/g, '').toUpperCase() !== g.patenteComprobante && (
              <span className="block text-alerta">Ojo: la patente del comprobante no es la del tractor del gasto ({g.tractor}).</span>
            )}
          </p>
        )}
        {g.coincideCon && (
          <p className="mt-1 flex items-start gap-1 rounded-md bg-error-suave px-2 py-1 text-xs text-error">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Tiene {g.coincideCon.regla} que el gasto {g.coincideCon.numero} de {g.coincideCon.chofer} (
            {formatearFechaDia(g.coincideCon.fecha)}, {g.coincideCon.estado.replace('_', ' ')}).
          </p>
        )}
        {/* Migración 296: moneda según el RUT o CUIT del comprobante */}
        {g.monedaSugerida && (
          <p className="mt-1 flex items-start gap-1 rounded-md bg-alerta-suave px-2 py-1 text-xs text-alerta">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> El comprobante tiene {g.monedaSugerida === 'CLP' ? 'RUT de Chile' : 'CUIT de Argentina'} (
            {g.emisorFiscal}): debería estar en {g.monedaSugerida}, no en {g.moneda}.
          </p>
        )}
        {g.repetido && (
          <p className="mt-1 inline-flex items-center gap-1 text-xs text-alerta">
            <AlertTriangle className="size-3.5" /> Hay otro gasto del mismo día, moneda e importe
          </p>
        )}
      </div>
      <p className="text-base font-semibold tabular-nums text-tinta">{dinero(g.importe, g.moneda)}</p>
      <div className="flex flex-wrap items-center gap-2">
        {g.comprobante ? (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-marca hover:underline"
            onClick={async () => {
              const e = await abrirArchivo(g.comprobante!);
              setError(e ? { codigo: 'desconocido', mensaje: e } : null);
            }}
          >
            <ExternalLink className="size-4" /> Comprobante
          </button>
        ) : (
          <span className="text-xs text-alerta">Sin comprobante</span>
        )}
        {puede && (
          <>
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={revisar.isPending}
              onClick={async () => {
                setError(null);
                const r = await revisar.mutateAsync({ gastoId: g.id, aprobar: true, motivo: null });
                if (!r.ok) setError(r.error);
                else setAviso(r.data.aviso);
              }}
            >
              {revisar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{' '}
              {g.apelado ? 'Aceptar la explicación' : 'Aprobar'}
            </button>
            {g.puedeCambiarMoneda && <CambiarMoneda g={g} onError={setError} />}
            <AccionConMotivo
              etiqueta={g.apelado ? 'Rechazar definitivamente' : 'Rechazar'}
              icono={<X className="size-4" />}
              titulo={g.apelado ? 'Rechazar definitivamente' : 'Rechazar el gasto'}
              explicacion={
                g.apelado
                  ? 'El chofer va a ver el motivo y ya no podrá volver a apelar. No resta de su fondo.'
                  : 'El chofer va a ver el motivo y puede apelar una vez explicando de qué es. No resta de su fondo.'
              }
              ocupado={revisar.isPending}
              error={error}
              onConfirmar={async (motivo) => {
                const r = await revisar.mutateAsync({ gastoId: g.id, aprobar: false, motivo });
                if (!r.ok) setError(r.error);
                return r.ok;
              }}
            />
          </>
        )}
      </div>
      <div className="w-full">
        <ErrorBase error={error} />
        {aviso && <p className="text-xs text-alerta">{aviso}</p>}
      </div>
    </li>
  );
}

function CuentaChofer({ f, onCerrar }: { f: FondoDeChofer; onCerrar: () => void }) {
  const { zonaHoraria } = useSesion();
  const puedeEditar = useCan('rrhh.fondos:editar');
  const puedeCerrar = useCan('rrhh.fondos:transicionar');
  const cuenta = useCuentaChofer(f.choferId);
  const [panel, setPanel] = useState<'entrega' | 'devolucion' | 'gasto' | null>(null);
  const hoy = hoyEnZona(zonaHoraria) as string;
  // El período que se cierra: el anterior al de hoy si quedó sin cerrar con movimientos; si no (por ejemplo, octubre 2026,
  // que se liquidó por fuera y no tiene nada en el sistema), el de hoy. Lo calcula la base (período de hoy y su corte).
  const actual = usePeriodoDe(hoy);
  const periodo = useMemo(
    () => (actual.data ? periodoACerrar(actual.data, cuenta.data?.ultimoCierre ?? f.ultimoCierre, cuenta.data?.movimientos ?? []) : null),
    [actual.data, cuenta.data, f.ultimoCierre],
  );
  const cerrar = useCerrarFondo();
  const reabrir = useReabrirFondo();
  const anular = useAnularMovimiento();
  const cambiarPeriodo = useCambiarPeriodoFondo();
  const envio = useEnvio();
  const abierto = !!periodo && !(f.ultimoCierre && f.ultimoCierre >= periodo);
  // Migración 470: si una moneda sobra y la otra falta, quien cierra decide si una cubre a la otra
  const [cubrir, setCubrir] = useState(false);
  const previa = useCubrirFondoPrevia(f.choferId, periodo, puedeCerrar && abierto);
  const seCubre = cubrir && (previa.data?.cambios.length ?? 0) > 0;
  // Migración 446: la lista corta en lo cerrado (los períodos cerrados quedan abajo, cada uno con su resumen) y cada
  // entrega dice si es fondo de viaje o algo extraordinario del chofer
  const periodos = usePeriodosFondo(f.choferId);
  const marcar = useMarcarClaseFondo();
  // Migración 464: cuánto se descuenta en la liquidación por cada entrega en otra moneda
  const descuentos = useDescuentosEntrega(puedeEditar ? f.choferId : null);
  const ultimoCierre = cuenta.data?.ultimoCierre ?? f.ultimoCierre;
  const clases = useMemo(() => clasesDeEntregas(periodos.data?.periodos ?? []), [periodos.data]);
  // Sin la migración 446 se muestra todo, como antes
  const conPeriodos = !!periodos.data;
  const movimientos = (cuenta.data?.movimientos ?? []).filter((m) => !conPeriodos || esDePeriodoAbierto(m.periodo, ultimoCierre));
  const cerrados = (periodos.data?.periodos ?? []).filter((x) => x.cerrado);
  const abiertos = (periodos.data?.periodos ?? []).filter((x) => !x.cerrado);
  const [verPeriodo, setVerPeriodo] = useState<string | null>(null);
  // 09/12/2026: la cuenta del chofer en tres partes y un período abierto por vez (antes era todo junto: cuentas, cuotas,
  // dos resúmenes y los movimientos de dos períodos mezclados, con los anulados en el medio)
  const [parte, setParte] = useState<'abiertos' | 'cerrados' | 'cuentas'>('abiertos');
  const [elegidoAbierto, setElegidoAbierto] = useState<string | null>(null);
  const [verAnulados, setVerAnulados] = useState(false);
  const periodosAbiertos = useMemo(
    () => [...new Set([...abiertos.map((x) => x.periodo), ...movimientos.map((m) => m.periodo)])].sort(),
    [abiertos, movimientos],
  );
  // El que se ve: el elegido; si no, el que toca cerrar; si no, el más viejo abierto
  const periodoVisto =
    elegidoAbierto && periodosAbiertos.includes(elegidoAbierto) ? elegidoAbierto : periodo && periodosAbiertos.includes(periodo) ? periodo : (periodosAbiertos[0] ?? null);
  const delPeriodo = movimientos.filter((m) => !conPeriodos || !periodoVisto || m.periodo === periodoVisto);
  const anulados = delPeriodo.filter((m) => m.estado === 'anulado').length;
  const aLaVista = delPeriodo.filter((m) => verAnulados || m.estado !== 'anulado');

  return (
    <section className={cn(TARJETA, 'space-y-4 p-4')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-tinta">{f.chofer}</h2>
          <p className="text-sm text-tinta-suave">Cuenta del fondo fijo</p>
        </div>
        <button type="button" className="text-sm text-tinta-suave hover:underline" onClick={onCerrar}>
          Cerrar
        </button>
      </div>

      {puedeEditar && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BOTON_PRIMARIO} onClick={() => setPanel(panel === 'entrega' ? null : 'entrega')}>
            <Wallet className="size-4" /> Entregar dinero
          </button>
          <button type="button" className={BOTON_SECUNDARIO} onClick={() => setPanel(panel === 'devolucion' ? null : 'devolucion')}>
            Devolvió vuelto
          </button>
          <button type="button" className={BOTON_SECUNDARIO} onClick={() => setPanel(panel === 'gasto' ? null : 'gasto')}>
            Cargar gasto (ticket en papel)
          </button>
        </div>
      )}
      {(panel === 'entrega' || panel === 'devolucion') && <FormEntrega choferId={f.choferId} tipo={panel} onListo={() => setPanel(null)} />}
      {panel === 'gasto' && <FormGastoOficina choferId={f.choferId} onListo={() => setPanel(null)} />}

      <div role="tablist" aria-label="Partes de la cuenta del chofer" className="flex flex-wrap gap-1 border-b border-borde">
        {(
          [
            { id: 'abiertos', texto: 'Períodos abiertos' },
            { id: 'cerrados', texto: `Períodos cerrados${cerrados.length > 0 ? ` (${cerrados.length})` : ''}` },
            { id: 'cuentas', texto: 'Cuentas y cuotas' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={parte === t.id}
            onClick={() => setParte(t.id)}
            className={cn('-mb-px border-b-2 px-3 py-2 text-sm', parte === t.id ? 'border-marca font-semibold text-marca' : 'border-transparent text-tinta-suave hover:text-tinta')}
          >
            {t.texto}
          </button>
        ))}
      </div>

      {parte === 'cuentas' && (
        <>
          {/* Migración 288: a qué cuenta se le transfiere */}
          <CuentasChoferOficina choferId={f.choferId} puedeEditar={puedeEditar} />
          {/* Migración 289: gastos que pagó la empresa y se le cobran en cuotas (visa y otros) */}
          <CargosChofer choferId={f.choferId} />
        </>
      )}

      {parte === 'abiertos' && puedeCerrar && periodo && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-borde p-3 text-sm">
          <span className="text-tinta">
            Período {nombrePeriodo(periodo)}
            {f.ultimoCierre && f.ultimoCierre >= periodo ? ' · cerrado' : ' · abierto'}
          </span>
          {!(f.ultimoCierre && f.ultimoCierre >= periodo) ? (
            <button
              type="button"
              className={BOTON_SECUNDARIO}
              disabled={cerrar.isPending}
              onClick={() => void envio.enviar(cerrar.mutateAsync({ choferId: f.choferId, periodo, cubrir: seCubre }), () => setCubrir(false))}
            >
              <Lock className="size-4" /> Cerrar el período
            </button>
          ) : null}
          {/* 09/12/2026: el último período cerrado se puede reabrir siempre (antes el botón solo salía si el cerrado era
              el mismo que se ofrecía cerrar, y con el período siguiente ya abierto no aparecía nunca) */}
          {ultimoCierre && (
            <AccionConMotivo
              etiqueta={`Reabrir ${nombrePeriodo(ultimoCierre)}`}
              icono={<Unlock className="size-4" />}
              titulo={`Reabrir ${nombrePeriodo(ultimoCierre)}`}
              explicacion="Se anula el cierre y el saldo vuelve a la cuenta. Solo si la liquidación no está pagada."
              ocupado={reabrir.isPending}
              error={envio.error}
              onConfirmar={async (motivo) => {
                const r = await reabrir.mutateAsync({ choferId: f.choferId, periodo: ultimoCierre, motivo });
                if (!r.ok) envio.setError(r.error);
                return r.ok;
              }}
            />
          )}
          <span className="w-full text-xs text-tinta-suave">
            Al cerrar, el saldo queda para la liquidación (lo que sobra se descuenta y lo que falta se reintegra) y la cuenta vuelve a 0. No se puede con
            gastos por revisar.
          </span>
          {abierto && previa.data && hayMonedasCruzadas(previa.data) && <CubrirAlCerrar c={previa.data} marcado={cubrir} onCambiar={setCubrir} />}
          {abierto && <TraerDelSiguiente periodo={periodo} movimientos={cuenta.data?.movimientos ?? []} />}
          <div className="w-full">
            <ErrorBase error={envio.error} />
          </div>
        </div>
      )}

      {parte !== 'abiertos' ? null : cuenta.isLoading ? (
        <Cargando texto="Leyendo la cuenta…" />
      ) : !cuenta.data || movimientos.length === 0 ? (
        <Vacio icono={<Wallet className="size-6" />} texto={conPeriodos ? 'Sin movimientos en el período abierto.' : 'Sin movimientos en los últimos 4 meses.'} />
      ) : (
        <div className="space-y-3 overflow-x-auto">
          {conPeriodos && periodosAbiertos.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-tinta-suave">Ver:</span>
              {periodosAbiertos.map((x) => (
                <button
                  key={x}
                  type="button"
                  aria-pressed={periodoVisto === x}
                  onClick={() => setElegidoAbierto(x)}
                  className={cn('rounded-full border px-3 py-1', periodoVisto === x ? 'border-marca bg-marca text-white' : 'border-borde text-tinta hover:bg-hover')}
                >
                  {nombrePeriodo(x)}
                  {x === periodo ? ' · el que toca cerrar' : ''}
                </button>
              ))}
            </div>
          )}
          {abiertos
            .filter((x) => x.periodo === periodoVisto)
            .map((x) => (
              <div key={x.periodo} className="rounded-lg border border-borde p-3">
                <p className="mb-2 text-sm font-medium text-tinta">Resumen de {nombrePeriodo(x.periodo)} (abierto)</p>
                <ResumenPeriodo p={x} />
              </div>
            ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-tinta">
              Movimientos{conPeriodos && periodoVisto ? ` de ${nombrePeriodo(periodoVisto)}` : ''} ({aLaVista.length})
            </h3>
            {anulados > 0 && (
              <button type="button" className="text-xs text-marca hover:underline" onClick={() => setVerAnulados(!verAnulados)}>
                {verAnulados ? 'Ocultar los anulados' : `Ver también los anulados (${anulados})`}
              </button>
            )}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-borde">
                <th className={TH}>Fecha</th>
                <th className={TH}>Movimiento</th>
                <th className={TH}>Detalle</th>
                <th className={cn(TH, 'text-right')}>Importe</th>
                <th className={TH}>Estado</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {aLaVista.map((m) => (
                <tr key={m.id}>
                  <td className={TD}>
                    {formatearFechaDia(m.fecha)}
                    {m.hora && <span className="block text-xs tabular-nums text-tinta-suave">{m.hora}</span>}
                  </td>
                  <td className={TD}>
                    {m.tipo === 'gasto' ? m.categoriaNombre : ETIQUETA_MOVIMIENTO[m.tipo]}
                    <span className="block text-xs text-tinta-suave">
                      {m.numero}
                      {m.porChofer && ' · lo subió el chofer'}
                    </span>
                    {m.tipo === 'entrega' && clases.has(m.id) && (
                      <ClaseDeEntrega
                        clase={clases.get(m.id)!}
                        puede={puedeEditar && m.estado === 'registrado'}
                        ocupado={marcar.isPending}
                        onCambiar={(c) => void envio.enviar(marcar.mutateAsync({ movimientoId: m.id, clase: c }), () => undefined)}
                      />
                    )}
                    {m.tipo === 'entrega' && puedeEditar && m.estado === 'registrado' && <CorregirMoneda m={m} />}
                    {m.tipo === 'entrega' && puedeEditar && m.estado === 'registrado' && descuentos.data?.has(m.id) && <DescuentoEnLiquidacion m={m} d={descuentos.data.get(m.id)!} />}
                    {m.periodoCambio && (
                      <span className="block text-xs text-marca" title={m.periodoCambio.motivo ?? undefined}>
                        En {nombrePeriodo(m.periodo)} (era de {nombrePeriodo(m.periodoCambio.de)})
                      </span>
                    )}
                  </td>
                  <td className={cn(TD, 'max-w-64 text-tinta-suave')}>
                    {[m.lugar, m.detalle, m.operacion && `Op. ${m.operacion}`, m.tractor].filter(Boolean).join(' · ')}
                    {m.motivo && <span className="block text-xs">Motivo: {m.motivo}</span>}
                    {m.comprobante && (
                      <button type="button" className="block text-xs text-marca hover:underline" onClick={() => void abrirArchivo(m.comprobante!)}>
                        Ver comprobante
                      </button>
                    )}
                  </td>
                  <td className={cn(TD, 'text-right tabular-nums', m.efecto < 0 && 'text-tinta-suave')}>
                    {m.efecto > 0 ? '+' : m.efecto < 0 ? '−' : ''} {dinero(Math.abs(m.importe), m.moneda)}
                  </td>
                  <td className={TD}>
                    <Chip tono={TONO_ESTADO[m.estado]}>{ETIQUETA_ESTADO[m.estado]}</Chip>
                  </td>
                  <td className={TD}>
                    {puedeCerrar && m.tipo !== 'cierre' && !esCambioDeMoneda(m.tipo) && ['registrado', 'aprobado'].includes(m.estado) && (
                      <AccionConMotivo
                        etiqueta="Anular"
                        titulo="Anular el movimiento"
                        explicacion="Si era un gasto aprobado, sale también de los costos del viaje."
                        ocupado={anular.isPending}
                        error={envio.error}
                        onConfirmar={async (motivo) => {
                          const r = await anular.mutateAsync({ movimientoId: m.id, motivo });
                          if (!r.ok) envio.setError(r.error);
                          return r.ok;
                        }}
                      />
                    )}
                    {/* Migración 447: lo que cayó en este período por la fecha pero es del anterior (si el anterior sigue abierto) */}
                    {puedeCerrar && sePuedeCambiarPeriodo(m) && esDePeriodoAbierto(periodoAnterior(m.periodo), ultimoCierre) && (
                      <AccionConMotivo
                        etiqueta={`Pasar a ${nombrePeriodo(periodoAnterior(m.periodo))}`}
                        titulo={`Pasar ${m.numero} a ${nombrePeriodo(periodoAnterior(m.periodo))}`}
                        explicacion="Sale de este período y entra en el anterior. La fecha y el importe no cambian. Después cerrá primero el período anterior."
                        ocupado={cambiarPeriodo.isPending}
                        error={envio.error}
                        onConfirmar={async (motivo) => {
                          const r = await cambiarPeriodo.mutateAsync({ movimientos: [m.id], periodo: periodoAnterior(m.periodo), motivo });
                          if (!r.ok) envio.setError(r.error);
                          return r.ok;
                        }}
                      />
                    )}
                    {/* Migración 396: un gasto del período que se cierra puede pasar al siguiente */}
                    {puedeCerrar && abierto && periodo && m.periodo === periodo && sePuedeCambiarPeriodo(m) && (
                      <AccionConMotivo
                        etiqueta={`Pasar a ${nombrePeriodo(periodoSiguiente(periodo))}`}
                        titulo={`Pasar ${m.numero} a ${nombrePeriodo(periodoSiguiente(periodo))}`}
                        explicacion="No entra en el cierre de este período: queda para el siguiente."
                        ocupado={cambiarPeriodo.isPending}
                        error={envio.error}
                        onConfirmar={async (motivo) => {
                          const r = await cambiarPeriodo.mutateAsync({ movimientos: [m.id], periodo: periodoSiguiente(periodo), motivo });
                          if (!r.ok) envio.setError(r.error);
                          return r.ok;
                        }}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {parte === 'cerrados' && cerrados.length === 0 && <Vacio icono={<Lock className="size-6" />} texto="Todavía no hay períodos cerrados." />}
      {parte === 'cerrados' && cerrados.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-tinta">Períodos cerrados</h3>
          <p className="text-xs text-tinta-suave">Cada período cerrado queda con su resumen. Los movimientos de un período cerrado ya no aparecen arriba.</p>
          <ul className="divide-y divide-borde rounded-lg border border-borde">
            {cerrados.map((x) => {
              const detalle = (cuenta.data?.movimientos ?? []).filter((m) => m.periodo === x.periodo && m.tipo !== 'cierre');
              return (
                <li key={x.periodo}>
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-left text-sm hover:bg-hover"
                    aria-expanded={verPeriodo === x.periodo}
                    onClick={() => setVerPeriodo(verPeriodo === x.periodo ? null : x.periodo)}
                  >
                    <span className="font-medium text-tinta">{nombrePeriodo(x.periodo)}</span>
                    <span className="text-xs text-tinta-suave">cerrado</span>
                    <span className="ml-auto text-xs text-tinta-suave">
                      {x.monedas.map((m) => `Entregado ${dinero(m.entregadoViaje + m.extraordinario, m.moneda)} · pasó a la liquidación ${dinero(m.cierre ?? 0, m.moneda)}`).join('  |  ') || 'sin movimientos'}
                    </span>
                  </button>
                  {verPeriodo === x.periodo && (
                    <div className="space-y-3 border-t border-borde bg-fondo/40 p-3">
                      <ResumenPeriodo p={x} />
                      {puedeCerrar && ultimoCierre && x.periodo === ultimoCierre && (
                        <AccionConMotivo
                          etiqueta={`Reabrir ${nombrePeriodo(ultimoCierre)}`}
                          icono={<Unlock className="size-4" />}
                          titulo={`Reabrir ${nombrePeriodo(ultimoCierre)}`}
                          explicacion="Se anula el cierre y el saldo vuelve a la cuenta. Solo si la liquidación no está pagada."
                          ocupado={reabrir.isPending}
                          error={envio.error}
                          onConfirmar={async (motivo) => {
                            const r = await reabrir.mutateAsync({ choferId: f.choferId, periodo: ultimoCierre, motivo });
                            if (!r.ok) envio.setError(r.error);
                            return r.ok;
                          }}
                        />
                      )}
                      {puedeCerrar && ultimoCierre && x.periodo < ultimoCierre && (
                        <p className="text-xs text-tinta-suave">Para reabrir este período, primero hay que reabrir {nombrePeriodo(ultimoCierre)}.</p>
                      )}
                      <details className="text-sm">
                        <summary className="cursor-pointer text-marca">Ver los gastos y movimientos de este período ({detalle.length})</summary>
                        {detalle.length === 0 ? (
                          <p className="pt-2 text-tinta-suave">El detalle de más de 4 meses no se muestra acá.</p>
                        ) : (
                          <ul className="divide-y divide-borde pt-2">
                            {detalle.map((m) => (
                              <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
                                <span className="tabular-nums text-tinta-suave">
                                  {formatearFechaDia(m.fecha)}
                                  {m.hora && `, ${m.hora}`}
                                </span>
                                <span className="text-tinta">{m.tipo === 'gasto' ? m.categoriaNombre : ETIQUETA_MOVIMIENTO[m.tipo]}</span>
                                <span className="min-w-0 flex-1 truncate text-xs text-tinta-suave">{[m.numero, m.lugar, m.detalle].filter(Boolean).join(' · ')}</span>
                                <span className="tabular-nums">
                                  {m.efecto > 0 ? '+' : m.efecto < 0 ? '−' : ''} {dinero(Math.abs(m.importe), m.moneda)}
                                </span>
                                <span className="text-xs text-tinta-suave">{ETIQUETA_ESTADO[m.estado]}</span>
                                {/* La foto del gasto también se ve en un período cerrado */}
                                {m.comprobante ? (
                                  <button
                                    type="button"
                                    className="inline-flex w-16 items-center gap-1 text-xs text-marca hover:underline"
                                    onClick={() => void abrirArchivo(m.comprobante!)}
                                  >
                                    <ExternalLink className="size-3.5" /> Foto
                                  </button>
                                ) : (
                                  <span className="w-16 text-xs text-tinta-suave">{m.tipo === 'gasto' ? 'Sin foto' : ''}</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </details>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Migración 446: «Fondo de viaje» o «Extraordinario» en una entrega, con el botón para cambiarlo. */
/**
 * Migración 450: la entrega quedó en la moneda de la cuenta (CLP que salieron de Vita) y el chofer recibió otra (ARS).
 * Se reemplaza por una en lo que recibió; el movimiento del banco no cambia. La base decide si se puede.
 */
function CorregirMoneda({ m }: { m: Movimiento }) {
  const monedas = useMonedas();
  const corregir = useCorregirMonedaFondo();
  const envio = useEnvio();
  const [abierto, setAbierto] = useState(false);
  const [v, setV] = useState({ moneda: '', importe: '', motivo: '' });
  if (!abierto)
    return (
      <button type="button" className="block text-xs text-tinta-suave hover:underline" onClick={() => setAbierto(true)}>
        Recibió otra moneda
      </button>
    );
  return (
    <span className="mt-1 block space-y-2 rounded-lg border border-borde bg-fondo/40 p-2 text-xs">
      <span className="block text-tinta">
        Hoy figura {dinero(m.importe, m.moneda)}. Escribí lo que recibió el chofer; lo que salió del banco no cambia.
      </span>
      <span className="flex flex-wrap items-end gap-2">
        <select aria-label="Moneda que recibió" value={v.moneda} onChange={(e) => setV({ ...v, moneda: e.target.value })}>
          <option value="">Moneda…</option>
          {(monedas.data ?? [])
            .filter((x) => x.codigo !== m.moneda)
            .map((x) => (
              <option key={x.codigo} value={x.codigo}>
                {x.codigo}
              </option>
            ))}
        </select>
        <input aria-label="Importe que recibió" className="w-32" inputMode="decimal" data-miles placeholder="Importe" value={v.importe} onChange={(e) => setV({ ...v, importe: e.target.value })} />
        <input aria-label="Motivo" className="min-w-40 flex-1" placeholder="Motivo" maxLength={300} value={v.motivo} onChange={(e) => setV({ ...v, motivo: e.target.value })} />
      </span>
      <ErrorBase error={envio.error} />
      <span className="flex gap-2">
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={corregir.isPending}
          onClick={() => void envio.enviar(corregir.mutateAsync({ movimientoId: m.id, ...v }), () => setAbierto(false))}
        >
          Corregir
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </span>
    </span>
  );
}

/**
 * Migración 464: cuántos CLP se le descuentan al chofer en la liquidación por una entrega en otra moneda.
 * Lo normal es el valor que fija Gerencia; acá se le pone otro monto a esta entrega sola (el pasaporte), o se vuelve atrás.
 */
function DescuentoEnLiquidacion({ m, d }: { m: Movimiento; d: DescuentoEntrega }) {
  const marcar = useMarcarDescuentoEntrega();
  const envio = useEnvio();
  const [abierto, setAbierto] = useState(false);
  const [monto, setMonto] = useState('');
  if (!abierto)
    return (
      <span className="block text-xs">
        {d.marcada && (
          <span className="mt-0.5 block text-tinta">
            En la liquidación se descuentan <strong>{dinero(d.descuento ?? 0, d.monedaBase)}</strong>
            {d.montoFijo === null && ' (lo que salió del banco)'}
          </span>
        )}
        <button
          type="button"
          className="text-tinta-suave hover:underline"
          onClick={() => {
            setMonto(d.montoFijo === null ? '' : String(d.montoFijo));
            setAbierto(true);
          }}
        >
          {d.marcada ? 'Cambiar el monto' : 'Descontar otro monto en la liquidación'}
        </button>
      </span>
    );
  return (
    <span className="mt-1 block space-y-2 rounded-lg border border-borde bg-fondo/40 p-2 text-xs">
      <span className="block text-tinta">
        Por estos {dinero(m.importe, m.moneda)}, con el valor de Gerencia se descuentan {d.gerencia === null ? '—' : dinero(d.gerencia, d.monedaBase)}. Escribí cuántos {d.monedaBase} se le
        descuentan por esta entrega.
      </span>
      <input
        aria-label={`Monto a descontar en ${d.monedaBase}`}
        className="w-36"
        inputMode="decimal"
        data-miles
        placeholder={d.monedaBase}
        value={monto}
        onChange={(e) => setMonto(e.target.value)}
      />
      <ErrorBase error={envio.error} />
      <span className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={marcar.isPending}
          onClick={() => void envio.enviar(marcar.mutateAsync({ movimientoId: m.id, marcar: true, monto }), () => setAbierto(false))}
        >
          Guardar
        </button>
        {d.marcada && (
          <button
            type="button"
            className={BOTON_SECUNDARIO}
            disabled={marcar.isPending}
            onClick={() => void envio.enviar(marcar.mutateAsync({ movimientoId: m.id, marcar: false, monto: null }), () => setAbierto(false))}
          >
            Volver al valor de Gerencia
          </button>
        )}
        <button type="button" className={BOTON_SECUNDARIO} onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </span>
    </span>
  );
}

function ClaseDeEntrega({ clase, puede, ocupado, onCambiar }: { clase: ClaseEntrega; puede: boolean; ocupado: boolean; onCambiar: (c: ClaseEntrega) => void }) {
  const otra: ClaseEntrega = clase === 'viaje' ? 'extraordinario' : 'viaje';
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
      <span className={cn('rounded px-1.5 py-0.5 font-medium', clase === 'extraordinario' ? 'bg-alerta-suave text-alerta' : 'bg-marca-suave text-marca')}>{ETIQUETA_CLASE[clase]}</span>
      {puede && (
        <button type="button" className="text-tinta-suave hover:underline disabled:opacity-50" disabled={ocupado} onClick={() => onCambiar(otra)}>
          Es {ETIQUETA_CLASE[otra].toLowerCase()}
        </button>
      )}
    </span>
  );
}

/**
 * Migración 396: gastos y vueltos del período siguiente que se pueden traer al que se cierra (por ejemplo, la entrega fue
 * el 26 y los gastos de ese viaje se reportaron del 27 en adelante). Solo los períodos seguidos y abiertos; lo controla la base.
 */
function TraerDelSiguiente({ periodo, movimientos }: { periodo: string; movimientos: Movimiento[] }) {
  const cambiar = useCambiarPeriodoFondo();
  const envio = useEnvio();
  const siguiente = periodoSiguiente(periodo);
  const candidatos = movimientos.filter((m) => m.periodo === siguiente && m.tipo !== 'entrega' && sePuedeCambiarPeriodo(m)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const [elegidos, setElegidos] = useState<number[]>([]);
  const [motivo, setMotivo] = useState('');
  if (candidatos.length === 0) return null;
  const alternar = (id: number) => setElegidos((e) => (e.includes(id) ? e.filter((x) => x !== id) : [...e, id]));
  return (
    <div className="w-full space-y-2 rounded-lg bg-fondo/40 p-3">
      <p className="font-medium text-tinta">Gastos de {nombrePeriodo(siguiente)} que se pueden incluir en {nombrePeriodo(periodo)}</p>
      <p className="text-xs text-tinta-suave">
        Tildá los que son del viaje de este período (por ejemplo, los de los primeros días después del corte) para que entren en el cierre.
      </p>
      <ul className="space-y-1">
        {candidatos.map((m) => (
          <li key={m.id}>
            <label className="flex flex-wrap items-center gap-2">
              <input type="checkbox" checked={elegidos.includes(m.id)} onChange={() => alternar(m.id)} />
              <span className="tabular-nums">{formatearFechaDia(m.fecha)}</span>
              <span>{m.tipo === 'gasto' ? m.categoriaNombre : ETIQUETA_MOVIMIENTO[m.tipo]}</span>
              <span className="text-xs text-tinta-suave">{m.numero}</span>
              <span className="text-xs text-tinta-suave">{[m.lugar, m.detalle].filter(Boolean).join(' · ')}</span>
              <span className="ml-auto tabular-nums">{dinero(m.importe, m.moneda)}</span>
            </label>
          </li>
        ))}
      </ul>
      {elegidos.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <Campo label="Por qué" error={envio.campo('motivo')}>
            <input value={motivo} maxLength={300} placeholder="Ej.: gastos del viaje de la entrega del 26" onChange={(e) => setMotivo(e.target.value)} />
          </Campo>
          <button
            type="button"
            className={BOTON_PRIMARIO}
            disabled={cambiar.isPending}
            onClick={() =>
              void envio.enviar(cambiar.mutateAsync({ movimientos: elegidos, periodo, motivo }), () => {
                setElegidos([]);
                setMotivo('');
              })
            }
          >
            {cambiar.isPending && <LoaderCircle className="size-4 animate-spin" />} Incluir {elegidos.length} en {nombrePeriodo(periodo)}
          </button>
        </div>
      )}
      <ErrorBase error={envio.error} />
    </div>
  );
}

function FormEntrega({ choferId, tipo, onListo }: { choferId: number; tipo: 'entrega' | 'devolucion'; onListo: () => void }) {
  const { zonaHoraria } = useSesion();
  const monedas = useMonedas();
  const registrar = useRegistrarEntrega();
  const envio = useEnvio();
  const [v, setV] = useState({ moneda: '', importe: '', fecha: hoyEnZona(zonaHoraria) as string, detalle: '', cuentaId: null as number | null });
  // Migración 446: fondo de viaje o algo extraordinario del chofer
  const [clase, setClase] = useState<ClaseEntrega>('viaje');
  // Migración 450: la entrega va en lo que recibió el chofer; si la cuenta es de otra moneda, se escribe cuánto salió de ella (09/12 17:00)
  const cuentas = useCuentasParaElegir();
  const cuenta = (cuentas.data ?? []).find((x) => x.id === v.cuentaId) ?? null;
  const [montoCuenta, setMontoCuenta] = useState('');
  const otraMoneda = tipo === 'entrega' && !!cuenta && !!v.moneda && cuenta.moneda !== v.moneda;
  const vitaEnPesosChilenos = tipo === 'entrega' && !!cuenta && /vita/i.test(cuenta.nombre) && v.moneda === cuenta.moneda;
  const puedeEditar = useCan('rrhh.fondos:editar');
  return (
    <div className="grid gap-3 rounded-lg border border-borde bg-fondo/40 p-4 sm:grid-cols-4">
      <h3 className="font-medium text-tinta sm:col-span-4">{tipo === 'entrega' ? 'Entregar dinero al chofer' : 'El chofer devolvió el vuelto'}</h3>
      <Campo label="Moneda" error={envio.campo('moneda')}>
        <select value={v.moneda} onChange={(e) => setV({ ...v, moneda: e.target.value })}>
          <option value="">Elegí…</option>
          {(monedas.data ?? []).map((m) => (
            <option key={m.codigo} value={m.codigo}>
              {m.codigo} · {m.nombre}
            </option>
          ))}
        </select>
      </Campo>
      <Campo label={tipo === 'entrega' ? 'Importe que recibió el chofer' : 'Importe'} error={envio.campo('importe')}>
        <input inputMode="decimal" data-miles value={v.importe} onChange={(e) => setV({ ...v, importe: e.target.value })} />
      </Campo>
      <Campo label="Fecha" error={envio.campo('fecha')}>
        <input type="date" value={v.fecha} onChange={(e) => setV({ ...v, fecha: e.target.value })} />
      </Campo>
      <Campo label="Detalle (opcional)">
        <input value={v.detalle} maxLength={500} onChange={(e) => setV({ ...v, detalle: e.target.value })} placeholder="Ej.: para el viaje a Chile" />
      </Campo>
      {tipo === 'entrega' && (
        <Campo label="Para qué es" ayuda="Lo extraordinario no se rinde con tickets: se descuenta">
          <select value={clase} onChange={(e) => setClase(e.target.value === 'extraordinario' ? 'extraordinario' : 'viaje')}>
            <option value="viaje">Fondo fijo para el viaje</option>
            <option value="extraordinario">Extraordinario del chofer (adelanto, visa, pasaporte…)</option>
          </select>
        </Campo>
      )}
      <ElegirCuentaDinero
        valor={v.cuentaId}
        onCambio={(c) => setV({ ...v, cuentaId: c })}
        etiqueta={tipo === 'entrega' ? 'Sale de (banco o caja)' : 'Entra a (banco o caja)'}
      />
      {otraMoneda && cuenta && (
        <Campo label={`Salió de la cuenta (${cuenta.moneda})`} ayuda={`El chofer queda debiendo los ${v.moneda} que recibió; de ${cuenta.nombre} salen ${cuenta.moneda}`} error={envio.campo('montoCuenta')}>
          <input inputMode="decimal" data-miles value={montoCuenta} onChange={(e) => setMontoCuenta(e.target.value)} />
        </Campo>
      )}
      {vitaEnPesosChilenos && (
        <p className="text-sm text-alerta sm:col-span-4">
          Vita transfiere a Argentina: si el chofer recibió pesos argentinos, elegí la moneda ARS y escribí lo que recibió. Lo que salió de Vita en CLP se
          escribe aparte.
        </p>
      )}
      <AvisoCartola cuentaId={v.cuentaId} fecha={v.fecha} cobro={tipo !== 'entrega'} />
      {/* Migración 288: la cuenta del chofer en esa moneda, sola */}
      {tipo === 'entrega' && v.moneda && (
        <div className="sm:col-span-4">
          <CuentaParaEntrega choferId={choferId} moneda={v.moneda} puedeEditar={puedeEditar} />
        </div>
      )}
      <div className="sm:col-span-4">
        <ErrorBase error={envio.error} />
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={registrar.isPending}
          onClick={() => void envio.enviar(registrar.mutateAsync({ tipo, choferId, ...v, ...(tipo === 'entrega' ? { clase } : {}), ...(otraMoneda ? { montoCuenta } : {}) }), onListo)}
        >
          {registrar.isPending && <LoaderCircle className="size-4 animate-spin" />} Guardar
        </button>
      </div>
    </div>
  );
}

function FormGastoOficina({ choferId, onListo }: { choferId: number; onListo: () => void }) {
  const { zonaHoraria } = useSesion();
  const monedas = useMonedas();
  const categorias = useCategoriasGasto();
  const cargar = useCargarGastoOficina();
  const envio = useEnvio();
  const [v, setV] = useState({ categoria: '', moneda: '', importe: '', fecha: hoyEnZona(zonaHoraria) as string, detalle: '' });
  const [archivo, setArchivo] = useState<File | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  const guardar = async () => {
    envio.setError(null);
    let subido: { ruta: string; hash: string; nombre: string } | null = null;
    try {
      setSubiendo(true);
      if (archivo) subido = await subirArchivo(archivo, `oficina/gastos-${choferId}`);
    } catch (e) {
      setSubiendo(false);
      envio.setError({ codigo: 'desconocido', mensaje: e instanceof Error ? e.message : 'No se pudo subir.' });
      return;
    }
    setSubiendo(false);
    const r = await cargar.mutateAsync({ choferId, ...v, comprobante: subido?.ruta ?? null, hash: subido?.hash ?? null, nombreArchivo: subido?.nombre ?? null });
    if (!r.ok) {
      await borrarArchivo(subido?.ruta);
      envio.setError(r.error);
      return;
    }
    if (r.data.aviso) setAviso(r.data.aviso);
    else onListo();
  };

  return (
    <div className="grid gap-3 rounded-lg border border-borde bg-fondo/40 p-4 sm:grid-cols-3">
      <h3 className="font-medium text-tinta sm:col-span-3">Gasto del chofer con ticket en papel (queda aprobado)</h3>
      <Campo label="¿Qué gasto es?" error={envio.campo('categoria')}>
        <select value={v.categoria} onChange={(e) => setV({ ...v, categoria: e.target.value })}>
          <option value="">Elegí…</option>
          {(categorias.data ?? []).map((c) => (
            <option key={c.codigo} value={c.codigo}>
              {c.nombre}
            </option>
          ))}
        </select>
      </Campo>
      <Campo label="Moneda" error={envio.campo('moneda')}>
        <select value={v.moneda} onChange={(e) => setV({ ...v, moneda: e.target.value })}>
          <option value="">Elegí…</option>
          {(monedas.data ?? []).map((m) => (
            <option key={m.codigo} value={m.codigo}>
              {m.codigo}
            </option>
          ))}
        </select>
      </Campo>
      <Campo label="Importe" error={envio.campo('importe')}>
        <input inputMode="decimal" data-miles value={v.importe} onChange={(e) => setV({ ...v, importe: e.target.value })} />
      </Campo>
      <Campo label="Fecha del ticket" error={envio.campo('fecha')}>
        <input type="date" value={v.fecha} onChange={(e) => setV({ ...v, fecha: e.target.value })} />
      </Campo>
      <Campo label="Detalle" error={envio.campo('detalle')}>
        <input value={v.detalle} maxLength={500} onChange={(e) => setV({ ...v, detalle: e.target.value })} />
      </Campo>
      <Campo label="Foto del ticket (opcional)">
        <input type="file" accept="image/*,application/pdf" className="py-1.5" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
      </Campo>
      <div className="space-y-2 sm:col-span-3">
        <ErrorBase error={envio.error} />
        {aviso && (
          <p className="text-sm text-alerta">
            Guardado. {aviso}{' '}
            <button type="button" className="underline" onClick={onListo}>
              Listo
            </button>
          </p>
        )}
        {!aviso && (
          <button type="button" className={BOTON_PRIMARIO} disabled={subiendo || cargar.isPending} onClick={() => void guardar()}>
            {(subiendo || cargar.isPending) && <LoaderCircle className="size-4 animate-spin" />} Guardar
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Migración 470: al chofer le sobra una moneda y le falta la otra (recibió CLP y gastó en ARS, por ejemplo). Quien cierra
 * el período decide si una cubre a la otra; la cuenta la hace la base, con el tipo de cambio contable de la fecha de corte.
 */
function CubrirAlCerrar({ c, marcado, onCambiar }: { c: CubrirFondo; marcado: boolean; onCambiar: (v: boolean) => void }) {
  const lista = (x: CubrirFondo['saldos']) => (x.length === 0 ? 'nada: la cuenta queda en 0' : x.map((y) => dinero(y.saldo, y.moneda)).join(' y '));
  return (
    <div className="w-full rounded-md bg-fondo p-3">
      <p className="font-semibold text-tinta">Una moneda sobra y la otra falta</p>
      {c.traba ? (
        <p className="mt-1 text-xs text-tinta-suave">{c.traba}</p>
      ) : (
        <>
          <label className="mt-1 flex items-start gap-2 text-tinta">
            <input type="checkbox" className="mt-1" checked={marcado} onChange={(e) => onCambiar(e.target.checked)} />
            <span>Cubrir lo que falta de una moneda con lo que sobra de la otra</span>
          </label>
          <ul className="mt-1 space-y-0.5 text-xs text-tinta-suave">
            {c.cambios.map((t) => (
              <li key={`${t.falta}-${t.sobra}`}>{t.texto}</li>
            ))}
            <li>
              A la liquidación pasa: <span className="font-semibold text-tinta">{lista(marcado ? c.quedan : c.saldos)}</span>
              {!marcado && ' (cada moneda por separado; los pesos argentinos, al valor que fija Gerencia)'}
            </li>
          </ul>
        </>
      )}
    </div>
  );
}
