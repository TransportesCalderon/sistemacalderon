'use client';

import { useEffect } from 'react';
import { alEscribirMiles, aTextoConMiles } from '@/shared/lib/numeros';

/** Los campos de montos y cantidades marcados con data-miles («<input inputMode="decimal" data-miles … />»). */
const SELECTOR = 'input[data-miles]';

/**
 * 03/12/2026 · «Que al completar los montos se vayan agregando los puntos de los miles, cada 3 dígitos.»
 * Escucha en toda la aplicación los campos con data-miles y, antes de que React lea el valor, lo deja como
 * «1.234.567,89»: los puntos de miles los pone solo y el punto que se escribe es la coma decimal. Al entrar al campo
 * acomoda lo que ya tenía (un valor precargado como «1500.5»). Lo que no es un número no se toca.
 * Quien lee el campo tiene que entender los puntos de miles (leerNumero o lo equivalente).
 */
export function MilesAlEscribir() {
  useEffect(() => {
    // Pone el valor sin pasar por React: así React ve el cambio y avisa a su onChange con el texto ya con puntos
    const ponerValor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const anterior = new WeakMap<HTMLInputElement, string>();
    const escribir = (el: HTMLInputElement, texto: string, cursor: number | null) => {
      if (!ponerValor || texto === el.value) return false;
      ponerValor.call(el, texto);
      if (cursor !== null && document.activeElement === el) {
        try {
          el.setSelectionRange(cursor, cursor);
        } catch {
          // algunos campos no tienen cursor
        }
      }
      return true;
    };
    const campo = (ev: Event) => (ev.target instanceof HTMLInputElement && ev.target.matches(SELECTOR) ? ev.target : null);

    const alEscribir = (ev: Event) => {
      const el = campo(ev);
      if (!el) return;
      const r = alEscribirMiles({
        valor: el.value,
        cursor: el.selectionStart,
        tipo: (ev as InputEvent).inputType ?? '',
        dato: (ev as InputEvent).data ?? null,
        anterior: anterior.get(el) ?? null,
      });
      if (r) escribir(el, r.valor, r.cursor);
      anterior.set(el, el.value);
    };
    const alEntrar = (ev: Event) => {
      const el = campo(ev);
      if (!el) return;
      const nuevo = aTextoConMiles(el.value);
      if (nuevo !== null && escribir(el, nuevo, null)) el.dispatchEvent(new Event('input', { bubbles: true }));
      anterior.set(el, el.value);
    };
    // En la fase de captura de window: corre antes que React (que escucha en el documento)
    window.addEventListener('input', alEscribir, true);
    window.addEventListener('focusin', alEntrar, true);
    return () => {
      window.removeEventListener('input', alEscribir, true);
      window.removeEventListener('focusin', alEntrar, true);
    };
  }, []);
  return null;
}
