'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { REFRESCO } from '@/shared/query/frescura';
import { invalidar } from '@/shared/query/invalidar';
import { browserDb } from '@/shared/supabase/browser';
import { bajaParadaSegura, decidirParadaNoche, guardarParadaSegura, reactivarParadaSegura } from '../actions/paradas.actions';
import { paradasRepository } from '../repositories/paradas.repository';

/** Migración 398 · La parada recomendada a cada camión esta noche (se vuelve a leer con la bandeja). */
export const useParadasNoche = () =>
  useQuery({
    queryKey: ['telemetria', 'paradas-noche'] as const,
    queryFn: () => paradasRepository(browserDb()).deLaNoche(),
    refetchInterval: REFRESCO.bandeja,
  });

/** Migración 397 · El listado de paradas seguras. */
export const useParadasSeguras = (enabled: boolean) =>
  useQuery({
    queryKey: ['telemetria', 'paradas-seguras'] as const,
    queryFn: () => paradasRepository(browserDb()).listado(),
    enabled,
  });

export function useGuardarParada() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: guardarParadaSegura, onSuccess: (r) => (r.ok ? invalidar(qc, 'telemetria') : undefined) });
}
export function useBajaParada() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: bajaParadaSegura, onSuccess: (r) => (r.ok ? invalidar(qc, 'telemetria') : undefined) });
}
export function useReactivarParada() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: reactivarParadaSegura, onSuccess: (r) => (r.ok ? invalidar(qc, 'telemetria') : undefined) });
}
export function useDecidirParadaNoche() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: decidirParadaNoche, onSuccess: (r) => (r.ok ? invalidar(qc, 'telemetria') : undefined) });
}
