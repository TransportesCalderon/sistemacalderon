'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActionResult } from '@/server/actions/result';
import { browserDb } from '@/shared/supabase/browser';
import { invalidar } from '@/shared/query/invalidar';
import { anularVentaActivo, registrarVentaActivo } from '../actions/venta-activo.actions';
import { ventaActivoRepository } from '../repositories/venta-activo.repository';

/**
 * Migración 400 · Venta de activos. La clave empieza con «ventas»: se vuelve a leer con cualquier guardado de Ventas o de
 * Finanzas (un cobro cambia el saldo de la venta). Si la base todavía no tiene la migración, devuelve null.
 */
export const useActivosVenta = () =>
  useQuery({ queryKey: ['ventas', 'activos-venta'], queryFn: () => ventaActivoRepository(browserDb()).leer(), staleTime: 60_000, retry: false });

function useEscritura<I, T>(accion: (input: I) => Promise<ActionResult<T>>) {
  const qc = useQueryClient();
  // La venta cambia Facturación, Finanzas y la unidad en Flota y en la Pizarra
  return useMutation({ mutationFn: accion, onSuccess: (r) => (r.ok ? invalidar(qc, 'venta', 'pizarra') : undefined) });
}
export const useRegistrarVentaActivo = () => useEscritura(registrarVentaActivo);
export const useAnularVentaActivo = () => useEscritura(anularVentaActivo);
