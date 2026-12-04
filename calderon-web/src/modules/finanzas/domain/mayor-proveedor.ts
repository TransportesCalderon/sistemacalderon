/**
 * Migración 417 · Cuenta corriente del proveedor como en un ERP: los movimientos por fecha (el mayor del proveedor).
 * Saldo anterior, cada factura (debe), cada pago y orden de pago (haber) con el saldo después de cada renglón, los
 * totales del período y el saldo final. Con remitos, las cargas de combustible del período van como renglones
 * informativos: no cambian el saldo (migración 407) y dicen en qué factura entraron. La cuenta la hace la base.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const num = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
const numN = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const txt = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

export const TIPOS_RENGLON_MAYOR = ['factura', 'pago', 'orden_pago', 'remito', 'remitos_facturados'] as const;
export type TipoRenglonMayor = (typeof TIPOS_RENGLON_MAYOR)[number];
const esTipo = (v: unknown): v is TipoRenglonMayor => TIPOS_RENGLON_MAYOR.some((t) => t === v);

export const ETIQUETA_RENGLON_MAYOR: Record<TipoRenglonMayor, string> = {
  factura: 'Factura',
  pago: 'Pago',
  orden_pago: 'Orden de pago',
  remito: 'Remito',
  remitos_facturados: 'Remitos facturados',
};

export interface RenglonMayor {
  tipo: TipoRenglonMayor;
  id: number;
  fecha: string;
  numero: string;
  detalle: string;
  debe: number;
  haber: number;
  /** Saldo después de este renglón (en un remito, el del renglón anterior: no lo cambia). */
  saldo: number;
  vence: string | null;
  /** Factura: lo que falta pagar. Orden de pago: lo que quedó a cuenta. */
  pendiente: number | null;
  /** De qué banco o caja salió el pago. */
  cuenta: string | null;
  gastoId: number | null;
  ordenPagoId: number | null;
  /** Factura: cuántos remitos tiene vinculados. */
  remitos: number;
  /** Remito: su importe (no suma al saldo). */
  importe: number;
  /** Remito: la factura en que entró (número interno y del proveedor); null = todavía sin factura. */
  factura: string | null;
  facturaDocumento: string | null;
}

export interface MayorProveedor {
  proveedorId: number;
  proveedor: string;
  moneda: string;
  desde: string;
  hasta: string;
  conRemitos: boolean;
  /** Migración 435: con remitos, los remitos suman al saldo y cada factura descuenta los que trae. Antes (417) solo se informaban. */
  remitosSuman: boolean;
  /** Lo que se debe hoy solo por facturas y O/P (sin remitos). */
  saldoFacturas: number | null;
  saldoAnterior: number;
  debe: number;
  haber: number;
  saldoFinal: number;
  remitos: { cantidad: number; importe: number; sinFactura: number; sinFacturaImporte: number };
  movimientos: RenglonMayor[];
}

export function parsearMayorProveedor(raw: unknown): MayorProveedor {
  const j = obj(raw);
  const r = obj(j.remitos);
  return {
    proveedorId: num(j.proveedor_id),
    proveedor: String(j.proveedor ?? ''),
    moneda: String(j.moneda ?? 'CLP'),
    desde: String(j.desde ?? ''),
    hasta: String(j.hasta ?? ''),
    conRemitos: j.con_remitos === true,
    remitosSuman: j.remitos_suman === true,
    saldoFacturas: numN(j.saldo_facturas),
    saldoAnterior: num(j.saldo_anterior),
    debe: num(j.debe),
    haber: num(j.haber),
    saldoFinal: num(j.saldo_final),
    remitos: { cantidad: num(r.cantidad), importe: num(r.importe), sinFactura: num(r.sin_factura), sinFacturaImporte: num(r.sin_factura_importe) },
    movimientos: arr(j.movimientos)
      .filter((m) => esTipo(m.tipo))
      .map((m) => ({
        tipo: m.tipo as TipoRenglonMayor,
        id: num(m.id),
        fecha: String(m.fecha ?? ''),
        numero: String(m.numero ?? ''),
        detalle: String(m.detalle ?? ''),
        debe: num(m.debe),
        haber: num(m.haber),
        saldo: num(m.saldo),
        vence: txt(m.vence),
        pendiente: numN(m.pendiente),
        cuenta: txt(m.cuenta),
        gastoId: numN(m.gasto_id),
        ordenPagoId: numN(m.orden_pago_id),
        remitos: num(m.remitos),
        importe: num(m.importe),
        factura: txt(m.factura),
        facturaDocumento: txt(m.factura_documento),
      })),
  };
}

/** Qué se le pide a la base. */
export interface OpcionesMayor {
  desde: string;
  hasta: string;
  remitos: boolean;
}

const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();

export const PERIODOS_MAYOR = ['tres_meses', 'mes', 'mes_anterior', 'anio'] as const;
export type PeriodoMayor = (typeof PERIODOS_MAYOR)[number];
export const ETIQUETA_PERIODO_MAYOR: Record<PeriodoMayor, string> = {
  tres_meses: 'Últimos 3 meses',
  mes: 'Este mes',
  mes_anterior: 'Mes anterior',
  anio: 'Este año',
};

/** El período a partir de hoy (AAAA-MM-DD). «Últimos 3 meses» = desde el día 1 de hace dos meses (lo mismo que la base sin fechas). */
export function periodoMayor(hoy: string, cual: PeriodoMayor): { desde: string; hasta: string } {
  const [a, m] = [Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7))];
  const atras = (n: number) => {
    const t = a * 12 + (m - 1) - n;
    return { a: Math.floor(t / 12), m: (t % 12) + 1 };
  };
  if (cual === 'mes') return { desde: iso(a, m, 1), hasta: hoy };
  if (cual === 'mes_anterior') {
    const p = atras(1);
    return { desde: iso(p.a, p.m, 1), hasta: iso(p.a, p.m, ultimoDia(p.a, p.m)) };
  }
  if (cual === 'anio') return { desde: iso(a, 1, 1), hasta: hoy };
  const p = atras(2);
  return { desde: iso(p.a, p.m, 1), hasta: hoy };
}

/** En el resumen: «2 remitos sin factura por $ 1.879.132» (o vacío si no hay). */
export function textoRemitosSinFactura(r: MayorProveedor['remitos'], formato: (n: number) => string): string {
  if (r.sinFactura === 0) return '';
  return `${r.sinFactura} ${r.sinFactura === 1 ? 'remito' : 'remitos'} sin factura por ${formato(r.sinFacturaImporte)}`;
}
