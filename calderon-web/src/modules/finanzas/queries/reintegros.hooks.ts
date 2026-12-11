'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActionResult } from '@/server/actions/result';
import { browserDb } from '@/shared/supabase/browser';
import { invalidar } from '@/shared/query/invalidar';
import { anularReintegro, pagarReintegro, pedirReintegro, resolverReintegro } from '../actions/reintegros.actions';
import { reintegrosRepository } from '../repositories/reintegros.repository';

/** Migración 468 · Los reintegros de «Hoy». Si la base todavía no tiene la migración, devuelve null y no reintenta. */
export const useReintegros = () =>
  useQuery({ queryKey: ['finanzas', 'reintegros'], queryFn: () => reintegrosRepository(browserDb()).lista(), staleTime: 60_000, refetchInterval: 300_000, retry: false });

function useEscritura<I, T>(accion: (input: I) => Promise<ActionResult<T>>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: accion, onSuccess: (r) => (r.ok ? invalidar(qc, 'finanzas') : undefined) });
}
export const usePedirReintegro = () => useEscritura(pedirReintegro);
export const useResolverReintegro = () => useEscritura(resolverReintegro);
export const usePagarReintegro = () => useEscritura(pagarReintegro);
export const useAnularReintegro = () => useEscritura(anularReintegro);
