'use client';

import { useState } from 'react';
import { Camera, Check, HandCoins, LoaderCircle } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { abrirArchivo, borrarArchivo, subirArchivo } from '@/modules/chofer/components/archivos';
import { dinero } from '@/modules/chofer/domain/chofer.types';
import { AccionConMotivo, Chip, ErrorBase, Seccion, type Tono } from '@/modules/combustible/components/comun/ui';
import { useSesion } from '@/modules/core/session/session-provider';
import { AvisoIA } from '@/modules/ia/aviso-ia';
import { useLectorIA } from '@/modules/ia/use-lector-ia';
import type { ErrorAccion } from '@/server/actions/result';
import { formatearFechaDia, hoyEnZona } from '@/shared/lib/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { ETIQUETA_REINTEGRO, reintegrosParaMi, type EstadoReintegro, type Reintegro, type Reintegros } from '../domain/reintegros';
import { useCuentasParaElegir } from '../queries/hooks';
import { useAnularReintegro, usePagarReintegro, usePedirReintegro, useReintegros, useResolverReintegro } from '../queries/reintegros.hooks';

const TONO: Record<EstadoReintegro, Tono> = { pedido: 'alerta', aprobado: 'marca', pagado: 'exito', rechazado: 'error', anulado: 'neutro' };

/**
 * Migración 468 · Reintegros en «Hoy». Quien pagó un gasto del transporte con su plata lo pide acá (foto, tipo, camión,
 * importe); Gerencia lo aprueba y registra la transferencia. Cada uno ve cómo van los suyos.
 * Sin la migración no se muestra nada.
 */
export function ReintegrosEnHoy() {
  const { data } = useReintegros();
  const [pidiendo, setPidiendo] = useState(false);
  if (!data || (!data.puedoPedir && data.reintegros.length === 0)) return null;
  const { porAprobar, porTransferir } = reintegrosParaMi(data);
  const deOtros = new Set([...porAprobar, ...porTransferir].map((r) => r.id));
  const mios = data.reintegros.filter((r) => r.mio && !deOtros.has(r.id));
  return (
    <Seccion
      titulo="Reintegros de gastos"
      acciones={
        data.puedoPedir &&
        !pidiendo && (
          <button type="button" className={BOTON_SECUNDARIO} onClick={() => setPidiendo(true)}>
            <HandCoins className="size-4" /> Pedir un reintegro
          </button>
        )
      }
    >
      {pidiendo && <FormPedir d={data} onListo={() => setPidiendo(false)} />}
      {porAprobar.length > 0 && <Lista titulo={`Para aprobar (${porAprobar.length})`} filas={porAprobar} d={data} />}
      {porTransferir.length > 0 && <Lista titulo={`Aprobados: falta la transferencia (${porTransferir.length})`} filas={porTransferir} d={data} />}
      {mios.length > 0 && <Lista titulo="Los que pediste" filas={mios} d={data} />}
      {!pidiendo && porAprobar.length === 0 && porTransferir.length === 0 && mios.length === 0 && (
        <p className="text-sm text-tinta-suave">Si pagaste un gasto del transporte con tu plata, pedí el reintegro con la foto del comprobante.</p>
      )}
    </Seccion>
  );
}

function Lista({ titulo, filas, d }: { titulo: string; filas: Reintegro[]; d: Reintegros }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-tinta">{titulo}</h3>
      <ul className="mt-1 divide-y divide-borde">
        {filas.map((r) => (
          <Fila key={r.id} r={r} d={d} />
        ))}
      </ul>
    </div>
  );
}

function Fila({ r, d }: { r: Reintegro; d: Reintegros }) {
  const resolver = useResolverReintegro();
  const anular = useAnularReintegro();
  const envio = useEnvio();
  const [pagando, setPagando] = useState(false);
  const puedeResolver = d.puedoResolver && r.estado === 'pedido' && !r.mio;
  const puedePagar = d.puedoPagar && r.estado === 'aprobado';
  const puedeAnular = (r.mio && r.estado === 'pedido') || (d.puedoResolver && (r.estado === 'pedido' || r.estado === 'aprobado'));
  const conMotivo = (hacer: (motivo: string) => Promise<{ ok: true } | { ok: false; error: ErrorAccion }>) => async (motivo: string) => {
    const res = await hacer(motivo);
    if (!res.ok) envio.setError(res.error);
    return res.ok;
  };
  return (
    <li className="space-y-2 py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-medium text-tinta">{r.numero}</span>
        <span className="text-base font-semibold tabular-nums text-tinta">{dinero(r.importe, r.moneda)}</span>
        <Chip tono={TONO[r.estado]}>{ETIQUETA_REINTEGRO[r.estado]}</Chip>
        {!r.mio && <span className="text-tinta-suave">{r.solicitante}</span>}
      </div>
      <p className="text-tinta">
        {r.tipo} · {r.camion ?? 'gasto general'} · {r.detalle}
      </p>
      <p className="text-xs text-tinta-suave">
        Comprobante del {r.fecha ? formatearFechaDia(r.fecha) : '—'}
        {r.estado === 'pagado' && r.pagadoEl && ` · transferido el ${formatearFechaDia(r.pagadoEl)}${r.cuenta ? ` desde ${r.cuenta}` : ''}`}
        {(r.estado === 'rechazado' || r.estado === 'anulado') && r.motivo && ` · ${r.motivo}`}
        {r.comprobante && (
          <>
            {' · '}
            <button type="button" className="text-marca hover:underline" onClick={() => void abrirArchivo(r.comprobante!)}>
              Ver comprobante
            </button>
          </>
        )}
      </p>
      {(puedeResolver || puedePagar || puedeAnular) && !pagando && (
        <div className="flex flex-wrap gap-2">
          {puedeResolver && (
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={resolver.isPending}
              onClick={() => void envio.enviar(resolver.mutateAsync({ id: r.id, aprobar: true, motivo: '' }), () => undefined)}
            >
              <Check className="size-4" /> Aprobar
            </button>
          )}
          {puedePagar && (
            <button type="button" className={BOTON_PRIMARIO} onClick={() => setPagando(true)}>
              Registrar la transferencia
            </button>
          )}
          {puedeResolver && (
            <AccionConMotivo
              etiqueta="Rechazar"
              titulo={`Rechazar el reintegro ${r.numero}`}
              explicacion="Quien lo pidió va a ver el motivo."
              ocupado={resolver.isPending}
              error={envio.error}
              onConfirmar={conMotivo((motivo) => resolver.mutateAsync({ id: r.id, aprobar: false, motivo }))}
            />
          )}
          {puedeAnular && !puedeResolver && (
            <AccionConMotivo
              etiqueta="Anular"
              titulo={`Anular el reintegro ${r.numero}`}
              ocupado={anular.isPending}
              error={envio.error}
              onConfirmar={conMotivo((motivo) => anular.mutateAsync({ id: r.id, motivo }))}
            />
          )}
        </div>
      )}
      {pagando && <FormPagar r={r} onListo={() => setPagando(false)} />}
      {!pagando && <ErrorBase error={envio.error} />}
    </li>
  );
}

/** Registrar la transferencia: de qué cuenta salió y cuándo. Si la cuenta está en otra moneda, cuánto salió. */
function FormPagar({ r, onListo }: { r: Reintegro; onListo: () => void }) {
  const { zonaHoraria } = useSesion();
  const cuentas = useCuentasParaElegir();
  const pagar = usePagarReintegro();
  const envio = useEnvio();
  const [v, setV] = useState({ fecha: hoyEnZona(zonaHoraria) as string, cuentaId: null as number | null, montoCuenta: '' });
  const cuenta = (cuentas.data ?? []).find((c) => c.id === v.cuentaId) ?? null;
  const otraMoneda = !!cuenta && cuenta.moneda !== r.moneda;
  return (
    <div className="space-y-2 rounded-lg border border-borde bg-fondo/40 p-3">
      <p className="text-sm text-tinta">
        Transferile {dinero(r.importe, r.moneda)} a {r.solicitante} y anotá de dónde salió.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Campo label="Fecha de la transferencia">
          <input type="date" value={v.fecha} onChange={(e) => setV({ ...v, fecha: e.target.value })} />
        </Campo>
        <Campo label="Salió de (banco o caja)">
          <select value={v.cuentaId ?? ''} onChange={(e) => setV({ ...v, cuentaId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Elegí…</option>
            {(cuentas.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.moneda})
              </option>
            ))}
          </select>
        </Campo>
        {otraMoneda && (
          <Campo label={`Cuánto salió de la cuenta (${cuenta.moneda})`}>
            <input inputMode="decimal" data-miles value={v.montoCuenta} onChange={(e) => setV({ ...v, montoCuenta: e.target.value })} />
          </Campo>
        )}
      </div>
      <ErrorBase error={envio.error} />
      <div className="flex gap-2">
        <button
          type="button"
          className={BOTON_PRIMARIO}
          disabled={pagar.isPending || !v.cuentaId}
          onClick={() =>
            void envio.enviar(pagar.mutateAsync({ id: r.id, fecha: v.fecha, cuentaId: v.cuentaId ?? 0, montoCuenta: otraMoneda ? v.montoCuenta : null }), onListo)
          }
        >
          Guardar la transferencia
        </button>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onListo}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Pedir: foto del comprobante (Iris completa lo que puede), tipo, camión o «general», fecha, importe y qué fue. */
function FormPedir({ d, onListo }: { d: Reintegros; onListo: () => void }) {
  const { zonaHoraria } = useSesion();
  const pedir = usePedirReintegro();
  const lector = useLectorIA('comprobante_gasto');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [v, setV] = useState({ fecha: hoyEnZona(zonaHoraria) as string, tipo: '', camionId: '', general: false, moneda: d.monedaBase, importe: '', detalle: '' });
  const ocupado = subiendo || pedir.isPending;
  const campo = (n: string) => error?.campos?.[n];

  const elegirFoto = async (f: File) => {
    setArchivo(f);
    if (!lector.disponible) return;
    const r = await lector.leer(f);
    if (!r) return;
    const p = r.propuesta;
    setV((x) => ({
      ...x,
      importe: p.importe_total ? String(p.importe_total).replace('.', ',') : x.importe,
      moneda: p.moneda && d.monedas.includes(p.moneda) ? p.moneda : x.moneda,
      fecha: p.fecha ?? x.fecha,
      detalle: x.detalle || (p.detalle ?? ''),
    }));
  };

  const enviar = async () => {
    setError(null);
    if (!archivo) {
      setError({ codigo: 'validacion', mensaje: 'Subí la foto del comprobante.' });
      return;
    }
    if (lector.disponible && lector.estado.fase === 'leyendo') {
      setError({ codigo: 'validacion', mensaje: 'Esperá a que Iris termine de leer el comprobante.' });
      return;
    }
    setSubiendo(true);
    let ruta: string | null = null;
    try {
      const subido = await subirArchivo(archivo, 'oficina/reintegros', lector.preparado);
      ruta = subido.ruta;
      setSubiendo(false);
      const r = await pedir.mutateAsync({
        fecha: v.fecha,
        tipo: v.tipo,
        camionId: v.general || !v.camionId ? null : Number(v.camionId),
        general: v.general,
        moneda: v.moneda,
        importe: v.importe,
        detalle: v.detalle,
        comprobante: subido.ruta,
        hash: subido.hash,
        nombreArchivo: subido.nombre,
      });
      if (!r.ok) {
        await borrarArchivo(ruta);
        setError(r.error);
        return;
      }
      onListo();
    } catch (e) {
      setSubiendo(false);
      await borrarArchivo(ruta);
      setError({ codigo: 'desconocido', mensaje: e instanceof Error ? e.message : 'No se pudo pedir el reintegro.' });
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-borde bg-fondo/40 p-3">
      <label className={`${BOTON_SECUNDARIO} w-full cursor-pointer`}>
        <Camera className="size-5" />
        {archivo ? archivo.name : lector.disponible ? 'Foto del comprobante * (Iris completa los datos)' : 'Foto del comprobante *'}
        <input
          type="file"
          accept="image/*,application/pdf"
          className="sr-only"
          disabled={lector.estado.fase === 'leyendo'}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void elegirFoto(f);
          }}
        />
      </label>
      {/* Si Iris no puede leer la foto, el reintegro se pide igual: se completa a mano */}
      {lector.estado.fase === 'error' ? (
        <p className="rounded-md bg-fondo px-3 py-2 text-sm text-tinta-suave">Iris no pudo leer el comprobante ({lector.estado.mensaje}). Completá los datos a mano: el reintegro se pide igual.</p>
      ) : (
        <AvisoIA estado={lector.estado} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo label="¿Qué tipo de gasto es?" error={campo('tipo')}>
          <select value={v.tipo} onChange={(e) => setV({ ...v, tipo: e.target.value })}>
            <option value="">Elegí…</option>
            {d.tipos.map((t) => (
              <option key={t.codigo} value={t.codigo}>
                {t.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <div>
          <Campo label="¿De qué camión?" error={campo('camionId')}>
            <select value={v.general ? '' : v.camionId} disabled={v.general} onChange={(e) => setV({ ...v, camionId: e.target.value })}>
              <option value="">Elegí…</option>
              {d.camiones.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.patente}
                </option>
              ))}
            </select>
          </Campo>
          <label className="mt-1 flex items-center gap-2 text-xs text-tinta-suave">
            <input type="checkbox" checked={v.general} onChange={(e) => setV({ ...v, general: e.target.checked })} /> Es un gasto general (no es de un camión)
          </label>
        </div>
        <Campo label="Fecha del comprobante" error={campo('fecha')}>
          <input type="date" value={v.fecha} onChange={(e) => setV({ ...v, fecha: e.target.value })} />
        </Campo>
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Campo label="Cuánto pagaste" error={campo('importe')}>
            <input inputMode="decimal" data-miles value={v.importe} onChange={(e) => setV({ ...v, importe: e.target.value })} placeholder="0" />
          </Campo>
          <Campo label="Moneda" error={campo('moneda')}>
            <select value={v.moneda} onChange={(e) => setV({ ...v, moneda: e.target.value })}>
              {d.monedas.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Campo>
        </div>
      </div>
      <Campo label="¿Qué fue?" error={campo('detalle')}>
        <input value={v.detalle} maxLength={300} placeholder="Por ejemplo: correa del alternador, comprada en ruta" onChange={(e) => setV({ ...v, detalle: e.target.value })} />
      </Campo>
      <ErrorBase error={error} />
      <div className="flex gap-2">
        <button type="button" className={BOTON_PRIMARIO} disabled={ocupado} onClick={() => void enviar()}>
          {ocupado && <LoaderCircle className="size-4 animate-spin" />} Pedir el reintegro
        </button>
        <button type="button" className={BOTON_SECUNDARIO} disabled={ocupado} onClick={onListo}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
