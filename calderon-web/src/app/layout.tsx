import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import { QueryProvider } from '@/shared/query/provider';
import { MilesAlEscribir } from '@/shared/ui/miles-al-escribir';
import { SincronizarTema } from '@/shared/ui/sincronizar-tema';
import { SCRIPT_TEMA } from '@/shared/ui/tema';
import './globals.css';

// 15/12/2026 · Diseño: las letras van en el propio sistema (no se piden a otro sitio). Si no cargan, queda la del equipo.
const fuenteTexto = localFont({ src: './fuentes/inter.woff2', display: 'swap', weight: '100 900', variable: '--fuente-texto' });
const fuenteTitulo = localFont({ src: './fuentes/titulos.woff2', display: 'swap', weight: '200 800', variable: '--fuente-titulo', preload: false });

export const metadata: Metadata = {
  title: { default: 'IronTrack', template: '%s · IronTrack' },
  description: 'IronTrack · Gestión de flotas',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0f5fa8' },
    { media: '(prefers-color-scheme: dark)', color: '#0f141b' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // 01/12/2026 · Modo oscuro: el script pone la clase «oscuro» antes de dibujar (por eso la advertencia de hidratación se omite en <html>)
    <html lang="es-AR" suppressHydrationWarning className={`${fuenteTexto.variable} ${fuenteTitulo.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body>
        <SincronizarTema />
        <MilesAlEscribir />
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
