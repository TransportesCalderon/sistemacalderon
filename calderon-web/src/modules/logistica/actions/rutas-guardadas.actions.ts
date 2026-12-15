'use server';

import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import { rutasGuardadasRepository } from '../repositories/rutas-guardadas.repository';

/** Migración 473 (prueba piloto): rutas guardadas. La base vuelve a controlar permisos, nombre y puntos. */
const punto = z.object({ nombre: z.string().max(200), lat: z.number().nullable(), lng: z.number().nullable() });

export const guardarRutaGuardada = createAction({
  permiso: 'operacion.rutas:editar',
  schema: z.object({
    id: z.number().int().positive().nullable(),
    nombre: z.string().max(200),
    notas: z.string().max(2000),
    puntos: z.array(punto).max(60),
    linkOriginal: z.string().max(4000).nullable(),
  }),
  handler: (d, { db }) => rutasGuardadasRepository(db).guardar(d),
});

export const bajaRutaGuardada = createAction({
  permiso: 'operacion.rutas:editar',
  schema: z.object({ id: z.number().int().positive() }),
  handler: (d, { db }) => rutasGuardadasRepository(db).baja(d.id),
});
