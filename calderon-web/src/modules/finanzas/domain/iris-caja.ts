/**
 * Migración 418 · «Iris recomienda»: el consejo de qué pagar primero, con las prioridades de la empresa (combustible y
 * fondos de los choferes → sueldos del 4.º día hábil → ningún leasing con 3 cuotas atrasadas → lo demás). Lo arma la
 * base (fin.fn_iris_caja) con los textos ya escritos para Gerencia; acá solo se lee.
 */
export type EstadoIris = 'rojo' | 'ambar' | 'verde' | 'gris';
export type CodigoPrioridad = 'operar' | 'sueldos' | 'leasing' | 'resto';

export interface ContratoIris {
  contrato: string;
  vencidas: number;
  estado: EstadoIris;
  texto: string;
  paraDejarloEn1: number;
  alcanza: boolean;
}
export interface PagoIris {
  aQuien: string;
  monto: number;
  porQue: string;
}
export interface PrioridadIris {
  orden: number;
  codigo: CodigoPrioridad;
  estado: EstadoIris;
  titulo: string;
  texto: string;
  porQue: string;
  falta: number;
  fecha: string | null;
  contratos: ContratoIris[];
  pagos: PagoIris[];
  despues: string | null;
}
export interface ConsejoIris {
  hoy: string;
  estado: EstadoIris;
  titulo: string;
  plata: number;
  entra: number;
  fechaSueldos: string | null;
  prioridades: PrioridadIris[];
  datosQueFaltan: string[];
  reglas: string;
}

const ESTADOS: readonly EstadoIris[] = ['rojo', 'ambar', 'verde', 'gris'];
const CODIGOS: readonly CodigoPrioridad[] = ['operar', 'sueldos', 'leasing', 'resto'];
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const estado = (v: unknown): EstadoIris => ESTADOS.find((e) => e === v) ?? 'gris';

export function parsearConsejoIris(v: unknown): ConsejoIris | null {
  const o = obj(v);
  const titulo = txt(o.titulo);
  if (!titulo) return null;
  return {
    hoy: txt(o.hoy) ?? '',
    estado: estado(o.estado),
    titulo,
    plata: num(o.plata),
    entra: num(o.entra),
    fechaSueldos: txt(o.fecha_sueldos),
    prioridades: arr(o.prioridades)
      .map(obj)
      .flatMap((p) => {
        const codigo = CODIGOS.find((c) => c === p.codigo);
        if (!codigo) return [];
        return [
          {
            orden: num(p.orden),
            codigo,
            estado: estado(p.estado),
            titulo: txt(p.titulo) ?? '',
            texto: txt(p.texto) ?? '',
            porQue: txt(p.por_que) ?? '',
            falta: num(p.falta),
            fecha: txt(p.fecha),
            contratos: arr(p.contratos)
              .map(obj)
              .filter((c) => txt(c.contrato))
              .map((c) => ({
                contrato: String(c.contrato),
                vencidas: num(c.vencidas),
                estado: estado(c.estado),
                texto: txt(c.texto) ?? '',
                paraDejarloEn1: num(c.para_dejarlo_en_1),
                alcanza: c.alcanza === true,
              })),
            pagos: arr(p.pagos)
              .map(obj)
              .filter((x) => txt(x.a_quien))
              .map((x) => ({ aQuien: String(x.a_quien), monto: num(x.monto), porQue: txt(x.por_que) ?? '' })),
            despues: txt(p.despues),
          },
        ];
      })
      .sort((a, b) => a.orden - b.orden),
    datosQueFaltan: arr(o.datos_que_faltan).filter((a): a is string => typeof a === 'string' && a.trim() !== ''),
    reglas: txt(obj(o.reglas).texto) ?? '',
  };
}

/** Plata como la lee Gerencia: «$ 4,8 millones», «$ 950.000». */
export function plataClara(v: number): string {
  const a = Math.abs(v);
  const s = v < 0 ? '−' : '';
  if (a >= 1_000_000) return `${s}$ ${(Math.round(a / 100_000) / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 })} millones`;
  return `${s}$ ${Math.round(a).toLocaleString('es-AR')}`;
}

/** Monto escrito a mano: «150 millones», «150.000.000», «4,5 millones» → número; si no se entiende, NaN. */
export function leerMonto(s: string): number {
  const t = s.toLowerCase().replace(/\$/g, '').replace(/\s+/g, ' ').trim();
  if (t === '') return NaN;
  const m = /^([\d.,]+)\s*(millones|millón|millon|mill|m|mm)?$/.exec(t);
  if (!m) return NaN;
  let n = m[1]!;
  if (m[2]) {
    n = n.replace(/\./g, '').replace(',', '.');
    const x = Number(n);
    return Number.isFinite(x) ? Math.round(x * 1_000_000) : NaN;
  }
  n = n.replace(/\./g, '').replace(',', '.');
  const x = Number(n);
  return Number.isFinite(x) ? Math.round(x) : NaN;
}
