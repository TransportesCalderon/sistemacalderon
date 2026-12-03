/**
 * Meses como «AAAA-MM-01» (el día 1), para elegir un ejercicio mensual en los tableros (migración 425).
 * Sin zonas horarias: son cuentas de calendario.
 */
const NOMBRES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «2026-12-03» → «2026-12-01». */
export function mesDe(dia: string): string {
  return `${dia.slice(0, 7)}-01`;
}

/** «2026-12-01», −1 → «2026-11-01». */
export function sumarMeses(mes: string, n: number): string {
  const total = Number(mes.slice(0, 4)) * 12 + (Number(mes.slice(5, 7)) - 1) + n;
  const anio = Math.floor(total / 12);
  return `${String(anio).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

/** «2026-11-01» → «2026-11-30». */
export function finDeMes(mes: string): string {
  const dias = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
  return `${mes.slice(0, 7)}-${String(dias).padStart(2, '0')}`;
}

/** «2026-11-01» → «noviembre de 2026». */
export function nombreMes(mes: string): string {
  return `${NOMBRES[Number(mes.slice(5, 7)) - 1] ?? mes.slice(5, 7)} de ${mes.slice(0, 4)}`;
}

/** Los meses que se pueden elegir, del más nuevo al más viejo: desde el actual hasta `primero` (o `maximo` meses atrás). */
export function mesesParaElegir(actual: string, primero: string | null, maximo = 36): string[] {
  const lista: string[] = [];
  for (let i = 0; i < maximo; i++) {
    const m = sumarMeses(actual, -i);
    if (primero && m < mesDe(primero)) break;
    lista.push(m);
  }
  return lista.length ? lista : [actual];
}
