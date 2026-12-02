'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { browserDb } from '@/shared/supabase/browser';
import { ordenesPagoRepository } from '../repositories/ordenes-pago.repository';

/** Migración 411 · La clave empieza con «finanzas»: se vuelve a leer con cualquier pago o anulación. */
export const useOrdenesPago = (desde: string | null, hasta: string | null) =>
  useQuery({
    queryKey: ['finanzas', 'ordenes-pago', desde, hasta],
    queryFn: () => ordenesPagoRepository(browserDb()).listar(desde, hasta),
    placeholderData: keepPreviousData,
    retry: false,
  });
