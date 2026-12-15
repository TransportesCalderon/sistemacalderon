import type { ReactNode } from 'react';
import { LogoIronTrack } from '@/shared/ui/marca/marca';

/**
 * Pantallas de ingreso. 15/12/2026 · Diseño: en pantallas grandes, a la izquierda va una franja azul marino
 * (la de la página pública) con el logo; en el celular queda solo el formulario, con el logo arriba.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh bg-fondo lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="sobre-marino hidden flex-col justify-between bg-[#0b1f3a] p-12 text-white lg:flex">
        <div className="w-56">
          <LogoIronTrack tono="oscuro" />
        </div>
        <div>
          <p className="max-w-md text-4xl leading-tight font-bold tracking-tight [font-family:var(--font-titulo)]">
            Tu flota, tus viajes y tu combustible, en un solo lugar.
          </p>
          <span className="mt-6 block h-1 w-16 rounded-full bg-[#f07c1b]" />
        </div>
        <p className="text-sm text-[#a9bad0]">IronTrack · Gestión de flotas</p>
      </div>
      <div className="grid place-items-center px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <LogoIronTrack />
          </div>
          <div className="rounded-xl border border-borde bg-panel p-6 shadow-sm sm:p-8">{children}</div>
        </div>
      </div>
    </main>
  );
}
