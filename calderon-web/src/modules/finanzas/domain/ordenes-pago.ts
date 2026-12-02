/**
 * Migración 411 · Apartado «Órdenes de pago» (fin.fn_ordenes_pago): como Recibos, pero de lo que se le pagó a los
 * proveedores. Acá solo se convierten tipos.
 */
type Obj = Record<string, unknown>;

const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const num = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
const txt = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

export interface AplicacionOrden {
  gastoId: number;
  numero: string;
  descripcion: string;
  documento: string | null;
  monto: number;
  /** Interés por mora pagado con la orden (migración 405). */
  interes: boolean;
}

export interface OrdenDePago {
  id: number;
  numero: string;
  fecha: string;
  estado: 'vigente' | 'anulado';
  motivoAnulacion: string | null;
  proveedorId: number;
  proveedor: string;
  moneda: string;
  monto: number;
  cuenta: string;
  cuentaMoneda: string;
  /** Lo que salió de la cuenta (en la moneda de la cuenta). */
  salio: number | null;
  observacion: string | null;
  aCuenta: number;
  conciliado: boolean;
  aplicaciones: AplicacionOrden[];
}

export function parsearOrdenesPago(j: unknown): OrdenDePago[] {
  return arr(j).map((o) => ({
    id: num(o.id),
    numero: String(o.numero ?? ''),
    fecha: String(o.fecha ?? ''),
    estado: o.estado === 'anulado' ? 'anulado' : 'vigente',
    motivoAnulacion: txt(o.motivo_anulacion),
    proveedorId: num(o.proveedor_id),
    proveedor: String(o.proveedor ?? ''),
    moneda: String(o.moneda ?? 'CLP'),
    monto: num(o.monto),
    cuenta: String(o.cuenta ?? ''),
    cuentaMoneda: String(o.cuenta_moneda ?? o.moneda ?? 'CLP'),
    salio: o.salio === null || o.salio === undefined ? null : num(o.salio),
    observacion: txt(o.observacion),
    aCuenta: num(o.a_cuenta),
    conciliado: o.conciliado === true,
    aplicaciones: arr(o.aplicaciones).map((a) => ({
      gastoId: num(a.gasto_id),
      numero: String(a.numero ?? ''),
      descripcion: String(a.descripcion ?? ''),
      documento: txt(a.documento),
      monto: num(a.monto),
      interes: a.interes === true,
    })),
  }));
}

/** Total por moneda de las órdenes vigentes (para el encabezado). */
export function totalesOrdenes(ordenes: OrdenDePago[]): { moneda: string; total: number }[] {
  const t = new Map<string, number>();
  for (const o of ordenes) if (o.estado === 'vigente') t.set(o.moneda, (t.get(o.moneda) ?? 0) + o.monto);
  return [...t.entries()].map(([moneda, total]) => ({ moneda, total }));
}
