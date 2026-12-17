import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowRight, Check, MessageCircle } from 'lucide-react';
import { BarraWhatsapp } from '@/modules/sitio/barra-whatsapp';
import { linkWhatsapp } from '@/modules/sitio/contenido';
import { ICONOS } from '@/modules/sitio/iconos-soluciones';
import { SOLUCIONES, solucionPorSlug } from '@/modules/sitio/soluciones';

/** Una página por solución (17/12/2026). Los textos viven en modules/sitio/soluciones.ts. */

export const dynamicParams = false;

export function generateStaticParams() {
  return SOLUCIONES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const s = solucionPorSlug((await params).slug);
  if (!s) return {};
  return {
    title: { absolute: `${s.nombre} · IronTrack` },
    description: s.bajada,
    robots: { index: true, follow: true },
    alternates: { canonical: `/soluciones/${s.slug}` },
    openGraph: { title: s.titulo, description: s.bajada, images: ['/icono-512.png'], locale: 'es_AR', type: 'website' },
  };
}

const CONTENEDOR = 'mx-auto w-full max-w-6xl px-5 sm:px-8';
const BOTON =
  'inline-flex items-center justify-center gap-2.5 rounded-full bg-[#F07C1B] font-bold text-white shadow-[0_12px_28px_-10px_rgba(240,124,27,0.75)] transition hover:-translate-y-0.5 hover:bg-[#D96B10] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0F5FA8]';
const TARJETA = 'rounded-3xl border border-slate-200/80 bg-white shadow-[0_18px_44px_-26px_rgba(11,31,58,0.28)]';

export default async function PaginaSolucion({ params }: { params: Promise<{ slug: string }> }) {
  const s = solucionPorSlug((await params).slug);
  if (!s) notFound();
  const Icono = ICONOS[s.icono];
  const whatsapp = linkWhatsapp(s.mensaje);
  const otras = SOLUCIONES.filter((o) => o.slug !== s.slug);

  return (
    <>
      <main>
        {/* Portada */}
        <section className="relative overflow-hidden bg-[linear-gradient(180deg,#F1F6FC_0%,#FFFFFF_85%)]">
          <div className={`${CONTENEDOR} pb-12 pt-10 sm:pb-16 sm:pt-16`}>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- el middleware reescribe la ruta según el dominio: va con <a> a propósito */}
            <a href="/soluciones" className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-xs font-bold uppercase tracking-[0.14em] text-[#0F5FA8] shadow-sm ring-1 ring-slate-200">
              <Icono className="size-4 text-[#F07C1B]" aria-hidden />
              Soluciones · {s.nombre}
            </a>
            <h1 className="mt-5 max-w-4xl text-[2.1rem] font-extrabold leading-[1.08] tracking-tight text-[#0B1F3A] sm:text-5xl lg:text-[3.3rem]">
              {s.titulo}
            </h1>
            <p className="mt-5 max-w-2xl text-[17px] leading-relaxed sm:text-lg">{s.bajada}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a href={whatsapp} data-cta="portada" className={`${BOTON} h-14 px-7 text-[17px]`}>
                <MessageCircle className="size-5" aria-hidden />
                {s.boton}
              </a>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- el middleware reescribe la ruta según el dominio: va con <a> a propósito */}
              <a href="/soluciones" className="inline-flex h-12 items-center justify-center gap-1.5 rounded-full px-5 text-[15px] font-bold text-[#0B1F3A] hover:bg-slate-100">
                Ver todas las soluciones
                <ArrowRight className="size-4" aria-hidden />
              </a>
            </div>
            <p className="mt-4 text-sm text-slate-500">Demo de 30 minutos por videollamada. Sin compromiso.</p>
          </div>
        </section>

        {/* El problema */}
        <section className="py-12 sm:py-16">
          <div className={CONTENEDOR}>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0F5FA8]">Lo que pasa hoy</p>
            <ul className="mt-5 grid gap-3 sm:grid-cols-3 sm:gap-4">
              {s.problemas.map((p) => (
                <li key={p} className="flex gap-3 rounded-2xl border border-slate-200 bg-[#F8FAFC] px-5 py-4 text-[15px] font-semibold leading-snug text-[#0B1F3A]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#F07C1B]" aria-hidden />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Cómo lo resuelve IronTrack */}
        <section className="bg-[#F4F7FB] py-16 sm:py-24">
          <div className={CONTENEDOR}>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0F5FA8]">Cómo lo resuelve IronTrack</p>
            <h2 className="mt-3 max-w-3xl text-[1.7rem] font-extrabold leading-[1.12] tracking-tight text-[#0B1F3A] sm:text-4xl">{s.cierre}</h2>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {s.funciones.map((f) => {
                const IconoF = ICONOS[f.icono];
                return (
                  <li key={f.titulo} className={`${TARJETA} relative p-6`}>
                    {f.nuevo && (
                      <span className="absolute right-5 top-5 rounded-full bg-[#F07C1B]/12 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#C2570C]">
                        Nuevo
                      </span>
                    )}
                    <span className="flex size-11 items-center justify-center rounded-2xl bg-[#EEF5FC] text-[#0F5FA8]">
                      <IconoF className="size-5" aria-hidden />
                    </span>
                    <h3 className="mt-4 pr-14 text-lg font-extrabold leading-snug tracking-tight text-[#0B1F3A]">{f.titulo}</h3>
                    <p className="mt-2 text-[15px] leading-relaxed">{f.texto}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Conectado con el resto */}
        <section className="py-16 sm:py-20">
          <div className={CONTENEDOR}>
            <h2 className="text-2xl font-extrabold tracking-tight text-[#0B1F3A] sm:text-3xl">Conectado con todo lo demás</h2>
            <p className="mt-2 max-w-2xl">Es el mismo sistema: lo que se carga en una parte lo usan las otras, sin pasar datos a mano.</p>
            <ul className="mt-7 flex flex-wrap gap-2.5">
              {otras.map((o) => {
                const IconoO = ICONOS[o.icono];
                return (
                  <li key={o.slug}>
                    <a
                      href={`/soluciones/${o.slug}`}
                      className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-[#0B1F3A] transition hover:border-[#0F5FA8]/40 hover:text-[#0F5FA8]"
                    >
                      <IconoO className="size-4 text-[#F07C1B]" aria-hidden />
                      {o.nombre}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Cierre */}
        <section className="px-3 pb-3 sm:px-5 sm:pb-5">
          <div className="rounded-[28px] bg-[#0B1F3A] px-5 py-14 text-center sm:py-20">
            <h2 className="mx-auto max-w-3xl text-[1.7rem] font-extrabold leading-[1.12] tracking-tight text-white sm:text-4xl">
              Miralo funcionando con tus datos
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-[17px] text-slate-300">Demo de 30 minutos por videollamada. Sin compromiso.</p>
            <a href={whatsapp} data-cta="cierre" className={`${BOTON} mt-8 h-14 px-7 text-[17px]`}>
              <MessageCircle className="size-5" aria-hidden />
              {s.boton}
            </a>
            <ul className="mx-auto mt-8 flex max-w-2xl flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-slate-300">
              {['Para empresas de transporte', 'Con tu GPS o con el nuestro', 'Sin planillas ni integraciones a mano'].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <Check className="size-4 text-[#F39A3D]" aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <BarraWhatsapp href={whatsapp} texto={s.boton} />
    </>
  );
}
