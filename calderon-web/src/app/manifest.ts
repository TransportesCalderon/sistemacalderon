import type { MetadataRoute } from 'next';

/** Migración 238: se puede instalar en el teléfono («Agregar a pantalla de inicio») para recibir alertas. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'IronTrack',
    short_name: 'IronTrack',
    description: 'IronTrack · Gestión de flotas',
    // 11/12/2026: abre por una página fija con el logo animado (aparece al instante) que pasa enseguida a /hoy
    start_url: '/abrir.html',
    // 15/12/2026: todo el sistema es parte de la aplicación (sin esto el teléfono puede mostrar la barra con la dirección)
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0f5fa8',
    lang: 'es-AR',
    // 15/12/2026: los íconos salen del mismo dibujo (SVG) que public/abrir.html y la pantalla de carga: nítidos, y el
    // logo que pone el teléfono al abrir coincide en forma, tamaño y lugar con el que empieza a moverse
    icons: [
      { src: '/icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
