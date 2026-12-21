/**
 * 22/12/2026 · Instancias por cliente: el nombre de la empresa que usa este IronTrack (encabezado del acta, del recibo…).
 * Se configura en Vercel con NEXT_PUBLIC_EMPRESA_NOMBRE; sin la variable, Transportes Calderón (la instancia original).
 */
export const NOMBRE_EMPRESA = process.env.NEXT_PUBLIC_EMPRESA_NOMBRE?.trim() || 'Transportes Calderón';
