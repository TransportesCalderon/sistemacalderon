'use server';

import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import { ordenBombaRepository } from '../repositories/orden-bomba.repository';

/**
 * Migración 496 · Órdenes de la bomba del transporte. La base decide quién puede: habilita quien tiene «Autoriza
 * cargas»; termina el encargado de la base (base_mendoza, adm_combustible o TI). Acá solo se revisa la forma.
 */
const id = z.number().int().positive();
const litros = z.number().positive('Los litros tienen que ser mayores que cero.').max(3000, 'Revisá los litros.');

export const crearOrdenBomba = createAction({
  permiso: ['combustible.ordenes:editar', 'combustible.cargas:ver'],
  // Sin .refine: en un archivo 'use server' Next toma la función como una server action. Los litros los exige la base.
  schema: z.object({
    camionId: id,
    tipo: z.enum(['carga', 'descarga'], 'Elegí carga o descarga.'),
    modo: z.enum(['llenar', 'litros', 'tanques', 'mochila', 'todo'], 'Elegí cuánto.'),
    litros: litros.nullable(),
    choferId: id.nullable(),
    observacion: z.string().max(500).nullable(),
  }),
  handler: (d, { db }) => ordenBombaRepository(db).crear(d),
});

export const anularOrdenBomba = createAction({
  permiso: ['combustible.ordenes:editar', 'combustible.depositos:editar', 'combustible.cargas:ver'],
  schema: z.object({ id, motivo: z.string().trim().min(1, 'Escribí por qué se anula.').max(300) }),
  handler: ({ id: ordenId, motivo }, { db }) => ordenBombaRepository(db).anular(ordenId, motivo),
});

export const terminarOrdenBomba = createAction({
  permiso: ['combustible.depositos:editar', 'combustible.cargas:ver'],
  schema: z.object({
    id,
    litros,
    fechaHora: z.string().min(10, 'Indicá la hora.'),
    foto: z.string().regex(/^bomba\/\d+\//, 'Sacale una foto a la bomba.'),
    hash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    lleno: z.boolean().nullable(),
    odometroKm: z.number().nonnegative().nullable(),
    observacion: z.string().max(500).nullable(),
  }),
  handler: (d, { db }) => ordenBombaRepository(db).terminar(d),
  invalida: () => ({ paths: ['/combustible/base', '/combustible/cargas'] }),
});

/** Migración 502: más de una foto. La primera va con «terminar»; las demás se suman después. */
export const agregarFotosOrdenBomba = createAction({
  permiso: ['combustible.depositos:editar', 'combustible.cargas:ver'],
  schema: z.object({
    id,
    fotos: z
      .array(z.object({ uri: z.string().regex(/^bomba\/\d+\//, 'No se pudo leer la foto.'), hash: z.string().regex(/^[0-9a-f]{64}$/).nullable() }))
      .min(1)
      .max(9),
  }),
  handler: (d, { db }) => ordenBombaRepository(db).agregarFotos(d.id, d.fotos),
  invalida: () => ({ paths: ['/combustible/base', '/combustible/cargas'] }),
});
