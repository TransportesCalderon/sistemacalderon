'use client';

import { useState } from 'react';
import { Chip, ErrorBase, Seccion } from '@/modules/combustible/components/comun/ui';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CONTROL_FILTRO } from '@/shared/ui/clases';
import { dinero, type CuentaDinero } from '../domain/finanzas.types';
import { cambiosSeguros, cambioDe, propuesta, type CambioDeBanco, type MovimientoSinCartola } from '../domain/sin-cartola';
import { useCambiarBanco, useCuentasDinero, useSinCartola } from '../queries/hooks';
import { fecha } from './comun';

const POR_PAGINA = 8;

/**
 * 30/12/2026 · Bancos › cuenta: lo que se registró en este banco y no está en su cartola. El sistema busca la línea en
 * todos los bancos (mismo importe, fecha cercana) y propone de cuál salió; si no la encuentra, se elige el banco a mano.
 */
export function SinCartola({ cuenta }: { cuenta: CuentaDinero }) {
  const { data } = useSinCartola(cuenta.id, cuenta.tipo === 'banco' && !cuenta.deAjuste);
  const { data: cuentas } = useCuentasDinero();
  const cambiar = useCambiarBanco();
  const [elegidos, setElegidos] = useState<Record<number, string>>({});
  const [pagina, setPagina] = useState(0);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const lista = data ?? [];
  if (lista.length === 0 && !aviso) return null;
  const seguros = cambiosSeguros(lista);
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const p = Math.min(pagina, paginas - 1);
  const otras = (cuentas ?? []).filter((c) => c.id !== cuenta.id && c.activa && !c.deAjuste && c.moneda === cuenta.moneda);

  const guardar = async (items: CambioDeBanco[]) => {
    setError(null);
    setAviso(null);
    const r = await cambiar.mutateAsync({ items });
    if (!r.ok) return setError(r.error);
    setElegidos({});
    setAviso(items.length === 1 ? 'Listo: se guardó el cambio.' : `Listo: ${items.length} movimientos quedaron en su banco.`);
  };

  return (
    <Seccion
      titulo={`No están en la cartola de este banco (${lista.length})`}
      acciones={
        seguros.length > 0 ? (
          <button type="button" className={cn(BOTON_PRIMARIO, 'h-8 px-3 text-xs')} disabled={cambiar.isPending} onClick={() => void guardar(seguros)}>
            Conciliar {seguros.length === 1 ? 'el seguro' : `los ${seguros.length} seguros`}
          </button>
        ) : undefined
      }
    >
      <p className="text-xs text-tinta-suave">
        Se buscaron en todos los bancos por importe, fecha y nombre. «Seguro» es cuando hay una sola línea posible. Revisá el resto y tocá «Guardar».
      </p>
      {error && <ErrorBase error={error} />}
      {aviso && <p className="text-sm text-exito">{aviso}</p>}
      <ul className="divide-y divide-borde text-sm">
        {lista.slice(p * POR_PAGINA, (p + 1) * POR_PAGINA).map((m) => (
          <Fila
            key={m.id}
            m={m}
            cuenta={cuenta}
            otras={otras}
            valor={elegidos[m.id] ?? propuesta(m)}
            ocupado={cambiar.isPending}
            onElegir={(v) => setElegidos((e) => ({ ...e, [m.id]: v }))}
            onGuardar={(c) => void guardar([c])}
          />
        ))}
      </ul>
      {paginas > 1 && (
        <div className="flex items-center gap-2 text-xs text-tinta-suave">
          <button type="button" className={cn(BOTON_SECUNDARIO, 'h-8 px-3 text-xs')} disabled={p === 0} onClick={() => setPagina(p - 1)}>
            Anterior
          </button>
          <span>
            {p + 1} de {paginas}
          </span>
          <button type="button" className={cn(BOTON_SECUNDARIO, 'h-8 px-3 text-xs')} disabled={p >= paginas - 1} onClick={() => setPagina(p + 1)}>
            Siguiente
          </button>
        </div>
      )}
    </Seccion>
  );
}

function Fila({
  m,
  cuenta,
  otras,
  valor,
  ocupado,
  onElegir,
  onGuardar,
}: {
  m: MovimientoSinCartola;
  cuenta: CuentaDinero;
  otras: CuentaDinero[];
  valor: string;
  ocupado: boolean;
  onElegir: (v: string) => void;
  onGuardar: (c: CambioDeBanco) => void;
}) {
  const cambio = cambioDe(m, valor);
  const elegida = m.candidatas.find((c) => `l:${c.linea}` === valor);
  return (
    <li className="grid items-start gap-2 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <span className="min-w-0">
        <span className="block text-tinta">{m.detalle}</span>
        <span className="text-xs text-tinta-suave tabular-nums">
          {fecha(m.fecha)} · {m.numero} · <span className="font-medium text-tinta">{dinero(m.monto, cuenta.moneda)}</span>
        </span>
      </span>
      <span className="min-w-0 space-y-1">
        <select className={cn(CONTROL_FILTRO, 'w-full')} value={valor} onChange={(e) => onElegir(e.target.value)} aria-label={`De qué banco es ${m.numero}`}>
          <option value="">{m.candidatas.length > 0 ? 'Elegí la línea o el banco…' : 'No se encontró: elegí el banco…'}</option>
          {m.candidatas.length > 0 && (
            <optgroup label="Líneas con el mismo importe">
              {m.candidatas.map((c) => (
                <option key={c.linea} value={`l:${c.linea}`}>
                  {c.cuenta === cuenta.id ? 'Este banco' : c.cuentaNombre} · {fecha(c.fecha)} · {c.descripcion}
                  {c.yaComo ? ` (ya cargada como ${c.yaComo})` : ''}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Solo cambiar de banco, sin conciliar">
            {otras.map((c) => (
              <option key={c.id} value={`c:${c.id}`}>
                {c.nombre}
              </option>
            ))}
          </optgroup>
        </select>
        {elegida?.segura && <Chip tono="exito">Seguro</Chip>}
        {elegida && !elegida.coincide && <p className="text-xs text-alerta">Coincide el importe pero no el nombre: revisá que sea este pago.</p>}
        {elegida?.yaComo && (
          <p className="text-xs text-alerta">Esa línea ya se cargó como {elegida.yaComo}. Al guardar, {elegida.yaComo} se anula y la línea queda con este movimiento.</p>
        )}
      </span>
      <button type="button" className={cn(BOTON_SECUNDARIO, 'h-8 px-3 text-xs')} disabled={ocupado || !cambio} onClick={() => cambio && onGuardar(cambio)}>
        Guardar
      </button>
    </li>
  );
}
