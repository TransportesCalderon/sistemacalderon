'use server';

import { createAction } from '@/server/actions/create-action';
import { monedaFacturaSchema } from '../domain/moneda-factura';
import { monedaFacturaRepository } from '../repositories/moneda-factura.repository';

/** Migración 401 · Pasar la prefactura a pesos chilenos o a dólares. La base vuelve a exigir Finanzas o TI. */
export const cambiarMonedaFactura = createAction({
  permiso: 'ventas.facturacion:editar',
  schema: monedaFacturaSchema,
  handler: (d, { db }) => monedaFacturaRepository(db).cambiar(d),
  invalida: () => ({ paths: ['/ventas', '/finanzas'] }),
});
