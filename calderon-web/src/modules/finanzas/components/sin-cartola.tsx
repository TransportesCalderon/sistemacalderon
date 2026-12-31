'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { Cargando, Chip, ErrorBase, ErrorLectura, Seccion, Vacio } from '@/modules/combustible/components/comun/ui';
import type { ErrorAccion } from '@/server/actions/result';
import { cn } from '@/shared/lib/cn';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CONTROL_FILTRO } from '@/shared/ui/clases';
import { dinero, type CuentaDinero } from '../domain/finanzas.types';
import { cambiosSeguros, cambioDe, propuesta, type CambioDeBanco, type MovimientoSinCartola } from '../domain/sin-cartola';
import { useCambiarBanco, useCuentasDinero, useMovimientos, useSinCartola } from '../queries/hooks';
import { fecha } from './comun';

const POR_PAGINA = 8;

/**
 * 30/12/2026 · Bancos › cuenta: lo que se registró en este banco y no está en su cartola. El sistema busca la línea en
 * todos los bancos (mismo importe, fecha cercana) y propone de cuál salió; si no la encuentra, se elige el banco a mano.
 */
export function SinCartola({ cuenta }: { cuenta: CuentaDinero }) {
  const [marcados, setMarcados] = useState<number[]>([]);
  const [bancoVarios, setBancoVarios] = useState('');
  const { data, isLoading, isError, error: errorLectura, refetch } = useSinCartola(cuenta.id, cuenta.tipo === 'banco' && !cuenta.deAjuste);
  const { data: cuentas } = useCuentasDinero();
  const cambiar = useCambiarBanco();
  // 31/12/2026: lo registrado después de la última línea importada no se puede buscar todavía (antes no se decía)
  const { data: movs } = useMovimientos(cuenta.id, null, null);
  const posteriores = (movs ?? []).filter((m) => m.estado === 'vigente' && !m.conciliado && cuenta.cartolaFecha !== null && m.fecha > cuenta.cartolaFecha);
  const [elegidos, setElegidos] = useState<Record<number, string>>({});
  const [pagina, setPagina] = useState(0);
  const [error, setError] = useState<ErrorAccion | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const lista = data ?? [];
  const seguros = cambiosSeguros(lista);
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const p = Math.min(pagina, paginas - 1);
  const otras = (cuentas ?? []).filter((c) => c.id !== cuenta.id && c.activa && !c.deAjuste && c.moneda === cuenta.moneda);

  // Los marcados que siguen en la lista (al guardar, salen)
  const juntos = lista.filter((m) => marcados.includes(m.id));
  const totalJuntos = juntos.reduce((s, m) => s + m.monto, 0);

  const guardar = async (items: CambioDeBanco[]) => {
    setError(null);
    setAviso(null);
    const r = await cambiar.mutateAsync({ items });
    if (!r.ok) return setError(r.error);
    setElegidos({});
    setMarcados([]);
    setBancoVarios('');
    setAviso(items.length === 1 ? 'Listo: se guardó el cambio.' : `Listo: ${items.length} movimientos quedaron en su banco.`);
  };

  if (isLoading) return <Cargando texto="Buscando en todos los bancos…" />;
  if (isError) return <ErrorLectura texto="No se pudo buscar en los otros bancos." onReintentar={() => void refetch()} error={errorLectura} />;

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
        Se buscaron en todos los bancos por importe, fecha y nombre. «Seguro» es cuando hay una sola línea posible. Para el resto, elegí el banco en cada
        fila, o marcá varios y pasalos juntos.
      </p>
      {error && <ErrorBase error={error} />}
      {aviso && <p className="text-sm text-exito">{aviso}</p>}
      {posteriores.length > 0 && (
        <div className="space-y-1 rounded-md bg-alerta-suave p-3 text-sm text-tinta">
          <p>
            {posteriores.length === 1 ? 'Hay 1 movimiento' : `Hay ${posteriores.length} movimientos`} con fecha posterior a la cartola, que llega al {fecha(cuenta.cartolaFecha)}. Importá la
            cartola nueva; o, si ya salieron del banco, unilos en «Líneas por conciliar» (podés marcar varias líneas).
          </p>
          <ul className="text-xs text-tinta-suave">
            {posteriores.slice(0, 8).map((m) => (
              <li key={m.id}>
                {fecha(m.fecha)} · {m.numero} · {dinero(m.monto, cuenta.moneda)} · {m.detalle}
              </li>
            ))}
            {posteriores.length > 8 && <li>y {posteriores.length - 8} más</li>}
          </ul>
        </div>
      )}
      {lista.length === 0 && (
        <Vacio
          icono={<Check className="size-6" />}
          texto={cuenta.cartolaFecha ? `Todo lo registrado hasta el ${fecha(cuenta.cartolaFecha)} está en la cartola.` : 'Todo lo registrado en este banco está en su cartola.'}
        />
      )}
      {juntos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-borde p-3 text-sm">
          <span className="text-tinta">
            {juntos.length} {juntos.length === 1 ? 'marcado' : 'marcados'} · <span className="font-medium tabular-nums">{dinero(totalJuntos, cuenta.moneda)}</span> → pasar a
          </span>
          <select className={CONTROL_FILTRO} value={bancoVarios} onChange={(e) => setBancoVarios(e.target.value)} aria-label="Banco para los marcados">
            <option value="">Elegí el banco…</option>
            {otras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={cn(BOTON_PRIMARIO, 'h-8 px-3 text-xs')}
            disabled={cambiar.isPending || !bancoVarios}
            onClick={() => void guardar(juntos.map((m) => ({ movimiento: m.id, cuenta: Number(bancoVarios), linea: null, reemplaza: false })))}
          >
            Pasar
          </button>
        </div>
      )}
      <ul className="divide-y divide-borde text-sm">
        {lista.slice(p * POR_PAGINA, (p + 1) * POR_PAGINA).map((m) => (
          <Fila
            key={m.id}
            m={m}
            cuenta={cuenta}
            otras={otras}
            valor={elegidos[m.id] ?? propuesta(m)}
            ocupado={cambiar.isPending}
            marcado={marcados.includes(m.id)}
            onMarcar={(si) => setMarcados((x) => (si ? [...x, m.id] : x.filter((i) => i !== m.id)))}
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
  marcado,
  onMarcar,
  onElegir,
  onGuardar,
}: {
  m: MovimientoSinCartola;
  cuenta: CuentaDinero;
  otras: CuentaDinero[];
  valor: string;
  ocupado: boolean;
  marcado: boolean;
  onMarcar: (si: boolean) => void;
  onElegir: (v: string) => void;
  onGuardar: (c: CambioDeBanco) => void;
}) {
  const cambio = cambioDe(m, valor);
  const elegida = m.candidatas.find((c) => `l:${c.linea}` === valor);
  return (
    <li className="grid items-start gap-2 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <label className="flex min-w-0 cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-marca" checked={marcado} onChange={(e) => onMarcar(e.target.checked)} />
        <span className="min-w-0">
          <span className="block text-tinta">{m.detalle}</span>
          <span className="text-xs text-tinta-suave tabular-nums">
            {fecha(m.fecha)} · {m.numero} · <span className="font-medium text-tinta">{dinero(m.monto, cuenta.moneda)}</span>
          </span>
        </span>
      </label>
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
