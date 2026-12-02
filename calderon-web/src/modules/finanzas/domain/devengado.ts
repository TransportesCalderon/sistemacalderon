import { z } from 'zod';

/**
 * Migración 408 · El resultado por lo devengado. Un gasto o un otro egreso/ingreso puede decir a qué mes corresponde: el
 * costo va a ese mes y el documento o el pago solo cancelan la deuda. Un otro egreso que en realidad pagó un gasto ya
 * cargado pasa a ser el pago de ese gasto (sale del resultado). Las cuentas las hace la base.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const num = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
const txt = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

/** «2026-11-01» → «2026-11» (lo que usa un campo de mes). */
export const aMes = (fecha: string | null | undefined): string => (fecha ? fecha.slice(0, 7) : '');

/** «2026-11» → «11/2026». */
export const mesTexto = (mes: string | null | undefined): string => (mes ? `${mes.slice(5, 7)}/${mes.slice(0, 4)}` : '');

/** Mes del campo: vacío o AAAA-MM. */
export const mesOpc = z
  .string()
  .trim()
  .regex(/^(\d{4}-\d{2})?$/, 'Elegí el mes.')
  .nullish()
  .transform((v) => (v ? v : null));

export interface Candidato {
  id: number;
  numero: string;
  fecha: string;
  descripcion: string;
  proveedor: string | null;
  saldo: number;
  moneda: string;
}

export interface MovimientoAlResultado {
  id: number;
  numero: string;
  fecha: string;
  tipo: 'ingreso' | 'egreso';
  monto: number;
  moneda: string;
  cuentaDinero: string;
  cuenta: string;
  descripcion: string | null;
  devengado: string | null;
  conciliado: boolean;
  candidatos: Candidato[];
}

export interface GastoDelPeriodo {
  id: number;
  numero: string;
  fecha: string;
  descripcion: string;
  proveedor: string | null;
  total: number;
  moneda: string;
  cuenta: string;
  devengado: string | null;
}

export interface RevisarDevengado {
  movimientos: MovimientoAlResultado[];
  gastos: GastoDelPeriodo[];
}

export function parsearRevisarDevengado(j: unknown): RevisarDevengado {
  const x = obj(j);
  return {
    movimientos: arr(x.movimientos).map((m) => ({
      id: num(m.id),
      numero: String(m.numero ?? ''),
      fecha: String(m.fecha ?? ''),
      tipo: m.tipo === 'ingreso' ? 'ingreso' : 'egreso',
      monto: num(m.monto),
      moneda: String(m.moneda ?? 'CLP'),
      cuentaDinero: String(m.cuenta_dinero ?? ''),
      cuenta: String(m.cuenta ?? ''),
      descripcion: txt(m.descripcion),
      devengado: txt(m.devengado),
      conciliado: m.conciliado === true,
      candidatos: arr(m.candidatos).map((c) => ({
        id: num(c.id),
        numero: String(c.numero ?? ''),
        fecha: String(c.fecha ?? ''),
        descripcion: String(c.descripcion ?? ''),
        proveedor: txt(c.proveedor),
        saldo: num(c.saldo),
        moneda: String(c.moneda ?? 'CLP'),
      })),
    })),
    gastos: arr(x.gastos).map((g) => ({
      id: num(g.id),
      numero: String(g.numero ?? ''),
      fecha: String(g.fecha ?? ''),
      descripcion: String(g.descripcion ?? ''),
      proveedor: txt(g.proveedor),
      total: num(g.total),
      moneda: String(g.moneda ?? 'CLP'),
      cuenta: String(g.cuenta ?? ''),
      devengado: txt(g.devengado),
    })),
  };
}

export const mesDevengadoSchema = z.object({
  tipo: z.enum(['gasto', 'movimiento']),
  id: z.number().int().positive(),
  mes: mesOpc,
});
export type MesDevengadoEntrada = z.infer<typeof mesDevengadoSchema>;

export const egresoAPagoSchema = z.object({
  movimientoId: z.number().int().positive(),
  gastoId: z.number().int().positive({ message: 'Elegí el gasto que se pagó.' }),
});
export type EgresoAPagoEntrada = z.infer<typeof egresoAPagoSchema>;

/** El mes elegido tiene que ser anterior o igual al de la fecha (la base lo vuelve a controlar). */
export function mesValido(mes: string, fecha: string): boolean {
  return mes === '' || mes <= fecha.slice(0, 7);
}
