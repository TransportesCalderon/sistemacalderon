'use server';

import { createAction } from '@/server/actions/create-action';
import { pagarVariosSchema } from '../domain/pagar-varios';
import { pagarVariosRepository } from '../repositories/pagar-varios.repository';

/** Migración 403 · Pagar varias cuotas de un proveedor juntas. La base vuelve a exigir Finanzas o TI. */
export const pagarVarios = createAction({
  permiso: 'finanzas.cobros_pagos:editar',
  schema: pagarVariosSchema,
  handler: (d, { db }) => pagarVariosRepository(db).pagar(d),
  invalida: () => ({ paths: ['/finanzas', '/analisis'] }),
});
