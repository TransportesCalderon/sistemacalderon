'use server';

import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import { vencimientosAdminRepository } from '../repositories/vencimientos-admin.repository';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');

/** Migración 444: la base exige Gerencia, Finanzas o TI (la pantalla es una vista de Gastos fijos). */
export const guardarVencimientoAdmin = createAction({
  permiso: 'finanzas.gastos:ver',
  schema: z.object({
    id: z.number().int().positive().nullable(),
    categoria: z.string().max(60),
    nombre: z.string().max(120),
    titular: z.string().max(120).nullable(),
    vence: fecha,
    diasAviso: z.number().int().min(1).max(365),
    responsableId: z.number().int().positive().nullable(),
    observacion: z.string().max(500).nullable(),
  }),
  handler: (d, { db }) => vencimientosAdminRepository(db).guardar(d),
});

export const renovarVencimientoAdmin = createAction({
  permiso: 'finanzas.gastos:ver',
  schema: z.object({ id: z.number().int().positive(), vence: fecha, observacion: z.string().max(500).nullable() }),
  handler: (d, { db }) => vencimientosAdminRepository(db).renovar(d.id, d.vence, d.observacion),
});

export const anularVencimientoAdmin = createAction({
  permiso: 'finanzas.gastos:ver',
  schema: z.object({ id: z.number().int().positive(), motivo: z.string().max(300) }),
  handler: (d, { db }) => vencimientosAdminRepository(db).anular(d.id, d.motivo),
});
