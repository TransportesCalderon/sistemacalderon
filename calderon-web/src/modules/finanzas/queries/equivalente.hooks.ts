'use client';

import { useQuery } from '@tanstack/react-query';
import { browserDb } from '@/shared/supabase/browser';
import { equivalenteRepository } from '../repositories/equivalente.repository';

/** Migración 410 · El monto en otra moneda (solo lectura). Se pide cuando hay monto, las dos monedas y la fecha. */
export const useEquivalente = (monto: number | null, de: string | null, a: string | null, fecha: string) =>
  useQuery({
    queryKey: ['finanzas', 'equivalente', monto, de, a, fecha],
    queryFn: () => equivalenteRepository(browserDb()).calcular(monto ?? 0, de ?? '', a ?? '', fecha),
    enabled: monto !== null && monto > 0 && !!de && !!a && de !== a && /^\d{4}-\d{2}-\d{2}$/.test(fecha),
    staleTime: 5 * 60_000,
    retry: false,
  });
