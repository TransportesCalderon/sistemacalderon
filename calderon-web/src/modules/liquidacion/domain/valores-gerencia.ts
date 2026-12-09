import type { Json } from '@/shared/types/database.generated';

/**
 * Migración 449: los dos números de la liquidación que no calcula el sistema; los fija Gerencia.
 * El precio del litro de combustible que se descuenta al chofer y cuántos CLP se descuentan por cada ARS 1.000.
 */
export type ValoresGerencia = {
  periodo: string;
  /** Desde qué período rigen (null: todavía no se cargó ninguno) */
  rigeDesde: string | null;
  combustibleClpPorLitro: number | null;
  clpPor1000Ars: number | null;
  cargadoPor: string | null;
  /** Solo Gerencia o TI (lo decide la base) */
  puedeCambiar: boolean;
  /** Liquidaciones del período en borrador: no cambian solas, hay que volver a prepararlas */
  enBorrador: number;
};

type Obj = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const txt = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function parsearValoresGerencia(j: Json | null): ValoresGerencia {
  const x = (j && typeof j === 'object' && !Array.isArray(j) ? j : {}) as Obj;
  return {
    periodo: txt(x.periodo) ?? '',
    rigeDesde: txt(x.rige_desde),
    combustibleClpPorLitro: num(x.combustible_clp_por_litro),
    clpPor1000Ars: num(x.clp_por_1000_ars),
    cargadoPor: txt(x.cargado_por),
    puedeCambiar: x.puede_cambiar === true,
    enBorrador: num(x.en_borrador) ?? 0,
  };
}

/** «1520» → «1.520»; con decimales, coma: «1250.5» → «1.250,5» */
export const enMiles = (v: number | null): string => (v === null ? '—' : v.toLocaleString('es-CL', { maximumFractionDigits: 2 }));

/** Cuánto es en CLP un importe en ARS con el valor de Gerencia (la cuenta de verdad la hace la base; esto es el ejemplo en pantalla) */
export const arsEnClp = (ars: number, clpPor1000Ars: number | null): number | null => (clpPor1000Ars === null ? null : Math.round((ars * clpPor1000Ars) / 10) / 100);
