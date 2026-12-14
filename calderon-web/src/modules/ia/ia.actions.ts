'use server';

import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import { iaRepository } from './ia.repository';

/** Pedir una lectura con IA (migración 64). La base vuelve a controlar quién puede y los topes. */
const lectura = (tipo: 'ticket_combustible' | 'comprobante_gasto' | 'tablero_camion') =>
  z.object({
    tipo: z.literal(tipo),
    base64: z.string().min(16).max(6_000_000).regex(/^[A-Za-z0-9+/=]+$/, 'No llegó la foto.'),
    mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], 'Iris lee fotos JPG, PNG o WEBP, o un PDF.'),
  });

export const leerTicketCombustible = createAction({
  permiso: 'combustible.cargas:editar',
  schema: lectura('ticket_combustible'),
  handler: (d, { db }) => iaRepository(db).leer(d.tipo, d.base64, d.mediaType),
});

// 11/12/2026: también la oficina, al pedir un reintegro desde «Hoy» (migración 468). Los topes los controla la base.
export const leerComprobanteGasto = createAction({
  permiso: ['chofer.mis_gastos:editar', 'inicio.hoy:ver'],
  schema: lectura('comprobante_gasto'),
  handler: (d, { db }) => iaRepository(db).leer(d.tipo, d.base64, d.mediaType),
});

/* Migración 88: fotos del tablero del camión (el chofer o quien arma los cierres). */
export const leerTableroChofer = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: lectura('tablero_camion'),
  handler: (d, { db }) => iaRepository(db).leer(d.tipo, d.base64, d.mediaType),
});
export const leerTableroOficina = createAction({
  permiso: 'combustible.cierre_viaje:editar',
  schema: lectura('tablero_camion'),
  handler: (d, { db }) => iaRepository(db).leer(d.tipo, d.base64, d.mediaType),
});

/* Migración 240: la foto de la computadora de a bordo en Seguimiento de viajes (Telemetría o TI, lo controla la base). */
export const leerTableroSeguimiento = createAction({
  permiso: 'telemetria.mapa:ver',
  schema: lectura('tablero_camion'),
  handler: (d, { db }) => iaRepository(db).leer(d.tipo, d.base64, d.mediaType),
});

const usada = z.object({ lecturaId: z.number().int().positive(), guardado: z.record(z.string(), z.unknown()) });
export const marcarLecturaCombustible = createAction({
  permiso: 'combustible.cargas:editar',
  schema: usada,
  handler: (d, { db }) => iaRepository(db).marcarUsada(d.lecturaId, d.guardado),
});
export const marcarLecturaGasto = createAction({
  permiso: ['chofer.mis_gastos:editar', 'inicio.hoy:ver'],
  schema: usada,
  handler: (d, { db }) => iaRepository(db).marcarUsada(d.lecturaId, d.guardado),
});
