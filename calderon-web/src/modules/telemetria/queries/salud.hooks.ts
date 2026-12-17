'use client';

import { useQuery } from '@tanstack/react-query';
import { REFRESCO } from '@/shared/query/frescura';
import { browserDb } from '@/shared/supabase/browser';
import { saludRepository } from '../repositories/salud.repository';

/** Migración 485 · Luces del tablero encendidas, historial y fallas (se vuelve a leer cada minuto). */
export const useSaludFlota = () =>
  useQuery({
    queryKey: ['telemetria', 'salud'] as const,
    queryFn: () => saludRepository(browserDb()).salud(30),
    refetchInterval: REFRESCO.bandeja,
  });

/** Migración 485 · Las paradas de hoy del camión elegido en el mapa (cada 2 minutos). */
export const useParadasDia = (camionId: number | null) =>
  useQuery({
    queryKey: ['telemetria', 'paradas-dia', camionId] as const,
    queryFn: () => saludRepository(browserDb()).paradasDia(camionId!),
    enabled: camionId !== null,
    refetchInterval: 120_000,
  });
