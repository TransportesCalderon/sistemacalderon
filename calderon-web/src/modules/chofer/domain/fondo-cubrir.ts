/**
 * Migración 470 · Al cerrar el período del fondo, lo que sobra de una moneda puede cubrir lo que falta de la otra
 * (el chofer recibió CLP y gastó en ARS, o al revés). La cuenta la hace la base (`fin.fn_fondo_cubrir_previa`), con el
 * tipo de cambio contable de la fecha de corte; acá solo se lee para mostrarla antes de cerrar.
 */
export interface CambioDeMoneda {
  /** Moneda que faltaba y cuánto se cubre. */
  falta: string;
  cubre: number;
  /** Moneda que sobraba y cuánto se usa. */
  sobra: string;
  usa: number;
  texto: string;
}
export interface CubrirFondo {
  fechaCambio: string | null;
  saldos: { moneda: string; saldo: number }[];
  cambios: CambioDeMoneda[];
  /** Lo que pasaría a la liquidación si se cubre. */
  quedan: { moneda: string; saldo: number }[];
  /** Por qué no se puede cubrir (falta un tipo de cambio, por ejemplo). */
  traba: string | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v: unknown) => (typeof v === 'string' ? v : '');
const saldos = (v: unknown) => arr(v).map((x) => ({ moneda: txt(x.moneda).trim(), saldo: num(x.saldo) }));

export function parsearCubrirFondo(raw: unknown): CubrirFondo {
  const j = obj(raw);
  return {
    fechaCambio: txt(j.fecha_cambio) || null,
    saldos: saldos(j.saldos),
    cambios: arr(j.cambios).map((c) => ({ falta: txt(c.falta), cubre: num(c.cubre), sobra: txt(c.sobra), usa: num(c.usa), texto: txt(c.texto) })),
    quedan: saldos(j.quedan),
    traba: txt(j.traba) || null,
  };
}

/** Hay algo para decidir: una moneda sobra y otra falta (aunque una traba impida cubrir). */
export const hayMonedasCruzadas = (c: CubrirFondo | null | undefined) =>
  !!c && c.saldos.some((s) => s.saldo < 0) && c.saldos.some((s) => s.saldo > 0);
