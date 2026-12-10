'use server';

import { createAction } from '@/server/actions/create-action';
import { anularCierreRalentiSchema, cerrarRalentiSchema } from '../domain/ralenti.schemas';
import { anularPruebaRalentiSchema, pruebaRalentiSchema } from '../domain/prueba-ralenti';
import { ralentiRepository } from '../repositories/ralenti.repository';

/** Ralentí del mes (migración 50): cerrar y anular. La base además exige Administración de combustible o TI. */
const rutas = () => ({ paths: ['/combustible/ralenti', '/pendientes'] });

export const cerrarRalenti = createAction({
  permiso: 'combustible.cierre_viaje:transicionar',
  schema: cerrarRalentiSchema,
  handler: (d, { db }) => ralentiRepository(db).cerrar(d),
  invalida: rutas,
});

export const anularCierreRalenti = createAction({
  permiso: 'combustible.cierre_viaje:transicionar',
  schema: anularCierreRalentiSchema,
  handler: (d, { db }) => ralentiRepository(db).anular(d.cierreId, d.motivo),
  invalida: rutas,
});

// Migración 455: pruebas de ralentí por camión. La base deja solo a Administración de combustible, Gerencia o TI.
export const guardarPruebaRalenti = createAction({
  permiso: 'combustible.cierre_viaje:ver',
  schema: pruebaRalentiSchema,
  handler: (d, { db }) => ralentiRepository(db).guardarPrueba(d),
  invalida: rutas,
});

export const anularPruebaRalenti = createAction({
  permiso: 'combustible.cierre_viaje:ver',
  schema: anularPruebaRalentiSchema,
  handler: (d, { db }) => ralentiRepository(db).anularPrueba(d.id, d.motivo),
  invalida: rutas,
});
