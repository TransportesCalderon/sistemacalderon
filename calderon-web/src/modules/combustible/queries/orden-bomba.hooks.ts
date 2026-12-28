'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { browserDb } from '@/shared/supabase/browser';
import { invalidar } from '@/shared/query/invalidar';
import {
  agregarFotosOrdenBomba,
  anularOrdenBomba,
  autorizarOrdenBomba,
  cargarEquipoDesdeCamion,
  crearOrdenBomba,
  crearOrdenBombaEquipo,
  guardarEquipoBase,
  solicitarOrdenBombaEquipo,
  terminarOrdenBomba,
} from '../actions/orden-bomba.actions';
import { ordenBombaRepository } from '../repositories/orden-bomba.repository';

/** Migración 496 · Órdenes de la bomba del transporte. */
const repo = () => ordenBombaRepository(browserDb());

export const useOrdenesBomba = (activo: boolean) =>
  useQuery({ queryKey: ['combustible', 'bomba', 'ordenes'] as const, queryFn: () => repo().lista(7), enabled: activo, refetchInterval: activo ? 30_000 : false });

export const usePrepararBomba = (camionId: number | null) =>
  useQuery({ queryKey: ['combustible', 'bomba', 'preparar', camionId] as const, queryFn: () => repo().preparar(camionId!), enabled: camionId !== null });

export const useMisOrdenesBomba = (activo: boolean) =>
  useQuery({ queryKey: ['chofer', 'ordenes-bomba'] as const, queryFn: () => repo().misOrdenes(), enabled: activo, refetchInterval: activo ? 30_000 : false });

function useAccion<A, R>(accion: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: accion,
    onSuccess: async (r) => {
      if ((r as { ok?: boolean }).ok === false) return;
      await invalidar(qc, 'combustible');
    },
  });
}

export const useCrearOrdenBomba = () => useAccion(crearOrdenBomba);
export const useAnularOrdenBomba = () => useAccion(anularOrdenBomba);
export const useTerminarOrdenBomba = () => useAccion(terminarOrdenBomba);
/** Migración 502: más fotos para una orden ya registrada. */
export const useAgregarFotosOrdenBomba = () => useAccion(agregarFotosOrdenBomba);

/** Migración 507 · Equipos de la base (autoelevador…). */
export const useEquiposBase = (activo = true) =>
  useQuery({ queryKey: ['combustible', 'bomba', 'equipos'] as const, queryFn: () => repo().equipos(), enabled: activo });
export const useCargasEquipo = (equipoId: number | null) =>
  useQuery({ queryKey: ['combustible', 'bomba', 'equipos', equipoId, 'cargas'] as const, queryFn: () => repo().cargasEquipo(equipoId!), enabled: equipoId !== null });
export const useCrearOrdenBombaEquipo = () => useAccion(crearOrdenBombaEquipo);
export const useGuardarEquipoBase = () => useAccion(guardarEquipoBase);
export const useCargarEquipoDesdeCamion = () => useAccion(cargarEquipoDesdeCamion);
/** Migración 511 · Telemetría pide la carga de un equipo; quien autoriza cargas la habilita. */
export const useSolicitarOrdenBombaEquipo = () => useAccion(solicitarOrdenBombaEquipo);
export const useAutorizarOrdenBomba = () => useAccion(autorizarOrdenBomba);
