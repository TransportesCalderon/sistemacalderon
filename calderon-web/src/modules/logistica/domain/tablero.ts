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

export interface MetaMes {
  hechas: number;
  yaCargadas: number;
  proyeccion: number;
  piso: number | null;
  pisoConCuotas: boolean;
  equilibrioSoloGastos: number | null;
  meta: number;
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
  aTiempoPct: number | null;
  aTiempoPctAntes: number | null;
  entregasConHora: number;
  operacionesPorCamion: number | null;
}

/**
 * Migración 427 · La meta en plata (USD): lo que deja el conjunto de las operaciones del mes contra lo que hay que cubrir.
 * En el mes en curso, «proyectado» es a este ritmo; en un mes cerrado es lo que pasó.
 */
export interface PlataMes {
  ingreso: number;
  gastoDeLosViajes: number;
  aporte: number;
  aCubrir: number;
  conCuotas: boolean;
  ingresoProyectado: number;
  aporteProyectado: number;
  resultadoProyectado: number;
  margenProyectadoPct: number | null;
  metaMargenPct: number;
  metaAporte: number;
  faltaEquilibrio: number;
  faltaMeta: number;
  aportePorOperacion: number | null;
  sinPrecio: number;
}

export interface TableroOperaciones {
  hoy: string;
  mes: string;
  /** Migración 427 · null si la base no la tiene o Iris no pudo medir el gasto por operación. */
  plata: PlataMes | null;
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

function plata(raw: unknown): PlataMes | null {
  const p = o(raw);
  if (n(p.a_cubrir_usd) === null || n(p.aporte_usd) === null) return null;
  return {
    ingreso: n(p.ingreso_usd) ?? 0,
    gastoDeLosViajes: n(p.gasto_de_los_viajes_usd) ?? 0,
    aporte: n(p.aporte_usd) ?? 0,
    aCubrir: n(p.a_cubrir_usd) ?? 0,
    conCuotas: p.con_cuotas === true,
    ingresoProyectado: n(p.ingreso_proyectado_usd) ?? 0,
    aporteProyectado: n(p.aporte_proyectado_usd) ?? 0,
    resultadoProyectado: n(p.resultado_proyectado_usd) ?? 0,
    margenProyectadoPct: n(p.margen_proyectado_pct),
    metaMargenPct: n(p.meta_margen_pct) ?? 12,
    metaAporte: n(p.meta_aporte_usd) ?? 0,
    faltaEquilibrio: n(p.falta_equilibrio_usd) ?? 0,
    faltaMeta: n(p.falta_meta_usd) ?? 0,
    aportePorOperacion: n(p.aporte_por_operacion_del_mes_usd),
    sinPrecio: n(p.sin_precio) ?? 0,
  };
}

const usdTexto = (v: number) => `${Math.round(v).toLocaleString('es-AR')} USD`;

/**
 * Migración 427 · La frase de la meta mirando la plata del conjunto, no la cantidad de operaciones:
 * bien = cubre todo y deja el margen pedido; justo = cubre todo pero no llega al margen; mal = no cubre.
 */
export function situacionPlata(p: PlataMes, cerrado: boolean, operaciones: number): { tono: 'bien' | 'justo' | 'mal'; texto: string } {
  const cubrir = p.conCuotas ? 'los gastos fijos y las cuotas' : 'los gastos fijos';
  const margen = p.margenProyectadoPct === null ? '' : ` (${p.margenProyectadoPct.toLocaleString('es-AR')} % de lo facturado)`;
  const inicio = cerrado
    ? `Las ${operaciones} operaciones del mes dejaron ${usdTexto(p.aporte)} después de los gastos de hacerlas y había que cubrir ${usdTexto(p.aCubrir)} de ${cubrir}`
    : `A este ritmo, las operaciones del mes dejan ${usdTexto(p.aporteProyectado)} después de los gastos de hacerlas y hay que cubrir ${usdTexto(p.aCubrir)} de ${cubrir}`;
  if (p.faltaMeta <= 0)
    return { tono: 'bien', texto: `${inicio}: ${cerrado ? 'quedaron' : 'quedan'} ${usdTexto(p.resultadoProyectado)}${margen}. ${cerrado ? 'Se cumplió la meta' : 'Vamos bien: se cumple la meta'} de ganar ${p.metaMargenPct} %.` };
  if (p.faltaEquilibrio <= 0)
    return { tono: 'justo', texto: `${inicio}: ${cerrado ? 'quedaron' : 'quedan'} ${usdTexto(p.resultadoProyectado)}${margen}. ${cerrado ? 'Se cubrió todo, pero faltaron' : 'Se cubre todo, pero faltan'} ${usdTexto(p.faltaMeta)} para la meta de ganar ${p.metaMargenPct} %.` };
  return { tono: 'mal', texto: `${inicio}: ${cerrado ? 'faltaron' : 'faltan'} ${usdTexto(p.faltaEquilibrio)} para no perder plata.` };
}

/** Cuántas operaciones como las del mes hacen falta para juntar esa plata; null si no se puede decir. */
export function operacionesQueFaltan(p: PlataMes, falta: number): number | null {
  if (falta <= 0 || !p.aportePorOperacion || p.aportePorOperacion <= 0) return null;
  return Math.ceil(falta / p.aportePorOperacion);
}

export function parsearTablero(raw: unknown): TableroOperaciones {
  const r = o(raw);
  const m = o(r.meta);
  const f = o(r.flota);
  const e = o(r.eficiencia);
  return {
    hoy: s(r.hoy) ?? '',
    mes: s(r.mes) ?? '',
    plata: plata(r.plata),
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
