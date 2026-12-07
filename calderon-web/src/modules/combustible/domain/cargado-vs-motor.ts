/**
 * Migración 440 · Combustible › Cargado vs. motor › Resumen. Lo calcula la base (fue.fn_cargado_vs_motor_resumen) con los
 * cierres de viaje aprobados; acá solo se pasa a nombres de la web y se arman los textos de «subió / bajó».
 * Cargado = lo que se le cargó al camión para el viaje. Motor = lo que midió la telemetría. Diferencia = cargado − motor.
 */
type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const a = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const t = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

export interface FilaCvm {
  desde: string;
  hasta: string;
  enCurso: boolean;
  viajes: number;
  km: number;
  cargadoL: number;
  motorL: number;
  /** Litros cargados de más que lo que midió el motor (negativo: de menos). */
  difL: number;
  l100Cargado: number | null;
  l100Motor: number | null;
  difL100: number | null;
  /** La diferencia como % de lo que midió el motor. */
  difPct: number | null;
}
export interface FilaDeCvm extends FilaCvm {
  id: number;
  nombre: string;
  antes: FilaCvm | null;
}
export type EstadoCvm = 'rojo' | 'ambar' | 'verde' | 'gris';
export interface IrisCvm {
  estado: EstadoCvm;
  titulo: string;
  general: string[];
  particular: string[];
  datosQueFaltan: string[];
}
export interface ResumenCvm {
  hoy: string;
  /** Migración 441 · qué se compara: sin mes, las últimas 4 semanas contra las 4 anteriores; con mes, ese mes contra el anterior. */
  periodo: { mes: string | null; ahora: string; antes: string };
  /** El primer mes con cierres aprobados (para elegir período); null si la base no lo manda. */
  primerMes: string | null;
  flota: FilaCvm;
  flotaAntes: FilaCvm;
  semanas: FilaCvm[];
  meses: FilaCvm[];
  camiones: FilaDeCvm[];
  choferes: FilaDeCvm[];
  umbrales: { atencionPct: number; alertaPct: number };
  iris: IrisCvm;
}

const fila = (raw: unknown): FilaCvm => {
  const f = o(raw);
  return {
    desde: String(f.desde ?? ''),
    hasta: String(f.hasta ?? ''),
    enCurso: f.en_curso === true,
    viajes: n(f.viajes) ?? 0,
    km: n(f.km) ?? 0,
    cargadoL: n(f.cargado_l) ?? 0,
    motorL: n(f.motor_l) ?? 0,
    difL: n(f.dif_l) ?? 0,
    l100Cargado: n(f.l100_cargado),
    l100Motor: n(f.l100_motor),
    difL100: n(f.dif_l100),
    difPct: n(f.dif_pct),
  };
};
const filaDe = (raw: unknown): FilaDeCvm => {
  const f = o(raw);
  return { ...fila(f), id: n(f.id) ?? 0, nombre: String(f.nombre ?? '—'), antes: f.antes && typeof f.antes === 'object' ? fila(f.antes) : null };
};

export function parsearResumenCvm(raw: unknown): ResumenCvm {
  const r = o(raw);
  const i = o(r.iris);
  const u = o(r.umbrales);
  const estado = String(i.estado ?? 'gris');
  const p = o(r.periodo);
  return {
    hoy: String(r.hoy ?? ''),
    periodo: { mes: p.mes ? String(p.mes) : null, ahora: String(p.ahora ?? 'las últimas 4 semanas'), antes: String(p.antes ?? 'las 4 semanas anteriores') },
    primerMes: r.primer_mes ? String(r.primer_mes) : null,
    flota: fila(r.flota),
    flotaAntes: fila(r.flota_antes),
    semanas: a(r.semanas).map(fila),
    meses: a(r.meses).map(fila),
    camiones: a(r.camiones).map(filaDe),
    choferes: a(r.choferes).map(filaDe),
    umbrales: { atencionPct: n(u.atencion_pct) ?? 5, alertaPct: n(u.alerta_pct) ?? 8 },
    iris: {
      estado: estado === 'rojo' || estado === 'ambar' || estado === 'verde' ? estado : 'gris',
      titulo: String(i.titulo ?? ''),
      general: t(i.general),
      particular: t(i.particular),
      datosQueFaltan: t(i.datos_que_faltan),
    },
  };
}

export type Tendencia = 'bajo' | 'subio' | 'igual' | null;

/** Cómo cambió un número contra el período anterior. Con menos de `piso` de diferencia se toma como igual. */
export function tendencia(ahora: number | null, antes: number | null, piso = 0.1): Tendencia {
  if (ahora === null || antes === null) return null;
  if (ahora < antes - piso) return 'bajo';
  if (ahora > antes + piso) return 'subio';
  return 'igual';
}

/** «bajó 0,4», «subió 1,2», «igual» o «—» (sin dato para comparar). */
export function textoTendencia(ahora: number | null, antes: number | null, formato: (v: number) => string, piso = 0.1): string {
  const x = tendencia(ahora, antes, piso);
  if (x === null || ahora === null || antes === null) return '—';
  if (x === 'igual') return 'igual';
  return `${x === 'bajo' ? 'bajó' : 'subió'} ${formato(Math.abs(ahora - antes))}`;
}

/** El color de una diferencia según los umbrales de la base. */
export function tonoDiferencia(pct: number | null, u: { atencionPct: number; alertaPct: number }): 'bien' | 'atencion' | 'alto' | 'raro' | null {
  if (pct === null) return null;
  if (pct <= -u.atencionPct) return 'raro';
  if (pct >= u.alertaPct) return 'alto';
  if (pct >= u.atencionPct) return 'atencion';
  return 'bien';
}
