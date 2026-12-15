import Image from 'next/image';
import { cn } from '@/shared/lib/cn';
import logo from './irontrack-logo.png';

/**
 * Marca del sistema: IronTrack · Gestión de flotas (30/10/2026).
 * El escudo y el logo van sin fondo, con las partes plateadas en gris oscuro para que se lean sobre el fondo claro.
 */
export function IconoIronTrack({ className, tono = 'claro' }: { className?: string; tono?: 'claro' | 'oscuro' }) {
  // 15/12/2026 · Dibujado (SVG), el mismo escudo del logo: la imagen de 128 px se veía borrosa y con el filtro del menú
  // azul quedaba lavada. En el menú lateral y en el modo oscuro el escudo pasa solo a plateado claro (globals.css).
  const g = tono === 'oscuro' ? 'it-o' : 'it-c';
  return (
    <svg viewBox="12 14 176 172" aria-hidden data-tono={tono} className={cn('logo-irontrack shrink-0', className)}>
      <GradientesEscudo />
      <Escudo g={g} />
    </svg>
  );
}

/** Los degradados del escudo: claro (gris oscuro, para fondos claros) y oscuro (plateado claro, para fondos oscuros). */
function GradientesEscudo() {
  return (
    <defs>
      <linearGradient id="it-c-aro" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#2f3237" />
        <stop offset="1" stopColor="#7d8187" />
      </linearGradient>
      <linearGradient id="it-c-izq" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#9a9da2" />
        <stop offset="1" stopColor="#5b5e63" />
      </linearGradient>
      <linearGradient id="it-c-der" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#34373c" />
        <stop offset="1" stopColor="#5a5d62" />
      </linearGradient>
      <linearGradient id="it-o-aro" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#e6e9ee" />
        <stop offset="1" stopColor="#9aa1ab" />
      </linearGradient>
      <linearGradient id="it-o-izq" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f1f3f6" />
        <stop offset="1" stopColor="#aab0b8" />
      </linearGradient>
      <linearGradient id="it-o-der" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#c3c8cf" />
        <stop offset="1" stopColor="#8e949d" />
      </linearGradient>
    </defs>
  );
}

/** El escudo (viewBox 0 0 200 200), el mismo de public/abrir.html y de los íconos de la aplicación. */
function Escudo({ g }: { g: string }) {
  return (
    <>
      <path className="it-aro" d="M54 27 L18 42 C19 100 44 146 100 181 C156 146 181 100 182 42 L146 27" fill="none" stroke={`url(#${g}-aro)`} strokeWidth="10" strokeMiterlimit="8" />
      <path className="it-izq" d="M39 61 L90 86 L90 154 C64 134 46 104 39 61 Z" fill={`url(#${g}-izq)`} />
      <path className="it-der" d="M104 91 L163 62 C162 73 160 83 157 92 L104 118 Z" fill={`url(#${g}-der)`} />
      <path className="it-der" d="M104 131 L152 107 C141 128 125 144 104 154 Z" fill={`url(#${g}-der)`} />
      <circle cx="100" cy="64" r="12.5" fill="#f07c1b" />
      <path d="M82.3 49.2 A23 23 0 0 1 117.7 49.2" fill="none" stroke="#f07c1b" strokeWidth="8" />
      <path d="M70.1 38.9 A39 39 0 0 1 129.9 38.9" fill="none" stroke="#f07c1b" strokeWidth="8" />
    </>
  );
}

/** «IronTrack» con «Track» en el naranja del logo. */
export function NombreIronTrack({ className }: { className?: string }) {
  return (
    <span className={cn('font-bold tracking-tight', className)}>
      Iron<span className="text-[#f07b08]">Track</span>
    </span>
  );
}

/**
 * Logo completo (escudo, nombre y «Gestión de flotas»), para la pantalla de ingreso.
 * 15/12/2026 · Dibujado (SVG) y no como imagen: la imagen vieja se veía borrosa y, sobre el azul marino, el filtro que la
 * aclaraba ponía el naranja amarillo. Es el mismo escudo de public/abrir.html y de los íconos de la aplicación.
 * «Iron» y «Gestión de flotas» toman el color del texto de alrededor. `tono="oscuro"`: escudo plateado claro, para
 * fondos oscuros (en el modo oscuro del sistema el escudo se aclara solo, ver globals.css).
 */
export function LogoIronTrack({ className, tono = 'claro' }: { className?: string; tono?: 'claro' | 'oscuro' }) {
  const g = tono === 'oscuro' ? 'it-o' : 'it-c';
  return (
    <svg viewBox="0 0 660 190" role="img" aria-label="IronTrack · Gestión de flotas" data-tono={tono} className={cn('logo-irontrack block h-auto w-full', className)}>
      <GradientesEscudo />
      <g transform="translate(-14 -10) scale(1.04)">
        <Escudo g={g} />
      </g>
      <text
        x="212"
        y="112"
        textLength="440"
        lengthAdjust="spacingAndGlyphs"
        fill="currentColor"
        style={{ fontFamily: 'var(--fuente-titulo), system-ui, sans-serif', fontSize: 88, fontWeight: 800, letterSpacing: -2 }}
      >
        Iron<tspan fill="#f07c1b">Track</tspan>
      </text>
      <text
        x="216"
        y="160"
        textLength="434"
        lengthAdjust="spacing"
        fill="currentColor"
        fillOpacity="0.72"
        style={{ fontFamily: 'var(--fuente-texto), system-ui, sans-serif', fontSize: 25, fontWeight: 600 }}
      >
        GESTIÓN DE FLOTAS
      </text>
    </svg>
  );
}

/**
 * 10/11/2026 · Logo de IronTrack de fondo en las pantallas: centrado, grande y muy tenue (marca de agua),
 * detrás del contenido; no se puede tocar ni seleccionar y no sale al imprimir.
 */
export function MarcaDeAguaIronTrack({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none fixed inset-0 z-0 flex items-center justify-center select-none print:hidden', className)}>
      <Image src={logo} alt="" className="marca-irontrack h-auto w-[min(70%,56rem)] opacity-[0.08]" />
    </div>
  );
}
