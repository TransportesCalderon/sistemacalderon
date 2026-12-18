/**
 * Migración 490: la voz del modo guía, con la que trae el teléfono (sin servicios pagos).
 * En iPhone la voz solo anda si la primera frase sale de un toque del chofer: por eso «Abrir la guía»
 * llama a desbloquearVoz() en el mismo toque.
 */
const CLAVE_SILENCIO = 'guia_voz_apagada';

const disponible = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

function vozEnCastellano(): SpeechSynthesisVoice | null {
  const voces = window.speechSynthesis.getVoices();
  const orden = ['es-AR', 'es-419', 'es-US', 'es-MX', 'es-CL', 'es-ES'];
  for (const l of orden) {
    const v = voces.find((x) => x.lang.replace('_', '-').toLowerCase() === l.toLowerCase());
    if (v) return v;
  }
  return voces.find((x) => x.lang.toLowerCase().startsWith('es')) ?? null;
}

/** Llamar dentro del toque que abre la guía. */
export function desbloquearVoz(): void {
  if (!disponible()) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    /* sin voz */
  }
}

/** Dice la frase; si estaba diciendo otra, la corta (siempre vale la más nueva). */
export function decir(texto: string): void {
  if (!disponible() || !texto) return;
  try {
    const s = window.speechSynthesis;
    if (s.speaking || s.pending) s.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'es-AR';
    const v = vozEnCastellano();
    if (v) u.voice = v;
    u.rate = 1;
    s.speak(u);
  } catch {
    /* sin voz */
  }
}

export function callar(): void {
  if (!disponible()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* sin voz */
  }
}

export const hayVoz = disponible;

export function vozApagada(): boolean {
  try {
    return window.localStorage.getItem(CLAVE_SILENCIO) === '1';
  } catch {
    return false;
  }
}

export function guardarVozApagada(apagada: boolean): void {
  try {
    if (apagada) window.localStorage.setItem(CLAVE_SILENCIO, '1');
    else window.localStorage.removeItem(CLAVE_SILENCIO);
  } catch {
    /* el teléfono no deja guardar: queda para esta vez */
  }
}
