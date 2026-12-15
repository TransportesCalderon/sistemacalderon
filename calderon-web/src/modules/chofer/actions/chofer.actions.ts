'use server';

import { descuentoEntregaSchema } from '../domain/fondo-al-costo';
import { z } from 'zod';
import { createAction } from '@/server/actions/create-action';
import {
  anularMovimientoSchema,
  cambiarPeriodoFondoSchema,
  cerrarFondoSchema,
  entregaSchema,
  corregirMonedaFondoSchema,
  gastoOficinaSchema,
  posicionSchema,
  quitarDocumentoSchema,
  reabrirFondoSchema,
  apelarGastoSchema,
  retirarGastoSchema,
  revisarGastoSchema,
  cambiarMonedaGastoSchema,
  subirDocumentoSchema,
  subirGastoSchema,
} from '../domain/chofer.schemas';
import { choferRepository } from '../repositories/chofer.repository';

/**
 * Escrituras del módulo del chofer (migraciones 60 y 61). El permiso de la pantalla es el
 * primer filtro; la base vuelve a decidir (el chofer, solo lo suyo; los fondos, RRHH,
 * Finanzas o TI).
 */
const rutasChofer = () => ({ paths: ['/mi-viaje'] });
const rutasFondos = () => ({ paths: ['/liquidaciones/fondos', '/liquidaciones/resumen', '/mi-viaje'] });

/* Documentos: el chofer desde Mi carga; Logística desde la operación. */
export const subirDocumentoChofer = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: subirDocumentoSchema,
  handler: (d, { db }) => choferRepository(db).subirDocumento(d),
  invalida: rutasChofer,
});
export const quitarDocumentoChofer = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: quitarDocumentoSchema,
  handler: (d, { db }) => choferRepository(db).quitarDocumento(d.documentoId),
  invalida: rutasChofer,
});
export const subirDocumentoOficina = createAction({
  permiso: 'operacion.servicios:editar',
  schema: subirDocumentoSchema,
  handler: (d, { db }) => choferRepository(db).subirDocumento(d),
});
export const quitarDocumentoOficina = createAction({
  permiso: 'operacion.servicios:editar',
  schema: quitarDocumentoSchema,
  handler: (d, { db }) => choferRepository(db).quitarDocumento(d.documentoId),
});

/* Ubicación del celular (solo se guarda si tiene una carga asignada: lo decide la base). */
export const enviarPosicion = createAction({
  permiso: 'chofer.mi_carga:editar',
  schema: posicionSchema,
  handler: (d, { db }) => choferRepository(db).registrarPosicion(d),
});

/* Mis gastos */
export const subirGasto = createAction({
  permiso: 'chofer.mis_gastos:editar',
  schema: subirGastoSchema,
  handler: (d, { db }) => choferRepository(db).subirGasto(d),
  invalida: rutasChofer,
});
export const retirarGasto = createAction({
  permiso: 'chofer.mis_gastos:editar',
  schema: retirarGastoSchema,
  handler: (d, { db }) => choferRepository(db).retirarGasto(d.gastoId),
  invalida: rutasChofer,
});

/** Migración 164: apelar un gasto rechazado. */
export const apelarGasto = createAction({
  permiso: 'chofer.mis_gastos:editar',
  schema: apelarGastoSchema,
  handler: (d, { db }) => choferRepository(db).apelarGasto(d.gastoId, d.explicacion),
  invalida: rutasChofer,
});

/* Administración: fondos y gastos */
export const registrarEntregaFondo = createAction({
  permiso: 'rrhh.fondos:editar',
  schema: entregaSchema,
  handler: (d, { db }) => choferRepository(db).registrarEntrega(d),
  invalida: rutasFondos,
});
/** Migración 450: la entrega pasa a la moneda y el importe que recibió el chofer; el banco no se toca. */
export const corregirMonedaFondo = createAction({
  permiso: 'rrhh.fondos:editar',
  schema: corregirMonedaFondoSchema,
  handler: (d, { db }) => choferRepository(db).corregirMonedaFondo(d.movimientoId, d.moneda, d.importe, d.motivo),
  invalida: rutasFondos,
});
/** Migración 464: cuántos CLP se descuentan en la liquidación por una entrega en otra moneda (o volver al valor de Gerencia). */
export const marcarDescuentoEntrega = createAction({
  permiso: 'rrhh.fondos:editar',
  schema: descuentoEntregaSchema,
  handler: (d, { db }) => choferRepository(db).marcarDescuentoEntrega(d.movimientoId, d.marcar, d.marcar ? d.monto : null),
  invalida: rutasFondos,
});
/** Migración 446: marcar una entrega como fondo de viaje o extraordinaria (adelanto, visa, pasaporte). */
export const marcarClaseFondo = createAction({
  permiso: 'rrhh.fondos:editar',
  schema: z.object({ movimientoId: z.number().int().positive(), clase: z.enum(['viaje', 'extraordinario']) }),
  handler: (d, { db }) => choferRepository(db).marcarClaseFondo(d.movimientoId, d.clase),
  invalida: rutasFondos,
});
export const cargarGastoOficina = createAction({
  permiso: 'rrhh.fondos:editar',
  schema: gastoOficinaSchema,
  handler: (d, { db }) => choferRepository(db).cargarGasto(d),
  invalida: rutasFondos,
});
export const revisarGasto = createAction({
  permiso: 'rrhh.fondos:transicionar',
  schema: revisarGastoSchema,
  handler: (d, { db }) => choferRepository(db).revisarGasto(d.gastoId, d.aprobar, d.motivo),
  invalida: rutasFondos,
});
export const cambiarMonedaGasto = createAction({
  permiso: 'rrhh.fondos:transicionar',
  schema: cambiarMonedaGastoSchema,
  handler: (d, { db }) => choferRepository(db).cambiarMonedaGasto(d.gastoId, d.moneda),
  invalida: rutasFondos,
});
export const anularMovimientoFondo = createAction({
  permiso: 'rrhh.fondos:transicionar',
  schema: anularMovimientoSchema,
  handler: (d, { db }) => choferRepository(db).anularMovimiento(d.movimientoId, d.motivo),
  invalida: rutasFondos,
});
export const cerrarFondo = createAction({
  permiso: 'rrhh.fondos:transicionar',
  schema: cerrarFondoSchema,
  handler: (d, { db }) => choferRepository(db).cerrarFondo(d.choferId, d.periodo, d.cubrir === true),
  invalida: rutasFondos,
});
export const cambiarPeriodoFondo = createAction({
  permiso: 'rrhh.fondos:transicionar',
  schema: cambiarPeriodoFondoSchema,
  handler: (d, { db }) => choferRepository(db).cambiarPeriodo(d.movimientos, d.periodo, d.motivo),
  invalida: rutasFondos,
});
export const reabrirFondo = createAction({
  permiso: 'rrhh.fondos:transicionar',
  schema: reabrirFondoSchema,
  handler: (d, { db }) => choferRepository(db).reabrirFondo(d.choferId, d.periodo, d.motivo),
  invalida: rutasFondos,
});
