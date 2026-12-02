'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { invalidar } from '@/shared/query/invalidar';
import { cambiarMonedaFactura } from '../actions/moneda-factura.actions';

/** Migración 401 · Cambia los precios y el total de la prefactura: se vuelve a leer Ventas (y Finanzas). */
export function useCambiarMonedaFactura() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: cambiarMonedaFactura, onSuccess: (r) => (r.ok ? invalidar(qc, 'venta') : undefined) });
}
