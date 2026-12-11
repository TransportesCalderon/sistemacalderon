'use server';

import { createAction } from '@/server/actions/create-action';
import { anularReintegroSchema, pagarReintegroSchema, pedirReintegroSchema, resolverReintegroSchema } from '../domain/reintegros';
import { reintegrosRepository } from '../repositories/reintegros.repository';

/**
 * Migración 468 · Reintegros de gastos. Los pide cualquiera de la oficina desde «Hoy»; Gerencia aprueba y transfiere.
 * Quién puede cada cosa lo decide la base: por eso acá alcanza con poder ver «Hoy».
 */
const RUTAS = { paths: ['/hoy', '/conciliacion', '/finanzas'] };

export const pedirReintegro = createAction({
  permiso: 'inicio.hoy:ver',
  schema: pedirReintegroSchema,
  handler: (d, { db }) => reintegrosRepository(db).pedir(d),
  invalida: () => RUTAS,
});
export const resolverReintegro = createAction({
  permiso: 'inicio.hoy:ver',
  schema: resolverReintegroSchema,
  handler: (d, { db }) => reintegrosRepository(db).resolver(d.id, d.aprobar, d.motivo),
  invalida: () => RUTAS,
});
export const pagarReintegro = createAction({
  permiso: 'inicio.hoy:ver',
  schema: pagarReintegroSchema,
  handler: (d, { db }) => reintegrosRepository(db).pagar(d),
  invalida: () => RUTAS,
});
export const anularReintegro = createAction({
  permiso: 'inicio.hoy:ver',
  schema: anularReintegroSchema,
  handler: (d, { db }) => reintegrosRepository(db).anular(d.id, d.motivo),
  invalida: () => RUTAS,
});
