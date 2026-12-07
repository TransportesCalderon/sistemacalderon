/**
 * Migración 399 · Viajes › Tablero (de Operaciones). Lo calcula la base (ops.fn_tablero_operaciones);
 * acá solo se pasa a nombres de la web.
 */
type Obj = Record<string, unknown>;
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const s = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const o = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const a = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);

export type SituacionCamion = 'en_ruta_cargado' | 'en_ruta' | 'parado' | 'taller' | 'sin_chofer';

export const ETIQUETA_SITUACION: Record<SituacionCamion, string> = {
  en_ruta_cargado: 'En ruta, cargado',
  en_ruta: 'En ruta',
  parado: 'Parado',
  taller: 'En taller',
  sin_chofer: 'Sin chofer',
};

/**
 * Migración 437 · La meta en escalera: parte de lo que venimos haciendo, sube un escalón cuando se cumple, se mantiene
 * cuando no, y se reacomoda si pasan varios meses sin cumplirla. Queda fija todo el mes.
 */
export interface EscaleraMeta {
  regla: 'inicio' | 'escalon' | 'se_mantiene' | 'reacomodo';
  /** Lo que venimos haciendo, llevado a los días de este mes. */
  nivel: number | null;
  /** Meses seguidos sin cumplir la meta (contando el anterior). */
  fallos: number;
  /** Ya quedó guardada para el mes (false: un mes anterior sin meta guardada; es la que le habría tocado). */
  fijada: boolean;
  metaAnterior: number | null;
  hechasAnterior: number | null;
  mesesDelNivel: number | null;
  escalonPct: number;
}

/** La explicación de la meta del mes, en palabras, sin plata. */
export function textoEscalera(e: EscaleraMeta, meta: number, capacidad: number): string {
  const paso = `un escalón (${e.escalonPct} % de lo que falta hasta lo máximo posible, ${capacidad})`;
  const nivel = e.nivel !== null ? `${e.nivel} operaciones por mes` : 'lo que venimos haciendo';
  const fin = e.fijada ? ' Queda fija todo el mes.' : ' Es la que le habría tocado a ese mes: todavía no se guardaban las metas.';
  switch (e.regla) {
    case 'escalon':
      return `el mes pasado se cumplió la meta (${e.hechasAnterior ?? '—'} de ${e.metaAnterior ?? '—'}), así que sube ${paso}: ${meta}.${fin}`;
    case 'se_mantiene':
      return `el mes pasado no se llegó (${e.hechasAnterior ?? '—'} de ${e.metaAnterior ?? '—'}), así que la meta no sube: se mantiene hasta cumplirla.${fin}`;
    case 'reacomodo':
      return `pasaron varios meses seguidos sin llegar, así que se reacomodó: lo que venimos haciendo (${nivel}) más ${paso}.${fin}`;
    default:
      return `lo que venimos haciendo (${nivel}${e.mesesDelNivel ? `, promedio de ${e.mesesDelNivel === 1 ? 'el último mes' : `los últimos ${e.mesesDelNivel} meses`}` : ''}) más ${paso}.${fin}`;
  }
}

export interface MetaMes {
  hechas: number;
  yaCargadas: number;
  proyeccion: number;
  piso: number | null;
  pisoConCuotas: boolean;
  equilibrioSoloGastos: number | null;
  meta: number;
  /** Migración 430 · de dónde sale la meta: de la rentabilidad del conjunto de operaciones del mes, o del ritmo de las últimas 4 semanas. */
  /** 'reto' (migración 436): el mes anterior + la mejora; el ideal de Gerencia va en `referencia`. */
  metaSegun: 'escalera' | 'reto' | 'contabilidad' | 'rentabilidad' | 'ritmo';
  /** Migración 437 · cómo se llegó a la meta del mes (escalera); null si la base no la manda. */
  escalera: EscaleraMeta | null;
  /** Migración 436 · el ideal: ganar este % sobre lo que se gasta; null si la base no lo manda. */
  idealSobreGastoPct: number | null;
  /** Migración 432 · el mes cuyos números reales se usaron para la meta («AAAA-MM-01»); null si no vino. */
  metaMesReferencia: string | null;
  metaSinTopes: number;
  ultimas4Semanas: number;
  porSemanaUltimas4: number;
  mejoraPct: number;
  capacidad: number;
  capacidadPct: number;
  referenciaMargenPct: number;
  referencia: number | null;
  faltan: number;
  porDia: number | null;
  ritmoPorDia: number | null;
  metaPorSemana: number;
  pisoPorSemana: number | null;
  metaPorCamion: number | null;
  hechasPorCamion: number | null;
  mesPasado: number | null;
  ingresoPorOperacion: number | null;
  gastoPorOperacion: number | null;
  aportePorOperacion: number | null;
  aCubrir: number | null;
  gananciaConLaMeta: number | null;
  margenConLaMetaPct: number | null;
}

export interface Semana {
  desde: string;
  operaciones: number;
  enCurso: boolean;
}

export interface CamionTablero {
  camionId: number;
  patente: string;
  situacion: SituacionCamion;
  chofer: string | null;
  diasParado: number | null;
  operaciones: number | null;
  km: number | null;
  kmVaciosPct: number | null;
}

export interface Pendiente {
  clave: string;
  titulo: string;
  cantidad: number;
  detalle: string | null;
  grave: boolean;
  href: string | null;
}

export interface ClienteTablero {
  clienteId: number | null;
  cliente: string;
  operaciones: number;
  ingresoUsd: number | null;
  aporteUsd: number | null;
  sinPrecio: number;
}

export interface Eficiencia {
  diasPorOperacion: number | null;
  diasPorOperacionAntes: number | null;
  diasPorOperacionMedido: boolean;
  kmVaciosPct: number | null;
  kmVaciosPctAntes: number | null;
  consumo: number | null;
  consumoAntes: number | null;
  /** Migración 439 · consumo final: lo cargado para cada viaje (telemetría + diferencias), de los cierres aprobados del período. */
  consumoFinal: number | null;
  consumoFinalAntes: number | null;
  /** La telemetría de esos mismos viajes, para comparar parejo. */
  consumoFinalTelemetria: number | null;
  /** Litros de diferencia entre lo cargado y lo que midió la telemetría en esos viajes (+ = se cargó de más). */
  consumoFinalDiferenciaL: number | null;
  consumoFinalCierres: number | null;
  aTiempoPct: number | null;
  aTiempoPctAntes: number | null;
  entregasConHora: number;
  operacionesPorCamion: number | null;
}

export interface TableroOperaciones {
  hoy: string;
  mes: string;
  /** Migración 425 · es un mes anterior, ya terminado (el tablero está parado en su último día). */
  cerrado: boolean;
  /** Migración 425 · el primer mes con operaciones (para elegir mes); null si la base no lo informa. */
  primerMes: string | null;
  dia: number;
  diasDelMes: number;
  diasQueQuedan: number;
  meta: MetaMes;
  semanas: Semana[];
  flota: { total: number; disponibles: number; trabajando: number; estados: { situacion: SituacionCamion; cantidad: number }[]; parados: CamionTablero[] };
  eficiencia: Eficiencia;
  orden: Pendiente[];
  clientes: ClienteTablero[];
  camiones: CamionTablero[];
  avisos: string[];
}

const camion = (x: Obj): CamionTablero => ({
  camionId: Number(x.camion_id),
  patente: s(x.patente) ?? '',
  situacion: (s(x.situacion) ?? 'parado') as SituacionCamion,
  chofer: s(x.chofer),
  diasParado: n(x.dias_parado),
  operaciones: n(x.operaciones),
  km: n(x.km),
  kmVaciosPct: n(x.km_vacios_pct),
});

function escalera(raw: unknown): EscaleraMeta | null {
  const e = o(raw);
  const regla = s(e.regla);
  if (regla !== 'inicio' && regla !== 'escalon' && regla !== 'se_mantiene' && regla !== 'reacomodo') return null;
  return {
    regla,
    nivel: n(e.nivel),
    fallos: n(e.fallos) ?? 0,
    fijada: e.fijada === true,
    metaAnterior: n(e.meta_anterior),
    hechasAnterior: n(e.hechas_anterior),
    mesesDelNivel: n(e.meses_del_nivel),
    escalonPct: n(e.escalon_pct) ?? 25,
  };
}

export function parsearTablero(raw: unknown): TableroOperaciones {
  const r = o(raw);
  const m = o(r.meta);
  const f = o(r.flota);
  const e = o(r.eficiencia);
  return {
    hoy: s(r.hoy) ?? '',
    mes: s(r.mes) ?? '',
    cerrado: r.cerrado === true,
    primerMes: s(r.primer_mes),
    dia: n(r.dia) ?? 1,
    diasDelMes: n(r.dias_del_mes) ?? 30,
    diasQueQuedan: n(r.dias_que_quedan) ?? 0,
    meta: {
      hechas: n(m.hechas) ?? 0,
      yaCargadas: n(m.ya_cargadas_para_el_mes) ?? 0,
      proyeccion: n(m.proyeccion) ?? 0,
      piso: n(m.piso),
      pisoConCuotas: m.piso_con_cuotas === true,
      equilibrioSoloGastos: n(m.equilibrio_solo_gastos),
      meta: n(m.meta) ?? 0,
      idealSobreGastoPct: n(m.ideal_sobre_gasto_pct),
      escalera: escalera(m.meta_escalera),
      metaSegun: m.meta_segun === 'escalera' ? 'escalera' : m.meta_segun === 'reto' ? 'reto' : m.meta_segun === 'contabilidad' ? 'contabilidad' : m.meta_segun === 'rentabilidad' ? 'rentabilidad' : 'ritmo',
      metaMesReferencia: s(m.meta_mes_referencia),
      metaSinTopes: n(m.meta_sin_topes) ?? 0,
      ultimas4Semanas: n(m.ultimas_4_semanas) ?? 0,
      porSemanaUltimas4: n(m.por_semana_ultimas_4) ?? 0,
      mejoraPct: n(m.mejora_pct) ?? 0,
      capacidad: n(m.capacidad) ?? 0,
      capacidadPct: n(m.capacidad_pct) ?? 0,
      referenciaMargenPct: n(m.referencia_margen_pct) ?? 12,
      referencia: n(m.referencia),
      faltan: n(m.faltan) ?? 0,
      porDia: n(m.por_dia),
      ritmoPorDia: n(m.ritmo_por_dia),
      metaPorSemana: n(m.meta_por_semana) ?? 0,
      pisoPorSemana: n(m.piso_por_semana),
      metaPorCamion: n(m.meta_por_camion),
      hechasPorCamion: n(m.hechas_por_camion),
      mesPasado: n(m.mes_pasado),
      ingresoPorOperacion: n(m.ingreso_por_operacion_usd),
      gastoPorOperacion: n(m.gasto_por_operacion_usd),
      aportePorOperacion: n(m.aporte_por_operacion_usd),
      aCubrir: n(m.a_cubrir_usd),
      gananciaConLaMeta: n(m.ganancia_con_la_meta_usd),
      margenConLaMetaPct: n(m.margen_con_la_meta_pct),
    },
    semanas: a(r.semanas).map((x) => ({ desde: s(x.desde) ?? '', operaciones: n(x.operaciones) ?? 0, enCurso: x.en_curso === true })),
    flota: {
      total: n(f.total) ?? 0,
      disponibles: n(f.disponibles) ?? 0,
      trabajando: n(f.trabajando) ?? 0,
      estados: a(f.estados).map((x) => ({ situacion: (s(x.situacion) ?? 'parado') as SituacionCamion, cantidad: n(x.cantidad) ?? 0 })),
      parados: a(f.parados).map(camion),
    },
    eficiencia: {
      diasPorOperacion: n(e.dias_por_operacion),
      diasPorOperacionAntes: n(e.dias_por_operacion_antes),
      diasPorOperacionMedido: e.dias_por_operacion_medido === true,
      kmVaciosPct: n(e.km_vacios_pct),
      kmVaciosPctAntes: n(e.km_vacios_pct_antes),
      consumo: n(e.consumo_l_100km),
      consumoAntes: n(e.consumo_l_100km_antes),
      consumoFinal: n(e.consumo_final_l_100km),
      consumoFinalAntes: n(e.consumo_final_l_100km_antes),
      consumoFinalTelemetria: n(e.consumo_final_telemetria_l_100km),
      consumoFinalDiferenciaL: n(e.consumo_final_diferencia_l),
      consumoFinalCierres: n(e.consumo_final_cierres),
      aTiempoPct: n(e.a_tiempo_pct),
      aTiempoPctAntes: n(e.a_tiempo_pct_antes),
      entregasConHora: n(e.entregas_con_hora) ?? 0,
      operacionesPorCamion: n(e.operaciones_por_camion),
    },
    orden: a(r.orden).map((x) => ({
      clave: s(x.clave) ?? '',
      titulo: s(x.titulo) ?? '',
      cantidad: n(x.cantidad) ?? 0,
      detalle: s(x.detalle),
      grave: x.grave === true,
      href: s(x.href),
    })),
    clientes: a(r.clientes).map((x) => ({
      clienteId: n(x.cliente_id),
      cliente: s(x.cliente) ?? 'Sin nombre',
      operaciones: n(x.operaciones) ?? 0,
      ingresoUsd: n(x.ingreso_usd),
      aporteUsd: n(x.aporte_usd),
      sinPrecio: n(x.sin_precio) ?? 0,
    })),
    camiones: a(r.camiones).map(camion),
    avisos: Array.isArray(r.avisos) ? (r.avisos as unknown[]).map(String) : [],
  };
}

/** La frase de arriba: cómo viene el mes contra la meta y el piso. */
export function situacionMeta(m: MetaMes, cerrado = false): { tono: 'bien' | 'justo' | 'mal'; texto: string } {
  // Migración 425 · un mes que ya terminó: cómo cerró
  if (cerrado) {
    if (m.hechas >= m.meta) return { tono: 'bien', texto: `El mes cerró en ${m.hechas} operaciones: se cumplió la meta (${m.meta}).` };
    if (m.piso !== null && m.hechas >= m.piso)
      return { tono: 'justo', texto: `El mes cerró en ${m.hechas} operaciones: cubrió los gastos (${m.piso}) pero no llegó a la meta (${m.meta}).` };
    if (m.piso !== null)
      return { tono: 'mal', texto: `El mes cerró en ${m.hechas} operaciones y para cubrir los gastos hacían falta ${m.piso}: faltaron ${m.piso - m.hechas}.` };
    return { tono: 'justo', texto: `El mes cerró en ${m.hechas} operaciones; la meta era ${m.meta}.` };
  }
  if (m.proyeccion >= m.meta) return { tono: 'bien', texto: `Vamos bien: a este ritmo cerramos el mes en ${m.proyeccion} operaciones y la meta es ${m.meta}.` };
  if (m.piso !== null && m.proyeccion >= m.piso)
    return { tono: 'justo', texto: `A este ritmo cerramos en ${m.proyeccion}: cubrimos los gastos (${m.piso}) pero no llegamos a la meta (${m.meta}).` };
  if (m.piso !== null)
    return { tono: 'mal', texto: `A este ritmo cerramos en ${m.proyeccion} y para cubrir los gastos hacen falta ${m.piso}: faltan ${m.piso - m.proyeccion} para no perder plata.` };
  return { tono: 'justo', texto: `A este ritmo cerramos en ${m.proyeccion} operaciones; la meta es ${m.meta}.` };
}
