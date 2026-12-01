'use client';

import { useEffect } from 'react';
import { aplicarTema, leerTema } from './tema';

/** Con el tema «auto», sigue al sistema si cambia mientras la página está abierta (por ejemplo, al anochecer). */
export function SincronizarTema() {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const cambio = () => {
      if (leerTema() === 'auto') aplicarTema('auto');
    };
    mq.addEventListener('change', cambio);
    return () => mq.removeEventListener('change', cambio);
  }, []);
  return null;
}
