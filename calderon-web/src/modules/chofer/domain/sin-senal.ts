/**
 * Modo guía, etapa 3 (18/12/2026): la ruta del chofer queda guardada en el teléfono para que la guía siga andando
 * sin señal (en la cordillera, por ejemplo). Con señal se lee siempre de la base; si la base no responde por falta de
 * red, se usa lo último guardado.
 */
const PREFIJO = 'irontrack_guia_';

const sinRed = (e: unknown) =>
  (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|network|load failed|timeout|\bred\b|conexi[oó]n/i.test(String((e as { message?: unknown })?.message ?? e));

export function guardarEnTelefono(clave: string, valor: unknown): void {
  try {
    window.localStorage.setItem(PREFIJO + clave, JSON.stringify({ en: Date.now(), valor }));
  } catch {
    /* sin lugar o sin permiso: queda solo en memoria */
  }
}

export function leerDelTelefono<T>(clave: string): { en: number; valor: T } | null {
  try {
    const t = window.localStorage.getItem(PREFIJO + clave);
    return t ? (JSON.parse(t) as { en: number; valor: T }) : null;
  } catch {
    return null;
  }
}

/** Lee de la base y guarda; si no hay red y hay algo guardado, devuelve lo guardado. */
export async function conRespaldo<T>(clave: string, leer: () => Promise<T>): Promise<T> {
  try {
    const v = await leer();
    guardarEnTelefono(clave, v);
    return v;
  } catch (e) {
    const g = sinRed(e) ? leerDelTelefono<T>(clave) : null;
    if (g) return g.valor;
    throw e;
  }
}
