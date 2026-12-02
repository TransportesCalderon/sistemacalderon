'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { browserDb } from '@/shared/supabase/browser';
import { invalidar } from '@/shared/query/invalidar';
import { egresoAPago, guardarMesDevengado } from '../actions/devengado.actions';
import { devengadoRepository } from '../repositories/devengado.repository';

/** Migración 408 · La clave empieza con «finanzas»: se vuelve a leer con cualquier cambio de Finanzas. */
export const useRevisarDevengado = (desde: string, hasta: string) =>
  useQuery({
    queryKey: ['finanzas', 'devengado', desde, hasta],
    queryFn: () => devengadoRepository(browserDb()).revisar(desde, hasta),
    placeholderData: keepPreviousData,
  });

export function useGuardarMesDevengado() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: guardarMesDevengado, onSuccess: (r) => (r.ok ? invalidar(qc, 'finanzas') : undefined) });
}

export function useEgresoAPago() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: egresoAPago, onSuccess: (r) => (r.ok ? invalidar(qc, 'finanzas') : undefined) });
}
