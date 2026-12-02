'use server';

import { createAction } from '@/server/actions/create-action';
import { egresoAPagoSchema, mesDevengadoSchema } from '../domain/devengado';
import { devengadoRepository } from '../repositories/devengado.repository';

/** Migración 408 · El resultado por lo devengado. La base vuelve a exigir Finanzas o TI. */
const RUTAS = { paths: ['/finanzas', '/analisis'] };

export const guardarMesDevengado = createAction({
  permiso: 'finanzas.cobros_pagos:editar',
  schema: mesDevengadoSchema,
  handler: (d, { db }) => devengadoRepository(db).mes(d),
  invalida: () => RUTAS,
});

export const egresoAPago = createAction({
  permiso: 'finanzas.cobros_pagos:editar',
  schema: egresoAPagoSchema,
  handler: (d, { db }) => devengadoRepository(db).egresoAPago(d),
  invalida: () => RUTAS,
});
