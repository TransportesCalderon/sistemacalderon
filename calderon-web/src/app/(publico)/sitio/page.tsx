import type { Metadata } from 'next';
import Image from 'next/image';
import localFont from 'next/font/local';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  ClipboardX,
  Fuel,
  Gauge,
  MapPin,
  MessageCircle,
  Mic,
  MoonStar,
  Plug,
  Radio,
  ReceiptText,
  Satellite,
  Send,
  TrendingUp,
  X,
} from 'lucide-react';
import { BarraWhatsapp } from '@/modules/sitio/barra-whatsapp';
import { Contador } from '@/modules/sitio/contador';
import d from '@/modules/sitio/detalles.module.css';
import { Cordillera, Escena } from '@/modules/sitio/escena';
import { CierreViaje } from '@/modules/sitio/tarjetas';
import { UnDia } from '@/modules/sitio/un-dia';
import { VideoPorDentro } from '@/modules/sitio/video-por-dentro';
import { SimboloTelematics } from '@/modules/sitio/simbolo-telematics';
import { ICONOS } from '@/modules/sitio/iconos-soluciones';
import { SOLUCIONES } from '@/modules/sitio/soluciones';
import {
  AVISO_MANANA,
  CONTRA_GPS,
  CONVERSACIONES,
  CUENTA_COMBUSTIBLE,
  FRANJA,
  HOY_CON_IRIS,
  PASOS,
  PREGUNTAS_IRIS,
  TELEMATICA_BAJADA,
  TELEMATICA_OPCIONES,
  TELEMATICA_TITULO,
  TELEMATICS_BENEFICIOS,
  TELEMATICS_SECCION,
  MENSAJE_TELEMATICS,
  URL_SISTEMA,
  URL_TELEMATICS,
  linkWhatsapp,
} from '@/modules/sitio/contenido';
import s from './sitio.module.css';

/**
 * Página pública de IronTrack (irontrack.com.ar · el middleware la muestra en «/»).
 * 15/12/2026 · Rediseño en claro (referencia: páginas de software de flotas): base blanca, azul noche solo en la cifra
 * de combustible y en el cierre, naranja solo en botones y pérdidas. Menos párrafos: cada sección es un título, una frase
 * y algo para mirar. Sin fotos: la portada lleva una ilustración (modules/sitio/escena.tsx).
 * El titular, el subtítulo y los botones a WhatsApp no cambiaron. El copy vive en contenido.ts.
 */
export const metadata: Metadata = {
  title: { absolute: 'IronTrack · Tu transporte factura. La pregunta es cuánto te queda.' },
  description:
    'Combustible que se paga y no llega al motor, fletes por debajo del costo, anticipos de viaje sin rendir. IronTrack te muestra esas pérdidas en números, viaje por viaje.',
  robots: { index: true, follow: true },
  openGraph: {
    title: 'Tu transporte factura. La pregunta es cuánto te queda.',
    description: 'IronTrack te pone en números, viaje por viaje, dónde pierde plata tu transporte.',
    images: ['/icono-512.png'],
    locale: 'es_AR',
    type: 'website',
  },
};

const fuente = localFont({ src: './plus-jakarta-sans.woff2', display: 'swap', weight: '200 800' });

const CTA = 'Quiero ver cuánto me queda';
const BOTON =
  `${d.brillo} ` +
  'inline-flex items-center justify-center gap-2.5 rounded-full bg-[#F07C1B] font-bold text-white shadow-[0_12px_28px_-10px_rgba(240,124,27,0.75)] transition hover:-translate-y-0.5 hover:bg-[#D96B10] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0F5FA8]';
const CONTENEDOR = 'mx-auto w-full max-w-6xl px-5 sm:px-8';
const ETIQUETA = 'text-xs font-bold uppercase tracking-[0.14em] text-[#0F5FA8]';
const TITULO = 'text-[1.7rem] font-extrabold leading-[1.12] tracking-tight text-[#0B1F3A] sm:text-4xl lg:text-[2.75rem]';
const TARJETA = 'rounded-3xl border border-slate-200/80 bg-white shadow-[0_18px_44px_-26px_rgba(11,31,58,0.28)]';
const ICONOS_FRANJA = [TrendingUp, CalendarDays, Fuel];
const MENU = [
  { a: '#video', texto: 'Video' },
  { a: '#combustible', texto: 'Combustible' },
  { a: '#un-dia', texto: 'Un día' },
  { a: '#iris', texto: 'Iris' },
  { a: '#telematics', texto: 'Equipos GPS' },
  { a: '#como-empezamos', texto: 'Cómo empezamos' },
] as const;
const ICONOS_TELEMATICS = [MapPin, Gauge, Send, Plug];
/** Las tres fugas del párrafo de combustible, una por tarjeta (las mismas palabras, sin párrafo). */
const FUGAS = [
  { Icono: ClipboardX, texto: 'Una carga anotada de apuro' },
  { Icono: MoonStar, texto: 'Un ralentí largo que no se midió' },
  { Icono: ReceiptText, texto: 'Un ticket que no se compara con el consumo del motor' },
] as const;

function Telefono() {
  return (
    <div className="h-[430px] w-[250px] rounded-[40px] bg-[#0B1F3A] p-[9px] shadow-[0_40px_70px_-30px_rgba(11,31,58,0.65)] ring-1 ring-black/5 sm:h-[500px] sm:w-[280px] sm:rounded-[44px]">
      <div className="flex h-full flex-col overflow-hidden rounded-[32px] bg-[#F4F7FB] sm:rounded-[36px]">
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
        <div className="relative flex-1 text-[13px] leading-[1.45]">
          {CONVERSACIONES.map((c) => (
            <div key={c.pregunta} className={s.conv}>
              <p className={`${s.pregunta} max-w-[84%] self-end rounded-2xl rounded-br-md bg-[#0F5FA8] px-3 py-2.5 text-white`}>{c.pregunta}</p>
              <p className={`${s.leyendo} self-start rounded-2xl border border-slate-200 bg-white px-3 py-2 text-[11.5px] text-slate-500`}>
                Iris está leyendo tus datos…
                <span className={s.punto} />
                <span className={s.punto} />
                <span className={s.punto} />
              </p>
              <p className={`${s.respuesta} max-w-[92%] self-start rounded-2xl rounded-bl-md border border-slate-200 bg-white px-3 py-2.5 text-slate-800`}>
                {c.antes}
                <strong className={`${s.clave} px-0.5 text-[#C2570C]`}>{c.clave}</strong>
                {c.despues}
              </p>
            </div>
          ))}
        </div>
        <div className="mx-3 mb-3.5 flex h-10 items-center justify-between rounded-full border border-slate-200 bg-white px-4 text-[13px] text-slate-400">
          Preguntale a Iris…
          <Mic className="size-4 text-[#0F5FA8]" aria-hidden />
        </div>
      </div>
    </div>
  );
}

export default function SitioPage() {
  const whatsapp = linkWhatsapp();
  const whatsappTelematics = linkWhatsapp(MENSAJE_TELEMATICS);

  return (
    <div className={`${fuente.className} min-h-screen bg-white text-slate-600 antialiased [color-scheme:light] selection:bg-[#F07C1B]/25`}>
      {/* Encabezado */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
        <div className={`${CONTENEDOR} flex h-14 items-center justify-between sm:h-[68px]`}>
          <a href="#inicio" className="flex items-center gap-2.5" aria-label="IronTrack, inicio">
            <Image src="/icono-192.png" alt="" width={34} height={34} className="size-[34px]" priority />
            <span className="text-xl font-extrabold tracking-tight text-[#0B1F3A]">
              Iron<span className="text-[#F07C1B]">Track</span>
            </span>
          </a>
          <nav aria-label="Secciones" className="hidden items-center gap-0.5 xl:flex">
            {MENU.map((m) => (
              <a key={m.a} href={m.a} className="whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-[#0B1F3A]">
                {m.texto}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-1 sm:gap-3">
            <a
              href={URL_TELEMATICS}
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-3 text-sm font-semibold text-slate-600 hover:text-[#0B1F3A] sm:px-3"
            >
              <SimboloTelematics className="size-[18px] text-[#0B1F3A]" />
              Telematics
            </a>
            <a href={`${URL_SISTEMA}/login`} className="rounded-full px-3 py-3 text-sm font-semibold text-slate-600 hover:text-[#0B1F3A]">
              Ingresar
            </a>
            <a
              href={whatsapp}
              className="hidden h-10 items-center gap-2 rounded-full bg-[#0B1F3A] px-5 text-sm font-bold text-white transition hover:bg-[#15335C] md:inline-flex"
            >
              <MessageCircle className="size-4" aria-hidden />
              Pedir demo
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* 1 · Portada */}
        <section id="inicio" className="relative overflow-hidden bg-[linear-gradient(180deg,#F1F6FC_0%,#FFFFFF_78%)]">
          <div className={`${CONTENEDOR} grid items-center gap-10 pb-12 pt-9 sm:pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14 lg:pb-20 lg:pt-20`}>
            <div className={s.entrar}>
              <p className={`${ETIQUETA} inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[11px] shadow-sm ring-1 ring-slate-200 sm:text-xs`}>
                <span className="size-1.5 rounded-full bg-[#F07C1B]" aria-hidden />
                Para empresas de transporte
              </p>
              <h1 className="mt-5 text-[2.3rem] font-extrabold leading-[1.04] tracking-tight text-[#0B1F3A] sm:text-5xl lg:text-[3.7rem]">
                Tu transporte factura. La pregunta es <span className="text-[#F07C1B]">cuánto te queda.</span>
              </h1>
              <p className="mt-5 max-w-xl text-[17px] leading-relaxed sm:text-lg">
                Combustible que pagás y no llega al motor. Fletes que no cubren su costo. Anticipos de viaje sin rendir. Esas pérdidas no
                aparecen en la factura: IronTrack te las muestra en números, viaje por viaje, antes de que cierre el mes.
              </p>
              <a href={whatsapp} data-cta="portada" className={`${BOTON} mt-8 h-14 w-full whitespace-nowrap px-5 text-base sm:w-auto sm:px-8 sm:text-lg`}>
                <MessageCircle className="size-5" aria-hidden />
                {CTA}
              </a>
              <p className="mt-3.5 text-sm text-slate-500">Demo de 30 minutos por videollamada. Sin compromiso.</p>
              <a
                href="#telematics"
                className="group mt-6 flex max-w-xl items-center gap-3 rounded-2xl bg-[#0B1F3A] px-4 py-3 text-sm text-white shadow-[0_14px_30px_-18px_rgba(11,31,58,0.7)] transition hover:bg-[#15335C]"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <SimboloTelematics className="size-6 text-white" />
                </span>
                <span className="font-semibold leading-snug">{TELEMATICS_SECCION.aviso}</span>
                <ArrowRight className="ml-auto size-4 shrink-0 transition group-hover:translate-x-0.5" aria-hidden />
              </a>
            </div>

            {/* Ilustración + teléfono de Iris */}
            <div className="relative mx-auto w-full max-w-[520px] sm:pb-10">
              <div className="overflow-hidden rounded-[32px] shadow-[0_30px_60px_-34px_rgba(11,31,58,0.5)] ring-1 ring-slate-200">
                <Escena className="block h-[230px] w-full sm:h-[500px]" />
              </div>
              <div className={`${d.flotar} relative z-10 -mt-10 flex justify-center sm:absolute sm:-bottom-8 sm:-right-3 sm:mt-0`}>
                <Telefono />
              </div>
              <div className="absolute left-3 top-3 hidden max-w-[200px] rounded-2xl bg-white/95 px-3.5 py-3 text-[13px] leading-snug text-slate-700 shadow-lg ring-1 ring-slate-200 sm:left-5 sm:top-5 sm:block">
                <span className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-[#0B1F3A]">
                  <Bell className="size-3.5 text-[#F07C1B]" aria-hidden />
                  Iris · 7:35
                </span>
                {AVISO_MANANA}
              </div>
              <p className="mt-3 text-center text-xs text-slate-400 sm:absolute sm:bottom-2 sm:left-2 sm:mt-0">Ilustración y conversación de ejemplo</p>
            </div>
          </div>

          {/* Franja */}
          <div className={`${CONTENEDOR} pb-14 sm:pb-20`}>
            <ul className="grid gap-3 sm:grid-cols-3 sm:gap-4">
              {FRANJA.map((t, i) => {
                const Icono = ICONOS_FRANJA[i] ?? TrendingUp;
                return (
                  <li key={t} className={`${TARJETA} flex items-center gap-3.5 px-5 py-4 text-[15px] font-bold text-[#0B1F3A] sm:text-base`}>
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF1E3]">
                      <Icono className="size-5 text-[#D96B10]" aria-hidden />
                    </span>
                    {t}
                  </li>
                );
              })}
            </ul>
            <p className="mt-6 flex items-center justify-center gap-2.5 text-center text-[13px] text-slate-500 sm:text-sm">
              Desarrollado por un equipo de transporte y tecnología · Argentina, Chile y Paraguay
            </p>
          </div>
        </section>

        {/* 1b · Video «IronTrack por dentro» (16/12/2026): 77 s con voz en off. No arranca solo y no se descarga hasta que
            tocan play (preload="none"), así no gasta datos del visitante ni transferencia de Vercel. Subtítulos en el .vtt. */}
        <section id="video" className="scroll-mt-16 pb-16 sm:pb-24">
          <div className={`${CONTENEDOR} max-w-5xl`}>
            <p className={`${ETIQUETA} sm:text-center`}>En poco más de un minuto</p>
            <h2 className={`${TITULO} mt-3 sm:text-center`}>Mirá IronTrack por dentro</h2>
            <div className={`${d.aparecer} mt-8 overflow-hidden rounded-[28px] bg-[#0B1F3A] shadow-[0_30px_60px_-34px_rgba(11,31,58,0.5)] ring-1 ring-slate-200 sm:mt-10`}>
              <VideoPorDentro />
            </div>
          </div>
        </section>

        {/* 1c · Soluciones (17/12/2026): una tarjeta por necesidad, cada una lleva a su página (/soluciones/<slug>) */}
        <section id="soluciones" className="scroll-mt-16 pb-16 sm:pb-24">
          <div className={CONTENEDOR}>
            <p className={`${ETIQUETA} sm:text-center`}>Soluciones</p>
            <h2 className={`${TITULO} mt-3 sm:text-center`}>Todo lo que resuelve IronTrack, en un solo sistema</h2>
            <ul className={`${d.aparecer} mt-9 grid gap-3 sm:mt-12 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3`}>
              {SOLUCIONES.map((sol) => {
                const Icono = ICONOS[sol.icono];
                return (
                  <li key={sol.slug}>
                    <a
                      href={`/soluciones/${sol.slug}`}
                      className={`${TARJETA} group flex h-full items-start gap-4 p-5 transition hover:-translate-y-1 hover:border-[#0F5FA8]/30 sm:p-6`}
                    >
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#0B1F3A] text-white">
                        <Icono className="size-5" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-lg font-extrabold tracking-tight text-[#0B1F3A]">
                          {sol.nombre}
                          <ArrowRight className="size-4 text-[#0F5FA8] transition group-hover:translate-x-1" aria-hidden />
                        </span>
                        <span className="mt-1 block text-[15px] leading-snug">{sol.resumen}</span>
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* 2 · Hoy contra con Iris */}
        <section className="bg-[#F4F7FB] py-16 sm:py-24">
          <div className={`${CONTENEDOR} max-w-5xl`}>
            <p className={`${ETIQUETA} sm:text-center`}>Antes y después</p>
            <h2 className={`${TITULO} mt-3 sm:text-center`}>Tu día hoy y tu día con Iris</h2>
            <ul className={`${d.aparecer} mt-9 grid gap-3 sm:mt-12 sm:gap-4`}>
              {HOY_CON_IRIS.map((f) => (
                <li key={f.hoy} className={`${TARJETA} grid overflow-hidden md:grid-cols-2`}>
                  <p className="flex gap-3 px-5 py-4 text-[15px] leading-snug text-slate-500 sm:px-6 sm:py-5 sm:text-base">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <X className="size-3.5 text-slate-400" aria-hidden />
                    </span>
                    {f.hoy}
                  </p>
                  <p className="flex gap-3 border-t border-slate-100 bg-[#EEF5FC] px-5 py-4 text-[16px] font-bold leading-snug text-[#0B1F3A] sm:px-6 sm:py-5 sm:text-[17px] md:border-l md:border-t-0">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-[#0F5FA8]">
                      <Check className="size-3.5 text-white" aria-hidden />
                    </span>
                    {f.conIris}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 3 · Combustible */}
        <section id="combustible" className="scroll-mt-16 py-16 sm:py-24">
          <div className={CONTENEDOR}>
            <p className={ETIQUETA}>Combustible</p>
            <h2 className={`${TITULO} mt-3 max-w-3xl`}>¿Todo el combustible que pagás llega al motor?</h2>
            <p className="mt-4 max-w-2xl text-[17px] leading-relaxed sm:text-lg">Para perder combustible no hace falta un robo. Alcanza con:</p>
            <ul className={`${d.aparecer} mt-6 grid gap-3 sm:grid-cols-3 sm:gap-4`}>
              {FUGAS.map(({ Icono, texto }) => (
                <li key={texto} className={`${TARJETA} flex items-center gap-4 p-5 sm:flex-col sm:items-start sm:p-6`}>
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[#FFF1E3]">
                    <Icono className="size-6 text-[#D96B10]" aria-hidden />
                  </span>
                  <p className="text-[16px] font-bold leading-snug text-[#0B1F3A] sm:text-lg">{texto}</p>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-[17px] font-bold text-[#0B1F3A] sm:text-xl">Cada uno es poco. Todos juntos, cada mes, son el consumo de un camión.</p>
          </div>

          {/* La cuenta: bloque azul noche */}
          <div className={`${CONTENEDOR} mt-12 sm:mt-16`}>
            <div className={`${d.aparecer} relative overflow-hidden rounded-[32px] bg-[#0B1F3A] px-5 py-10 text-white sm:px-12 sm:py-14`}>
              <Cordillera className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full" />
              <div className="relative grid items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
                <div className="text-center lg:text-left">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F6B27A]">Con 20 camiones y un 5 % de pérdida</p>
                  <Contador hasta={42000} className="mt-3 text-[4rem] font-extrabold leading-none tracking-tighter text-[#F07C1B] sm:text-[6.5rem]" />
                  <p className="mt-1 text-xl font-bold sm:text-2xl">litros por año</p>
                  <p className="mx-auto mt-4 max-w-sm text-[15px] leading-relaxed text-slate-300 lg:mx-0">
                    Hoy se pagan como gasto de combustible, sin saber a dónde fueron.
                  </p>
                </div>
                <div className="overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/10">
                  <div className="hidden grid-cols-[1.6fr_1fr_1fr] text-xs text-slate-300 sm:grid">
                    <span className="px-5 py-3" />
                    <span className="px-5 py-3 text-right">Por camión, por mes</span>
                    <span className="px-5 py-3 text-right">Con 20 camiones</span>
                  </div>
                  {CUENTA_COMBUSTIBLE.map((f) => (
                    <div
                      key={f.concepto}
                      className={`grid grid-cols-2 gap-y-1 border-t border-white/10 px-4 py-4 first:border-t-0 sm:grid-cols-[1.6fr_1fr_1fr] sm:px-0 sm:py-0 sm:first:border-t ${
                        f.perdida ? 'bg-[#F07C1B]/[0.16]' : ''
                      }`}
                    >
                      <span className={`col-span-2 text-sm sm:col-span-1 sm:px-5 sm:py-4 sm:text-[15px] ${f.perdida ? 'font-bold text-[#FFC48F]' : 'text-slate-200'}`}>
                        {f.concepto}
                      </span>
                      <span className={`whitespace-nowrap sm:px-5 sm:py-4 sm:text-right ${f.perdida ? 'text-xl font-extrabold text-[#F39A3D]' : 'font-bold'}`}>
                        <span className="block text-xs font-normal text-slate-300 sm:hidden">Por camión</span>
                        {f.porCamion}
                      </span>
                      <span className={`whitespace-nowrap text-right sm:px-5 sm:py-4 ${f.perdida ? 'text-xl font-extrabold text-[#F39A3D]' : 'font-bold'}`}>
                        <span className="block text-xs font-normal text-slate-300 sm:hidden">20 camiones</span>
                        {f.flota}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* La salida */}
          <div className={`${d.aparecer} ${CONTENEDOR} mt-14 grid items-center gap-10 sm:mt-20 lg:grid-cols-2 lg:gap-16`}>
            <div>
              <h3 className="text-2xl font-extrabold leading-tight tracking-tight text-[#0B1F3A] sm:text-[2rem]">
                Con IronTrack, cada viaje se cierra litro por litro.
              </h3>
              <p className="mt-4 text-[17px] leading-relaxed sm:text-lg">Se compara lo que se cargó con lo que consumió el motor. Si falta combustible, sabés:</p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {['cuánto', 'en qué viaje', 'en qué camión'].map((t) => (
                  <li key={t} className="flex items-center gap-2 rounded-full bg-[#EEF5FC] px-4 py-2 text-[15px] font-bold text-[#0B1F3A]">
                    <Check className="size-4 text-[#0F5FA8]" aria-hidden />
                    {t}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[17px] leading-relaxed sm:text-lg">Te enterás esa misma semana, no a fin de mes, y podés corregirlo.</p>
              <p className="mt-3 text-[17px] leading-relaxed sm:text-lg">Y al chofer que trabaja bien, el cierre lo respalda.</p>
              <blockquote className="mt-6 border-l-4 border-[#F07C1B] pl-4 text-[17px] font-bold text-[#0B1F3A] sm:text-lg">
                ¿Cuánto perdés vos? Lo calculamos con tus números en la demo.
              </blockquote>
              <a href={whatsapp} data-cta="combustible" className={`${BOTON} mt-7 h-[52px] w-full whitespace-nowrap px-4 text-[15px] sm:w-auto sm:px-7 sm:text-[17px]`}>
                Quiero saber cuánto combustible pierdo
              </a>
            </div>

            <div>
              <CierreViaje />
              {/* Antes y después */}
              <div className="mx-auto mt-6 grid max-w-md gap-4 text-sm">
                <div>
                  <div className="mb-1.5 flex justify-between">
                    <span className="font-bold text-slate-500">Hoy</span>
                    <span className="font-bold text-[#C2570C]">175 L · te enterás a fin de mes</span>
                  </div>
                  <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                    <div className={`${d.crecer} flex-[95] bg-slate-200`} />
                    <div className="min-w-5 flex-[5] bg-[repeating-linear-gradient(135deg,#F07C1B_0_5px,#C2570C_5px_10px)]" />
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 flex justify-between">
                    <span className="font-bold text-slate-500">Con IronTrack</span>
                    <span className="font-bold text-[#0F5FA8]">175 L · te enterás esa semana</span>
                  </div>
                  <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                    <div className={`${d.crecer} flex-[95] bg-slate-200`} />
                    <div className="min-w-5 flex-[5] bg-[#0F5FA8]" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3c · Un día con IronTrack */}
        <UnDia whatsapp={whatsapp} />

        {/* 4 · Iris: preguntas y aviso */}
        <section id="iris" className="scroll-mt-16 py-16 sm:py-24">
          <div className={CONTENEDOR}>
            <p className={`${ETIQUETA} sm:text-center`}>Iris</p>
            <h2 className={`${TITULO} mt-3 sm:text-center`}>Las preguntas que te hacés todas las semanas</h2>
          </div>
          <ul className="mx-auto mt-8 flex max-w-6xl snap-x snap-mandatory gap-3.5 overflow-x-auto px-5 pb-4 [scrollbar-width:none] sm:mt-12 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-8 lg:grid-cols-3">
            {PREGUNTAS_IRIS.map((p) => (
              <li key={p.pregunta} className={`${TARJETA} ${d.aparecer} flex w-[80%] shrink-0 snap-start flex-col gap-4 p-5 sm:w-auto sm:p-6`}>
                <p className="text-[17px] font-extrabold leading-snug text-[#0B1F3A] sm:text-xl">{p.pregunta}</p>
                <p className="mt-auto rounded-2xl rounded-tl-md bg-[#EEF5FC] px-4 py-3 text-[14.5px] leading-relaxed text-slate-700">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#0F5FA8]">Iris</span>
                  {p.respuesta}
                </p>
              </li>
            ))}
          </ul>
          <div className={CONTENEDOR}>
            <p className="mt-6 text-base sm:mt-10 sm:text-center sm:text-lg">
              <a href={whatsapp} className="inline-flex items-center gap-2 font-bold text-[#0F5FA8] underline-offset-4 hover:underline">
                ¿Tenés otra pregunta? Iris te la contesta en la demo
                <ArrowRight className="size-4" aria-hidden />
              </a>
            </p>

            {/* Iris te avisa */}
            <div className={`${d.aparecer} mt-12 grid items-center gap-7 rounded-[32px] bg-[#F4F7FB] p-6 sm:mt-16 sm:p-10 md:grid-cols-2 md:gap-12`}>
              <div>
                <h3 className="text-2xl font-extrabold leading-tight tracking-tight text-[#0B1F3A] sm:text-[2rem]">Iris te avisa antes de que preguntes</h3>
                <p className="mt-3 text-[17px] leading-relaxed sm:text-lg">Cada mañana te manda lo que tenés que decidir en el día. Si no hay nada pendiente, no te escribe.</p>
              </div>
              <div className="rounded-3xl bg-[linear-gradient(160deg,#1B3A63,#0B1F3A)] p-4 pt-7 sm:p-6 sm:pt-9">
                <p className="text-center text-5xl font-light tracking-tight text-white sm:text-6xl">7:35</p>
                <p className="mb-6 text-center text-sm text-slate-300">martes</p>
                <div className="rounded-2xl bg-white px-4 py-3 text-[14.5px] leading-snug text-slate-700 shadow-xl">
                  <div className="mb-1 flex justify-between text-xs text-slate-500">
                    <span className="flex items-center gap-1.5 font-bold text-[#0B1F3A]">
                      <Bell className="size-3.5 text-[#F07C1B]" aria-hidden />
                      Iris · IronTrack
                    </span>
                    <span>7:35</span>
                  </div>
                  {AVISO_MANANA}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6 · GPS y telemática. 16/12/2026: IronTrack se conecta con todo tipo de plataformas; IronTrack Telematics
            (equipos de GPS y telemática) es el complemento para quien no tiene equipos o quiere uno solo para todo. */}
        <section id="gps" className="scroll-mt-16 bg-[#F4F7FB] py-16 sm:py-24">
          <div className={CONTENEDOR}>
            <h2 className={`${TITULO} mx-auto max-w-4xl sm:text-center`}>
              Tu GPS te dice dónde está el camión. <span className="text-[#C2570C]">No te dice cuánto te costó que esté ahí.</span>
            </h2>
            <p className="mx-auto mt-5 max-w-2xl text-[17px] leading-relaxed sm:text-center sm:text-lg">
              IronTrack le agrega lo que falta: cuánto ganaste en cada viaje y dónde se fue la diferencia.
            </p>

            {/* Las dos formas de empezar: con el GPS de hoy o con equipos de IronTrack Telematics */}
            <div className={`${d.aparecer} mt-10 rounded-[32px] bg-white p-5 shadow-[0_18px_44px_-26px_rgba(11,31,58,0.28)] ring-1 ring-slate-200/80 sm:mt-14 sm:p-10`}>
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-10">
                <div className="max-w-2xl">
                  <p className={`${ETIQUETA} inline-flex items-center gap-2`}>
                    <Satellite className="size-4" aria-hidden />
                    GPS y telemática
                  </p>
                  <h3 className="mt-2 text-2xl font-extrabold leading-tight tracking-tight text-[#0B1F3A] sm:text-[2rem]">{TELEMATICA_TITULO}</h3>
                  <p className="mt-3 text-[17px] leading-relaxed sm:text-lg">{TELEMATICA_BAJADA}</p>
                </div>
              </div>
              <ul className="mt-7 grid gap-3 sm:gap-4 md:grid-cols-2">
                {TELEMATICA_OPCIONES.map((o, i) => (
                  <li
                    key={o.titulo}
                    className={`flex gap-4 rounded-3xl p-5 sm:p-6 ${i === 0 ? 'bg-[#EEF5FC]' : 'bg-[#0B1F3A] text-slate-200'}`}
                  >
                    <span
                      className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ${i === 0 ? 'bg-white' : 'bg-white/10'}`}
                    >
                      {i === 0 ? <Plug className="size-6 text-[#0F5FA8]" aria-hidden /> : <Radio className="size-6 text-[#F39A3D]" aria-hidden />}
                    </span>
                    <div>
                      <p className={`text-xs font-bold uppercase tracking-[0.12em] ${i === 0 ? 'text-[#0F5FA8]' : 'text-[#F6B27A]'}`}>{o.etiqueta}</p>
                      <p className={`mt-1 text-xl font-extrabold ${i === 0 ? 'text-[#0B1F3A]' : 'text-white'}`}>{o.titulo}</p>
                      <p className="mt-1.5 text-[15px] leading-relaxed sm:text-base">{o.texto}</p>
                      {i === 1 && (
                        <a href="#telematics" className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-[#F6B27A] hover:text-white">
                          Conocé IronTrack Telematics
                          <ArrowRight className="size-4" aria-hidden />
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <ul className="mt-9 grid gap-3 sm:mt-12 sm:gap-4 md:grid-cols-2">
              {CONTRA_GPS.map((f) => (
                <li key={f.enVezDe} className={`${TARJETA} ${d.aparecer}`}>
                  <details className="group p-5 sm:p-6">
                    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                      <span className="inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">
                        Si hoy usás {f.enVezDe.charAt(0).toLowerCase() + f.enVezDe.slice(1)}
                      </span>
                      <span className="mt-3 flex gap-2.5 text-[16px] font-bold leading-snug text-[#0B1F3A] sm:text-[17px]">
                        <Check className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
                        {f.teQueda}
                      </span>
                      <span className="mt-3 inline-block text-sm font-bold text-[#0F5FA8] group-open:hidden">Ver la comparación</span>
                    </summary>
                    <p className="mt-4 border-t border-slate-100 pt-4 text-sm leading-relaxed">
                      <b className="text-[#0B1F3A]">Lo que hace bien:</b> {f.haceBien}
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed">
                      <b className="text-[#0B1F3A]">Lo que no hace:</b> {f.noHace}
                    </p>
                  </details>
                </li>
              ))}
            </ul>

            <p className="mt-10 text-xl font-extrabold leading-snug text-[#0B1F3A] sm:text-center sm:text-2xl">
              Lo que ya tenés te dice qué pasó. IronTrack te ayuda a decidir qué hacer.
            </p>
          </div>
        </section>

        {/* 6 bis · IronTrack Telematics (16/12/2026): equipos GPS y telemática con plataforma propia */}
        <section id="telematics" className="scroll-mt-16 px-3 pt-3 sm:px-5 sm:pt-5">
          <div className="relative overflow-hidden rounded-[32px] bg-[#0B1F3A] py-16 text-slate-300 sm:py-24">
            <div className={`${CONTENEDOR} relative`}>
              <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-2 text-xs font-bold uppercase tracking-[0.14em] text-[#F6B27A]">
                <SimboloTelematics className="size-4 text-white" />
                {TELEMATICS_SECCION.etiqueta}
              </p>
              <h2 className="mt-4 max-w-4xl text-[1.7rem] font-extrabold leading-[1.12] tracking-tight text-white sm:text-4xl lg:text-[2.75rem]">
                {TELEMATICS_SECCION.titulo}
              </h2>
              <p className="mt-5 max-w-2xl text-[17px] leading-relaxed sm:text-lg">{TELEMATICS_SECCION.bajada}</p>

              <ul className="mt-10 grid gap-3 sm:mt-12 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
                {TELEMATICS_BENEFICIOS.map((b, i) => {
                  const Icono = ICONOS_TELEMATICS[i] ?? Satellite;
                  return (
                    <li key={b.titulo} className={`${d.aparecer} rounded-3xl bg-white/[0.06] p-5 ring-1 ring-white/10 sm:p-6`}>
                      <span className="flex size-11 items-center justify-center rounded-2xl bg-white/10">
                        <Icono className="size-5 text-[#F39A3D]" aria-hidden />
                      </span>
                      <p className="mt-4 text-lg font-extrabold text-white">{b.titulo}</p>
                      <p className="mt-1.5 text-[15px] leading-relaxed">{b.texto}</p>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-10 flex flex-col gap-3 sm:mt-12 sm:flex-row sm:items-center sm:gap-4">
                <a href={whatsappTelematics} data-cta="telematics" className={`${BOTON} h-14 w-full whitespace-nowrap px-6 text-base sm:w-auto sm:px-8 sm:text-lg`}>
                  <MessageCircle className="size-5" aria-hidden />
                  Quiero equipos para mi flota
                </a>
                <a
                  href={URL_TELEMATICS}
                  className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-full px-6 text-base font-bold text-white ring-1 ring-white/30 transition hover:bg-white/10 sm:w-auto"
                >
                  Ingresar a IronTrack Telematics
                  <ArrowRight className="size-5" aria-hidden />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 7 · Cómo empezamos */}
        <section id="como-empezamos" className="scroll-mt-16 py-16 sm:py-24">
          <div className={`${CONTENEDOR} max-w-5xl`}>
            <p className={`${ETIQUETA} sm:text-center`}>Tres pasos</p>
            <h2 className={`${TITULO} mt-3 sm:text-center`}>Cómo empezamos</h2>
            <ol className="mt-9 grid gap-3 sm:mt-12 md:grid-cols-3 md:gap-5">
              {PASOS.map((p, i) => (
                <li key={p.titulo} className={`${TARJETA} ${d.aparecer} flex gap-4 p-5 md:flex-col md:gap-4 md:p-7`}>
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#0B1F3A] text-lg font-extrabold text-white">{i + 1}</span>
                  <div>
                    <p className="text-lg font-extrabold text-[#0B1F3A] sm:text-xl">{p.titulo}</p>
                    <p className="mt-1.5 text-[15px] leading-relaxed sm:text-base">{p.texto}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Cierre */}
        <section className="px-3 pb-3 sm:px-5 sm:pb-5">
          <div className="relative overflow-hidden rounded-[32px] bg-[#0B1F3A] px-5 pb-24 pt-16 text-white sm:pb-32 sm:pt-24 sm:text-center">
            <Cordillera className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full" />
            <div className="relative">
              <p className="text-[1.9rem] font-extrabold leading-[1.1] tracking-tight sm:mx-auto sm:max-w-3xl sm:text-5xl">
                Cuando medís cada viaje, el mes lo manejás vos.
              </p>
              <a href={whatsapp} data-cta="cierre" className={`${BOTON} mt-8 h-[60px] w-full whitespace-nowrap px-4 text-[17px] sm:h-16 sm:w-auto sm:px-10 sm:text-xl`}>
                <MessageCircle className="size-5" aria-hidden />
                Pedir mi demo de 30 minutos
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Pie */}
      <footer className="pb-24 md:pb-0">
        <div className={`${CONTENEDOR} flex flex-col gap-3 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between`}>
          <span className="font-bold text-[#0B1F3A]">
            Iron<span className="text-[#F07C1B]">Track</span> · Gestión de flotas · IronTrack Telematics
          </span>
          <span className="flex flex-wrap gap-x-5 gap-y-2">
            <a href={`${URL_SISTEMA}/login`} className="font-semibold text-[#0F5FA8] hover:underline">
              Ingresar al sistema
            </a>
            <a href={URL_TELEMATICS} className="font-semibold text-[#0F5FA8] hover:underline">
              Ingresar a IronTrack Telematics
            </a>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- el middleware reescribe la ruta según el dominio: va con <a> a propósito */}
            <a href="/soluciones" className="font-semibold text-[#0F5FA8] hover:underline">
              Soluciones
            </a>
          </span>
          <span>© {new Date().getFullYear()}</span>
        </div>
      </footer>

      <BarraWhatsapp href={whatsapp} texto={CTA} />
    </div>
  );
}
