import Image from 'next/image';
import localFont from 'next/font/local';
import { MessageCircle } from 'lucide-react';
import { SimboloTelematics } from '@/modules/sitio/simbolo-telematics';
import { URL_SISTEMA, URL_TELEMATICS, linkWhatsapp } from '@/modules/sitio/contenido';
import { SOLUCIONES } from '@/modules/sitio/soluciones';

/**
 * Marco de las páginas por solución (17/12/2026): irontrack.com.ar/soluciones y /soluciones/<slug>.
 * El middleware las muestra en la página pública (reescribe /soluciones → /sitio/soluciones).
 * Mismo estilo que la portada (sitio/page.tsx): base clara, azul noche y naranja, Plus Jakarta Sans.
 */
const fuente = localFont({ src: '../plus-jakarta-sans.woff2', display: 'swap', weight: '200 800' });
const CONTENEDOR = 'mx-auto w-full max-w-6xl px-5 sm:px-8';

export default function LayoutSoluciones({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${fuente.className} min-h-screen bg-white text-slate-600 antialiased [color-scheme:light] selection:bg-[#F07C1B]/25`}>
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
        <div className={`${CONTENEDOR} flex h-14 items-center justify-between sm:h-[68px]`}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- el middleware reescribe la ruta según el dominio: va con <a> a propósito */}
          <a href="/" className="flex items-center gap-2.5" aria-label="IronTrack, inicio">
            <Image src="/icono-192.png" alt="" width={34} height={34} className="size-[34px]" priority />
            <span className="text-xl font-extrabold tracking-tight text-[#0B1F3A]">
              Iron<span className="text-[#F07C1B]">Track</span>
            </span>
          </a>
          <nav aria-label="Soluciones" className="hidden items-center gap-0.5 lg:flex">
            {[
              { href: '/', texto: 'Inicio' },
              { href: '/soluciones', texto: 'Todas las soluciones' },
            ].map((m) => (
              <a
                key={m.href}
                href={m.href}
                className="whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-[#0B1F3A]"
              >
                {m.texto}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-1 sm:gap-3">
            <a href={URL_TELEMATICS} className="inline-flex items-center gap-1.5 rounded-full px-2 py-3 text-sm font-semibold text-slate-600 hover:text-[#0B1F3A] sm:px-3">
              <SimboloTelematics className="size-[18px] text-[#0B1F3A]" />
              Telematics
            </a>
            <a href={`${URL_SISTEMA}/login`} className="rounded-full px-3 py-3 text-sm font-semibold text-slate-600 hover:text-[#0B1F3A]">
              Ingresar
            </a>
            <a
              href={linkWhatsapp()}
              className="hidden h-10 items-center gap-2 whitespace-nowrap rounded-full bg-[#0B1F3A] px-5 text-sm font-bold text-white transition hover:bg-[#15335C] md:inline-flex"
            >
              <MessageCircle className="size-4" aria-hidden />
              Pedir demo
            </a>
          </div>
        </div>
      </header>

      {children}

      <footer className="border-t border-slate-200/70 pb-24 md:pb-0">
        <div className={`${CONTENEDOR} grid gap-6 py-10 text-sm sm:grid-cols-[1fr_auto] sm:items-start`}>
          <div>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- el middleware reescribe la ruta según el dominio: va con <a> a propósito */}
            <a href="/" className="font-bold text-[#0B1F3A]">
              Iron<span className="text-[#F07C1B]">Track</span> · Gestión de flotas · IronTrack Telematics
            </a>
            <p className="mt-2 text-slate-500">© {new Date().getFullYear()}</p>
          </div>
          <nav aria-label="Todas las soluciones" className="grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-3">
            {SOLUCIONES.map((s) => (
              <a key={s.slug} href={`/soluciones/${s.slug}`} className="font-semibold text-[#0F5FA8] hover:underline">
                {s.nombre}
              </a>
            ))}
            <a href={`${URL_SISTEMA}/login`} className="font-semibold text-[#0F5FA8] hover:underline">
              Ingresar al sistema
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
