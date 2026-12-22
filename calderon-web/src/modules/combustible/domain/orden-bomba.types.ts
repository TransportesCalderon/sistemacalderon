import type { FechaISO } from '@/shared/types/dominio';

/**
 * Migración 496 · Órdenes de la bomba del transporte. Quien autoriza cargas habilita una carga o una descarga en la
 * bomba propia: sin QR, sin mail, sin ticket. La termina el encargado de la base con los litros y la foto de la bomba.
 */
export type TipoOrdenBomba = 'carga' | 'descarga';
export type ModoCargaBomba = 'llenar' | 'litros';
export type ModoDescargaBomba = 'tanques' | 'mochila' | 'todo' | 'litros';
export type ModoOrdenBomba = ModoCargaBomba | ModoDescargaBomba;
export type EstadoOrdenBomba = 'autorizada' | 'vencida' | 'hecha' | 'anulada';

export const ETIQUETA_ESTADO_BOMBA: Record<EstadoOrdenBomba, string> = {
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
  camionId: number;
  patente: string;
  choferId: number | null;
  chofer: string | null;
  litrosPedidos: number | null;
  litrosEstimados: number | null;
  texto: string;
  estado: EstadoOrdenBomba;
  observacion: string | null;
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
const ESTADOS: readonly EstadoOrdenBomba[] = ['autorizada', 'vencida', 'hecha', 'anulada'];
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
    tipo: x.tipo === 'descarga' ? 'descarga' : 'carga',
    modo,
    camionId: Number(x.camion_id),
    patente: t(x.patente) ?? '',
    choferId: n(x.chofer_id),
    chofer: t(x.chofer),
    litrosPedidos: n(x.litros_pedidos),
    litrosEstimados: n(x.litros_estimados),
    texto: t(x.texto) ?? '',
    estado,
    observacion: t(x.observacion),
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

/** Primera letra en mayúscula («cargar hasta llenar» → «Cargar hasta llenar»). */
export const conMayuscula = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
