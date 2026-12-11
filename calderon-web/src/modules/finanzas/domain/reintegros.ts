import { z } from 'zod';
import { leerNumero } from '@/shared/lib/numeros';

/**
 * Migración 468 · Reintegros: alguien de la oficina pagó un gasto del transporte con su plata y pide que se lo devuelvan.
 * Gerencia lo aprueba y registra la transferencia. Quién puede qué, y todas las reglas, las decide la base.
 */
export type EstadoReintegro = 'pedido' | 'aprobado' | 'pagado' | 'rechazado' | 'anulado';
export const ETIQUETA_REINTEGRO: Record<EstadoReintegro, string> = {
  pedido: 'Esperando a Gerencia',
  aprobado: 'Aprobado: falta la transferencia',
  pagado: 'Transferido',
  rechazado: 'Rechazado',
  anulado: 'Anulado',
};

export interface Reintegro {
  id: number;
  numero: string;
  estado: EstadoReintegro;
  fecha: string | null;
  solicitante: string;
  mio: boolean;
  tipo: string;
  camion: string | null;
  moneda: string;
  importe: number;
  detalle: string;
  comprobante: string | null;
  motivo: string | null;
  resueltoPor: string | null;
  pagadoEl: string | null;
  cuenta: string | null;
}
export interface Reintegros {
  puedoPedir: boolean;
  puedoResolver: boolean;
  puedoPagar: boolean;
  monedaBase: string;
  tipos: { codigo: string; nombre: string }[];
  monedas: string[];
  camiones: { id: number; patente: string }[];
  reintegros: Reintegro[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const txt = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const ESTADOS: readonly string[] = ['pedido', 'aprobado', 'pagado', 'rechazado', 'anulado'];

export function parsearReintegros(d: unknown): Reintegros {
  const x = obj(d);
  return {
    puedoPedir: x.puedo_pedir === true,
    puedoResolver: x.puedo_resolver === true,
    puedoPagar: x.puedo_pagar === true,
    monedaBase: txt(x.moneda_base) ?? 'CLP',
    tipos: arr(x.tipos).map((t) => ({ codigo: txt(obj(t).codigo) ?? '', nombre: txt(obj(t).nombre) ?? '' })),
    monedas: arr(x.monedas).filter((m): m is string => typeof m === 'string'),
    camiones: arr(x.camiones).map((c) => ({ id: Number(obj(c).id), patente: txt(obj(c).patente) ?? '' })),
    reintegros: arr(x.reintegros).map((r) => {
      const y = obj(r);
      const estado = txt(y.estado) ?? 'pedido';
      return {
        id: Number(y.id),
        numero: txt(y.numero) ?? '',
        estado: (ESTADOS.includes(estado) ? estado : 'pedido') as EstadoReintegro,
        fecha: txt(y.fecha),
        solicitante: txt(y.solicitante) ?? '',
        mio: y.mio === true,
        tipo: txt(y.tipo) ?? '',
        camion: txt(y.camion),
        moneda: txt(y.moneda) ?? '',
        importe: Number(y.importe) || 0,
        detalle: txt(y.detalle) ?? '',
        comprobante: txt(y.comprobante),
        motivo: txt(y.motivo),
        resueltoPor: txt(y.resuelto_por),
        pagadoEl: txt(y.pagado_el),
        cuenta: txt(y.cuenta),
      };
    }),
  };
}

/** Lo que tiene para hacer quien mira: aprobar (no los propios) y transferir. */
export const reintegrosParaMi = (d: Reintegros) => ({
  porAprobar: d.puedoResolver ? d.reintegros.filter((r) => r.estado === 'pedido' && !r.mio) : [],
  porTransferir: d.puedoPagar ? d.reintegros.filter((r) => r.estado === 'aprobado') : [],
});

/* Solo forma: las reglas las aplica la base. */
const id = z.number().int().positive();
const monto = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? v : (leerNumero(v) ?? NaN)))
  .refine((v) => Number.isFinite(v) && v > 0, 'Escribí el importe.');
const montoOpc = z
  .union([z.number(), z.string(), z.null()])
  .transform((v) => (v === null || v === '' ? null : typeof v === 'number' ? v : (leerNumero(v) ?? NaN)))
  .refine((v) => v === null || (Number.isFinite(v) && v > 0), 'Revisá el monto.');
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elegí la fecha.');

export const pedirReintegroSchema = z.object({
  fecha,
  tipo: z.string().trim().min(1, 'Elegí qué tipo de gasto es.'),
  camionId: id.nullable(),
  general: z.boolean(),
  moneda: z.string().trim().length(3, 'Elegí la moneda.'),
  importe: monto,
  detalle: z.string().trim().min(3, 'Escribí qué fue el gasto.').max(300),
  comprobante: z.string().regex(/^[A-Za-z0-9/_.-]{3,300}$/, 'Subí la foto del comprobante.'),
  hash: z.string().regex(/^[0-9a-f]{32,128}$/).nullable(),
  nombreArchivo: z.string().max(200).nullable(),
});
export type PedirReintegroEntrada = z.infer<typeof pedirReintegroSchema>;
export const resolverReintegroSchema = z.object({ id, aprobar: z.boolean(), motivo: z.string().trim().max(300) });
export const pagarReintegroSchema = z.object({ id, fecha, cuentaId: id, montoCuenta: montoOpc });
export type PagarReintegroEntrada = z.infer<typeof pagarReintegroSchema>;
export const anularReintegroSchema = z.object({ id, motivo: z.string().trim().min(3, 'Escribí el motivo.').max(300) });
