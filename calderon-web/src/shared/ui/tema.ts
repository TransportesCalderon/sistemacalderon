/**
 * Modo oscuro de IronTrack (01/12/2026). El tema se guarda en este navegador (no en la base): «claro», «oscuro» o
 * «auto» (el del sistema). La clase «oscuro» en <html> cambia los colores de globals.css.
 */
export type Tema = 'claro' | 'oscuro' | 'auto';

export const CLAVE_TEMA = 'irontrack.tema';

export function leerTema(): Tema {
  try {
    const t = localStorage.getItem(CLAVE_TEMA);
    return t === 'oscuro' || t === 'auto' ? t : 'claro';
  } catch {
    return 'claro';
  }
}

const sistemaOscuro = () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;

export function aplicarTema(t: Tema): void {
  document.documentElement.classList.toggle('oscuro', t === 'oscuro' || (t === 'auto' && sistemaOscuro()));
}

export function guardarTema(t: Tema): void {
  try {
    localStorage.setItem(CLAVE_TEMA, t);
  } catch {
    // Sin almacenamiento (modo privado): el tema dura hasta recargar
  }
  aplicarTema(t);
  window.dispatchEvent(new Event('irontrack-tema'));
}

/** Se corre en el <head>, antes de dibujar la página, para que no se vea un destello claro. */
export const SCRIPT_TEMA = `(function(){try{var t=localStorage.getItem('${CLAVE_TEMA}')||'claro';var o=t==='oscuro'||(t==='auto'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(o)document.documentElement.classList.add('oscuro');}catch(e){}})();`;
