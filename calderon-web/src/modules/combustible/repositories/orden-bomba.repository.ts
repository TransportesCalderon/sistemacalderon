import { RepoError, type Db } from '@/shared/repository/types';
import type { Json } from '@/shared/types/database.generated';
import {
  parsearCreadaBomba,
  parsearListaBomba,
  parsearMisOrdenesBomba,
  parsearPreparadoBomba,
  type CreadaBomba,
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
    /** El chofer (va por «ops»). Vacío si la base todavía no tiene la migración 496. */
    misOrdenes: async (): Promise<MiOrdenBomba[]> => {
      const r = await db.schema('ops').rpc('fn_mis_ordenes_bomba');
      if (r.error && FUNCION_INEXISTENTE.has(r.error.code)) return [];
      return parsearMisOrdenesBomba(ok(r));
    },
  };
};
