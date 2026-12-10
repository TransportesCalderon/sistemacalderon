import { RepoError, type Db } from '@/shared/repository/types';

/**
 * IA-3 · Iris, el asistente de IA (base: migración 126, IA-2; nombre: migración 128). La base arma el pedido, hace las
 * lecturas con los permisos de quien pregunta, llama a Claude y guarda todo; acá solo se muestra.
 */
export const VERSION_ASISTENTE = 126;
/** Nombre de la asistente (pedido de Gerencia, 30/10/2026). */
export const NOMBRE_ASISTENTE = 'Iris';

export interface Sugerida {
  codigo: string;
  pregunta: string;
}
export interface EstadoAsistente {
  puede: boolean;
  activo: boolean;
  conClave: boolean;
  conPgNet: boolean;
  quedanHoy: number;
  sugeridas: Sugerida[];
}
export interface Fuente {
  herramienta: string;
  etiqueta: string;
  pantalla: string | null;
  periodo: Record<string, string> | null;
  ok: boolean;
}
export interface Turno {
  id: number;
  conversacionId: number;
  pregunta: string;
  estado: 'pensando' | 'lista' | 'error';
  leyendo: string | null;
  respuesta: string | null;
  error: string | null;
  avisos: string[];
  fuentes: Fuente[];
  util: boolean | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const strN = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

export function parsearEstadoAsistente(raw: unknown): EstadoAsistente {
  const j = obj(raw);
  return {
    puede: j.puede === true,
    activo: j.activo === true,
    conClave: j.con_clave === true,
    conPgNet: j.con_pg_net === true,
    quedanHoy: Number(j.quedan_hoy ?? 0),
    sugeridas: arr(j.sugeridas).map((s) => ({ codigo: String(s.codigo ?? ''), pregunta: String(s.pregunta ?? '') })),
  };
}

export function parsearTurno(raw: unknown): Turno {
  const j = obj(raw);
  const estado = j.estado === 'lista' || j.estado === 'error' ? j.estado : 'pensando';
  return {
    id: Number(j.id),
    conversacionId: Number(j.conversacion_id),
    pregunta: String(j.pregunta ?? ''),
    estado,
    leyendo: strN(j.leyendo),
    respuesta: strN(j.respuesta),
    error: strN(j.error),
    avisos: Array.isArray(j.avisos) ? j.avisos.map(String) : [],
    fuentes: arr(j.fuentes).map((f) => ({
      herramienta: String(f.herramienta ?? ''),
      etiqueta: String(f.etiqueta ?? ''),
      pantalla: strN(f.pantalla),
      periodo: f.periodo && typeof f.periodo === 'object' ? (f.periodo as Record<string, string>) : null,
      ok: f.ok !== false,
    })),
    util: typeof j.util === 'boolean' ? j.util : null,
  };
}

/** Iris 23 · Una conversación anterior, para volver a abrirla. */
export interface ConversacionResumen {
  id: number;
  creada: string;
  /** Cuándo fue la última pregunta. */
  ultima: string;
  preguntas: number;
  primera: string;
  ultimaPregunta: string;
  /** Iris todavía estaba respondiendo la última pregunta. */
  pensando: boolean;
}
export function parsearConversaciones(raw: unknown): ConversacionResumen[] {
  return arr(raw).map((c) => ({
    id: Number(c.id),
    creada: String(c.creada ?? ''),
    ultima: String(c.ultima ?? c.creada ?? ''),
    preguntas: Number(c.preguntas ?? 0),
    primera: String(c.primera ?? ''),
    ultimaPregunta: String(c.ultima_pregunta ?? c.primera ?? ''),
    pensando: c.pensando === true,
  }));
}
export function parsearTurnos(raw: unknown): Turno[] {
  return arr(raw).map(parsearTurno);
}

/** «hoy 14:05», «ayer 09:30» o «28/11 18:40», en la hora del navegador. */
export function cuandoConversacion(iso: string, ahora: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dos = (n: number) => String(n).padStart(2, '0');
  const hora = `${dos(d.getHours())}:${dos(d.getMinutes())}`;
  const dia = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  if (dia(d) === dia(ahora)) return `hoy ${hora}`;
  const ayer = new Date(ahora);
  ayer.setDate(ayer.getDate() - 1);
  if (dia(d) === dia(ayer)) return `ayer ${hora}`;
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}${d.getFullYear() !== ahora.getFullYear() ? `/${d.getFullYear()}` : ''} ${hora}`;
}

/** «01/10 al 30/10» o «2026-10» (el período que usó cada lectura). */
export function textoPeriodo(p: Record<string, string> | null): string | null {
  if (!p) return null;
  const dm = (f: string) => (/^\d{4}-\d{2}-\d{2}$/.test(f) ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : f);
  if (p.desde && p.hasta) return `${dm(p.desde)} al ${dm(p.hasta)}`;
  if (p.mes) return /^\d{4}-\d{2}$/.test(p.mes) ? `${p.mes.slice(5, 7)}/${p.mes.slice(0, 4)}` : p.mes;
  return null;
}

// IA-4 (migración 127): informe semanal (lunes 7:00, semana anterior)
export const VERSION_INFORME = 127;
export interface InformeFila {
  id: number;
  desde: string;
  hasta: string;
  estado: 'pensando' | 'lista' | 'error';
  error: string | null;
}
export interface Informes {
  puedeArmar: boolean;
  semanaPasada: string;
  informes: InformeFila[];
}
export interface Informe extends InformeFila {
  texto: string | null;
  avisos: string[];
  fuentes: Fuente[];
}
const estadoDe = (v: unknown): InformeFila['estado'] => (v === 'lista' || v === 'error' ? v : 'pensando');

export function parsearInformes(raw: unknown): Informes {
  const j = obj(raw);
  return {
    puedeArmar: j.puede_armar === true,
    semanaPasada: String(j.semana_pasada ?? ''),
    informes: arr(j.informes).map((i) => ({ id: Number(i.id), desde: String(i.desde ?? ''), hasta: String(i.hasta ?? ''), estado: estadoDe(i.estado), error: strN(i.error) })),
  };
}

export function parsearInforme(raw: unknown): Informe {
  const j = obj(raw);
  const t = parsearTurno({ ...j, respuesta: j.texto });
  return { id: Number(j.id), desde: String(j.desde ?? ''), hasta: String(j.hasta ?? ''), estado: estadoDe(j.estado), error: strN(j.error), texto: t.respuesta, avisos: t.avisos, fuentes: t.fuentes };
}

/** «Semana del 19/10 al 25/10». */
export const textoSemana = (desde: string, hasta: string) => `Semana del ${textoPeriodo({ desde, hasta }) ?? desde}`;

// Iris 25 · Iris revisa sola cada área y deja su parte (semáforo, hallazgos y preguntas para el equipo)
export type Semaforo = 'verde' | 'amarillo' | 'rojo';
export interface Hallazgo {
  gravedad: 'alta' | 'media' | 'baja';
  que: string;
  porQue: string | null;
  queHaria: string | null;
}
export interface PreguntaDeIris {
  para: string;
  pregunta: string;
}
export interface ParteDeArea {
  id: number;
  estado: Semaforo;
  titulo: string;
  hallazgos: Hallazgo[];
  preguntas: PreguntaDeIris[];
  /** Cuándo lo escribió y cuándo miró por última vez (si nada cambió, no lo reescribe). */
  creadoEn: string;
  revisadoEn: string;
}
export interface AreaDeIris {
  codigo: string;
  nombre: string;
  pantalla: string | null;
  revisando: boolean;
  error: string | null;
  parte: ParteDeArea | null;
}
export interface Partes {
  areas: AreaDeIris[];
  puedeRevisar: boolean;
  activo: boolean;
}
const semaforoDe = (v: unknown): Semaforo => (v === 'verde' || v === 'rojo' ? v : 'amarillo');
const gravedadDe = (v: unknown): Hallazgo['gravedad'] => (v === 'alta' || v === 'baja' ? v : 'media');

export function parsearPartes(raw: unknown): Partes {
  const j = obj(raw);
  return {
    puedeRevisar: j.puede_revisar === true,
    activo: j.activo === true,
    areas: arr(j.areas).map((a) => {
      const q = a.parte && typeof a.parte === 'object' ? obj(a.parte) : null;
      return {
        codigo: String(a.codigo ?? ''),
        nombre: String(a.nombre ?? ''),
        pantalla: strN(a.pantalla),
        revisando: a.revisando === true,
        error: strN(a.error),
        parte: q
          ? {
              id: Number(q.id),
              estado: semaforoDe(q.estado),
              titulo: String(q.titulo ?? ''),
              hallazgos: arr(q.hallazgos).map((h) => ({ gravedad: gravedadDe(h.gravedad), que: String(h.que ?? ''), porQue: strN(h.por_que), queHaria: strN(h.que_haria) })),
              preguntas: arr(q.preguntas).map((x) => ({ para: String(x.para ?? ''), pregunta: String(x.pregunta ?? '') })),
              creadoEn: String(q.creado_en ?? ''),
              revisadoEn: String(q.revisado_en ?? q.creado_en ?? ''),
            }
          : null,
      };
    }),
  };
}

/** El peor semáforo entre los partes que la persona todavía no vio (null si ya vio todos). */
export function semaforoSinVer(areas: AreaDeIris[], ultimoVisto: number): Semaforo | null {
  const nuevos = areas.flatMap((a) => (a.parte && a.parte.id > ultimoVisto ? [a.parte.estado] : []));
  if (nuevos.includes('rojo')) return 'rojo';
  if (nuevos.includes('amarillo')) return 'amarillo';
  return null; // los verdes no llaman la atención
}
/**
 * Iris 27 · Un parte, como lo diría un supervisor: UN mensaje y UNA cosa para hacer. Lo demás queda en «ver más».
 * Sirve también para los partes viejos (con varios hallazgos): toma el primero como la acción.
 */
export interface ParteSimple {
  mensaje: string;
  /** Quién y qué tiene que hacer hoy (null si no hay nada que hacer) */
  accion: string | null;
  porQue: string | null;
  /** A lo sumo una pregunta */
  pregunta: PreguntaDeIris | null;
  /** Lo que queda para quien quiera ver más: una línea cada uno */
  mas: string[];
}
export function parteSimple(p: ParteDeArea): ParteSimple {
  const [primero, ...resto] = p.hallazgos;
  const accion = primero?.queHaria ?? null;
  return {
    mensaje: p.titulo,
    accion,
    porQue: primero?.porQue ?? null,
    pregunta: p.preguntas[0] ?? null,
    mas: [...(primero?.que && primero.que !== p.titulo ? [primero.que] : []), ...resto.map((h) => h.que), ...p.preguntas.slice(1).map((q) => q.pregunta)].filter((t) => t !== ''),
  };
}
const ORDEN_SEMAFORO: Record<Semaforo, number> = { rojo: 0, amarillo: 1, verde: 3 };
/** Primero lo que no puede esperar; lo que está en orden, al final. */
export const ordenarAreas = (areas: AreaDeIris[]): AreaDeIris[] =>
  areas.map((a, i) => ({ a, i })).sort((x, y) => (x.a.parte ? ORDEN_SEMAFORO[x.a.parte.estado] : 2) - (y.a.parte ? ORDEN_SEMAFORO[y.a.parte.estado] : 2) || x.i - y.i).map((x) => x.a);
/** Cuántas áreas tienen algo para hacer (rojo o amarillo). */
export const cosasParaHacer = (areas: AreaDeIris[]) => areas.filter((a) => a.parte && a.parte.estado !== 'verde').length;

export const ultimoParte = (areas: AreaDeIris[]) => areas.reduce((m, a) => Math.max(m, a.parte?.id ?? 0), 0);

const AREAS: Record<string, string> = { operaciones: 'Operaciones', telemetria: 'Combustible y telemetría', finanzas: 'Finanzas', ventas: 'Ventas', contabilidad: 'Contabilidad', gerencia: 'Gerencia' };
/** «operaciones» → «Operaciones» (para «Iris le preguntaría a …»). */
export const nombreDeArea = (codigo: string) => AREAS[codigo] ?? (codigo ? codigo.charAt(0).toUpperCase() + codigo.slice(1) : 'el equipo');

// Iris 26 · Iris le abre un chat a una persona: la conversación empieza con un mensaje de ella
const PREFIJO_CHAT_DE_IRIS = '[Iris abrió este chat]';
/** ¿Esta «pregunta» es en realidad el tema de un chat que abrió Iris? (no la escribió la persona) */
export const esChatDeIris = (pregunta: string) => pregunta.startsWith(PREFIJO_CHAT_DE_IRIS);
/** El tema del chat que abrió Iris, o la pregunta tal cual si la escribió la persona. */
export const temaDeIris = (pregunta: string) => (esChatDeIris(pregunta) ? pregunta.slice(PREFIJO_CHAT_DE_IRIS.length).trim() : pregunta);
export interface ChatDeIris {
  id: number;
  conversacionId: number;
  area: string | null;
  tema: string;
  mensaje: string;
  creadoEn: string;
}
export function parsearChatsDeIris(raw: unknown): ChatDeIris[] {
  return arr(raw)
    .map((c) => ({
      id: Number(c.id),
      conversacionId: Number(c.conversacion_id),
      area: strN(c.area),
      tema: String(c.tema ?? ''),
      mensaje: String(c.mensaje ?? ''),
      creadoEn: String(c.creado_en ?? ''),
    }))
    .filter((c) => Number.isInteger(c.id) && Number.isInteger(c.conversacionId) && c.conversacionId > 0 && c.mensaje !== '');
}

export const asistenteRepository = (db: Db) => {
  const ops = () => db.schema('ops');
  const leer = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
    const { data, error } = await p;
    if (error) throw new RepoError(error as never);
    return data as T;
  };
  return {
    async estado() {
      return parsearEstadoAsistente(await leer(ops().rpc('fn_ia_asistente_estado')));
    },
    async preguntar(pregunta: string | null, conversacionId: number | null, sugerida: string | null): Promise<number> {
      return leer(ops().rpc('fn_ia_preguntar', { p_pregunta: pregunta, p_conversacion: conversacionId, p_sugerida: sugerida }));
    },
    /** Se llama cada segundo y medio: la base avanza (lecturas, Claude) y devuelve cómo va. */
    async respuesta(turno: number) {
      return parsearTurno(await leer(ops().rpc('fn_ia_respuesta', { p_turno: turno })));
    },
    /** Iris 23 · Las conversaciones de quien pregunta, de la más reciente a la más vieja. */
    async conversaciones(limite = 40) {
      return parsearConversaciones(await leer(ops().rpc('fn_ia_conversaciones', { p_limite: limite })));
    },
    /** Una conversación entera (solo las propias), para volver a abrirla y seguirla. */
    async conversacion(id: number) {
      return parsearTurnos(await leer(ops().rpc('fn_ia_conversacion', { p_conversacion: id })));
    },
    async informes() {
      return parsearInformes(await leer(ops().rpc('fn_ia_informes', { p_limite: 12 })));
    },
    async informe(id: number) {
      return parsearInforme(await leer(ops().rpc('fn_ia_informe', { p_id: id })));
    },
    async generarInforme(desde: string | null): Promise<number> {
      return leer(ops().rpc('fn_ia_informe_generar', { p_desde: desde }));
    },
    /** Iris 26 · Los chats que Iris me abrió y todavía no vi. */
    async chatsPendientes() {
      return parsearChatsDeIris(await leer(ops().rpc('fn_ia_chats_pendientes')));
    },
    async chatVisto(id: number) {
      await leer(ops().rpc('fn_ia_chat_visto', { p_id: id }));
    },
    /** Iris 25 · Los partes de las áreas que ve quien pregunta. */
    async partes() {
      return parsearPartes(await leer(ops().rpc('fn_ia_partes')));
    },
    /** Le pide a Iris que revise ahora un área (o todas). La base exige Gerencia o TI. */
    async revisarArea(area: string | null): Promise<number> {
      return leer(ops().rpc('fn_ia_parte_revisar', { p_area: area }));
    },
    async valorar(turno: number, util: boolean, comentario: string | null) {
      await leer(ops().rpc('fn_ia_valorar', { p_turno: turno, p_util: util, p_comentario: comentario }));
    },
  };
};
