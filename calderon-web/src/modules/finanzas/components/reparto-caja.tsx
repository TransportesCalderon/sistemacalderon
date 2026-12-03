'use client';

import { Fragment, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, LoaderCircle, Save, Undo2, X } from 'lucide-react';
import { TD, TH, useEnvio } from '@/modules/catalogos/components/comun';
import { Cargando, Chip, ErrorBase, ErrorLectura } from '@/modules/combustible/components/comun/ui';
import { numeroOpc } from '@/modules/ventas/domain/ventas.schemas';
import { cn } from '@/shared/lib/cn';
import { formatearFechaDia } from '@/shared/lib/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { FilaDesplegable, FlechaFila, useFilaAbierta } from '@/shared/ui/fila-desplegable';
import { dinero } from '../domain/finanzas.types';
import {
  alternarRenglon,
  moverPaso,
  NOMBRE_PASO,
  OPCIONES_REPARTO_INICIAL,
  reglasCambiadas,
  renglonTildado,
  resumenReparto,
  textoPorMoneda,
  textoTasa,
  type ItemReparto,
  type OpcionesReparto,
  type PasoCodigo,
  type PasoReparto,
  type ReglasReparto,
  type RepartoCaja as Reparto,
} from '../domain/reparto-caja';
import { useGuardarMoraCaja, useGuardarReglasReparto, useRepartoCaja } from '../queries/plan-caja.hooks';
import { Aviso } from './comun';

const pesos = (n: number) => dinero(n, 'CLP');
const diaMes = (d: string | null) => (d ? formatearFechaDia(d).slice(0, 5) : '—');
const MONEDAS_ENTRA = ['CLP', 'USD', 'ARS'] as const;
/** Lo que escribió la persona («150.000.000», «150000000») como número; vacío o ilegible = 0. */
const aNumero = (t: string) => {
  const r = numeroOpc.safeParse(t);
  return r.success && r.data !== null && r.data > 0 ? r.data : 0;
};

/**
 * Migración 369 · «Disponible hoy»: la caja menos lo que ya tiene destino (una cuota de cada leasing o crédito de estos
 * días, los sueldos que vienen y la espalda). Sale de la misma propuesta, con las reglas guardadas y sin plata que
 * entre; la cuenta la hace la base. Si la base todavía no tiene la 369, no se muestra.
 */
export function DisponibleHoy() {
  const { data: r } = useRepartoCaja(OPCIONES_REPARTO_INICIAL);
  const d = r?.disponible;
  if (!d) return null;
  const falta = d.monto < 0;
  const cuenta: [string, number][] = [
    ['Caja de hoy', d.plata],
    ['Una cuota de cada leasing o crédito', -d.cuotas],
    ['Sueldos que vienen', -d.sueldos],
    ['Espalda para operar', -d.espalda],
  ];
  return (
    <section className={cn(TARJETA, 'p-4')} aria-label="Disponible hoy">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
        <div>
          <p className="text-xs font-medium text-tinta-suave">Disponible hoy</p>
          <p className={cn('mt-1 text-3xl font-semibold tabular-nums', falta ? 'text-error' : 'text-exito')}>{pesos(d.monto)}</p>
          <p className="mt-1 text-sm text-tinta">
            {falta ? 'Hoy no hay plata libre: es lo que falta para cubrir las cuotas, los sueldos y la espalda.' : 'Es lo que se puede usar hoy sin tocar lo planificado.'}
          </p>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-sm">
          {cuenta.map(([nombre, monto]) => (
            <Fragment key={nombre}>
              <dt className="text-tinta-suave">{nombre}</dt>
              <dd className="text-right whitespace-nowrap text-tinta tabular-nums">{pesos(monto)}</dd>
            </Fragment>
          ))}
        </dl>
      </div>
      {(d.deudasVencidas > 0 || d.vence7Dias > 0) && (
        <p className="mt-2 text-xs text-tinta-suave">
          {d.deudasVencidas > 0 && `Deudas vencidas por cancelar: ${pesos(d.deudasVencidas)}. `}
          {d.vence7Dias > 0 && `En 7 días vencen además ${pesos(d.vence7Dias)}.`}
        </p>
      )}
    </section>
  );
}

/**
 * Migración 368 · Planificador de caja › «¿Qué hacemos con la plata?».
 * Con la caja de hoy y la plata que entra, la base propone paso por paso qué pagar y qué guardar, con las reglas que
 * puso Gerencia (el orden, la espalda, los días de sueldos). Solo propone: los pagos se hacen en Por pagar.
 */
export function RepartoCaja({ onVerPorPagar }: { onVerPorPagar?: (() => void) | undefined }) {
  const [op, setOp] = useState<OpcionesReparto>(OPCIONES_REPARTO_INICIAL);
  const { data: r, isPending, isError, error, refetch, isFetching } = useRepartoCaja(op);
  const [entra, setEntra] = useState('');
  const [moneda, setMoneda] = useState<string>('CLP');
  const paso = useFilaAbierta<PasoCodigo>();

  if (isPending) return <Cargando texto="Armando la propuesta de qué hacer con la plata…" />;
  if (isError) return <ErrorLectura texto="No se pudo armar la propuesta de qué hacer con la plata." error={error} onReintentar={() => void refetch()} />;
  if (!r) {
    return (
      <Aviso>
        Para ver la propuesta de qué hacer con la plata falta correr la migración <b>20261126200000_reparto_de_la_plata.sql</b>.
      </Aviso>
    );
  }

  const res = resumenReparto(r);
  const probando = reglasCambiadas(r);
  // Lo que falta en cada paso ya se ve en la tabla
  const avisos = r.avisos.filter((a) => !a.startsWith('No alcanza para'));
  const calcular = () => setOp({ ...op, entra: aNumero(entra), entraMoneda: moneda });
  const porMoneda = textoPorMoneda(r);
  // Migración 416 · tildar y destildar renglones: no se guarda, la base rehace la cuenta con cada toque
  const alternar = r.eleccion ? (i: ItemReparto) => setOp({ ...op, ...alternarRenglon(op, i) }) : undefined;
  const cambios = op.quitar.length + op.elegir.length;

  return (
    <section className={cn(TARJETA, 'space-y-4 p-4')} aria-label="Qué hacemos con la plata">
      <div>
        <h2 className="font-medium text-tinta">¿Qué hacemos con la plata?</h2>
        <p className="text-xs text-tinta-suave">Una propuesta con las reglas de Gerencia, paso por paso. No registra ningún pago: los pagos se hacen en Por pagar.</p>
      </div>

      {/* Cuánta plata hay para repartir */}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          calcular();
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64">
            <Campo label="Plata que entra">
              <input inputMode="decimal" data-miles value={entra} placeholder="150.000.000" onChange={(e) => setEntra(e.target.value)} />
            </Campo>
          </div>
          <div className="w-28">
            <Campo label="Moneda">
              <select value={moneda} onChange={(e) => setMoneda(e.target.value)}>
                {MONEDAS_ENTRA.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <button type="submit" className={BOTON_PRIMARIO} disabled={isFetching}>
            {isFetching ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />} Armar la propuesta
          </button>
        </div>
        <p className="text-xs text-tinta-suave">Cargá lo que todavía no está en el saldo del banco. Si ya entró y la cartola está importada, dejalo vacío: ya está contado en la caja.</p>
        <label className="inline-flex items-center gap-2 text-sm text-tinta">
          <input type="checkbox" className="accent-marca" checked={op.usarCaja} onChange={(e) => setOp({ ...op, usarCaja: e.target.checked })} />
          Contar también lo que hay en caja ({pesos(r.dinero.enCaja)})
        </label>
      </form>

      <p
        role="status"
        className={cn(
          'flex items-start gap-2 rounded-lg border p-3 text-sm font-medium',
          res.tono === 'mal' ? 'border-error/30 bg-error-suave text-error' : res.tono === 'justo' ? 'border-alerta/30 bg-alerta-suave text-alerta' : 'border-exito/30 bg-exito/10 text-exito',
        )}
      >
        {res.tono === 'bien' ? <Check className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
        <span>
          {res.texto}
          <span className="block text-xs font-normal">
            Para repartir: {pesos(r.dinero.total)}
            {r.dinero.usaCaja ? ` = ${pesos(r.dinero.enCaja)} en caja` : ' (sin contar la caja)'}
            {r.dinero.entraClp > 0 &&
              ` ${r.dinero.usaCaja ? '+' : '='} ${pesos(r.dinero.entraClp)} que entran${r.dinero.entraMoneda !== 'CLP' ? ` (${dinero(r.dinero.entra, r.dinero.entraMoneda)})` : ''}`}
          </span>
          {porMoneda && <span className="block text-xs font-normal">Por moneda, al cambio de hoy: {porMoneda}</span>}
        </span>
      </p>

      {/* Los cuatro pasos, en el orden de las reglas */}
      <div className="overflow-x-auto rounded-lg border border-borde">
        <table className="w-full text-sm">
          <thead className="border-b border-borde bg-fondo">
            <tr>
              <th className={TH}>Paso</th>
              <th className={cn(TH, 'hidden text-right sm:table-cell')}>Hace falta</th>
              <th className={cn(TH, 'text-right')}>Se asigna</th>
              <th className={cn(TH, 'hidden text-right md:table-cell')}>Queda después</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {r.pasos.map((p, n) => (
              <FilaDesplegable
                key={p.codigo}
                abierta={paso.es(p.codigo)}
                onAlternar={() => paso.alternar(p.codigo)}
                columnas={5}
                detalle={<DetallePaso r={r} p={p} onVerPorPagar={onVerPorPagar} onAlternar={alternar} />}
              >
                <td className={TD}>
                  <span className="font-medium text-tinta">
                    {n + 1}. {p.titulo}
                  </span>
                  <span className="block text-xs text-tinta-suave sm:hidden">Hace falta {pesos(p.necesita)}</span>
                  {p.falta > 0 && <span className="block text-xs font-medium text-error">Faltan {pesos(p.falta)}</span>}
                </td>
                <td className={cn(TD, 'hidden text-right whitespace-nowrap tabular-nums sm:table-cell')}>{pesos(p.necesita)}</td>
                <td className={cn(TD, 'text-right font-semibold whitespace-nowrap tabular-nums', p.falta > 0 ? 'text-error' : 'text-tinta')}>{pesos(p.asignado)}</td>
                <td className={cn(TD, 'hidden text-right whitespace-nowrap text-tinta-suave tabular-nums md:table-cell')}>{pesos(p.quedaDespues)}</td>
                <td className={cn(TD, 'w-8 px-1')}>
                  <FlechaFila abierta={paso.es(p.codigo)} />
                </td>
              </FilaDesplegable>
            ))}
            <tr className="bg-fondo/60">
              <td className={cn(TD, 'font-medium text-tinta')}>{r.sinCubrir > 0 && r.sobra === 0 ? 'Queda sin cubrir' : 'Sobra'}</td>
              <td className={cn(TD, 'hidden sm:table-cell')} />
              <td className={cn(TD, 'text-right font-semibold whitespace-nowrap tabular-nums', r.sinCubrir > 0 && r.sobra === 0 ? 'text-error' : 'text-exito')}>
                {r.sinCubrir > 0 && r.sobra === 0 ? pesos(r.sinCubrir) : pesos(r.sobra)}
              </td>
              <td className={cn(TD, 'hidden md:table-cell')} />
              <td />
            </tr>
          </tbody>
        </table>
        <p className="border-t border-borde px-3 py-2 text-xs text-tinta-suave">
          Tocá un paso para ver qué se paga y qué no alcanza.
          {alternar && ' Destildá lo que no quieras pagar ahora y tildá lo que quieras pagar sí o sí: la cuenta se rehace sola (no registra pagos).'}
          {r.sinCubrir > 0 && r.sobra > 0 ? ` Sobran ${pesos(r.sobra)} que no alcanzan para pagar entera ninguna de las deudas que quedan (${pesos(r.sinCubrir)}).` : ''}
        </p>
      </div>

      {cambios > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-marca/30 bg-marca-suave/40 px-3 py-2 text-sm text-tinta">
          <span>
            Cambiaste {cambios} {cambios === 1 ? 'renglón' : 'renglones'}
            {op.elegir.length > 0 && ` · tildaste ${op.elegir.length}`}
            {op.quitar.length > 0 && ` · sacaste ${op.quitar.length}${r.eleccion && r.eleccion.quitadoClp > 0 ? ` (${pesos(r.eleccion.quitadoClp)})` : ''}`}
            {isFetching && <LoaderCircle className="ml-2 inline size-4 animate-spin text-tinta-suave" />}
          </span>
          <button type="button" className={BOTON_SECUNDARIO} onClick={() => setOp({ ...op, quitar: [], elegir: [] })}>
            <Undo2 className="size-4" /> Volver a la propuesta automática
          </button>
        </div>
      )}

      {alternar && r.vencePronto.items.length > 0 && (
        <details className="rounded-lg border border-borde p-3">
          <summary className="cursor-pointer text-sm font-medium text-tinta">
            Vence en los próximos {r.vencePronto.dias} días y no está en la propuesta
            <span className="font-normal text-tinta-suave">
              {' '}
              · {r.vencePronto.cantidad} {r.vencePronto.cantidad === 1 ? 'pago' : 'pagos'} · {pesos(r.vencePronto.monto)}
            </span>
          </summary>
          <p className="mt-2 mb-2 text-xs text-tinta-suave">Tildá lo que quieras pagar ya: pasa a «cancelar deudas» y se paga antes que lo demás si la plata alcanza.</p>
          <ListaItems r={r} items={r.vencePronto.items} conInteres={false} onAlternar={alternar} />
        </details>
      )}

      {avisos.length > 0 && (
        <Aviso>
          <ul className="list-inside list-disc space-y-1">
            {avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Aviso>
      )}

      {r.disponible === null && (
        <Aviso>
          Para ver «Disponible hoy», la plata por moneda y marcar «pagar primero» falta correr la migración <b>20261126220000_disponible_hoy_y_pagar_primero.sql</b>.
        </Aviso>
      )}

      <Reglas key={JSON.stringify(r.reglas)} r={r} probando={probando} onProbar={(prueba) => setOp({ ...op, prueba })} />
    </section>
  );
}

/** Lo que entra en un paso: qué se paga, qué no alcanza y, en la espalda, cuántos días de operación cubre. */
function DetallePaso({
  r,
  p,
  onVerPorPagar,
  onAlternar,
}: {
  r: Reparto;
  p: PasoReparto;
  onVerPorPagar?: (() => void) | undefined;
  /** Migración 416 · tocar la casilla de un renglón. Sin esto (base sin la 416) no hay casillas. */
  onAlternar?: ((i: ItemReparto) => void) | undefined;
}) {
  const g = p.gastoOperativo;
  return (
    <div className="space-y-3">
      <p className="text-xs text-tinta-suave">{p.queEs}</p>
      {p.codigo === 'espalda' ? (
        <>
          {g && g.total > 0 ? (
            <p className="text-sm text-tinta">
              En los últimos {g.dias} días se pagaron {pesos(g.total)} para operar: combustible {pesos(g.combustible)}, fondos a choferes {pesos(g.fondos)} y aduana {pesos(g.aduana)}. Son{' '}
              <b>{pesos(g.porDia)} por día</b>
              {p.diasQueCubre !== null && (
                <>
                  : lo asignado cubre <b>unos {p.diasQueCubre} días</b>
                  {p.falta > 0 && p.diasQueCubririaCompleta !== null ? ` (la espalda completa, ${p.diasQueCubririaCompleta})` : ''}
                </>
              )}
              .
            </p>
          ) : (
            <p className="text-sm text-tinta-suave">No hay pagos de combustible, fondos ni aduana anotados en Bancos en los últimos 30 días: no se puede decir cuántos días cubre.</p>
          )}
          {p.items.length > 0 && (
            <>
              <p className="text-xs font-semibold tracking-wide text-tinta-suave uppercase">Ya anotado para estos días · {pesos(p.comprometido)} (sale de la espalda)</p>
              <ListaItems r={r} items={p.items} conInteres={false} />
            </>
          )}
        </>
      ) : p.items.length === 0 ? (
        <p className="text-sm text-tinta-suave">
          {p.codigo === 'cuotas'
            ? 'No hay cuotas vencidas ni que venzan en estos días.'
            : p.codigo === 'sueldos'
              ? 'No hay sueldos cargados para estos días. Si faltan liquidaciones por preparar, cargá el monto como salida prevista.'
              : 'No hay deudas vencidas fuera de lo anterior.'}
        </p>
      ) : (
        <ListaItems r={r} items={p.items} conInteres={p.codigo !== 'sueldos'} onAlternar={onAlternar} />
      )}
      {p.codigo !== 'espalda' && p.codigo !== 'sueldos' && p.items.length > 0 && onVerPorPagar && (
        <button type="button" className="text-sm text-marca hover:underline" onClick={onVerPorPagar}>
          Ir a Por pagar para registrar los pagos →
        </button>
      )}
    </div>
  );
}

/** Los renglones de un paso. En cuotas y deudas, el renglón se abre debajo para cargar el interés que cobra y la marca «pagar primero». */
function ListaItems({
  r,
  items,
  conInteres,
  onAlternar,
}: {
  r: Reparto;
  items: ItemReparto[];
  conInteres: boolean;
  /** Migración 416 · con esto cada renglón tiene su casilla (tildado = se paga o se aparta). */
  onAlternar?: ((i: ItemReparto) => void) | undefined;
}) {
  const fila = useFilaAbierta<string>();
  return (
    <div className="overflow-x-auto rounded-lg border border-borde bg-panel">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-borde">
          {items.map((i) => {
            const editable = conInteres && r.puedeEditar && i.acreedorTipo !== null && i.acreedorId !== null;
            const celdas = (
              <>
                {/* La casilla no abre ni cierra el renglón */}
                <td className={cn(TD, 'w-8 px-2')} onClick={onAlternar ? (e) => e.stopPropagation() : undefined}>
                  {onAlternar ? (
                    <input
                      type="checkbox"
                      className="size-4 cursor-pointer accent-marca"
                      checked={renglonTildado(i)}
                      aria-label={renglonTildado(i) ? `Sacar de la propuesta: ${i.titulo}` : `Pagar sí o sí: ${i.titulo}`}
                      onChange={() => onAlternar(i)}
                    />
                  ) : (
                    <>
                      {i.sePaga === true && <Check className="size-4 text-exito" aria-label="Se paga" />}
                      {i.sePaga === false && <X className="size-4 text-tinta-suave" aria-label="No alcanza" />}
                    </>
                  )}
                </td>
                <td className={cn(TD, 'px-2 sm:px-3', !renglonTildado(i) && 'opacity-70')}>
                  <span className="font-medium text-tinta">{i.titulo}</span>
                  <span className="block font-medium whitespace-nowrap text-tinta tabular-nums sm:hidden">
                    {pesos(i.clp)}
                    {i.moneda !== 'CLP' && <span className="font-normal text-tinta-suave"> ({dinero(i.monto, i.moneda)})</span>}
                  </span>
                  <span className={cn('block text-xs', i.diasAtraso > 0 ? 'text-error' : 'text-tinta-suave')}>
                    {i.clase === 'operativo'
                      ? i.detalle
                      : i.vence
                        ? i.diasAtraso > 0
                          ? `Venció el ${diaMes(i.vence)}, hace ${i.diasAtraso} ${i.diasAtraso === 1 ? 'día' : 'días'}`
                          : `Vence el ${diaMes(i.vence)}`
                        : i.fecha
                          ? `Para el ${diaMes(i.fecha)}`
                          : i.detalle}
                    {i.masVencidas > 0 && ` · le quedan ${i.masVencidas} ${i.masVencidas === 1 ? 'cuota vencida más' : 'cuotas vencidas más'} (${pesos(i.masVencidasClp)})`}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    {i.primero && <Chip tono="marca">Pagar primero</Chip>}
                    {i.quitado && <Chip tono="neutro">Lo sacaste</Chip>}
                    {i.elegido && <Chip tono="marca">Lo tildaste</Chip>}
                    {i.agregado && <Chip tono="neutro">Todavía no venció</Chip>}
                    {i.sePaga === false && !i.quitado && (onAlternar === undefined || r.vencePronto.items.every((v) => v.clave !== i.clave)) && <Chip tono="neutro">No alcanza</Chip>}
                    {i.tasa !== null && <Chip tono={i.tasa > 0 ? 'alerta' : 'neutro'}>{i.tasa > 0 ? `Cobra ${textoTasa(i.tasa)}` : 'No cobra interés'}</Chip>}
                    {i.tasa !== null && i.tasaFuente === 'observada' && <span className="text-xs text-tinta-suave">por la mora que ya cobró</span>}
                    {conInteres && i.tasa === null && i.diasAtraso > 0 && <Chip tono="neutro">Sin el dato del interés</Chip>}
                    {i.critico && i.clase !== 'operativo' && <Chip tono="marca">Combustible</Chip>}
                    {i.tasaNota && <span className="text-xs text-tinta-suave">«{i.tasaNota}»</span>}
                  </span>
                </td>
                <td className={cn(TD, 'hidden text-right whitespace-nowrap tabular-nums sm:table-cell', !renglonTildado(i) && 'opacity-70')}>
                  <span className="font-medium text-tinta">{pesos(i.clp)}</span>
                  {i.moneda !== 'CLP' && <span className="block text-xs text-tinta-suave">{dinero(i.monto, i.moneda)}</span>}
                </td>
              </>
            );
            return editable ? (
              <FilaDesplegable
                key={i.clave}
                abierta={fila.es(i.clave)}
                onAlternar={() => fila.alternar(i.clave)}
                columnas={4}
                detalle={<EditorAcreedor item={i} conMarca={r.disponible !== null} onListo={fila.cerrar} />}
              >
                {celdas}
                <td className={cn(TD, 'w-8 px-1')}>
                  <FlechaFila abierta={fila.es(i.clave)} />
                </td>
              </FilaDesplegable>
            ) : (
              <tr key={i.clave}>
                {celdas}
                <td className="w-8" />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Lo que Finanzas o Gerencia saben de este acreedor y el sistema no: cuánto cobra de interés por mes si se le paga
 * tarde y si hay que pagarle primero. Con eso la base decide qué deuda va antes. Vale para todo lo que se le debe.
 */
function EditorAcreedor({ item, conMarca, onListo }: { item: ItemReparto; conMarca: boolean; onListo: () => void }) {
  const guardar = useGuardarMoraCaja();
  const envio = useEnvio();
  const cargada = item.tasaFuente === 'cargada';
  const [tasa, setTasa] = useState(cargada && item.tasa !== null ? String(item.tasa).replace('.', ',') : '');
  const [primero, setPrimero] = useState(item.primero);
  const [nota, setNota] = useState(item.tasaNota ?? '');
  if (item.acreedorTipo === null || item.acreedorId === null) return null;
  const mandar = () =>
    void envio.enviar(guardar.mutateAsync({ tipo: item.acreedorTipo!, id: item.acreedorId!, tasaMensual: tasa.trim(), pagarPrimero: primero, nota: nota.trim() || null }), onListo);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Campo
          label="Interés por mes si se le paga tarde (%)"
          ayuda={
            item.tasaFuente === 'observada' && item.tasa !== null
              ? `Hoy se usa ${textoTasa(item.tasa)}: sale de la mora que ya cobró. Si cargás un número, vale ese.`
              : 'Por ejemplo 2,5. Poné 0 si no cobra interés; dejalo vacío si no lo sabés.'
          }
          error={envio.campo('tasaMensual')}
        >
          <input inputMode="decimal" value={tasa} placeholder="2,5" onChange={(e) => setTasa(e.target.value)} />
        </Campo>
        <Campo label="Nota (opcional)" error={envio.campo('nota')}>
          <input value={nota} maxLength={300} placeholder="De dónde sale el dato o por qué va primero" onChange={(e) => setNota(e.target.value)} />
        </Campo>
      </div>
      {conMarca && (
        <label className="flex items-start gap-2 text-sm text-tinta">
          <input type="checkbox" className="mt-0.5 accent-marca" checked={primero} onChange={(e) => setPrimero(e.target.checked)} />
          <span>
            Pagar primero
            <span className="block text-xs text-tinta-suave">Va antes que las demás deudas en la propuesta, aunque no cobre interés.</span>
          </span>
        </label>
      )}
      <p className="text-xs text-tinta-suave">Vale para todo lo que se le debe a {item.acreedor ?? 'este acreedor'}.</p>
      <ErrorBase error={envio.error} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BOTON_PRIMARIO} disabled={guardar.isPending || (!conMarca && !cargada && tasa.trim() === '')} onClick={mandar}>
          {guardar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />} Guardar
        </button>
      </div>
    </div>
  );
}

/** Las reglas del reparto: el orden de los pasos, la espalda y cuántos días se miran. Se prueban antes de guardarlas. */
function Reglas({ r, probando, onProbar }: { r: Reparto; probando: boolean; onProbar: (prueba: ReglasReparto | null) => void }) {
  const guardar = useGuardarReglasReparto();
  const envio = useEnvio();
  const [orden, setOrden] = useState<PasoCodigo[]>(r.reglas.orden);
  const [espalda, setEspalda] = useState(String(r.reglas.espalda));
  const [diasSueldos, setDiasSueldos] = useState(r.reglas.reservaSueldosDias);
  const [diasCuotas, setDiasCuotas] = useState(r.reglas.cuotasDias);
  const borrador: ReglasReparto = { orden, espalda: aNumero(espalda), reservaSueldosDias: diasSueldos, cuotasDias: diasCuotas };

  return (
    <details className="rounded-lg border border-borde p-3" open={probando}>
      <summary className="cursor-pointer text-sm font-medium text-tinta">
        Reglas de Gerencia
        <span className="font-normal text-tinta-suave">
          {' '}
          · espalda {pesos(r.reglas.espalda)} · sueldos de {r.reglas.reservaSueldosDias} días{probando ? ' · probando otras reglas (sin guardar)' : ''}
        </span>
      </summary>
      <div className="mt-3 space-y-3">
        <div>
          <p className="text-xs font-medium text-tinta-suave">En qué orden se usa la plata</p>
          <ol className="mt-1 divide-y divide-borde rounded-lg border border-borde">
            {orden.map((c, n) => (
              <li key={c} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                <span>
                  {n + 1}. {NOMBRE_PASO[c]}
                </span>
                {r.puedeEditar && (
                  <span className="flex gap-1">
                    <button type="button" className="rounded-md p-1 text-tinta-suave hover:bg-hover disabled:opacity-30" disabled={n === 0} aria-label={`Subir «${NOMBRE_PASO[c]}»`} onClick={() => setOrden(moverPaso(orden, c, -1))}>
                      <ArrowUp className="size-4" />
                    </button>
                    <button type="button" className="rounded-md p-1 text-tinta-suave hover:bg-hover disabled:opacity-30" disabled={n === orden.length - 1} aria-label={`Bajar «${NOMBRE_PASO[c]}»`} onClick={() => setOrden(moverPaso(orden, c, 1))}>
                      <ArrowDown className="size-4" />
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
        {r.puedeEditar ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Campo label="Espalda para operar (CLP)" ayuda="Combustible, fondos fijos y gastos de aduana." error={envio.campo('espalda')}>
                <input inputMode="decimal" data-miles value={espalda} onChange={(e) => setEspalda(e.target.value)} />
              </Campo>
              <Campo label="Sueldos: guardar los de los próximos días" error={envio.campo('reservaSueldosDias')}>
                <input type="number" min={0} max={60} value={diasSueldos} onChange={(e) => setDiasSueldos(Number(e.target.value))} />
              </Campo>
              <Campo label="Cuotas: las vencidas y las que vencen en (días)" error={envio.campo('cuotasDias')}>
                <input type="number" min={0} max={60} value={diasCuotas} onChange={(e) => setDiasCuotas(Number(e.target.value))} />
              </Campo>
            </div>
            <ErrorBase error={envio.error} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BOTON_SECUNDARIO} onClick={() => onProbar(borrador)}>
                Probar sin guardar
              </button>
              <button type="button" className={BOTON_PRIMARIO} disabled={guardar.isPending} onClick={() => void envio.enviar(guardar.mutateAsync({ ...borrador, espalda }), () => onProbar(null))}>
                {guardar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />} Guardar como reglas
              </button>
              {probando && (
                <button type="button" className={BOTON_SECUNDARIO} onClick={() => onProbar(null)}>
                  <Undo2 className="size-4" /> Volver a las guardadas
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="text-xs text-tinta-suave">Las reglas las cambian Finanzas, Gerencia o TI.</p>
        )}
      </div>
    </details>
  );
}
