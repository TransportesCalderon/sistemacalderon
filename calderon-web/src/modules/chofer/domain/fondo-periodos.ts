/**
 * Migración 446 · El fondo fijo de un chofer, período por período: lo entregado para viajes, los gastos que presentó,
 * lo que devolvió y la diferencia (como la planilla de liquidación), y aparte lo extraordinario (adelanto, visa, pasaporte).
 * Los números los calcula la base (`fin.fn_fondo_periodos`).
 */
export type ClaseEntrega = 'viaje' | 'extraordinario';
export interface EntregaPeriodo {
  id: number;
  numero: string;
  fecha: string;
  moneda: string;
  importe: number;
  detalle: string | null;
  clase: ClaseEntrega;
}
export interface MonedaPeriodo {
  moneda: string;
  entregadoViaje: number;
  extraordinario: number;
  gastos: number;
  gastosCantidad: number;
  porRevisar: number;
  devuelto: number;
  subtotal: number;
  /** Fondo de viaje: entregado − gastos presentados − devuelto. Positivo = le quedó plata al chofer. */
  diferencia: number;
  /** Migración 470: lo que el cierre cubrió con la otra moneda (positivo: entró; negativo: se usó para cubrir). */
  cambio: number;
  /** Lo que el cierre pasó a la liquidación (null si el período sigue abierto). */
  cierre: number | null;
}
export interface PeriodoFondo {
  periodo: string;
  desde: string | null;
  hasta: string | null;
  cerrado: boolean;
  monedas: MonedaPeriodo[];
  entregas: EntregaPeriodo[];
  devoluciones: { id: number; numero: string; fecha: string; moneda: string; importe: number; detalle: string | null }[];
}
export interface PeriodosFondo {
  ultimoCierre: string | null;
  periodos: PeriodoFondo[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const strN = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function parsearPeriodosFondo(raw: unknown): PeriodosFondo {
  const j = obj(raw);
  return {
    ultimoCierre: strN(j.ultimo_cierre),
    periodos: arr(j.periodos).map((p) => ({
      periodo: String(p.periodo ?? ''),
      desde: strN(p.desde),
      hasta: strN(p.hasta),
      cerrado: p.cerrado === true,
      monedas: arr(p.monedas).map((m) => ({
        moneda: String(m.moneda ?? ''),
        entregadoViaje: num(m.entregado_viaje),
        extraordinario: num(m.extraordinario),
        gastos: num(m.gastos),
        gastosCantidad: num(m.gastos_cantidad),
        porRevisar: num(m.por_revisar),
        devuelto: num(m.devuelto),
        subtotal: num(m.subtotal),
        diferencia: num(m.diferencia),
        cambio: num(m.cambio),
        cierre: m.cierre === null || m.cierre === undefined ? null : num(m.cierre),
      })),
      entregas: arr(p.entregas).map((e) => ({
        id: num(e.id),
        numero: String(e.numero ?? ''),
        fecha: String(e.fecha ?? ''),
        moneda: String(e.moneda ?? ''),
        importe: num(e.importe),
        detalle: strN(e.detalle),
        clase: e.clase === 'extraordinario' ? 'extraordinario' : 'viaje',
      })),
      devoluciones: arr(p.devoluciones).map((e) => ({ id: num(e.id), numero: String(e.numero ?? ''), fecha: String(e.fecha ?? ''), moneda: String(e.moneda ?? ''), importe: num(e.importe), detalle: strN(e.detalle) })),
    })),
  };
}

/** De qué clase es cada entrega (para mostrarlo en la lista de movimientos). */
export function clasesDeEntregas(periodos: readonly PeriodoFondo[]): Map<number, ClaseEntrega> {
  const m = new Map<number, ClaseEntrega>();
  for (const p of periodos) for (const e of p.entregas) m.set(e.id, e.clase);
  return m;
}

/** Los movimientos que se muestran en la cuenta: solo los de períodos que siguen abiertos. */
export const esDePeriodoAbierto = (periodo: string, ultimoCierre: string | null) => !ultimoCierre || periodo > ultimoCierre;

export const ETIQUETA_CLASE: Record<ClaseEntrega, string> = { viaje: 'Fondo de viaje', extraordinario: 'Extraordinario' };
