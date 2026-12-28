'use client';

import { useQuery } from '@tanstack/react-query';
import { browserDb } from '@/shared/supabase/browser';
import { recorridoRepository } from '../repositories/recorrido.repository';

/** Migración 513 · El recorrido del camión entre dos fechas (se pide al apretar «Ver»; no se refresca solo). */
export const useRecorrido = (camionId: number, rango: { desde: string; hasta: string } | null) =>
  useQuery({
    queryKey: ['telemetria', 'recorrido', camionId, rango?.desde ?? null, rango?.hasta ?? null] as const,
    queryFn: () => recorridoRepository(browserDb()).recorrido(camionId, rango!.desde, rango!.hasta),
    enabled: rango !== null,
    staleTime: 60_000,
  });
