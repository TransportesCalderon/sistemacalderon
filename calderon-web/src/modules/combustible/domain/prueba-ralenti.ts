import { z } from 'zod';
import { leerNumero } from '@/shared/lib/numeros';

/**
 * Migración 455 · Prueba de ralentí por camión: lo que el camión consume de verdad en ralentí (medido con probeta)
 * contra lo que informa la telemetría. La diferencia por hora corrige el cierre de viaje y el ralentí del mes.
 * Todas las cuentas y los controles los hace la base; acá solo se lee y se arma el ejemplo en pantalla.
 */
export type PruebaVigente = { id: number; medidoLH: number; telemetriaLH: number; diferenciaLH: number; fecha: string; aplicaDesde: string };
export type CamionProbado = { camionId: number; patente: string; prueba: PruebaVigente | null };
export type PruebaRalenti = {
  id: number;
  camionId: number;
  patente: string;
  fecha: string;
  minutos: number;
  litrosMedidos: number;
  litrosTelemetria: number;
  medidoLH: number;
  telemetriaLH: number;
  diferenciaLH: number;
  aplicaDesde: string;
  instrumento: string | null;
  observacion: string | null;
  vigente: boolean;
  motivoAnulacion: string | null;
  cargadaPor: string | null;
  /** Migración 504: quién hizo la prueba (no es quien la cargó en el sistema). null en las anteriores. */
  realizadaPor: string | null;
};
/** Un cierre ya aprobado de un camión con prueba: cuánto se habría descontado de menos (no se toca). */
export type CierreQueCambiaria = {
  cierreId: number;
  numero: string;
  patente: string;
  chofer: string | null;
  llegada: string;
  horasRalenti: number;
  descontadoL: number;
  descontariaL: number;
  deMenosL: number;
};
export type PruebasRalenti = {
  puedeCargar: boolean;
  promedio: { camiones: number; medidoLH: number; telemetriaLH: number; diferenciaLH: number } | null;
  camiones: CamionProbado[];
  pruebas: PruebaRalenti[];
  cierresAprobados: CierreQueCambiaria[];
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: unknown): number => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v));
const txt = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function parsearPruebasRalenti(raw: unknown): PruebasRalenti {
  const j = obj(raw);
  const pr = j.promedio ? obj(j.promedio) : null;
  return {
    puedeCargar: j.puede_cargar === true,
    promedio: pr ? { camiones: num(pr.camiones), medidoLH: num(pr.medido_l_h), telemetriaLH: num(pr.telemetria_l_h), diferenciaLH: num(pr.diferencia_l_h) } : null,
    camiones: arr(j.camiones).map((c) => {
      const p = c.prueba ? obj(c.prueba) : null;
      return {
        camionId: num(c.camion_id),
        patente: txt(c.patente) ?? '',
        prueba: p ? { id: num(p.id), medidoLH: num(p.medido_l_h), telemetriaLH: num(p.telemetria_l_h), diferenciaLH: num(p.diferencia_l_h), fecha: txt(p.fecha) ?? '', aplicaDesde: txt(p.aplica_desde) ?? '' } : null,
      };
    }),
    pruebas: arr(j.pruebas).map((p) => ({
      id: num(p.id),
      camionId: num(p.camion_id),
      patente: txt(p.patente) ?? '',
      fecha: txt(p.fecha) ?? '',
      minutos: num(p.minutos),
      litrosMedidos: num(p.litros_medidos),
      litrosTelemetria: num(p.litros_telemetria),
      medidoLH: num(p.medido_l_h),
      telemetriaLH: num(p.telemetria_l_h),
      diferenciaLH: num(p.diferencia_l_h),
      aplicaDesde: txt(p.aplica_desde) ?? '',
      instrumento: txt(p.instrumento),
      observacion: txt(p.observacion),
      vigente: p.estado === 'vigente',
      motivoAnulacion: txt(p.motivo_anulacion),
      cargadaPor: txt(p.cargada_por),
      realizadaPor: txt(p.realizada_por),
    })),
    cierresAprobados: arr(j.cierres_aprobados).map((c) => ({
      cierreId: num(c.cierre_id),
      numero: txt(c.numero) ?? '',
      patente: txt(c.patente) ?? '',
      chofer: txt(c.chofer),
      llegada: txt(c.llegada) ?? '',
      horasRalenti: num(c.horas_ralenti),
      descontadoL: num(c.descontado_l),
      descontariaL: num(c.descontaria_l),
      deMenosL: num(c.de_menos_l),
    })),
  };
}

/** El ejemplo en pantalla mientras se escribe: litros por hora que la telemetría no cuenta (null si falta un dato). */
export function diferenciaPorHora(minutos: string, medidos: string, telemetria: string): number | null {
  const m = leerNumero(minutos);
  const a = leerNumero(medidos);
  const b = leerNumero(telemetria);
  if (m === null || a === null || b === null || m <= 0) return null;
  return Math.round(((a - b) * 60 * 100) / m) / 100;
}

const numero = z.union([z.number(), z.string()]).transform((v) => (typeof v === 'number' ? v : (leerNumero(v) ?? NaN)));
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elegí la fecha.');
/** Solo forma: lo que es válido lo decide la base. */
export const pruebaRalentiSchema = z.object({
  camionId: z.number().int().positive('Elegí el camión.'),
  fecha,
  minutos: numero,
  litrosMedidos: numero,
  litrosTelemetria: numero,
  aplicaDesde: fecha,
  realizadaPor: z.string().trim().min(3, 'Escribí el nombre de quien hizo la prueba.').max(120),
  instrumento: z.string().trim().max(200).nullable(),
  observacion: z.string().trim().max(500).nullable(),
});
export type PruebaRalentiEntrada = z.output<typeof pruebaRalentiSchema>;
export const anularPruebaRalentiSchema = z.object({ id: z.number().int().positive(), motivo: z.string().trim().min(1, 'Escribí por qué se anula.').max(300) });
