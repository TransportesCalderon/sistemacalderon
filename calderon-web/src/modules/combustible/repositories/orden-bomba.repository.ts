import { RepoError, type Db } from '@/shared/repository/types';
import type { Json } from '@/shared/types/database.generated';
import {
  parsearCargasEquipo,
  parsearCreadaBomba,
  parsearListaEquipos,
  parsearListaBomba,
  parsearMisOrdenesBomba,
  parsearPreparadoBomba,
  type CargaEquipo,
  type CreadaBomba,
  type ListaEquipos,
  type TipoEquipoBase,
  type ListaBomba,
  type MiOrdenBomba,
  type ModoOrdenBomba,
  type PreparadoBomba,
  type TipoOrdenBomba,
} from '../domain/orden-bomba.types';

const ok = <T>(r: { data: T; error: unknown }): T => {
  if (r.error) throw new RepoError(r.error as never);
  return r.data;
};

/** Códigos con los que PostgREST o Postgres dicen que la función todavía no existe (base sin la migración 496). */
const FUNCION_INEXISTENTE = new Set(['PGRST202', '42883']);

/** Migración 496 · Órdenes de la bomba del transporte (sin QR ni ticket). */
export const ordenBombaRepository = (db: Db) => {
  const fue = () => db.schema('fue');
  return {
    preparar: async (camionId: number): Promise<PreparadoBomba> =>
      parsearPreparadoBomba(ok(await fue().rpc('fn_preparar_orden_bomba', { p_camion: camionId }))),
    /** null si la base todavía no tiene la migración 496. */
    lista: async (dias: number): Promise<ListaBomba | null> => {
      const r = await fue().rpc('fn_ordenes_bomba', { p_dias: dias });
      if (r.error && FUNCION_INEXISTENTE.has(r.error.code)) return null;
      return parsearListaBomba(ok(r));
    },
    crear: async (d: {
      camionId: number;
      tipo: TipoOrdenBomba;
      modo: ModoOrdenBomba;
      litros: number | null;
      choferId: number | null;
      observacion: string | null;
    }): Promise<CreadaBomba> =>
      parsearCreadaBomba(
        ok(
          await fue().rpc('fn_crear_orden_bomba', {
            p_camion: d.camionId,
            p_tipo: d.tipo,
            p_modo: d.modo,
            p_litros: d.litros,
            p_chofer: d.choferId,
            p_observacion: d.observacion,
          }),
        ),
      ),
    anular: async (id: number, motivo: string) => ok(await fue().rpc('fn_anular_orden_bomba', { p_id: id, p_motivo: motivo })) as { numero: string },
    terminar: async (d: {
      id: number;
      litros: number;
      fechaHora: string;
      foto: string;
      hash: string | null;
      lleno: boolean | null;
      odometroKm: number | null;
      observacion: string | null;
    }) =>
      ok(
        await fue().rpc('fn_terminar_orden_bomba', {
          p_id: d.id,
          p_litros: d.litros,
          p_fecha_hora: d.fechaHora,
          p_foto: d.foto,
          p_hash: d.hash,
          p_lleno: d.lleno,
          p_odometro: d.odometroKm,
          p_observacion: d.observacion,
        }),
      ) as { numero: string; carga_id: number | null; litros: number },
    /** Migración 502: más fotos para una orden ya registrada. null si la base todavía no tiene la migración. */
    agregarFotos: async (id: number, fotos: { uri: string; hash: string | null }[]): Promise<{ sumadas: number } | null> => {
      const r = await fue().rpc('fn_agregar_fotos_orden_bomba', { p_id: id, p_fotos: fotos as unknown as Json });
      if (r.error && FUNCION_INEXISTENTE.has(r.error.code)) return null;
      const x = (ok(r) ?? {}) as { sumadas?: unknown };
      return { sumadas: Number(x.sumadas ?? 0) };
    },
    /** Migración 507: orden de la bomba para un equipo de la base (autoelevador…). */
    crearEquipo: async (d: { equipoId: number; modo: 'llenar' | 'litros'; litros: number | null; observacion: string | null }): Promise<CreadaBomba> =>
      parsearCreadaBomba(
        ok(
          await fue().rpc('fn_crear_orden_bomba_equipo', {
            p_equipo: d.equipoId,
            p_modo: d.modo,
            p_litros: d.litros,
            p_observacion: d.observacion,
          }),
        ),
      ),
    /** Migración 511: Telemetría pide la carga de un equipo de la base; la autoriza quien tiene «Autoriza cargas». */
    solicitarEquipo: async (d: { equipoId: number; modo: 'llenar' | 'litros'; litros: number | null; observacion: string | null }) =>
      ok(
        await fue().rpc('fn_solicitar_orden_bomba_equipo', { p_equipo: d.equipoId, p_modo: d.modo, p_litros: d.litros, p_observacion: d.observacion }),
      ) as { id: number; numero: string; texto: string },
    autorizar: async (id: number) => ok(await fue().rpc('fn_autorizar_orden_bomba', { p_id: id })) as { numero: string; texto: string },
    /** Migración 507: equipos de la base. null si la base todavía no tiene la migración. */
    equipos: async (): Promise<ListaEquipos | null> => {
      const r = await fue().rpc('fn_equipos_base');
      if (r.error && FUNCION_INEXISTENTE.has(r.error.code)) return null;
      return parsearListaEquipos(ok(r));
    },
    cargasEquipo: async (equipoId: number): Promise<CargaEquipo[]> =>
      parsearCargasEquipo(ok(await fue().rpc('fn_cargas_equipo', { p_equipo: equipoId, p_dias: 120 }))),
    guardarEquipo: async (
      id: number | null,
      d: { codigo: string; nombre: string; tipo: TipoEquipoBase; capacidadL: number | null; conHorometro: boolean; litrosHoraRef: number | null; activo: boolean; observacion: string | null },
    ) =>
      ok(
        await fue().rpc('fn_guardar_equipo_base', {
          p_id: id,
          p_datos: {
            codigo: d.codigo,
            nombre: d.nombre,
            tipo: d.tipo,
            capacidad_l: d.capacidadL,
            con_horometro: d.conHorometro,
            litros_hora_ref: d.litrosHoraRef,
            activo: d.activo,
            observacion: d.observacion,
          } as unknown as Json,
        }),
      ) as number,
    /** Migración 507: el equipo se cargó con gasoil de un camión (sale del camión, no del tanque). */
    cargarEquipoDesdeCamion: async (d: {
      camionId: number;
      equipoId: number;
      litros: number;
      fechaHora: string;
      horometro: number | null;
      choferId: number | null;
      motivo: string | null;
      fotos: { uri: string; hash: string | null }[];
    }) =>
      ok(
        await fue().rpc('fn_cargar_equipo_desde_camion', {
          p_camion: d.camionId,
          p_equipo: d.equipoId,
          p_litros: d.litros,
          p_fecha_hora: d.fechaHora,
          p_horometro: d.horometro,
          p_chofer_id: d.choferId,
          p_motivo: d.motivo,
          p_fotos: d.fotos as unknown as Json,
        }),
      ) as { id: number; equipo: string; fotos: number },
    /** El chofer (va por «ops»). Vacío si la base todavía no tiene la migración 496. */
    misOrdenes: async (): Promise<MiOrdenBomba[]> => {
      const r = await db.schema('ops').rpc('fn_mis_ordenes_bomba');
      if (r.error && FUNCION_INEXISTENTE.has(r.error.code)) return [];
      return parsearMisOrdenesBomba(ok(r));
    },
  };
};
