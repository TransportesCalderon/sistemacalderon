'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Landmark, Pencil, Plus } from 'lucide-react';
import { Panel, useEnvio } from '@/modules/catalogos/components/comun';
import { Cargando, Chip, Encabezado, ErrorLectura, Vacio } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { cn } from '@/shared/lib/cn';
import { hoyEnZona } from '@/shared/lib/fechas';
import { BOTON_ICONO, BOTON_PRIMARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { separarCuentas } from '../domain/bancos';
import { dinero, type CuentaDinero } from '../domain/finanzas.types';
import { useCuentasDinero, useGuardarCuentaDinero } from '../queries/hooks';
import { fecha, MONEDAS } from './comun';

interface Form {
  id: number | null;
  nombre: string;
  tipo: 'banco' | 'caja';
  banco: string;
  numero: string;
  moneda: string;
  saldoInicial: string;
  saldoInicialFecha: string;
  activa: boolean;
  deAjuste: boolean;
}

/**
 * Bancos › Cuentas: cada cuenta con su saldo según el sistema y según la última cartola.
 * 20/11/2026 (plan de simplificación, cambios 4 y 5): primero las que tienen líneas por conciliar; un banco lleva a su
 * cartola y una caja, a sus movimientos (Bancos › Movimientos).
 * 03/12/2026 (migración 422): solo las cuentas reales; las internas de ajustes quedan detrás de «Ver las cuentas de ajuste».
 */
export function BancosPantalla() {
  const { zonaHoraria } = useSesion();
  const puede = useCan('finanzas.bancos:editar');
  const { data, isLoading, isError, error, refetch } = useCuentasDinero();
  const guardar = useGuardarCuentaDinero();
  const envio = useEnvio();
  const [form, setForm] = useState<Form | null>(null);
  const [verAjuste, setVerAjuste] = useState(false);
  const hoy = hoyEnZona(zonaHoraria) as string;

  if (isLoading) return <Cargando texto="Cargando las cuentas…" />;
  if (isError || !data) return <ErrorLectura texto="No se pudieron leer las cuentas." onReintentar={() => void refetch()} error={error} />;

  const editar = (c: CuentaDinero): Form => ({
    id: c.id,
    nombre: c.nombre,
    tipo: c.tipo,
    banco: c.banco ?? '',
    numero: c.numero ?? '',
    moneda: c.moneda,
    saldoInicial: String(c.saldoInicial),
    saldoInicialFecha: c.saldoInicialFecha,
    activa: c.activa,
    deAjuste: c.deAjuste,
  });
  const { reales, deAjuste } = separarCuentas(data);
  const visibles = verAjuste ? [...reales, ...deAjuste] : reales;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Encabezado titulo="Bancos" subtitulo="Finanzas" />
        {puede && !form && (
          <button
            type="button"
            className={BOTON_PRIMARIO}
            onClick={() =>
              setForm({ id: null, nombre: '', tipo: 'banco', banco: '', numero: '', moneda: 'CLP', saldoInicial: '', saldoInicialFecha: hoy, activa: true, deAjuste: false })
            }
          >
            <Plus className="size-4" /> Nueva cuenta
          </button>
        )}
      </div>

      {form && (
        <Panel
          titulo={form.id ? 'Cambiar la cuenta' : 'Nueva cuenta'}
          explicacion="El saldo inicial es lo que había en la cuenta ese día (miralo en la cartola). Desde ahí el sistema suma y resta cada movimiento."
          error={envio.error}
          ocupado={guardar.isPending}
          textoBoton="Guardar"
          onCerrar={() => setForm(null)}
          onConfirmar={() => void envio.enviar(guardar.mutateAsync(form), () => setForm(null))}
        >
          <Campo label="Nombre">
            <input value={form.nombre} maxLength={80} placeholder="Ej.: Banco de Chile pesos" onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
          </Campo>
          <Campo label="Tipo">
            <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as Form['tipo'] })}>
              <option value="banco">Cuenta bancaria</option>
              <option value="caja">Caja (efectivo)</option>
            </select>
          </Campo>
          <Campo label="Moneda">
            <select value={form.moneda} onChange={(e) => setForm({ ...form, moneda: e.target.value })}>
              {MONEDAS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Campo>
          {form.tipo === 'banco' && (
            <>
              <Campo label="Banco">
                <input value={form.banco} maxLength={80} onChange={(e) => setForm({ ...form, banco: e.target.value })} />
              </Campo>
              <Campo label="N° de cuenta">
                <input value={form.numero} maxLength={40} onChange={(e) => setForm({ ...form, numero: e.target.value })} />
              </Campo>
            </>
          )}
          <Campo label="Saldo inicial">
            <input inputMode="decimal" data-miles value={form.saldoInicial} onChange={(e) => setForm({ ...form, saldoInicial: e.target.value })} />
          </Campo>
          <Campo label="Saldo al día">
            <input type="date" value={form.saldoInicialFecha} onChange={(e) => setForm({ ...form, saldoInicialFecha: e.target.value })} />
          </Campo>
          {form.id && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" className="size-4 accent-marca" checked={form.activa} onChange={(e) => setForm({ ...form, activa: e.target.checked })} /> Activa
            </label>
          )}
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" className="size-4 accent-marca" checked={form.deAjuste} onChange={(e) => setForm({ ...form, deAjuste: e.target.checked })} />
            Cuenta interna de ajustes (no se muestra en Bancos)
          </label>
        </Panel>
      )}

      {data.length === 0 ? (
        <Vacio icono={<Landmark className="size-6" />} texto="Todavía no hay cuentas. Cargá cada cuenta bancaria y la caja, con el saldo de hoy." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[...visibles]
            .sort((a, b) => Number(b.porConciliar > 0) - Number(a.porConciliar > 0))
            .map((c) => {
              const dif = c.cartolaSaldo === null ? null : c.saldo - c.cartolaSaldo;
              const destino = c.tipo === 'banco' ? `/conciliacion/${c.id}` : `/conciliacion?vista=movimientos&cuenta=${c.id}`;
              return (
                <div key={c.id} className={cn(TARJETA, 'space-y-3 p-4', !c.activa && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link href={destino} className="font-medium text-marca hover:underline">
                        {c.nombre}
                      </Link>
                      <p className="text-xs text-tinta-suave">
                        {c.tarjeta ? `Tarjeta prepaga de ${c.tarjeta.proveedor}` : c.tipo === 'caja' ? 'Caja' : [c.banco, c.numero].filter(Boolean).join(' · ') || 'Banco'} ·{' '}
                        {c.moneda}
                        {!c.activa && ' · inactiva'}
                        {c.deAjuste && ' · de ajuste'}
                      </p>
                    </div>
                    {puede && (
                      <button type="button" className={BOTON_ICONO} aria-label={`Cambiar ${c.nombre}`} onClick={() => setForm(editar(c))}>
                        <Pencil className="size-4" />
                      </button>
                    )}
                  </div>
                  {/* 29/12/2026: si hay cartola, el saldo que manda es el del banco; el del sistema va al lado para comparar */}
                  {c.tipo === 'banco' && c.cartolaSaldo !== null ? (
                    <div>
                      <p className="text-xs text-tinta-suave">Saldo en el banco al {fecha(c.cartolaFecha)}</p>
                      <p className={cn('text-2xl font-semibold tabular-nums', c.cartolaSaldo < 0 ? 'text-error' : 'text-tinta')}>{dinero(c.cartolaSaldo, c.moneda)}</p>
                      <p className="text-xs text-tinta-suave">
                        Según el sistema: <span className={cn('font-medium tabular-nums', c.saldo < 0 ? 'text-error' : 'text-tinta')}>{dinero(c.saldo, c.moneda)}</span>
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-xs text-tinta-suave">Saldo según el sistema</p>
                      <p className={cn('text-2xl font-semibold tabular-nums', c.saldo < 0 ? 'text-error' : 'text-tinta')}>{dinero(c.saldo, c.moneda)}</p>
                      {c.moneda !== 'CLP' && c.saldoClp !== null && <p className="text-xs text-tinta-suave">≈ {dinero(c.saldoClp)}</p>}
                    </div>
                  )}
                  {c.tarjeta && (
                    <div className="space-y-1 text-xs">
                      <p className="text-tinta-suave">
                        Queda en {c.tarjeta.proveedor}:{' '}
                        <span className={cn('font-medium tabular-nums', c.tarjeta.disponible < 0 ? 'text-error' : 'text-tinta')}>
                          {dinero(c.tarjeta.disponible, c.moneda)}
                        </span>
                      </p>
                      {c.tarjeta.sinFacturar !== 0 && (
                        <p className="text-tinta-suave">Ya cargado y todavía sin factura: {dinero(c.tarjeta.sinFacturar, c.moneda)}</p>
                      )}
                      <p className="text-tinta-suave">Se recarga con una transferencia desde el banco. La factura del mes se paga sola con la tarjeta.</p>
                    </div>
                  )}
                  {c.tipo === 'banco' && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {c.cartolaSaldo === null && <span className="text-tinta-suave">Sin cartola importada</span>}
                      {dif !== null && Math.abs(dif) >= 0.01 && <Chip tono="alerta">Diferencia con el sistema {dinero(dif, c.moneda)}</Chip>}
                      {c.porConciliar > 0 && <Chip tono="marca">{c.porConciliar} por conciliar</Chip>}
                    </div>
                  )}
                  <Link href={destino} className="inline-block text-sm font-medium text-marca hover:underline">
                    {c.tipo === 'banco' ? 'Importar cartola y conciliar →' : 'Ver movimientos →'}
                  </Link>
                </div>
              );
            })}
        </div>
      )}
      {deAjuste.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" className="font-medium text-marca hover:underline" onClick={() => setVerAjuste(!verAjuste)}>
            {verAjuste ? 'Ocultar las cuentas de ajuste' : `Ver las cuentas de ajuste (${deAjuste.length})`}
          </button>
          {deAjuste.some((c) => Math.abs(c.saldo) >= 1) && <Chip tono="alerta">Alguna tiene saldo: conviene revisarla</Chip>}
        </div>
      )}
    </div>
  );
}
