'use client';

import { useEffect, useState } from 'react';

/**
 * Barra fija del teléfono: aparece cuando el botón de la portada ya quedó arriba y se esconde
 * mientras otro botón naranja está en pantalla, para que nunca haya dos a la vez. Solo en pantallas chicas.
 */
export function BarraWhatsapp({ href, texto }: { href: string; texto: string }) {
  const [ver, setVer] = useState(false);

  useEffect(() => {
    const botones = Array.from(document.querySelectorAll<HTMLElement>('[data-cta]'));
    const portada = document.querySelector<HTMLElement>('[data-cta="portada"]');
    if (!portada || !('IntersectionObserver' in window)) return;
    const visibles = new Set<Element>();
    const actualizar = () => setVer(visibles.size === 0 && portada.getBoundingClientRect().bottom < 0);
    const observador = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (e.isIntersecting) visibles.add(e.target);
        else visibles.delete(e.target);
      }
      actualizar();
    });
    for (const b of botones) observador.observe(b);
    window.addEventListener('scroll', actualizar, { passive: true });
    return () => {
      observador.disconnect();
      window.removeEventListener('scroll', actualizar);
    };
  }, []);

  return (
    <div
      aria-hidden={!ver}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 shadow-[0_-10px_30px_-18px_rgba(11,31,58,0.35)] px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3 backdrop-blur transition-transform duration-300 md:hidden ${
        ver ? 'translate-y-0' : 'pointer-events-none translate-y-full'
      }`}
    >
      <a
        href={href}
        tabIndex={ver ? 0 : -1}
        className="flex h-[52px] items-center justify-center rounded-full bg-[#F07C1B] text-base font-bold text-white active:bg-[#D96B10]"
      >
        {texto}
      </a>
    </div>
  );
}
