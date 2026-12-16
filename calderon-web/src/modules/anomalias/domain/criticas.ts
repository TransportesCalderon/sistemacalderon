import type { FechaISO } from '@/shared/types/dominio';

/**
 * Migración 478 · Alertas críticas (desvío de ruta, combustible que baja con el camión detenido, exceso grave en
 * montaña, fuera de horario): el aviso se repite cada minuto hasta que alguien toca «Me encargo». La base decide
 * cuáles le tocan a cada uno; acá solo se convierten tipos.
 */
export interface AlertaCritica {
  alertaId: number;
  regla: string;
  tipo: string;
  patente: string | null;
  chofer: string | null;
  ocurrio: FechaISO | null;
  desde: FechaISO;
  minutos: number;
  avisos: number;
  gerencia: boolean;
  valor: number | null;
  unidad: string | null;
  operacion: string | null;
  latitud: number | null;
  longitud: number | null;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

export function parsearCriticas(data: unknown): AlertaCritica[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({
      alertaId: Number(x.alerta_id),
      regla: String(x.regla ?? ''),
      tipo: txt(x.tipo) ?? String(x.regla ?? 'Alerta'),
      patente: txt(x.patente),
      chofer: txt(x.chofer),
      ocurrio: txt(x.ocurrio) as FechaISO | null,
      desde: String(x.desde ?? '') as FechaISO,
      minutos: num(x.minutos) ?? 0,
      avisos: num(x.avisos) ?? 0,
      gerencia: x.gerencia === true,
      valor: num(x.valor),
      unidad: txt(x.unidad),
      operacion: txt(x.operacion),
      latitud: num(x.latitud),
      longitud: num(x.longitud),
    }))
    .filter((x) => Number.isSafeInteger(x.alertaId) && x.alertaId > 0);
}

/** Qué pasó, en pocas palabras. */
export function detalleCritica(a: AlertaCritica): string | null {
  const v = a.valor === null ? null : a.valor.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  switch (a.regla) {
    case 'DESVIO_RUTA':
      return v ? `A ${v} km de la ruta asignada${a.operacion ? ` (Op. ${a.operacion})` : ''}` : 'Fuera de la ruta asignada';
    case 'DETENIDO_CON_DESCENSO':
      return v ? `Bajaron ${v} L con el camión detenido` : 'Baja el combustible con el camión detenido';
    case 'EXCESO_VELOCIDAD_ZONA':
      return v ? `${v} km/h en zona de montaña` : 'Exceso de velocidad en zona de montaña';
    case 'FUERA_HORARIO':
      return 'Circula fuera de horario sin permiso';
    default:
      return null;
  }
}

/** Respuesta de «Me encargo». */
export interface ResultadoMeEncargo {
  ok: boolean;
  yaTomada: boolean;
  por: string | null;
  error: string | null;
}
