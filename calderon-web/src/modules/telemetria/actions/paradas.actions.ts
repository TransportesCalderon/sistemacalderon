'use server';

import { createAction } from '@/server/actions/create-action';
import { bajaParadaSchema, decidirParadaSchema, guardarParadaSchema, reactivarParadaSchema } from '../domain/paradas.types';
import { paradasRepository } from '../repositories/paradas.repository';

/** Migraciones 397 y 398 · La base exige Gerencia, Operaciones, Telemetría o TI. */
export const guardarParadaSegura = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: guardarParadaSchema,
  handler: (d, { db }) => paradasRepository(db).guardar(d),
});
export const bajaParadaSegura = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: bajaParadaSchema,
  handler: (d, { db }) => paradasRepository(db).baja(d.id, d.motivo),
});
export const reactivarParadaSegura = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: reactivarParadaSchema,
  handler: (d, { db }) => paradasRepository(db).reactivar(d.id),
});
export const decidirParadaNoche = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: decidirParadaSchema,
  handler: (d, { db }) => paradasRepository(db).decidir(d.id, d.paradaId, d.motivo),
});
