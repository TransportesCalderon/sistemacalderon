'use server';

import { createAction } from '@/server/actions/create-action';
import { anularVentaActivoSchema, ventaActivoSchema } from '../domain/venta-activo';
import { ventaActivoRepository } from '../repositories/venta-activo.repository';

/**
 * Migración 400 · Venta de activos. La registran Finanzas, Gerencia o TI: lo decide la base (fin.fn_exigir_venta_activo).
 * Por eso alcanza con ver Facturación: Gerencia la ve pero no la edita, y la venta sí la tiene que poder registrar.
 */
const RUTAS = { paths: ['/finanzas', '/ventas', '/flota'] };

export const registrarVentaActivo = createAction({
  permiso: 'ventas.facturacion:ver',
  schema: ventaActivoSchema,
  handler: (d, { db }) => ventaActivoRepository(db).registrar(d),
  invalida: () => RUTAS,
});

export const anularVentaActivo = createAction({
  permiso: 'ventas.facturacion:ver',
  schema: anularVentaActivoSchema,
  handler: (d, { db }) => ventaActivoRepository(db).anular(d),
  invalida: () => RUTAS,
});
