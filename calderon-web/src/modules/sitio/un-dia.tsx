'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, Camera, CheckCircle2, ChevronLeft, ChevronRight, MessageCircle, Receipt, Truck } from 'lucide-react';
import { DIA, DIA_BAJADA, DIA_CIERRE, DIA_TITULO } from './contenido';
import { CierreViaje } from './tarjetas';
import d from './detalles.module.css';

/**
 * Sección «Un día en una transportista usando IronTrack».
 * Un momento a la vez (15/12/2026: antes eran nueve pantallas de scroll). Se elige la hora, o se avanza con las flechas;
 * mientras nadie toca, avanza solo. Compu: reloj y horas a la izquierda. Teléfono: horas en una fila que se desliza.
 * Todas las imágenes son HTML con datos inventados. 15/12/2026: pasó a fondo claro con el rediseño de la página.
 */

const TARJETA = 'w-full max-w-sm rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-[0_22px_48px_-26px_rgba(11,31,58,0.4)]';

function Ejemplo() {
  return <p className="mt-2 text-center text-[11px] text-slate-400">Ejemplo con datos inventados</p>;
}

function MiniTelefono({ children }: { children: ReactNode }) {
  return (
    <div className="w-[230px] rounded-[34px] bg-[#0B1F3A] p-2 shadow-[0_26px_50px_-26px_rgba(11,31,58,0.6)]">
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
    <div className="w-full max-w-sm rounded-[28px] bg-[linear-gradient(160deg,#1B3A63,#0B1F3A)] px-4 pb-10 pt-8">
      <p className="text-center text-5xl font-light tracking-tight text-white">7:35</p>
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
      <div className="overflow-hidden rounded-2xl bg-[#F4F7FB] text-slate-900 shadow-[0_22px_48px_-26px_rgba(11,31,58,0.4)] ring-1 ring-slate-200">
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
      <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-slate-500">
        <span className="text-[#C2570C]">{m.hora}</span> · {m.quien}
      </p>
      <p className={`mt-3 font-semibold leading-snug text-[#0B1F3A] ${grande ? 'text-[18px] sm:text-[22px]' : 'text-[17px]'}`}>{m.texto}</p>
    </div>
  );
}

const SEGUNDOS = 6000;

export function UnDia({ whatsapp }: { whatsapp: string }) {
  const total = DIA.length;
  const [activo, setActivo] = useState(0);
  /** Avanza solo hasta que alguien elige un momento. */
  const [solo, setSolo] = useState(true);
  const [aLaVista, setALaVista] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const horas = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const el = caja.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const observador = new IntersectionObserver((entradas) => setALaVista(entradas.some((e) => e.isIntersecting)), { threshold: 0.35 });
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  const avanza = solo && aLaVista;
  useEffect(() => {
    if (!avanza || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setTimeout(() => setActivo((a) => (a + 1) % total), SEGUNDOS);
    return () => window.clearTimeout(t);
  }, [avanza, activo, total]);

  // Teléfono: la hora elegida queda a la vista en la fila (sin mover la página)
  useEffect(() => {
    const fila = horas.current;
    const el = fila?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!fila || !el || fila.scrollWidth <= fila.clientWidth) return;
    const donde = fila.scrollLeft + el.getBoundingClientRect().left - fila.getBoundingClientRect().left;
    fila.scrollTo({ left: donde - (fila.clientWidth - el.clientWidth) / 2, behavior: 'smooth' });
  }, [activo]);

  const ir = (i: number) => {
    setSolo(false);
    setActivo(((i % total) + total) % total);
  };
  const actual = DIA[activo] ?? DIA[0];
  const FLECHA =
    'flex size-11 items-center justify-center rounded-full border border-slate-200 bg-white text-[#0B1F3A] transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5FA8]';

  return (
    <section id="un-dia" className="scroll-mt-16 bg-[#F4F7FB] py-16 sm:py-24">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0F5FA8] sm:text-center">Un día</p>
        <h2 className="mt-3 text-[1.7rem] font-extrabold leading-[1.12] tracking-tight text-[#0B1F3A] sm:text-center sm:text-4xl lg:text-[2.75rem]">{DIA_TITULO}</h2>
        <p className="mt-4 text-[17px] sm:text-center sm:text-lg">{DIA_BAJADA}</p>

        <div ref={caja} className="mt-10 grid gap-6 lg:mt-14 lg:grid-cols-[220px_1fr] lg:gap-10">
          {/* Reloj y horas */}
          <div className="min-w-0">
            <div className="hidden lg:block">
              <p className="text-[76px] font-extrabold leading-none tracking-tighter tabular-nums text-[#0B1F3A]">{actual?.hora}</p>
              <p className="mt-2 min-h-[28px] text-lg font-semibold text-slate-500">{actual?.quien}</p>
            </div>
            <ol
              ref={horas}
              aria-label="Momentos del día"
              className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:mx-0 lg:mt-8 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:border-l lg:border-slate-300 lg:px-0 lg:pb-0"
            >
              {DIA.map((m, i) => {
                const es = i === activo;
                return (
                  <li key={m.hora} className="relative shrink-0">
                    <span
                      aria-hidden
                      className={`absolute -left-[5px] top-1/2 hidden size-2.5 -translate-y-1/2 rounded-full transition-colors lg:block ${
                        es ? 'bg-[#F07C1B] ring-4 ring-[#F07C1B]/25' : i < activo ? 'bg-[#0B1F3A]' : 'bg-slate-300'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => ir(i)}
                      aria-current={es ? 'step' : undefined}
                      className={`h-11 rounded-full px-4 text-[15px] tabular-nums transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5FA8] lg:flex lg:h-10 lg:w-full lg:items-center lg:gap-3 lg:rounded-lg lg:pl-5 lg:pr-3 lg:text-left lg:text-sm ${
                        es
                          ? 'bg-[#0B1F3A] font-bold text-white lg:bg-white lg:text-[#0B1F3A] lg:shadow-sm lg:ring-1 lg:ring-slate-200'
                          : 'border border-slate-200 bg-white font-semibold text-slate-600 hover:border-slate-300 hover:text-[#0B1F3A] lg:border-0 lg:bg-transparent lg:hover:bg-white/70'
                      }`}
                    >
                      {m.hora}
                      <span className={`hidden truncate font-normal lg:inline ${es ? 'text-slate-600' : 'text-slate-400'}`}>{m.quien}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* El momento elegido */}
          <div className="relative min-w-0 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_18px_44px_-26px_rgba(11,31,58,0.28)]">
            <div className="h-1 bg-slate-100" aria-hidden>
              {avanza && <div key={activo} className={`${d.avance} h-full bg-[#F07C1B]`} />}
            </div>
            <div
              key={activo}
              aria-live={solo ? 'off' : 'polite'}
              className={`${d.cambio} grid min-h-[470px] items-center gap-7 p-5 sm:p-8 md:grid-cols-[0.8fr_1.2fr] lg:min-h-[440px] lg:gap-8`}
            >
              <Texto i={activo} grande />
              <div className="flex justify-center">
                <Imagen i={activo} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 sm:px-8">
              <p className="text-sm font-semibold tabular-nums text-slate-500">
                {activo + 1} de {total}
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => ir(activo - 1)} className={FLECHA} aria-label="Momento anterior">
                  <ChevronLeft className="size-5" aria-hidden />
                </button>
                <button type="button" onClick={() => ir(activo + 1)} className={FLECHA} aria-label="Momento siguiente">
                  <ChevronRight className="size-5" aria-hidden />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Cierre y botón */}
        <div className={`${d.aparecer} mt-16 sm:mt-20 sm:text-center`}>
          <p className="text-[1.7rem] font-extrabold leading-tight tracking-tight text-[#0B1F3A] sm:mx-auto sm:max-w-2xl sm:text-4xl">{DIA_CIERRE}</p>
          <a
            href={whatsapp}
            data-cta="dia"
            className={`${d.brillo} mt-8 inline-flex h-[52px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-[#F07C1B] px-4 text-base font-bold text-white shadow-[0_12px_28px_-10px_rgba(240,124,27,0.75)] transition hover:-translate-y-0.5 hover:bg-[#D96B10] sm:h-14 sm:w-auto sm:px-7 sm:text-lg`}
          >
            <MessageCircle className="size-5" aria-hidden />
            Quiero saber dónde pierdo plata
          </a>
        </div>
      </div>
    </section>
  );
}
