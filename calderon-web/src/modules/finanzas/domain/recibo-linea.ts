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
  }));

/** La cuenta contable que se propone para el descuento del banco: la primera que hable de gastos o comisiones bancarias. */
export const cuentaDeGastosBancarios = (cuentas: { id: number; nombre: string }[]): number | null =>
  cuentas.find((c) => /banc/i.test(c.nombre) && /(gasto|comisi)/i.test(c.nombre))?.id ?? cuentas.find((c) => /banc/i.test(c.nombre))?.id ?? null;
