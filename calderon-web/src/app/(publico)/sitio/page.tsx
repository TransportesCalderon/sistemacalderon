import type { Metadata } from 'next';
import Image from 'next/image';
import { CalendarDays, Check, Fuel, MessageCircle, Mic, TrendingUp, X } from 'lucide-react';
import { BarraWhatsapp } from '@/modules/sitio/barra-whatsapp';
import { Contador } from '@/modules/sitio/contador';
import d from '@/modules/sitio/detalles.module.css';
import { CierreViaje } from '@/modules/sitio/tarjetas';
import { UnDia } from '@/modules/sitio/un-dia';
import {
  AVISO_MANANA,
  CONTRA_GPS,
  CONVERSACIONES,
  CUENTA_COMBUSTIBLE,
  FRANJA,
  HOY_CON_IRIS,
  PASOS,
  PREGUNTAS_IRIS,
  URL_SISTEMA,
  linkWhatsapp,
} from '@/modules/sitio/contenido';
import s from './sitio.module.css';

/**
 * Página pública de IronTrack (irontrack.com.ar · el middleware la muestra en «/»).
 * Diseño y copy: documento «IronTrack · Página de ventas (diseño definitivo)». Todo el copy vive en contenido.ts.
 * Sin imágenes pesadas: el teléfono, la notificación y el cierre de viaje son HTML; la animación es solo CSS.
 * 15/12/2026: menú en el encabezado, apariciones al llegar con el scroll, «Un día» de a un momento y detalles de movimiento
 * (modules/sitio/detalles.module.css). El copy no cambió.
 */
export const metadata: Metadata = {
  title: { absolute: 'IronTrack · Tu transporte factura. La pregunta es cuánto te queda.' },
  description:
    'Combustible que se paga y no llega al motor, fletes por debajo del costo, plata de choferes que no se rinde. IronTrack te lo pone en números, viaje por viaje.',
  robots: { index: true, follow: true },
  openGraph: {
    title: 'Tu transporte factura. La pregunta es cuánto te queda.',
    description: 'IronTrack te pone en números, viaje por viaje, dónde pierde plata tu transporte.',
    images: ['/icono-512.png'],
    locale: 'es_AR',
    type: 'website',
  },
};

const CTA = 'Quiero saber dónde pierdo plata';
const BOTON =
  `${d.brillo} ` +
  'inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#F07C1B] font-bold text-white shadow-[0_10px_30px_-8px_rgba(240,124,27,0.6)] transition hover:-translate-y-0.5 hover:bg-[#D96B10] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F39A3D]';
const CONTENEDOR = 'mx-auto w-full max-w-6xl px-5 sm:px-8';
const ICONOS_FRANJA = [TrendingUp, CalendarDays, Fuel];
const MENU = [
  { a: '#combustible', texto: 'Combustible' },
  { a: '#un-dia', texto: 'Un día' },
  { a: '#iris', texto: 'Iris' },
  { a: '#como-empezamos', texto: 'Cómo empezamos' },
] as const;
const TARJETA_SUAVE = 'rounded-2xl border border-white/[0.12] bg-white/[0.03] transition duration-300 hover:-translate-y-1 hover:border-white/25 hover:bg-white/[0.05]';

function Telefono() {
  return (
    <div className={`${d.flotar} flex flex-col items-center gap-3`}>
      <div className="h-[460px] w-[280px] overflow-hidden rounded-t-[42px] bg-[#020711] p-[10px] pb-0 shadow-[-24px_40px_80px_-20px_rgba(0,0,0,0.7)] ring-1 ring-white/10 sm:h-[600px] sm:w-[300px] sm:rounded-[44px] sm:pb-[10px]">
        <div className="flex h-full flex-col overflow-hidden rounded-t-[32px] bg-[#F5F7FA] sm:rounded-[34px]">
          <div className="flex items-center gap-2.5 border-b border-slate-200 bg-white px-4 pb-3 pt-5">
            <div className="flex size-9 items-center justify-center rounded-full bg-[#0F5FA8] text-sm font-bold text-white">I</div>
            <div className="leading-tight">
              <p className="text-[15px] font-bold text-[#0B1F3A]">Iris</p>
              <p className="flex items-center gap-1.5 text-xs text-emerald-700">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                en línea
              </p>
            </div>
          </div>
          <div className="relative flex-1 text-[13.5px] leading-[1.45]">
            {CONVERSACIONES.map((c) => (
              <div key={c.pregunta} className={s.conv}>
                <p className={`${s.pregunta} max-w-[82%] self-end rounded-2xl rounded-br-md bg-[#DCEBFA] px-3 py-2.5 text-[#0B1F3A]`}>{c.pregunta}</p>
                <p className={`${s.leyendo} self-start rounded-2xl border border-slate-200 bg-white px-3 py-2 text-[11.5px] text-slate-500`}>
                  Iris está leyendo tus datos…
                  <span className={s.punto} />
                  <span className={s.punto} />
                  <span className={s.punto} />
                </p>
                <p className={`${s.respuesta} max-w-[90%] self-start rounded-2xl rounded-bl-md border border-slate-200 bg-white px-3 py-2.5 text-slate-800`}>
                  {c.antes}
                  <strong className={`${s.clave} px-0.5 text-[#C2570C]`}>{c.clave}</strong>
                  {c.despues}
                </p>
              </div>
            ))}
          </div>
          <div className="mx-3 mb-4 hidden h-11 items-center justify-between rounded-full border border-slate-200 bg-white px-4 text-[13px] text-slate-400 sm:flex">
            Preguntale a Iris…
            <Mic className="size-4 text-[#0F5FA8]" aria-hidden />
          </div>
        </div>
      </div>
      <p className="text-xs text-slate-300">Conversación de ejemplo</p>
    </div>
  );
}

export default function SitioPage() {
  const whatsapp = linkWhatsapp();

  return (
    <div className="min-h-screen bg-[#0B1628] text-white antialiased [color-scheme:dark] selection:bg-[#F07C1B]/40">
      {/* Encabezado */}
      <header className="sticky top-0 z-30 border-b border-white/[0.10] bg-[#0B1628]/80 backdrop-blur-md">
        <div className={`${CONTENEDOR} flex h-14 items-center justify-between sm:h-16`}>
          <a href="#inicio" className="flex items-center gap-2.5" aria-label="IronTrack, inicio">
            <Image src="/icono-192.png" alt="" width={32} height={32} className="size-8" priority />
            <span className="text-lg font-extrabold tracking-tight">
              Iron<span className="text-[#F07C1B]">Track</span>
            </span>
          </a>
          <nav aria-label="Secciones" className="hidden items-center gap-1 md:flex">
            {MENU.map((m) => (
              <a key={m.a} href={m.a} className="rounded-lg px-3 py-2 text-sm text-slate-200 transition hover:bg-white/[0.06] hover:text-white">
                {m.texto}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-1 sm:gap-3">
            <a href={`${URL_SISTEMA}/login`} className="rounded-lg px-2 py-3 text-sm text-slate-200 hover:text-white">
              Ingresar
            </a>
            <a
              href={whatsapp}
              className="hidden h-10 items-center gap-2 rounded-lg bg-[#F07C1B] px-4 text-sm font-bold text-white transition hover:bg-[#D96B10] md:inline-flex"
            >
              <MessageCircle className="size-4" aria-hidden />
              Pedir demo
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* 1 · Portada */}
        <section id="inicio" className="relative overflow-hidden">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-40 -top-40 size-[640px] rounded-full bg-[radial-gradient(closest-side,rgba(240,124,27,0.16),transparent)]"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -left-60 top-40 size-[560px] rounded-full bg-[radial-gradient(closest-side,rgba(76,155,232,0.12),transparent)]"
          />
          <div aria-hidden className={`${d.cuadricula} pointer-events-none absolute inset-0`} />
          <div className={`${CONTENEDOR} relative grid items-center gap-12 pt-10 sm:pt-16 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:py-24`}>
            <div className={s.entrar}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-200 sm:text-xs">
                Para dueños y gerentes de empresas de transporte
              </p>
              <h1 className="mt-4 text-[2.35rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-[3.6rem]">
                Tu transporte factura. La pregunta es <span className="bg-[linear-gradient(100deg,#F39A3D,#F07C1B)] bg-clip-text text-transparent">cuánto te queda.</span>
              </h1>
              <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-slate-100 sm:text-lg">
                Combustible que se paga y no llega al motor. Fletes aceptados por debajo del costo. Plata entregada a choferes que nunca se
                rinde. Ninguna de esas pérdidas aparece en la factura: IronTrack te las pone en números, viaje por viaje, antes de que cierre
                el mes.
              </p>
              <a href={whatsapp} data-cta="portada" className={`${BOTON} mt-8 h-[52px] w-full whitespace-nowrap px-4 text-base sm:h-14 sm:w-auto sm:px-7 sm:text-lg`}>
                <MessageCircle className="size-5" aria-hidden />
                {CTA}
              </a>
              <p className="mt-3 max-w-md text-[13px] leading-relaxed text-slate-300 sm:text-sm">
                30 minutos por videollamada. Te mostramos las tres pérdidas más comunes de una transportista y cómo se ven con tus viajes. Sin
                compromiso.
              </p>
            </div>
            <div className="flex justify-center lg:justify-end">
              <Telefono />
            </div>
          </div>

          {/* Franja y prueba de origen */}
          <div className={`${CONTENEDOR} relative pb-12 pt-8 sm:pb-16`}>
            <div className="border-t border-white/[0.12] pt-8">
              <ul className="grid gap-3 sm:grid-cols-3">
                {FRANJA.map((t, i) => {
                  const Icono = ICONOS_FRANJA[i] ?? TrendingUp;
                  return (
                    <li key={t} className={`${TARJETA_SUAVE} flex items-center gap-3 px-4 py-3.5 text-[15px] font-semibold sm:text-base`}>
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#F07C1B]/15">
                        <Icono className="size-[18px] text-[#F39A3D]" aria-hidden />
                      </span>
                      {t}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-6 flex items-start gap-2.5 text-[13px] leading-relaxed text-slate-300 sm:items-center sm:text-sm">
                <span aria-hidden className="mt-1 flex shrink-0 gap-1 sm:mt-0">
                  <span className="h-3 w-[18px] rounded-[2px] bg-[linear-gradient(#74ACDF_33%,#fff_33%_66%,#74ACDF_66%)]" />
                  <span className="h-3 w-[18px] rounded-[2px] bg-[linear-gradient(#fff_50%,#D52B1E_50%)]" />
                  <span className="h-3 w-[18px] rounded-[2px] bg-[linear-gradient(#D52B1E_33%,#fff_33%_66%,#0038A8_66%)]" />
                </span>
                Hecho por quienes conocen de tecnología y transporte
              </p>
            </div>
          </div>
        </section>

        {/* 2 · Hoy contra con Iris */}
        <section className="border-t border-white/[0.10] bg-[#102038] py-16 sm:py-24">
          <div className={`${CONTENEDOR} max-w-5xl`}>
            <h2 className="text-center text-[1.75rem] font-extrabold leading-tight tracking-tight sm:text-4xl">
              Tu día hoy contra tu día con Iris
            </h2>
            <div className={`${d.aparecer} mt-10 hidden grid-cols-2 overflow-hidden rounded-3xl border border-white/[0.12] md:grid`}>
              <p className="px-7 pb-3 pt-6 text-xs font-bold uppercase tracking-[0.12em] text-slate-400">Hoy</p>
              <p className="bg-[#0F5FA8]/[0.16] px-7 pb-3 pt-6 text-xs font-bold uppercase tracking-[0.12em] text-[#6FB1F2]">Con Iris</p>
              {HOY_CON_IRIS.map((f) => (
                <div key={f.hoy} className="contents">
                  <p className="flex gap-3 border-t border-white/[0.10] px-7 py-5 text-lg leading-snug text-slate-400">
                    <X className="mt-1 size-5 shrink-0 text-slate-500" aria-hidden />
                    {f.hoy}
                  </p>
                  <p className="flex gap-3 border-t border-white/[0.10] bg-[#0F5FA8]/[0.16] px-7 py-5 text-lg font-semibold leading-snug">
                    <Check className="mt-1 size-5 shrink-0 text-[#6FB1F2]" aria-hidden />
                    {f.conIris}
                  </p>
                </div>
              ))}
            </div>
            <ul className="mt-8 flex flex-col gap-3 md:hidden">
              {HOY_CON_IRIS.map((f) => (
                <li key={f.hoy} className="rounded-2xl border border-white/[0.12] bg-white/[0.02] p-4">
                  <p className="text-[15px] leading-snug text-slate-400 line-through decoration-slate-500">{f.hoy}</p>
                  <p className="mt-2.5 flex gap-2 text-[17px] font-semibold leading-snug">
                    <span className="text-[#6FB1F2]" aria-hidden>
                      →
                    </span>
                    {f.conIris}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 3 · Combustible */}
        <section id="combustible" className="scroll-mt-16 border-t border-white/[0.10] pt-16 sm:pt-28">
          <div className={CONTENEDOR}>
            <h2 className="max-w-3xl text-[1.9rem] font-extrabold leading-[1.1] tracking-tight sm:text-5xl">Estás pagando combustible que nadie usó.</h2>
            <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-slate-100 sm:text-xl">
              No hace falta que nadie robe para perder plata. Alcanza con una carga mal anotada, un tanque que baja de noche con el camión parado
              o un ticket que nadie cruza con el motor. Cada uno es poco. Todos juntos, cada mes, son un camión entero.
            </p>

            <div className={`${d.aparecer} mt-12 grid gap-10 sm:mt-16 lg:grid-cols-[1.15fr_1fr] lg:gap-14`}>
              <div>
                <p className="mb-4 text-lg font-bold sm:text-xl">Hacé la cuenta con tu flota:</p>
                <div className="overflow-hidden rounded-2xl border border-white/10">
                  <div className="hidden grid-cols-[2fr_1fr_1fr] bg-white/[0.04] text-xs text-slate-200 sm:grid">
                    <span className="px-5 py-3" />
                    <span className="px-5 py-3 text-right">Por camión, por mes</span>
                    <span className="px-5 py-3 text-right">Con 20 camiones</span>
                  </div>
                  {CUENTA_COMBUSTIBLE.map((f) => (
                    <div
                      key={f.concepto}
                      className={`grid grid-cols-2 gap-y-1 border-t border-white/[0.12] px-4 py-4 first:border-t-0 sm:grid-cols-[2fr_1fr_1fr] sm:px-0 sm:py-0 sm:first:border-t ${
                        f.perdida ? 'bg-[#F07C1B]/[0.14]' : ''
                      }`}
                    >
                      <span className={`col-span-2 text-sm sm:col-span-1 sm:px-5 sm:py-4 sm:text-base ${f.perdida ? 'font-semibold text-[#FFC48F]' : 'text-slate-100'}`}>
                        {f.concepto}
                      </span>
                      <span className={`sm:px-5 sm:py-4 sm:text-right ${f.perdida ? 'text-xl font-extrabold text-[#F39A3D]' : 'font-semibold'}`}>
                        <span className="mr-1.5 text-xs font-normal text-slate-300 sm:hidden">Por camión</span>
                        {f.porCamion}
                      </span>
                      <span className={`text-right sm:px-5 sm:py-4 ${f.perdida ? 'text-xl font-extrabold text-[#F39A3D]' : 'font-semibold'}`}>
                        <span className="mr-1.5 text-xs font-normal text-slate-300 sm:hidden">20 camiones</span>
                        {f.flota}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Antes y después */}
              <div className="flex flex-col justify-center gap-7">
                <div>
                  <p className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-slate-300">Hoy</p>
                  <div className="flex h-9 overflow-hidden rounded-lg bg-white/10 sm:h-10">
                    <div className={`${d.crecer} flex-[95] bg-white/[0.07]`} />
                    <div className="min-w-6 flex-[5] bg-[repeating-linear-gradient(135deg,#F07C1B_0_6px,#C2570C_6px_12px)]" />
                  </div>
                  <p className="mt-2.5 text-right text-sm font-semibold text-[#FFC48F] sm:text-[15px]">175 L · a fin de mes</p>
                </div>
                <div>
                  <p className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-slate-300">Con IronTrack</p>
                  <div className="flex h-9 overflow-hidden rounded-lg bg-white/10 sm:h-10">
                    <div className={`${d.crecer} flex-[95] bg-white/[0.07]`} />
                    <div className="flex min-w-6 flex-[5] gap-0.5">
                      <span className="flex-1 bg-[#4C9BE8]" />
                      <span className="flex-1 bg-[#4C9BE8]" />
                      <span className="flex-1 bg-[#4C9BE8]" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="text-xs text-slate-300">viaje · cuánto · a cargo de quién</span>
                    <span className="text-sm font-semibold text-[#9CC8F2] sm:text-[15px]">175 L · la semana en que pasó</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Cifra */}
            <div className="flex min-h-[70vh] flex-col items-center justify-center py-20 text-center sm:min-h-0 sm:py-32">
              <Contador hasta={40000} className="text-[3.75rem] font-extrabold leading-none tracking-tighter text-[#F07C1B] sm:text-8xl" />
              <p className="mt-2 text-xl font-semibold sm:text-2xl">litros por año</p>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-200 sm:text-lg">
                3.500 litros por mes son más de 40.000 por año. Plata que hoy figura como «gasto de combustible» y que nadie puede explicar.
              </p>
            </div>
          </div>

          {/* La salida */}
          <div className="border-t border-white/[0.10] bg-[#13253F] py-16 sm:py-24">
            <div className={`${d.aparecer} ${CONTENEDOR} grid items-center gap-12 lg:grid-cols-2 lg:gap-16`}>
              <div>
                <p className="text-lg leading-relaxed text-slate-100 sm:text-xl">
                  <strong className="text-white">Con IronTrack, cada viaje se cierra litro por litro.</strong> Lo que se cargó contra lo que
                  consumió el motor. Si falta, sabés cuánto, en qué viaje y a cargo de quién, la semana en que pasó y no a fin de mes. Y lo
                  recuperás.
                </p>
                <blockquote className="mt-7 border-l-4 border-[#F07C1B] pl-5 text-lg font-semibold sm:text-xl">
                  Cuánto perdés vos no lo sabemos. Te lo mostramos en la demo.
                </blockquote>
                <a href={whatsapp} data-cta="combustible" className={`${BOTON} mt-8 h-[52px] w-full whitespace-nowrap px-4 text-[15px] sm:w-auto sm:px-7 sm:text-[17px]`}>
                  Quiero saber cuánto combustible pierdo
                </a>
              </div>

              <CierreViaje />
            </div>
          </div>
        </section>

        {/* 3c · Un día con IronTrack */}
        <UnDia whatsapp={whatsapp} />

        {/* 4 · Preguntas de Iris */}
        <section id="iris" className="scroll-mt-16 border-t border-white/[0.10] py-16 sm:py-24">
          <div className={CONTENEDOR}>
            <h2 className="text-[1.75rem] font-extrabold leading-tight tracking-tight sm:text-center sm:text-4xl">
              Las preguntas que te hacés todas las semanas
            </h2>
          </div>
          <ul className="mx-auto mt-8 flex max-w-6xl snap-x snap-mandatory gap-3.5 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:mt-12 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-8 lg:grid-cols-3">
            {PREGUNTAS_IRIS.map((p) => (
              <li
                key={p.pregunta}
                className={`${TARJETA_SUAVE} ${d.aparecer} flex w-[78%] shrink-0 snap-start flex-col gap-4 p-5 sm:w-auto sm:p-6`}
              >
                <p className="text-lg font-bold leading-snug sm:text-xl">{p.pregunta}</p>
                <p className="rounded-2xl rounded-tl-md bg-[#0F5FA8]/20 px-4 py-3 text-[14.5px] leading-relaxed text-slate-200">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#6FB1F2]">Iris</span>
                  {p.respuesta}
                </p>
              </li>
            ))}
          </ul>
          <div className={CONTENEDOR}>
            <p className="mt-8 text-base sm:mt-10 sm:text-center sm:text-lg">
              <a href={whatsapp} className="font-semibold text-[#6FB1F2] underline-offset-4 hover:underline">
                ¿Tenés otra pregunta? Hacésela a Iris en la demo →
              </a>
            </p>
          </div>
        </section>

        {/* 5 · Iris te avisa */}
        <section className="border-t border-white/[0.10] bg-[#102038] py-16 sm:py-24">
          <div className={`${d.aparecer} ${CONTENEDOR} grid max-w-5xl items-center gap-10 md:grid-cols-2 md:gap-16`}>
            <div className="md:order-2">
              <h2 className="text-[1.75rem] font-extrabold leading-tight tracking-tight sm:text-4xl">Iris te avisa antes de que preguntes</h2>
              <p className="mt-4 text-[17px] leading-relaxed text-slate-200 sm:text-xl">Cada mañana, lo que tenés que decidir hoy. Si no hay nada, no molesta.</p>
            </div>
            <div className="md:flex md:justify-center">
              <div className="md:w-[300px] md:rounded-[40px] md:bg-[linear-gradient(160deg,#1B3A63,#0B1F3A)] md:px-4 md:pb-28 md:pt-12 md:ring-1 md:ring-white/10">
                <p className="hidden text-center text-6xl font-light tracking-tight md:block">7:35</p>
                <p className="mb-8 hidden text-center text-sm text-slate-100 md:block">martes</p>
                <div className="rounded-2xl bg-white/95 px-4 py-3 text-[15px] leading-snug text-slate-800 shadow-xl md:text-sm">
                  <div className="mb-1 flex justify-between text-xs text-slate-500">
                    <span className="font-bold text-[#0B1F3A]">Iris · IronTrack</span>
                    <span>7:35</span>
                  </div>
                  {AVISO_MANANA}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6 · Contra el GPS */}
        <section className="border-t border-white/[0.10] py-16 sm:py-28">
          <div className={CONTENEDOR}>
            <h2 className="mx-auto max-w-4xl text-[1.85rem] font-extrabold leading-[1.12] tracking-tight sm:text-center sm:text-5xl">
              Tu GPS te dice dónde está el camión. No te dice cuánto te costó que esté ahí.
            </h2>
            <div className="mx-auto mt-8 max-w-2xl space-y-4 text-base leading-relaxed text-slate-100 sm:mt-12 sm:text-lg">
              <p>
                Sabés que salió de Mendoza, que cruzó el paso y que llegó a San Antonio. Lo que no sabés es si ese viaje te dejó plata, cuántos
                litros quemó de más ni si el flete cubría los costos. Esa es la diferencia entre ver tu flota y ganar plata con ella.
              </p>
              <p>
                No tenés que cambiar el GPS. IronTrack usa lo que ya mide y le agrega lo que falta: cuánto ganaste en cada viaje y dónde se fue
                la diferencia.
              </p>
            </div>

            {/* Compu: tabla */}
            <div className={`${d.aparecer} mt-14 hidden overflow-hidden rounded-2xl border border-white/10 text-[15px] leading-snug lg:grid lg:grid-cols-[0.8fr_1fr_1.2fr_1.4fr]`}>
              {['En vez de', 'Lo que hace bien', 'Lo que no hace'].map((t) => (
                <span key={t} className="bg-white/[0.04] px-5 py-3.5 text-xs font-bold text-slate-200">
                  {t}
                </span>
              ))}
              <span className="bg-emerald-500/10 px-5 py-3.5 text-xs font-bold text-emerald-300">Lo que te queda con IronTrack</span>
              {CONTRA_GPS.map((f) => (
                <div key={f.enVezDe} className="contents">
                  <span className="border-t border-white/[0.12] px-5 py-5 font-bold">{f.enVezDe}</span>
                  <span className="border-t border-white/[0.12] px-5 py-5 text-slate-200">{f.haceBien}</span>
                  <span className="border-t border-white/[0.12] px-5 py-5 text-slate-200">{f.noHace}</span>
                  <span className="border-t border-white/[0.12] bg-emerald-500/[0.06] px-5 py-5 font-semibold text-emerald-100">{f.teQueda}</span>
                </div>
              ))}
            </div>

            {/* Teléfono y tablet: tarjetas */}
            <ul className="mt-10 grid gap-3 md:grid-cols-2 lg:hidden">
              {CONTRA_GPS.map((f) => (
                <li key={f.enVezDe}>
                  <details className="group h-full rounded-2xl border border-white/[0.12] bg-white/[0.02] p-4">
                    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                      <span className="block text-xs text-slate-300">En vez de {f.enVezDe.charAt(0).toLowerCase() + f.enVezDe.slice(1)}</span>
                      <span className="mt-1.5 block text-[15px] font-semibold leading-snug text-emerald-100">{f.teQueda}</span>
                      <span className="mt-2 block text-xs text-[#6FB1F2] group-open:hidden">Ver la comparación</span>
                    </summary>
                    <p className="mt-3 text-sm leading-relaxed text-slate-200">
                      <b className="text-slate-100">Lo que hace bien:</b> {f.haceBien}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-slate-200">
                      <b className="text-slate-100">Lo que no hace:</b> {f.noHace}
                    </p>
                  </details>
                </li>
              ))}
            </ul>

            <p className="mt-12 text-xl font-bold leading-snug sm:text-center sm:text-2xl">Lo que ya tenés te dice qué pasó. IronTrack te dice qué hacer.</p>
          </div>
        </section>

        {/* 7 · Cómo empezamos */}
        <section id="como-empezamos" className="scroll-mt-16 border-t border-white/[0.10] bg-[#102038] pb-28 pt-16 sm:pb-24 sm:pt-24">
          <div className={`${CONTENEDOR} max-w-5xl`}>
            <h2 className="text-[1.75rem] font-extrabold tracking-tight sm:text-center sm:text-4xl">Cómo empezamos</h2>
            <ol className="mt-10 grid gap-4 sm:mt-14 md:grid-cols-3 md:gap-5">
              {PASOS.map((p, i) => (
                <li key={p.titulo} className={`${TARJETA_SUAVE} ${d.aparecer} flex gap-4 p-5 md:flex-col md:gap-3 md:p-6`}>
                  <span className="text-4xl font-extrabold leading-none text-[#F07C1B] md:text-5xl">{i + 1}</span>
                  <div>
                    <p className="text-lg font-bold sm:text-xl">{p.titulo}</p>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-slate-200 sm:text-base">{p.texto}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-20 sm:mt-28 sm:text-center">
              <p className="text-[1.75rem] font-extrabold leading-tight tracking-tight sm:mx-auto sm:max-w-2xl sm:text-4xl">
                Cada mes sin medirlo es un mes que ya pagaste.
              </p>
              <a href={whatsapp} data-cta="cierre" className={`${BOTON} mt-8 h-[60px] w-full whitespace-nowrap px-4 text-[17px] sm:h-16 sm:w-auto sm:px-10 sm:text-xl`}>
                <MessageCircle className="size-5" aria-hidden />
                Pedir mi demo de 30 minutos
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* 8 · Pie */}
      <footer className="border-t border-white/[0.10] bg-[#081222] pb-24 md:pb-0">
        <div className={`${CONTENEDOR} flex flex-col gap-3 py-8 text-sm text-slate-300 sm:flex-row sm:items-center sm:justify-between`}>
          <span>IronTrack · Gestión de flotas</span>
          <a href={`${URL_SISTEMA}/login`} className="text-slate-100 hover:text-white">
            Ingresar al sistema
          </a>
          <span>© {new Date().getFullYear()}</span>
        </div>
      </footer>

      <BarraWhatsapp href={whatsapp} texto={CTA} />
    </div>
  );
}
