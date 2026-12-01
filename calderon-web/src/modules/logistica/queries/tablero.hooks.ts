'use client';

import { useQuery } from '@tanstack/react-query';
import { FRESCURA } from '@/shared/query/frescura';
import { browserDb } from '@/shared/supabase/browser';
import { tableroRepository } from '../repositories/tablero.repository';

/** Migración 399: el tablero de Operaciones (se recalcula cada 5 minutos). */
export const useTableroOperaciones = () =>
  useQuery({
    queryKey: ['logistica', 'tablero'] as const,
    queryFn: () => tableroRepository(browserDb()).leer(),
    staleTime: FRESCURA.maestro,
    refetchInterval: 5 * 60_000,
  });
