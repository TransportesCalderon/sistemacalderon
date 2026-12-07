import type { Metadata } from 'next';
import Image from 'next/image';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Fuel,
  LayoutGrid,
  LogIn,
  MessageCircle,
  Radar,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { DESTACADAS, FUNCIONES, GALERIA, PASOS, URL_SISTEMA, linkWhatsapp, type Pantalla } from '@/modules/sitio/contenido';

/**
 * Página pública de IronTrack: lo que hace el sistema, con capturas reales (datos de prueba).
 * En irontrack.com.ar se ve en «/» (el middleware la muestra ahí); el sistema queda en app.irontrack.com.ar.
 */
export const metadata: Metadata = {
  title: { absolute: 'IronTrack · Gestión de flotas para empresas de transporte' },
  description:
    'Operaciones, combustible, telemetría, choferes y finanzas multimoneda en un solo sistema. Hecho por una empresa de transporte internacional, para empresas de transporte.',
  robots: { index: true, follow: true },
  openGraph: {
    title: 'IronTrack · Gestión de flotas',
    description: 'Todo tu transporte en un solo sistema: operaciones, combustible, telemetría, choferes y finanzas.',
    images: ['/sitio/hoy.webp'],
    locale: 'es_AR',
    type: 'website',
  },
};

const ICONOS: LucideIcon[] = [LayoutGrid, Fuel, Radar, Users, Wallet, BarChart3];

function Marco({ pantalla, prioridad = false }: { pantalla: Pantalla; prioridad?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_20px_50px_-20px_rgba(15,40,80,0.35)]">
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <span className="size-2.5 rounded-full bg-slate-300" />
        <span className="size-2.5 rounded-full bg-slate-300" />
        <span className="size-2.5 rounded-full bg-slate-300" />
        <span className="ml-3 truncate text-xs text-slate-400">app.irontrack.com.ar</span>
      </div>
      <Image
        src={pantalla.imagen}
        alt={`IronTrack · ${pantalla.titulo}`}
        width={1600}
        height={1000}
        priority={prioridad}
        sizes="(min-width: 1024px) 60vw, 100vw"
        className="block h-auto w-full"
      />
    </div>
  );
}

export default function SitioPage() {
  const whatsapp = linkWhatsapp();
  const [principal, ...resto] = DESTACADAS;

  return (
    <div className="min-h-screen bg-white text-slate-900 [color-scheme:light]">
      {/* Encabezado */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <a href="#inicio" className="flex items-center gap-2" aria-label="IronTrack, inicio">
            <Image src="/icono-192.png" alt="" width={36} height={36} className="size-9" priority />
            <Image src="/irontrack-nombre.png" alt="IronTrack · Gestión de flotas" width={164} height={32} className="h-7 w-auto" priority />
          </a>
          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a href="#funciones" className="hover:text-slate-900">Funciones</a>
            <a href="#pantallas" className="hover:text-slate-900">Pantallas</a>
            <a href="#empezar" className="hover:text-slate-900">Cómo empezar</a>
          </nav>
          <div className="flex items-center gap-2">
            <a
              href={whatsapp}
              className="hidden items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#0f5fa8] hover:bg-[#e7f0fa] sm:inline-flex"
            >
              <MessageCircle className="size-4" /> Pedir demo
            </a>
            <a
              href={`${URL_SISTEMA}/login`}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0f5fa8] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#0c4f8d]"
            >
              <LogIn className="size-4" /> Ingresar
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* Portada */}
        <section id="inicio" className="relative overflow-hidden bg-[#0b1f3a] text-white">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_80%_0%,rgba(240,124,27,0.25),transparent),radial-gradient(50%_50%_at_0%_100%,rgba(47,127,208,0.35),transparent)]" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-16 lg:grid-cols-[1fr_1.25fr] lg:pt-24">
            <div>
              <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-orange-200">
                <Truck className="size-3.5" /> Transporte internacional de cargas · Argentina y Chile
              </p>
              <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
                Todo tu transporte, <span className="text-[#f39a3d]">en un solo sistema</span>
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-300">
                Operaciones, combustible, telemetría, choferes y finanzas en pesos y dólares. Hecho por una empresa de transporte,
                para empresas de transporte.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a
                  href={whatsapp}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#f07c1b] px-5 py-3 font-semibold text-white shadow-lg shadow-orange-900/30 hover:bg-[#d96b10]"
                >
                  <MessageCircle className="size-5" /> Pedir una demo por WhatsApp
                </a>
                <a
                  href="#pantallas"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-5 py-3 font-semibold text-white hover:bg-white/10"
                >
                  Ver pantallas <ArrowRight className="size-4" />
                </a>
              </div>
              <ul className="mt-8 grid gap-2 text-sm text-slate-300 sm:grid-cols-2">
                {['Pesos argentinos, chilenos y dólares', 'Alertas que alguien resuelve', 'Funciona en la compu y en el teléfono', 'Permisos por puesto de trabajo'].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <CheckCircle2 className="size-4 shrink-0 text-[#f39a3d]" /> {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="lg:translate-x-6">
              <Marco pantalla={principal!} prioridad />
            </div>
          </div>
        </section>

        {/* Funciones */}
        <section id="funciones" className="scroll-mt-16 bg-slate-50 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-semibold uppercase tracking-wider text-[#f07c1b]">Funciones</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">De la carga a la factura, sin planillas</h2>
              <p className="mt-4 text-lg text-slate-600">
                Cada área trabaja sobre los mismos datos: lo que carga operaciones lo ve finanzas, y lo que marca la telemetría lo ve el
                encargado de combustible.
              </p>
            </div>
            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FUNCIONES.map((f, i) => {
                const Icono = ICONOS[i] ?? LayoutGrid;
                return (
                  <article key={f.titulo} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <div className="mb-4 inline-flex size-11 items-center justify-center rounded-lg bg-[#e7f0fa] text-[#0f5fa8]">
                      <Icono className="size-6" />
                    </div>
                    <h3 className="text-lg font-semibold">{f.titulo}</h3>
                    <p className="mt-2 text-slate-600">{f.texto}</p>
                    <ul className="mt-4 space-y-1.5 text-sm text-slate-700">
                      {f.puntos.map((p) => (
                        <li key={p} className="flex gap-2">
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#1e7a45]" /> {p}
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Pantallas destacadas */}
        <section id="pantallas" className="scroll-mt-16 py-20">
          <div className="mx-auto max-w-6xl space-y-24 px-5">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-semibold uppercase tracking-wider text-[#f07c1b]">Pantallas reales</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Así se ve IronTrack por dentro</h2>
              <p className="mt-4 text-slate-500">Capturas del sistema con datos de prueba.</p>
            </div>
            {resto.map((p, i) => (
              <div key={p.imagen} className="grid items-center gap-10 lg:grid-cols-[1fr_1.4fr]">
                <div className={i % 2 === 1 ? 'lg:order-2' : undefined}>
                  <p className="text-sm font-semibold uppercase tracking-wider text-[#0f5fa8]">{p.etiqueta}</p>
                  <h3 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{p.titulo}</h3>
                  <p className="mt-4 text-lg leading-relaxed text-slate-600">{p.texto}</p>
                </div>
                <Marco pantalla={p} />
              </div>
            ))}
          </div>
        </section>

        {/* Galería */}
        <section className="bg-slate-50 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-center text-2xl font-bold tracking-tight sm:text-3xl">Y mucho más</h2>
            <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {GALERIA.map((p) => (
                <figure key={p.imagen} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <Image
                    src={p.imagen}
                    alt={`IronTrack · ${p.titulo}`}
                    width={1600}
                    height={1000}
                    sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                    className="block h-auto w-full border-b border-slate-200"
                  />
                  <figcaption className="p-5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#0f5fa8]">{p.etiqueta}</p>
                    <p className="mt-1 font-semibold">{p.titulo}</p>
                    <p className="mt-1 text-sm text-slate-600">{p.texto}</p>
                  </figcaption>
                </figure>
              ))}
              <div className="flex flex-col justify-center rounded-xl border border-dashed border-slate-300 p-6">
                <p className="font-semibold">Además</p>
                <ul className="mt-3 space-y-1.5 text-sm text-slate-600">
                  {['Mantenimiento y vencimientos', 'Mapa de la flota', 'Actas de infracción', 'Asistente con inteligencia artificial', 'Portal de seguimiento para tus clientes'].map((t) => (
                    <li key={t} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#1e7a45]" /> {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Cómo empezar */}
        <section id="empezar" className="scroll-mt-16 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">Cómo empezar</h2>
            <ol className="mt-12 grid gap-6 md:grid-cols-3">
              {PASOS.map((p, i) => (
                <li key={p.titulo} className="rounded-xl border border-slate-200 p-6">
                  <span className="inline-flex size-9 items-center justify-center rounded-full bg-[#f07c1b] font-bold text-white">{i + 1}</span>
                  <h3 className="mt-4 text-lg font-semibold">{p.titulo}</h3>
                  <p className="mt-2 text-slate-600">{p.texto}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Contacto */}
        <section id="contacto" className="scroll-mt-16 bg-[#0b1f3a] py-20 text-white">
          <div className="mx-auto max-w-3xl px-5 text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">¿Lo querés ver con tu flota?</h2>
            <p className="mt-4 text-lg text-slate-300">Escribinos y coordinamos una demo.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a
                href={whatsapp}
                className="inline-flex items-center gap-2 rounded-lg bg-[#f07c1b] px-6 py-3 font-semibold text-white hover:bg-[#d96b10]"
              >
                <MessageCircle className="size-5" /> Escribir por WhatsApp
              </a>
              <a
                href={`${URL_SISTEMA}/login`}
                className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-6 py-3 font-semibold text-white hover:bg-white/10"
              >
                <LogIn className="size-5" /> Ya soy cliente: ingresar
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-8 text-sm text-slate-500 sm:flex-row">
          <Image src="/irontrack-nombre.png" alt="IronTrack · Gestión de flotas" width={123} height={24} className="h-6 w-auto" />
          <p>© {new Date().getFullYear()} IronTrack · Gestión de flotas</p>
          <a href={`${URL_SISTEMA}/login`} className="font-medium text-[#0f5fa8] hover:underline">
            Ingresar al sistema
          </a>
        </div>
      </footer>
    </div>
  );
}
