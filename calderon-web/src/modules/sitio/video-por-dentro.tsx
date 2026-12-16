'use client';

import { useRef, useState } from 'react';
import { Play } from 'lucide-react';

/**
 * Video «IronTrack por dentro» de la página pública (16/12/2026).
 * Antes de arrancar muestra la imagen previa con un botón grande de play en el medio (el reproductor del navegador solo
 * trae el triángulo chico abajo). Después, el reproductor del navegador pausa o sigue al tocar la imagen. No se descarga hasta
 * que tocan play (preload="none").
 */
export function VideoPorDentro() {
  const video = useRef<HTMLVideoElement>(null);
  const [empezo, setEmpezo] = useState(false);

  const reproducir = () => {
    const v = video.current;
    if (!v) return;
    setEmpezo(true);
    void v.play().catch(() => setEmpezo(false));
  };

  return (
    <div className="relative">
      <video
        ref={video}
        className="block aspect-video w-full bg-[#0B1F3A]"
        controls={empezo}
        playsInline
        preload="none"
        poster="/sitio/irontrack-por-dentro.jpg"
        aria-label="Video: IronTrack por dentro"
        onPlay={() => setEmpezo(true)}
      >
        <source src="/sitio/irontrack-por-dentro.mp4" type="video/mp4" />
        <track kind="captions" src="/sitio/irontrack-por-dentro.vtt" srcLang="es" label="Español" />
      </video>

      {!empezo && (
        <button
          type="button"
          onClick={reproducir}
          aria-label="Reproducir el video IronTrack por dentro (1 minuto 17 segundos)"
          className="group absolute inset-0 bg-transparent transition hover:bg-[#0B1F3A]/10 focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-[#F07C1B]"
        >
          <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-full bg-white py-1.5 pl-1.5 pr-4 text-sm font-bold text-[#0B1F3A] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.6)] transition group-hover:-translate-y-0.5 sm:bottom-8 sm:py-2.5 sm:pl-2.5 sm:pr-6 sm:text-lg">
            <span className="flex size-8 items-center justify-center rounded-full bg-[#F07C1B] sm:size-12">
              <Play className="ml-0.5 size-4 fill-white text-white sm:size-6" aria-hidden />
            </span>
            Ver el video · 1:17
          </span>
        </button>
      )}
    </div>
  );
}
