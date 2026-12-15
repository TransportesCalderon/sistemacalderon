'use client';

import { useEffect, useRef, useState } from 'react';

const miles = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Número que cuenta desde cero la primera vez que entra en pantalla. Sin JavaScript (o con «reducir movimiento»)
 * muestra el número final desde el principio.
 */
export function Contador({ hasta, className }: { hasta: number; className?: string }) {
  const [valor, setValor] = useState(hasta);
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let cuadro = 0;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        observador.disconnect();
        const inicio = performance.now();
        const dura = 1400;
        const paso = (ahora: number) => {
          const t = Math.min(1, (ahora - inicio) / dura);
          setValor(hasta * (1 - Math.pow(1 - t, 3)));
          if (t < 1) cuadro = requestAnimationFrame(paso);
        };
        setValor(0);
        cuadro = requestAnimationFrame(paso);
      },
      { threshold: 0.6 },
    );
    observador.observe(el);
    return () => {
      observador.disconnect();
      cancelAnimationFrame(cuadro);
    };
  }, [hasta]);

  return (
    <p ref={ref} className={className} aria-label={miles(hasta)}>
      <span aria-hidden className="tabular-nums">
        {miles(valor)}
      </span>
    </p>
  );
}
