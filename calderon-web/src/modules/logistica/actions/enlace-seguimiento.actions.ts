'use server';

import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import { enlaceSeguimientoRepository } from '../repositories/enlace-seguimiento.repository';

/** Migración 485 · Lo puede pedir quien ve las operaciones; la base exige Operaciones, Comercial, Telemetría, Gerencia o TI. */
const PERMISOS = ['operacion.servicios:editar', 'operacion.tramos:editar', 'telemetria.mapa:ver'] as const;

export const crearEnlaceSeguimiento = createAction({
  permiso: PERMISOS,
  schema: z.object({ servicioId: z.number().int().positive(), dias: z.number().int().min(1).max(60) }),
  handler: (d, { db }) => enlaceSeguimientoRepository(db).crear(d.servicioId, d.dias),
});

export const anularEnlacesSeguimiento = createAction({
  permiso: PERMISOS,
  schema: z.object({ servicioId: z.number().int().positive() }),
  handler: (d, { db }) => enlaceSeguimientoRepository(db).anular(d.servicioId),
});
