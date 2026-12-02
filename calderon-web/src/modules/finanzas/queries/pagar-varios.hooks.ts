'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { invalidar } from '@/shared/query/invalidar';
import { pagarVarios } from '../actions/pagar-varios.actions';

/** Migración 403 · Cambia la cuenta del proveedor, Por pagar y los bancos: se vuelve a leer Finanzas. */
export function usePagarVarios() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: pagarVarios, onSuccess: (r) => (r.ok ? invalidar(qc, 'finanzas') : undefined) });
}
