'use server';

import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import { seguimientoRepository } from '../repositories/seguimiento.repository';

/** Migración 194: registrar el control de un viaje en curso. Lo puede hacer Telemetría o TI (lo controla la base). */
export const registrarSeguimiento = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: z.object({
    viajeId: z.number().int().positive(),
    km: z.number().positive().nullable(),
    litros: z.number().positive().nullable(),
    programador: z.number().min(0).max(100).nullable(),
    /** Migración 197: desde cuándo se mide (ISO); null = desde la salida. */
    desde: z.string().datetime({ offset: true }).nullable().optional(),
  }),
  handler: (d, { db }) => seguimientoRepository(db).registrar(d.viajeId, d.km, d.litros, d.programador, d.desde ?? null),
});

/** Migración 240: registrar el control con la foto de la computadora de a bordo (los números los puede corregir). */
export const registrarSeguimientoFoto = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: z.object({
    viajeId: z.number().int().positive(),
    lecturaId: z.number().int().positive(),
    foto: z.string().max(200),
    desde: z.string().datetime({ offset: true }).nullable(),
    km: z.number().positive().nullable(),
    litros: z.number().positive().nullable(),
    programador: z.number().min(0).max(100).nullable(),
  }),
  handler: (d, { db }) => seguimientoRepository(db).registrarConFoto(d),
});

const opcional = z.number().min(0).nullable();

/** Migración 195: pedir la carga de combustible de un viaje en curso. Lo puede hacer Telemetría o TI (lo controla la base). */
export const pedirCarga = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: z.object({
    viajeId: z.number().int().positive(),
    estacionId: z.number().int().positive({ message: 'Elegí la estación.' }),
    litros: z.number().positive({ message: 'Indicá los litros aproximados a cargar.' }),
    precio: z.number().positive().nullable(),
    km: opcional,
    gasto: opcional,
    tanques: opcional,
    mochila: opcional,
    programador: z.number().min(0).max(100).nullable(),
    /** Migración 259: lo mismo que la orden de carga, y cómo se manda (la base valida todo). */
    detalle: z
      .object({
        destino: z.enum(['tanques', 'tanques_mochila']),
        tanques: z.object({ modo: z.enum(['lleno', 'litros']), litros: z.number().finite().nullable().optional() }),
        mochila: z.object({ modo: z.enum(['llena', 'litros']), litros: z.number().finite().nullable().optional() }).optional(),
        /** Migración 290: en Chile, tarjeta de flota o transferencia a la estación. */
        medio_pago: z.enum(['tarjeta', 'transferencia']).optional(),
        /** Migración 292: a cuánto está el litro. */
        precio_litro: z.number().positive('El precio por litro tiene que ser mayor que cero.').nullable().optional(),
        /** Migración 294: litros aproximados a mano. */
        litros_estimados: z.number().positive('Los litros aproximados tienen que ser mayores que cero.').nullable().optional(),
      })
      .nullable()
      .optional(),
    via: z.enum(['mensaje', 'sistema']).optional(),
    observacion: z.string().max(500).nullable().optional(),
  }),
  handler: (d, { db }) => seguimientoRepository(db).pedirCarga(d),
});

/**
 * Migración 503: pedir la carga de un camión que no está en Seguimiento (sin viaje o sin chofer). Lo piden los mismos
 * que en Seguimiento y el chofer lo elige quien aprueba; la base valida todo.
 */
export const pedirCargaCamion = createAction({
  permiso: ['telemetria.mapa:ver', 'combustible.cargas:ver'],
  schema: z.object({
    camionId: z.number().int().positive({ message: 'Elegí el camión.' }),
    estacionId: z.number().int().positive({ message: 'Elegí la estación.' }),
    litros: z.number().positive({ message: 'Indicá los litros aproximados a cargar.' }),
    detalle: z.object({ destino: z.enum(['tanques', 'tanques_mochila']) }).passthrough(),
    observacion: z.string().max(500).nullable(),
  }),
  handler: (d, { db }) => seguimientoRepository(db).pedirCargaCamion(d),
  invalida: () => ({ paths: ['/combustible/cargas'] }),
});
