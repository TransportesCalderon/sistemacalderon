import type { FechaISO } from '@/shared/types/dominio';

/**
 * Migración 496 · Órdenes de la bomba del transporte. Quien autoriza cargas habilita una carga o una descarga en la
 * bomba propia: sin QR, sin mail, sin ticket. La termina el encargado de la base con los litros y la foto de la bomba.
 */
/** Migración 507: «equipo» = carga a un equipo de la base (autoelevador…). */
export type TipoOrdenBomba = 'carga' | 'descarga' | 'equipo';
export type ModoCargaBomba = 'llenar' | 'litros';
export type ModoDescargaBomba = 'tanques' | 'mochila' | 'todo' | 'litros';
export type ModoOrdenBomba = ModoCargaBomba | ModoDescargaBomba;
/** Migración 511: «solicitada» = la pidió Telemetría (equipos de la base) y falta que la autoricen. */
export type EstadoOrdenBomba = 'solicitada' | 'autorizada' | 'vencida' | 'hecha' | 'anulada';

export const ETIQUETA_ESTADO_BOMBA: Record<EstadoOrdenBomba, string> = {
  solicitada: 'Pedida: falta autorizar',
  autorizada: 'Habilitada',
  vencida: 'Vencida',
  hecha: 'Hecha',
  anulada: 'Anulada',
};

/** Carpeta de la foto de la bomba en Storage (bucket «documentos-carga»): la base exige bomba/<orden>/. */
/** Migración 502: cuántas fotos se pueden subir por orden (la de la bomba y hasta 9 más). */
export const MAX_FOTOS_BOMBA = 10;

export const rutaFotoBomba = (ordenId: number, extension: string, aleatorio: string): string =>
  `bomba/${ordenId}/${aleatorio}.${extension.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'}`;

export interface PreparadoBomba {
  patente: string;
  choferId: number | null;
  chofer: string | null;
  bomba: string | null;
  bombaSaldoL: number | null;
  bombaCapacidadL: number | null;
  tanquesL: number | null;
  capacidadTanquesL: number | null;
  mochilaL: number | null;
  capacidadMochilaL: number | null;
  tieneMochila: boolean;
  aviso: string | null;
  estimado: { llenar: number | null; tanques: number | null; mochila: number | null; todo: number | null };
  abierta: { id: number; numero: string; texto: string; venceEn: FechaISO } | null;
}

export interface CreadaBomba {
  id: number;
  numero: string;
  texto: string;
  litrosEstimados: number | null;
  venceEn: FechaISO;
  choferAvisado: boolean;
}

export interface OrdenBomba {
  id: number;
  numero: string;
  tipo: TipoOrdenBomba;
  modo: ModoOrdenBomba;
  camionId: number | null;
  /** Migración 507: la orden puede ser para un equipo de la base. «patente» trae su nombre. */
  equipoBaseId: number | null;
  conHorometro: boolean;
  patente: string;
  choferId: number | null;
  chofer: string | null;
  litrosPedidos: number | null;
  litrosEstimados: number | null;
  texto: string;
  estado: EstadoOrdenBomba;
  observacion: string | null;
  /** Migración 511: quién la pidió (Telemetría) */
  solicitadaPor: string | null;
  autorizadaPor: string | null;
  autorizadaEn: FechaISO;
  venceEn: FechaISO;
  hechaPor: string | null;
  hechaEn: FechaISO | null;
  fechaHora: FechaISO | null;
  litrosHechos: number | null;
  tanqueLleno: boolean | null;
  foto: string | null;
  /** Migración 502: las fotos de más (además de la foto de la bomba). */
  fotosExtra: string[];
  cargaId: number | null;
  observacionBase: string | null;
  motivoAnulacion: string | null;
}

export interface ListaBomba {
  puedoAutorizar: boolean;
  puedoTerminar: boolean;
  ordenes: OrdenBomba[];
}

export interface MiOrdenBomba {
  id: number;
  numero: string;
  tipo: TipoOrdenBomba;
  patente: string;
  texto: string;
  venceEn: FechaISO;
}

const o = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const t = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const ESTADOS: readonly EstadoOrdenBomba[] = ['solicitada', 'autorizada', 'vencida', 'hecha', 'anulada'];
const MODOS: readonly ModoOrdenBomba[] = ['llenar', 'litros', 'tanques', 'mochila', 'todo'];

export const parsearPreparadoBomba = (d: unknown): PreparadoBomba => {
  const x = o(d);
  const e = o(x.estimado);
  const a = x.abierta ? o(x.abierta) : null;
  return {
    patente: t(x.patente) ?? '',
    choferId: n(x.chofer_id),
    chofer: t(x.chofer),
    bomba: t(x.bomba),
    bombaSaldoL: n(x.bomba_saldo_l),
    bombaCapacidadL: n(x.bomba_capacidad_l),
    tanquesL: n(x.tanques_l),
    capacidadTanquesL: n(x.capacidad_tanques_l),
    mochilaL: n(x.mochila_l),
    capacidadMochilaL: n(x.capacidad_mochila_l),
    tieneMochila: x.tiene_mochila === true,
    aviso: t(x.aviso),
    estimado: { llenar: n(e.llenar), tanques: n(e.tanques), mochila: n(e.mochila), todo: n(e.todo) },
    abierta: a ? { id: Number(a.id), numero: t(a.numero) ?? '', texto: t(a.texto) ?? '', venceEn: (t(a.vence_en) ?? '') as FechaISO } : null,
  };
};

export const parsearCreadaBomba = (d: unknown): CreadaBomba => {
  const x = o(d);
  return {
    id: Number(x.id),
    numero: t(x.numero) ?? '',
    texto: t(x.texto) ?? '',
    litrosEstimados: n(x.litros_estimados),
    venceEn: (t(x.vence_en) ?? '') as FechaISO,
    choferAvisado: x.chofer_avisado === true,
  };
};

const parsearOrden = (v: unknown): OrdenBomba => {
  const x = o(v);
  const estado = ESTADOS.includes(x.estado as EstadoOrdenBomba) ? (x.estado as EstadoOrdenBomba) : 'autorizada';
  const modo = MODOS.includes(x.modo as ModoOrdenBomba) ? (x.modo as ModoOrdenBomba) : 'litros';
  return {
    id: Number(x.id),
    numero: t(x.numero) ?? '',
    tipo: x.tipo === 'descarga' ? 'descarga' : x.tipo === 'equipo' ? 'equipo' : 'carga',
    modo,
    camionId: n(x.camion_id),
    equipoBaseId: n(x.equipo_base_id),
    conHorometro: x.con_horometro === true,
    patente: t(x.patente) ?? '',
    choferId: n(x.chofer_id),
    chofer: t(x.chofer),
    litrosPedidos: n(x.litros_pedidos),
    litrosEstimados: n(x.litros_estimados),
    texto: t(x.texto) ?? '',
    estado,
    observacion: t(x.observacion),
    solicitadaPor: t(x.solicitada_por),
    autorizadaPor: t(x.autorizada_por),
    autorizadaEn: (t(x.autorizada_en) ?? '') as FechaISO,
    venceEn: (t(x.vence_en) ?? '') as FechaISO,
    hechaPor: t(x.hecha_por),
    hechaEn: t(x.hecha_en) as FechaISO | null,
    fechaHora: t(x.fecha_hora) as FechaISO | null,
    litrosHechos: n(x.litros_hechos),
    tanqueLleno: typeof x.tanque_lleno === 'boolean' ? x.tanque_lleno : null,
    foto: t(x.foto),
    fotosExtra: (Array.isArray(x.fotos_extra) ? x.fotos_extra : []).flatMap((f) => {
      const uri = f && typeof f === 'object' ? (f as { uri?: unknown }).uri : null;
      return typeof uri === 'string' && uri ? [uri] : [];
    }),
    cargaId: n(x.carga_id),
    observacionBase: t(x.observacion_base),
    motivoAnulacion: t(x.motivo_anulacion),
  };
};

export const parsearListaBomba = (d: unknown): ListaBomba => {
  const x = o(d);
  return { puedoAutorizar: x.puedo_autorizar === true, puedoTerminar: x.puedo_terminar === true, ordenes: arr(x.ordenes).map(parsearOrden) };
};

export const parsearMisOrdenesBomba = (d: unknown): MiOrdenBomba[] =>
  arr(d).map((v) => {
    const x = o(v);
    return {
      id: Number(x.id),
      numero: t(x.numero) ?? '',
      tipo: x.tipo === 'descarga' ? 'descarga' : 'carga',
      patente: t(x.patente) ?? '',
      texto: t(x.texto) ?? '',
      venceEn: (t(x.vence_en) ?? '') as FechaISO,
    };
  });

/** Migración 507 · Equipos de la base que usan gasoil del tanque (autoelevador, grupo electrógeno…). */
export type TipoEquipoBase = 'autoelevador' | 'grupo_electrogeno' | 'otro';
export const ETIQUETA_TIPO_EQUIPO: Record<TipoEquipoBase, string> = { autoelevador: 'Autoelevador', grupo_electrogeno: 'Grupo electrógeno', otro: 'Otro' };

export interface CargaEquipo {
  fechaHora: FechaISO;
  litros: number;
  horometro: number | null;
  desde: 'bomba' | 'camion';
  camion: string | null;
  foto: string | null;
  registro: string | null;
}

export interface EquipoBase {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoEquipoBase;
  capacidadL: number | null;
  conHorometro: boolean;
  litrosHoraRef: number | null;
  activo: boolean;
  observacion: string | null;
  ultima: CargaEquipo | null;
  litros30d: number | null;
  cargas30d: number;
  litrosHora: number | null;
  consumoAlto: boolean;
}

export interface ListaEquipos {
  puedoEditar: boolean;
  equipos: EquipoBase[];
}

const parsearCargaEquipo = (v: unknown): CargaEquipo => {
  const x = o(v);
  return {
    fechaHora: (t(x.fecha_hora) ?? '') as FechaISO,
    litros: n(x.litros) ?? 0,
    horometro: n(x.horometro),
    desde: x.desde === 'camion' ? 'camion' : 'bomba',
    camion: t(x.camion),
    foto: t(x.foto),
    registro: t(x.registro),
  };
};

export const parsearListaEquipos = (d: unknown): ListaEquipos => {
  const x = o(d);
  return {
    puedoEditar: x.puedo_editar === true,
    equipos: arr(x.equipos).map((v) => {
      const e = o(v);
      const tipo: TipoEquipoBase = e.tipo === 'grupo_electrogeno' || e.tipo === 'otro' ? e.tipo : 'autoelevador';
      return {
        id: Number(e.id),
        codigo: t(e.codigo) ?? '',
        nombre: t(e.nombre) ?? '',
        tipo,
        capacidadL: n(e.capacidad_l),
        conHorometro: e.con_horometro === true,
        litrosHoraRef: n(e.litros_hora_ref),
        activo: e.activo !== false,
        observacion: t(e.observacion),
        ultima: e.ultima ? parsearCargaEquipo(e.ultima) : null,
        litros30d: n(e.litros_30d),
        cargas30d: n(e.cargas_30d) ?? 0,
        litrosHora: n(e.litros_hora),
        consumoAlto: e.consumo_alto === true,
      };
    }),
  };
};

export const parsearCargasEquipo = (d: unknown): CargaEquipo[] => arr(d).map(parsearCargaEquipo);

/** Primera letra en mayúscula («cargar hasta llenar» → «Cargar hasta llenar»). */
export const conMayuscula = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
