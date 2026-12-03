'use server';

import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import { iaRepository } from '@/modules/ia/ia.repository';
import { ordenCargaRepository } from '../repositories/orden-carga.repository';

/**
 * Migración 234 · Órdenes de carga de combustible. La base decide quién puede (Gerencia genera y anula; el chofer
 * termina la suya) y valida todo; acá solo se revisa la forma de los datos.
 */
const id = z.number().int().positive();
/** Migración 248: solo tanques o tanques y mochila (la base valida y calcula). */
const detalleOrden = z.object({
  destino: z.enum(['tanques', 'tanques_mochila']),
  tanques: z.object({ modo: z.enum(['lleno', 'litros']), litros: z.number().finite().nullable().optional() }),
  mochila: z.object({ modo: z.enum(['llena', 'litros']), litros: z.number().finite().nullable().optional() }).optional(),
  /** Migración 290: en Chile, tarjeta de flota o transferencia a la estación. */
  medio_pago: z.enum(['tarjeta', 'transferencia']).optional(),
  /** Migración 292: a cuánto está el litro. */
  precio_litro: z.number().positive('El precio por litro tiene que ser mayor que cero.').nullable().optional(),
  /** Migración 294: litros aproximados a mano. */
  litros_estimados: z.number().positive('Los litros aproximados tienen que ser mayores que cero.').nullable().optional(),
});

export const crearOrdenCarga = createAction({
  // Migración 247: lo decide la marca «Autoriza cargas» de cada usuario (lo controla la base)
  permiso: ['combustible.ordenes:editar', 'combustible.cargas:ver'],
  schema: z.object({
    camionId: id.nullable(),
    estacionId: id.nullable(),
    modo: z.enum(['litros', 'importe', 'llenar']),
    litros: z.number().finite().nullable(),
    importe: z.number().finite().nullable(),
    moneda: z.string().max(5).nullable(),
    choferId: id.nullable(),
    observacion: z.string().max(500).nullable(),
    detalle: detalleOrden.nullable().optional(),
  }),
  handler: (d, { db }) => ordenCargaRepository(db).crear(d),
});

/**
 * Migración 259: aprobar una solicitud de carga de Seguimiento (genera la orden y el mail a la estación).
 * Con `cambios` (Editar) se aprueba lo que quedó en el formulario. Lo decide la marca «Autoriza cargas» (la base).
 */
export const aprobarSolicitudCarga = createAction({
  permiso: ['combustible.ordenes:editar', 'combustible.cargas:ver'],
  schema: z.object({
    id,
    cambios: z
      .object({
        estacionId: id.nullable(),
        detalle: detalleOrden.nullable(),
        choferId: id.nullable(),
        observacion: z.string().max(500).nullable(),
      })
      .nullable()
      .optional(),
  }),
  handler: (d, { db }) => ordenCargaRepository(db).aprobarSolicitud(d.id, d.cambios ?? null),
});

/** Migración 259: rechazar una solicitud de carga (la base exige el motivo y le avisa a quien la pidió). */
export const rechazarSolicitudCarga = createAction({
  permiso: ['combustible.ordenes:editar', 'combustible.cargas:ver'],
  schema: z.object({ id, motivo: z.string().max(500) }),
  handler: (d, { db }) => ordenCargaRepository(db).rechazarSolicitud(d.id, d.motivo),
});

/** Migración 253: registrar la carga de una orden terminada (con «inicia viaje» y lo que se corrigió). */
export const registrarCargaOrden = createAction({
  permiso: 'combustible.cargas:editar',
  schema: z.object({
    ordenId: id,
    iniciaViaje: z.boolean(),
    ajustes: z.object({
      /** La fecha y hora del ticket, si la persona la corrigió. */
      fecha_hora: z.string().max(40).nullable().optional(),
      litros: z.number().finite().positive().nullable().optional(),
      precio_unitario: z.number().finite().min(0).nullable().optional(),
      odometro_km: z.number().finite().min(0).nullable().optional(),
      ticket_numero: z.string().max(60).nullable().optional(),
      tanque_lleno: z.boolean().optional(),
      faltante_lleno_l: z.number().finite().min(0).nullable().optional(),
      faltante_observacion: z.string().max(500).nullable().optional(),
    }),
    /** Migración 424: el tractor ya tenía una carga parecida sin orden y quien registra dijo que es otra. */
    esOtraCarga: z.boolean().optional(),
  }),
  handler: (d, { db }) => ordenCargaRepository(db).registrarCarga(d.ordenId, d.iniciaViaje, d.ajustes, d.esOtraCarga === true),
});

/** Migración 424 · «Es esta carga»: la orden queda cerrada con la carga que ya estaba registrada (la base decide quién). */
export const unirOrdenConCarga = createAction({
  permiso: ['combustible.cargas:editar', 'combustible.ordenes:editar'],
  schema: z.object({ ordenId: id, cargaId: id }),
  handler: (d, { db }) => ordenCargaRepository(db).unirConCarga(d.ordenId, d.cargaId),
});

/** Migración 252: orden de carga para un genset (aparte de la del camión). */
export const crearOrdenGenset = createAction({
  permiso: ['combustible.ordenes:editar', 'combustible.cargas:ver'],
  schema: z.object({
    gensetId: id,
    estacionId: id.nullable(),
    modo: z.enum(['lleno', 'litros']),
    litros: z.number().finite().nullable(),
    choferId: id.nullable(),
    observacion: z.string().max(500).nullable(),
    // Migración 357: en Chile, cómo se paga
    medioPago: z.enum(['tarjeta', 'transferencia']).nullable().optional(),
  }),
  handler: (d, { db }) => ordenCargaRepository(db).crearGenset(d),
});

export const anularOrdenCarga = createAction({
  permiso: ['combustible.ordenes:editar', 'combustible.cargas:ver'],
  schema: z.object({ id, motivo: z.string().max(500) }),
  handler: (d, { db }) => ordenCargaRepository(db).anular(d.id, d.motivo),
});

export const revisarOrdenCarga = createAction({
  permiso: 'combustible.ordenes:ver',
  schema: z.object({ id }),
  handler: (d, { db }) => ordenCargaRepository(db).revisar(d.id),
});

export const guardarCorreoEstacion = createAction({
  permiso: ['combustible.ordenes:ver', 'combustible.cargas:ver'],
  schema: z.object({ estacionId: id, correo: z.string().max(500) }),
  handler: (d, { db }) => ordenCargaRepository(db).correoEstacion(d.estacionId, d.correo),
});

// El chofer
export const terminarOrdenCarga = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: z.object({
    id,
    fotos: z.array(z.object({ ruta: z.string().min(1).max(300), hash: z.string().max(100) })).min(1).max(5),
    lecturas: z.array(id).max(5),
    litros: z.number().finite().positive().nullable(),
    /** Migración 252: horómetro del genset (solo en órdenes de genset; la base lo exige). */
    horometro: z.number().finite().min(0).nullable().optional(),
  }),
  handler: (d, { db }) => ordenCargaRepository(db).terminar(d.id, d.fotos, d.lecturas, d.litros, d.horometro ?? null),
});

/** El ticket lo sube la oficina en nombre del chofer (no pudo subirlo). La base deja a Gerencia, Adm. de combustible y TI. */
export const terminarOrdenCargaOficina = createAction({
  permiso: 'combustible.cargas:editar',
  schema: z.object({
    id,
    fotos: z.array(z.object({ ruta: z.string().min(1).max(300), hash: z.string().max(100) })).min(1).max(5),
    lecturas: z.array(id).max(5),
    litros: z.number().finite().positive().nullable(),
  }),
  handler: (d, { db }) => ordenCargaRepository(db).terminar(d.id, d.fotos, d.lecturas, d.litros, null),
});

/**
 * Migración 304: en Chile (tarjeta de flota, sin estación que autorice) el chofer avisa la carga y sube el ticket. La base
 * cierra la orden de tarjeta abierta del camión en esa estación o crea una ya cargada, y valida todo (estación, lleno,
 * fotos, litros): por eso acá van vacíos si faltan, para que el mensaje sea el de la base.
 */
export const informarCargaTarjeta = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: z.object({
    camionId: id.nullable(),
    estacionId: id.nullable(),
    lleno: z.boolean().nullable(),
    fotos: z.array(z.object({ ruta: z.string().min(1).max(300), hash: z.string().max(100) })).max(5),
    lecturas: z.array(id).max(5),
    litros: z.number().finite().positive().nullable(),
  }),
  handler: (d, { db }) => ordenCargaRepository(db).informarCargaTarjeta(d),
});

/** Cambio 360: el chofer avisa que no cargó con una orden de Chile que venció sin ticket (la base la anula y controla todo). */
export const noCargueOrden = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: z.object({ id }),
  handler: (d, { db }) => ordenCargaRepository(db).noCargue(d.id),
});

export const leerTicketChofer = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: z.object({
    base64: z.string().min(16).max(6_000_000).regex(/^[A-Za-z0-9+/=]+$/, 'No llegó la foto.'),
    mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp'], 'Iris lee fotos JPG, PNG o WEBP.'),
  }),
  handler: (d, { db }) => iaRepository(db).leer('ticket_combustible', d.base64, d.mediaType),
});

// Migración 236: conectar la cuenta de mail (Hotmail) y probar el envío. La base exige TI o Gerencia.
export const urlPermisoMail = createAction({
  permiso: 'combustible.ordenes:editar',
  schema: z.object({ volver: z.string().url().max(300) }),
  handler: (d, { db }) => ordenCargaRepository(db).urlPermisoMail(d.volver),
});

export const probarMail = createAction({
  permiso: 'combustible.ordenes:editar',
  schema: z.object({}),
  handler: (_d, { db }) => ordenCargaRepository(db).probarMail(),
});
