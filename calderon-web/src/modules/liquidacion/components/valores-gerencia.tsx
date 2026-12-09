'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { ErrorBase } from '@/modules/combustible/components/comun/ui';
import { nombrePeriodo } from '@/modules/chofer/domain/chofer.types';
import { cn } from '@/shared/lib/cn';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { Campo } from '@/shared/ui/campo';
import { enMiles } from '../domain/valores-gerencia';
import { useGuardarValoresGerencia, useValoresGerencia } from '../queries/hooks';

/**
 * Migración 449 · Los dos números de la liquidación que fija Gerencia (el sistema no los calcula):
 * el precio del litro de combustible que se descuenta y cuántos CLP se descuentan por cada ARS 1.000.
 */
export function ValoresGerencia({ periodo }: { periodo: string }) {
  const { data } = useValoresGerencia(periodo);
  const guardar = useGuardarValoresGerencia();
  const envio = useEnvio();
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState({ combustible: '', clpPor1000Ars: '' });
  const [guardado, setGuardado] = useState(false);
  // Sin la migración 449 (o sin sesión) no se muestra nada
  if (!data) return null;
  const falta = data.combustibleClpPorLitro === null || data.clpPor1000Ars === null;

  return (
    <section className={cn(TARJETA, 'space-y-3 p-4')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-tinta">Valores que fija Gerencia</h2>
          <p className="text-xs text-tinta-suave">El sistema no los calcula: se usan tal cual para descontar en la liquidación.</p>
        </div>
        {data.puedeCambiar && !editando && (
          <button
            type="button"
            className={BOTON_SECUNDARIO}
            onClick={() => {
              setV({ combustible: data.combustibleClpPorLitro?.toString().replace('.', ',') ?? '', clpPor1000Ars: data.clpPor1000Ars?.toString().replace('.', ',') ?? '' });
              setGuardado(false);
              setEditando(true);
            }}
          >
            <Pencil className="size-4" /> Cambiar
          </button>
        )}
      </div>
      {falta ? (
        <p className="text-sm text-alerta">Todavía no están cargados para {nombrePeriodo(periodo)}: sin ellos no se descuenta el combustible ni el fondo en pesos argentinos.</p>
      ) : (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-tinta-suave">Combustible que se descuenta</dt>
            <dd className="text-lg font-semibold tabular-nums text-tinta">CLP {enMiles(data.combustibleClpPorLitro)} por litro</dd>
          </div>
          <div>
            <dt className="text-tinta-suave">Pesos argentinos</dt>
            <dd className="text-lg font-semibold tabular-nums text-tinta">Cada ARS 1.000 = CLP {enMiles(data.clpPor1000Ars)}</dd>
          </div>
        </dl>
      )}
      {!falta && data.rigeDesde && (
        <p className="text-xs text-tinta-suave">
          Rigen desde {nombrePeriodo(data.rigeDesde)}
          {data.cargadoPor ? ` · los cargó ${data.cargadoPor}` : ''}. {data.puedeCambiar ? '' : 'Solo Gerencia los puede cambiar.'}
        </p>
      )}
      {editando && (
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <Campo label="Combustible: CLP por litro" error={envio.campo('combustible')}>
            <input inputMode="decimal" value={v.combustible} placeholder="Ej.: 1.520" onChange={(e) => setV({ ...v, combustible: e.target.value })} />
          </Campo>
          <Campo label="CLP que se descuentan por cada ARS 1.000" error={envio.campo('clpPor1000Ars')}>
            <input inputMode="decimal" value={v.clpPor1000Ars} placeholder="Ej.: 1.250" onChange={(e) => setV({ ...v, clpPor1000Ars: e.target.value })} />
          </Campo>
          <div className="flex gap-2">
            <button
              type="button"
              className={BOTON_PRIMARIO}
              disabled={guardar.isPending}
              onClick={() =>
                void envio.enviar(guardar.mutateAsync({ periodo, ...v }), () => {
                  setEditando(false);
                  setGuardado(true);
                })
              }
            >
              Guardar para {nombrePeriodo(periodo)}
            </button>
            <button type="button" className={BOTON_SECUNDARIO} onClick={() => setEditando(false)}>
              Cancelar
            </button>
          </div>
          <p className="text-xs text-tinta-suave sm:col-span-3">Valen para {nombrePeriodo(periodo)} y los períodos que siguen, hasta que se carguen otros.</p>
        </div>
      )}
      <ErrorBase error={envio.error} />
      {guardado && data.enBorrador > 0 && (
        <p className="text-sm text-alerta">
          Guardado. Las {data.enBorrador} liquidaciones en borrador de {nombrePeriodo(periodo)} no cambian solas: tocá «Preparar todas» para que tomen los valores nuevos.
        </p>
      )}
    </section>
  );
}
