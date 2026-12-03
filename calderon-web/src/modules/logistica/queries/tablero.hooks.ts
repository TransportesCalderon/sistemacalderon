'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FRESCURA } from '@/shared/query/frescura';
import { browserDb } from '@/shared/supabase/browser';
import { tableroRepository } from '../repositories/tablero.repository';

/** Migración 399: el tablero de Operaciones (se recalcula cada 5 minutos). */
export const useTableroOperaciones = (mes: string | null = null) =>
  useQuery({
    queryKey: ['logistica', 'tablero', mes] as const,
    queryFn: () => tableroRepository(browserDb()).leer(mes),
    staleTime: FRESCURA.maestro,
    // Un mes cerrado no cambia solo (migración 425)
    refetchInterval: mes ? false : 5 * 60_000,
    placeholderData: keepPreviousData,
  });
