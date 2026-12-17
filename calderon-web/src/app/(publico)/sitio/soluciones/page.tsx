import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { ICONOS } from '@/modules/sitio/iconos-soluciones';
import { SOLUCIONES } from '@/modules/sitio/soluciones';

export const metadata: Metadata = {
  title: { absolute: 'Soluciones · IronTrack' },
  description: 'Combustible, rutas y alertas, mantenimiento, choferes y liquidaciones, GPS y telemetría, y rentabilidad de cada viaje, en un solo sistema para empresas de transporte.',
  robots: { index: true, follow: true },
  alternates: { canonical: '/soluciones' },
};

const CONTENEDOR = 'mx-auto w-full max-w-6xl px-5 sm:px-8';

export default function Soluciones() {
  return (
    <main>
      <section className="bg-[linear-gradient(180deg,#F1F6FC_0%,#FFFFFF_85%)]">
        <div className={`${CONTENEDOR} pb-10 pt-12 sm:pb-14 sm:pt-20`}>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0F5FA8]">Soluciones</p>
          <h1 className="mt-4 max-w-3xl text-[2.1rem] font-extrabold leading-[1.08] tracking-tight text-[#0B1F3A] sm:text-5xl">
            Todo lo que resuelve IronTrack, en un solo sistema
          </h1>
          <p className="mt-5 max-w-2xl text-[17px] leading-relaxed sm:text-lg">
            Cada parte usa los datos de las otras: el combustible se cruza con el GPS, el mantenimiento con los kilómetros y la
            liquidación con los viajes.
          </p>
        </div>
      </section>
      <section className="pb-16 sm:pb-24">
        <ul className={`${CONTENEDOR} grid gap-4 sm:grid-cols-2 lg:grid-cols-3`}>
          {SOLUCIONES.map((s) => {
            const Icono = ICONOS[s.icono];
            return (
              <li key={s.slug}>
                <a
                  href={`/soluciones/${s.slug}`}
                  className="group flex h-full flex-col rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_18px_44px_-26px_rgba(11,31,58,0.28)] transition hover:-translate-y-1 hover:border-[#0F5FA8]/30"
                >
                  <span className="flex size-12 items-center justify-center rounded-2xl bg-[#0B1F3A] text-white">
                    <Icono className="size-6" aria-hidden />
                  </span>
                  <h2 className="mt-5 text-xl font-extrabold tracking-tight text-[#0B1F3A]">{s.nombre}</h2>
                  <p className="mt-2 flex-1 text-[15px] leading-relaxed">{s.resumen}</p>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-[#0F5FA8]">
                    Ver cómo funciona
                    <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
