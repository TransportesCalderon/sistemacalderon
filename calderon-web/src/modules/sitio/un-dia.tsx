'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, Camera, CheckCircle2, MessageCircle, Receipt, Truck } from 'lucide-react';
import { DIA, DIA_BAJADA, DIA_CIERRE, DIA_TITULO } from './contenido';
import { CierreViaje } from './tarjetas';

/**
 * Sección «Un día en una transportista usando IronTrack».
 * Compu: reloj fijo a la izquierda que sigue al momento en pantalla. Teléfono y tablet: línea de tiempo vertical,
 * con los momentos del medio en un carrusel. Todas las imágenes son HTML con datos inventados.
 */

const TARJETA = 'w-full max-w-sm rounded-2xl bg-white text-slate-900 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)]';

function Ejemplo() {
  return <p className="mt-2 text-center text-[11px] text-slate-300">Ejemplo con datos inventados</p>;
}

function MiniTelefono({ children }: { children: ReactNode }) {
  return (
    <div className="w-[230px] rounded-[34px] bg-[#020711] p-2 ring-1 ring-white/15 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)]">
      <div className="overflow-hidden rounded-[27px] bg-[#F5F7FA] text-slate-900">{children}</div>
    </div>
  );
}

const IMAGENES: readonly (() => ReactNode)[] = [
  // 6:40 · viaje del chofer
  () => (
    <MiniTelefono>
      <div className="bg-[#0F5FA8] px-4 pb-3 pt-5 text-white">
        <p className="text-[11px] opacity-80">Mi viaje</p>
        <p className="text-[15px] font-bold leading-tight">Mendoza → San Antonio</p>
        <p className="text-xs opacity-90">Andina Frutas</p>
      </div>
      <div className="space-y-2.5 p-3 text-[13px]">
        <div className="rounded-xl border border-[#F07C1B]/40 bg-[#FFF4EA] p-3">
          <p className="text-[11px] text-[#7A3A06]">Orden de carga</p>
          <p className="font-bold text-[#7A3A06]">Cargá 480 L en Uspallata</p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-slate-600">
          <Truck className="size-4 text-[#0F5FA8]" aria-hidden />
          AF137LM · salida 6:45
        </div>
      </div>
    </MiniTelefono>
  ),
  // 7:35 · aviso de Iris
  () => (
    <div className="w-full max-w-sm rounded-[28px] bg-[linear-gradient(160deg,#1B3A63,#0B1F3A)] px-4 pb-10 pt-8 ring-1 ring-white/10">
      <p className="text-center text-5xl font-light tracking-tight">7:35</p>
      <div className="mt-6 rounded-2xl bg-white/95 px-4 py-3 text-sm leading-snug text-slate-800 shadow-xl">
        <div className="mb-1 flex items-center justify-between text-xs text-slate-500">
          <span className="flex items-center gap-1.5 font-bold text-[#0B1F3A]">
            <Bell className="size-3.5" aria-hidden />
            Iris · IronTrack
          </span>
          <span>7:35</span>
        </div>
        1 viaje con 175 L de diferencia · 1 pedido de dinero pasado del tope
      </div>
    </div>
  ),
  // 8:10 · foto del ticket
  () => (
    <MiniTelefono>
      <div className="relative flex h-[200px] items-center justify-center bg-[#1F2937]">
        <div className="w-[120px] rotate-[-4deg] space-y-1.5 rounded bg-white p-3 shadow-lg">
          <span className="block h-1.5 w-16 rounded bg-slate-300" />
          <span className="block h-1.5 w-20 rounded bg-slate-300" />
          <span className="block h-1.5 w-12 rounded bg-slate-300" />
          <span className="block h-2 w-14 rounded bg-slate-500" />
          <span className="block h-1.5 w-18 rounded bg-slate-300" />
        </div>
        <span className="absolute left-3 top-3 flex items-center gap-1 text-[11px] text-white/80">
          <Camera className="size-3.5" aria-hidden />
          Foto del ticket
        </span>
        <span className="absolute bottom-3 flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
          <CheckCircle2 className="size-3.5" aria-hidden />
          Carga registrada
        </span>
      </div>
      <p className="p-3 text-center text-sm font-bold">480 L · AF137LM · Uspallata</p>
    </MiniTelefono>
  ),
  // 9:30 · gasto con comprobante
  () => (
    <div className={`${TARJETA} p-4`}>
      <div className="flex gap-3">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-slate-100">
          <Receipt className="size-6 text-slate-400" aria-hidden />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-slate-500">Gasto de Martín · por revisar</p>
          <p className="text-[15px] font-bold leading-snug">Trámite aduana · ARS 48.000 · con comprobante</p>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <span className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-500">Rechazar</span>
        <span className="rounded-lg bg-[#0F5FA8] px-4 py-2 text-sm font-bold text-white">Aprobar</span>
      </div>
    </div>
  ),
  // 11:00 · pedido de dinero
  () => (
    <div className="w-full max-w-sm">
      <div className={`${TARJETA} p-4`}>
        <p className="text-xs text-slate-500">Pedido de dinero · Martín · Análisis de Iris</p>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full w-[90%] rounded-full bg-emerald-500" />
        </div>
        <p className="mt-3 text-[15px] font-bold leading-snug">Generó $ 310.000 · rindió el 90 % · puede pedir $ 120.000</p>
      </div>
      <Ejemplo />
    </div>
  ),
  // 13:20 · el cliente ve su carga
  () => (
    <div className={`${TARJETA} p-5`}>
      <p className="text-xs text-slate-500">Tus cargas en camino · Andina Frutas</p>
      <div className="relative mt-6 mb-2 h-1.5 rounded-full bg-slate-200">
        <div className="absolute inset-y-0 left-0 w-[62%] rounded-full bg-[#0F5FA8]" />
        <span className="absolute -top-[5px] left-0 size-4 rounded-full border-2 border-white bg-[#0F5FA8]" />
        <span className="absolute -top-[5px] left-1/2 size-4 -translate-x-1/2 rounded-full border-2 border-white bg-[#0F5FA8]" />
        <span className="absolute -top-[9px] left-[62%] flex size-6 -translate-x-1/2 items-center justify-center rounded-full bg-[#F07C1B] text-white">
          <Truck className="size-3.5" aria-hidden />
        </span>
        <span className="absolute -top-[5px] right-0 size-4 rounded-full border-2 border-white bg-slate-300" />
      </div>
      <div className="flex justify-between text-[11px] text-slate-500">
        <span>Mendoza</span>
        <span>Cristo Redentor</span>
        <span>San Antonio</span>
      </div>
      <p className="mt-4 text-[15px] font-bold">Cruzó Cristo Redentor · llega 16:00</p>
    </div>
  ),
  // 16:10 · entregada y por facturar
  () => (
    <div className={`${TARJETA} p-4`}>
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">Operación · Andina Frutas</p>
        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">Entregada</span>
      </div>
      <p className="mt-3 text-xl font-extrabold">Por facturar USD 3.150</p>
      <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">Cobro esperado: semana del 14</p>
    </div>
  ),
  // 18:00 · cierre de viaje (la misma tarjeta de Combustible)
  () => <CierreViaje />,
  // 19:30 · Iris en la compu
  () => (
    <div className="w-full max-w-md">
      <div className="overflow-hidden rounded-xl bg-[#F5F7FA] text-slate-900 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)] ring-1 ring-white/10">
        <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-3 py-2">
          <span className="size-2.5 rounded-full bg-slate-300" />
          <span className="size-2.5 rounded-full bg-slate-300" />
          <span className="size-2.5 rounded-full bg-slate-300" />
          <span className="ml-2 text-xs font-bold text-[#0B1F3A]">Iris</span>
        </div>
        <div className="space-y-3 p-4 text-sm leading-snug">
          <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-[#DCEBFA] px-3 py-2.5">¿Me conviene un flete a Asunción a 2.800 dólares?</p>
          <p className="max-w-[85%] rounded-2xl rounded-bl-md border border-slate-200 bg-white px-3 py-2.5">
            <strong className="text-[#C2570C]">Pedí 3.400 USD</strong>; a 2.800 ganás 11 %
          </p>
        </div>
      </div>
      <Ejemplo />
    </div>
  ),
];

function Imagen({ i }: { i: number }) {
  const Dibujo = IMAGENES[i];
  return Dibujo ? <>{Dibujo()}</> : null;
}

function Texto({ i, grande = false }: { i: number; grande?: boolean }) {
  const m = DIA[i];
  if (!m) return null;
  return (
    <div>
      <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-slate-300">
        <span className="text-[#F39A3D]">{m.hora}</span> · {m.quien}
      </p>
      <p className={`mt-3 leading-snug ${grande ? 'text-[22px]' : 'text-[17px]'}`}>{m.texto}</p>
    </div>
  );
}

/** Teléfono y tablet: un momento con su línea de tiempo a la izquierda. */
function MomentoMovil({ i }: { i: number }) {
  return (
    <li className="relative pl-7">
      <span className="absolute left-0 top-1.5 size-3 rounded-full bg-[#F07C1B] ring-4 ring-[#102038]" aria-hidden />
      <div className="grid items-center gap-6 md:grid-cols-2">
        <Texto i={i} />
        <div className="flex justify-center">
          <Imagen i={i} />
        </div>
      </div>
    </li>
  );
}

export function UnDia({ whatsapp }: { whatsapp: string }) {
  const [activo, setActivo] = useState(0);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const raiz = lista.current;
    if (!raiz || !('IntersectionObserver' in window)) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) if (e.isIntersecting) setActivo(Number((e.target as HTMLElement).dataset.momento ?? 0));
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    raiz.querySelectorAll('[data-momento]').forEach((el) => observador.observe(el));
    return () => observador.disconnect();
  }, []);

  const actual = DIA[activo] ?? DIA[0];
  const medio = [2, 3, 4, 5, 6, 7];

  return (
    <section className="border-t border-white/[0.10] bg-[#102038] py-16 sm:py-24">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <h2 className="text-[1.75rem] font-extrabold leading-tight tracking-tight sm:text-center sm:text-4xl">{DIA_TITULO}</h2>
        <p className="mt-4 text-[17px] text-slate-200 sm:text-center sm:text-xl">{DIA_BAJADA}</p>

        {/* Compu: reloj fijo + momentos */}
        <div className="mt-16 hidden grid-cols-[2fr_3fr] gap-16 lg:grid">
          <div className="sticky top-28 h-fit">
            <p className="text-[96px] font-extrabold leading-none tracking-tighter tabular-nums" aria-live="polite">
              {actual?.hora}
            </p>
            <p className="mt-3 text-lg text-slate-200">{actual?.quien}</p>
            <ol className="mt-10 space-y-3 border-l border-white/15 pl-5">
              {DIA.map((m, i) => (
                <li key={m.hora} className="relative flex items-center gap-3 text-sm">
                  <span
                    className={`absolute -left-[26px] size-2.5 rounded-full transition-colors ${i === activo ? 'bg-[#F07C1B] ring-4 ring-[#F07C1B]/25' : i < activo ? 'bg-slate-300' : 'bg-white/20'}`}
                    aria-hidden
                  />
                  <span className={`tabular-nums transition-colors ${i === activo ? 'font-bold text-white' : 'text-slate-300'}`}>{m.hora}</span>
                </li>
              ))}
            </ol>
          </div>
          <div ref={lista}>
            {DIA.map((m, i) => (
              <div key={m.hora} data-momento={i} className="flex min-h-[70vh] flex-col justify-center gap-8">
                <Texto i={i} grande />
                <Imagen i={i} />
              </div>
            ))}
          </div>
        </div>

        {/* Teléfono y tablet: línea de tiempo */}
        <div className="mt-12 lg:hidden">
          <ol className="relative space-y-12 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-white/15">
            <MomentoMovil i={0} />
            <MomentoMovil i={1} />
            <li className="relative pl-7">
              <span className="absolute left-0 top-1.5 size-3 rounded-full bg-[#F07C1B] ring-4 ring-[#102038]" aria-hidden />
              <p className="text-sm font-semibold text-slate-200">Deslizá para seguir el día →</p>
              <ul className="-mr-5 mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-3 pr-5 [scrollbar-width:none] sm:-mr-8 sm:pr-8">
                {medio.map((i) => (
                  <li
                    key={i}
                    className="flex w-[82%] shrink-0 snap-start flex-col gap-5 rounded-2xl border border-white/[0.12] bg-white/[0.03] p-4 md:w-[60%]"
                  >
                    <Texto i={i} />
                    <div className="flex justify-center">
                      <Imagen i={i} />
                    </div>
                  </li>
                ))}
              </ul>
            </li>
            <MomentoMovil i={8} />
          </ol>
        </div>

        {/* Cierre y botón */}
        <div className="mt-20 sm:text-center">
          <p className="text-[1.75rem] font-extrabold leading-tight tracking-tight sm:mx-auto sm:max-w-2xl sm:text-4xl">{DIA_CIERRE}</p>
          <a
            href={whatsapp}
            data-cta="dia"
            className="mt-8 inline-flex h-[52px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl bg-[#F07C1B] px-4 text-base font-bold text-white shadow-[0_10px_30px_-8px_rgba(240,124,27,0.6)] transition hover:-translate-y-0.5 hover:bg-[#D96B10] sm:h-14 sm:w-auto sm:px-7 sm:text-lg"
          >
            <MessageCircle className="size-5" aria-hidden />
            Quiero saber dónde pierdo plata
          </a>
        </div>
      </div>
    </section>
  );
}
