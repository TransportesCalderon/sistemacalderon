/** 29/12/2026 · Recibos de cobranza que pueden ser una línea del banco: el banco acreditó el total o algo menos por sus costos. */
export interface ReciboParaLinea {
  id: number;
  numero: string;
  fecha: string;
  cliente: string;
  facturas: number;
  total: number;
  /** Lo que el banco acreditó de menos (0 si acreditó el total). */
  descuento: number;
  /** 30/12/2026: la línea sola cubre el recibo (con el descuento habitual del banco). Si no, entró en más de un depósito. */
  directo: boolean;
  /** 30/12/2026: otras líneas pendientes de la cuenta que pueden ser el resto del recibo. */
  otras: OtraLineaDelRecibo[];
}

export interface OtraLineaDelRecibo {
  id: number;
  fecha: string;
  descripcion: string;
  monto: number;
}

export const parsearRecibosParaLinea = (raw: unknown): ReciboParaLinea[] =>
  (Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []).map((r) => ({
    id: Number(r.id),
    numero: String(r.numero ?? ''),
    fecha: String(r.fecha ?? ''),
    cliente: String(r.cliente ?? ''),
    facturas: Number(r.facturas ?? 0),
    total: Number(r.total ?? 0),
    descuento: Number(r.descuento ?? 0),
    directo: r.directo !== false,
    otras: (Array.isArray(r.otras) ? (r.otras as Record<string, unknown>[]) : []).map((o) => ({
      id: Number(o.id),
      fecha: String(o.fecha ?? ''),
      descripcion: String(o.descripcion ?? ''),
      monto: Number(o.monto ?? 0),
    })),
  }));

/** La cuenta contable que se propone para el descuento del banco: la primera que hable de gastos o comisiones bancarias. */
export const cuentaDeGastosBancarios = (cuentas: { id: number; nombre: string }[]): number | null =>
  cuentas.find((c) => /banc/i.test(c.nombre) && /(gasto|comisi)/i.test(c.nombre))?.id ?? cuentas.find((c) => /banc/i.test(c.nombre))?.id ?? null;
