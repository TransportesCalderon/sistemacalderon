/** Formato de números para la interfaz (es-AR: coma decimal, punto de miles). */
const formatos = new Map<number, Intl.NumberFormat>();

export function formatearNumero(valor: number | null | undefined, decimales = 2): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return '—';
  let f = formatos.get(decimales);
  if (!f) {
    f = new Intl.NumberFormat('es-AR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
    formatos.set(decimales, f);
  }
  return f.format(valor);
}

/** "598,00 L", "1.152 km", etc. */
export function conUnidad(valor: number | null | undefined, unidad: string, decimales = 2): string {
  const t = formatearNumero(valor, decimales);
  return t === '—' ? t : `${t} ${unidad}`;
}

/** Con signo explícito: "+0,52", "−3,10". */
export function conSigno(valor: number | null | undefined, decimales = 2): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return '—';
  const t = formatearNumero(Math.abs(valor), decimales);
  return valor > 0 ? `+${t}` : valor < 0 ? `−${t}` : t;
}

/**
 * 03/12/2026 · Puntos de miles al escribir. Un número escrito por una persona → number.
 * Coma decimal y punto de miles («1.234.567,89»). Sin coma, los puntos son de miles solo si agrupan de a tres
 * («1.500.000»); si no, el punto es el decimal («1500.5», como lo escribe String(n)). Vacío → null; no es un número → NaN.
 */
export function leerNumero(texto: string | number | null | undefined): number | null {
  if (texto === null || texto === undefined) return null;
  if (typeof texto === 'number') return Number.isFinite(texto) ? texto : NaN;
  let t = texto.replace(/[\s\u00a0$]/g, '').replace('\u2212', '-');
  if (t === '') return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : NaN;
}

/**
 * Lo que se ve mientras se escribe: los puntos que haya son de miles y se vuelven a poner cada tres cifras
 * («1234567,5» → «1.234.567,5»). Devuelve null si no es un número a medio escribir (entonces no se toca).
 */
export function conPuntosDeMiles(texto: string): string | null {
  const m = /^(-?)(\d*)(,(\d*))?$/.exec(texto.replace(/\./g, ''));
  if (!m) return null;
  const entero = (m[2] ?? '').replace(/^0+(?=\d)/, '');
  return (m[1] ?? '') + entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (m[3] !== undefined ? ',' + (m[4] ?? '') : '');
}

/**
 * Un valor que no escribió la persona (precargado con String(n), pegado de una planilla) a la manera local:
 * «1500.5» → «1.500,5», «1500000» → «1.500.000», «1.234,5» queda igual. null si no es un número.
 */
export function aTextoConMiles(texto: string): string | null {
  const t = texto.trim().replace(/[\s\u00a0$]/g, '');
  if (t === '') return '';
  const n = leerNumero(t);
  if (n === null || !Number.isFinite(n)) return null;
  const [ent, dec] = (t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t).split('.');
  return conPuntosDeMiles((ent ?? '') + (dec !== undefined ? ',' + dec : ''));
}

/** Cuántas cifras, comas y signos hay: lo que no cambia al poner o sacar los puntos (sirve para dejar el cursor). */
const significativos = (s: string) => s.replace(/[^\d,-]/g, '').length;
/** Posición en «texto» que deja «n» cifras, comas o signos a la izquierda. */
function posicionTras(texto: string, n: number): number {
  let i = 0;
  let k = 0;
  while (i < texto.length && k < n) if (/[\d,-]/.test(texto[i++] ?? '')) k++;
  return i;
}

/**
 * Lo que pasa con un campo de montos cuando la persona escribe, borra o pega (ver MilesAlEscribir).
 * valor y cursor: cómo quedó el campo después de la tecla; tipo y dato: los del evento «input»; anterior: cómo estaba.
 * Devuelve el texto con los puntos y dónde va el cursor, o null si no hay que tocar nada (no es un número).
 */
export function alEscribirMiles(e: { valor: string; cursor: number | null; tipo: string; dato: string | null; anterior: string | null }): {
  valor: string;
  cursor: number | null;
} | null {
  let v = e.valor;
  let c = e.cursor;
  // El punto que escribe la persona es la coma decimal (los de miles se ponen solos). Una sola coma.
  if (c !== null && c > 0 && (e.dato === '.' || e.dato === ',') && (v[c - 1] === '.' || v[c - 1] === ',')) {
    const antes = v.slice(0, c - 1);
    const despues = v.slice(c);
    if ((antes + despues).includes(',')) {
      v = antes + despues;
      c -= 1;
    } else v = antes + ',' + despues;
  }
  if (/^insertFrom(Paste|Drop)|^insertReplacementText/.test(e.tipo)) {
    const p = aTextoConMiles(v);
    return p === null ? null : { valor: p, cursor: p.length };
  }
  let nuevo = conPuntosDeMiles(v);
  // Borró un punto de miles: borra la cifra de al lado (si no, el punto vuelve y parece que no pasó nada)
  if (nuevo !== null && c !== null && nuevo === e.anterior) {
    if (e.tipo === 'deleteContentBackward' && c > 0) {
      v = v.slice(0, c - 1) + v.slice(c);
      c -= 1;
      nuevo = conPuntosDeMiles(v);
    } else if (e.tipo === 'deleteContentForward' && c < v.length) {
      v = v.slice(0, c) + v.slice(c + 1);
      nuevo = conPuntosDeMiles(v);
    }
  }
  if (nuevo === null) return v === e.valor ? null : { valor: v, cursor: c };
  return { valor: nuevo, cursor: c === null ? null : posicionTras(nuevo, significativos(v.slice(0, c))) };
}
