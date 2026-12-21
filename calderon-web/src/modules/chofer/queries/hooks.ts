'use client';

import { rutasRepository } from '@/modules/logistica/repositories/rutas.repository';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActionResult } from '@/server/actions/result';
import { browserDb } from '@/shared/supabase/browser';
import {
  anularMovimientoFondo,
  cambiarPeriodoFondo,
  cargarGastoOficina,
  cerrarFondo,
  marcarClaseFondo,
  corregirMonedaFondo,
  marcarDescuentoEntrega,
  quitarDocumentoChofer,
  quitarDocumentoOficina,
  reabrirFondo,
  registrarEntregaFondo,
  retirarGasto,
  revisarGasto,
  cambiarMonedaGasto,
  subirDocumentoChofer,
  subirDocumentoOficina,
  subirGasto, apelarGasto } from '../actions/chofer.actions';
import { choferRepository } from '../repositories/chofer.repository';
import type { PosicionEntrada } from '../domain/chofer.schemas';
import { invalidar } from '@/shared/query/invalidar';
import { conRespaldo } from '../domain/sin-senal';

const CLAVE = ['chofer'] as const;
const repo = () => choferRepository(browserDb());

/* Lecturas */
/** Migración 161: la ruta en curso del chofer (con operación o movimiento). */
export const useMiRuta = (activo: boolean) =>
  useQuery({
    queryKey: [...CLAVE, 'mi-ruta'],
    // Etapa 3 del modo guía: sin señal, la última ruta guardada en el teléfono
    queryFn: () => conRespaldo('mi_ruta', () => rutasRepository(browserDb()).miRuta()),
    enabled: activo,
    refetchInterval: 120_000,
  });
/**
 * Migración 489: el camino de la ruta en curso para IronNav (se vuelve a leer cada 5 minutos, por si cambió).
 * Migración 499: si todavía no está calculado, lo pide en el momento y vuelve a probar cada 20 segundos.
 */
export const useMiCamino = (rutaId: number | null) =>
  useQuery({
    queryKey: [...CLAVE, 'mi-camino', rutaId],
    queryFn: () =>
      conRespaldo('mi_camino', async () => {
        const repo = rutasRepository(browserDb());
        const c = await repo.miCamino();
        if (!c || c.camino) return c;
        try {
          return (await repo.calcularMiCamino()) ?? c;
        } catch {
          return c;
        }
      }),
    enabled: rutaId !== null,
    staleTime: 60_000,
    refetchInterval: (q) => (q.state.data && !q.state.data.camino ? 20_000 : 300_000),
  });
/** Migración 493: las paradas seguras para el mapa de la guía (guardadas en el teléfono para cuando no haya señal). */
export const useParadasSegurasChofer = (activo: boolean) =>
  useQuery({
    queryKey: [...CLAVE, 'paradas-seguras'],
    queryFn: () => conRespaldo('paradas_seguras', () => rutasRepository(browserDb()).paradasSegurasChofer()),
    enabled: activo,
    staleTime: 30 * 60_000,
  });
export const useMisCargas = () => useQuery({ queryKey: [...CLAVE, 'mis-cargas'], queryFn: () => repo().misCargas(), refetchInterval: 120_000 });
export const useDocumentosOperacion = (servicioId: number) =>
  useQuery({ queryKey: [...CLAVE, 'documentos', servicioId], queryFn: () => repo().documentos(servicioId), staleTime: 30_000 });
export const useSeguimiento = (servicioId: number, activo = true) =>
  useQuery({
    queryKey: [...CLAVE, 'seguimiento', servicioId],
    queryFn: () => repo().seguimiento(servicioId),
    enabled: activo,
    refetchInterval: 60_000,
  });
/** 17/11/2026: el mapa de flota los pide solo si se eligió verlos (de entrada no se muestran). */
export const useCelularesEnVivo = (activo = true) =>
  useQuery({ queryKey: [...CLAVE, 'celulares'], queryFn: () => repo().celularesEnVivo(), refetchInterval: activo ? 60_000 : false, enabled: activo });
export const useMiFondo = () => useQuery({ queryKey: [...CLAVE, 'mi-fondo'], queryFn: () => repo().miFondo() });
export const useFondos = () => useQuery({ queryKey: [...CLAVE, 'fondos'], queryFn: () => repo().fondos() });
export const useCuentaChofer = (choferId: number | null) =>
  useQuery({ queryKey: [...CLAVE, 'cuenta', choferId], queryFn: () => repo().cuenta(choferId!), enabled: !!choferId });
/** Migración 446: el resumen de cada período del fondo de un chofer. */
export const usePeriodosFondo = (choferId: number | null) =>
  useQuery({ queryKey: [...CLAVE, 'cuenta', choferId, 'periodos'], queryFn: () => repo().periodosFondo(choferId!), enabled: !!choferId, retry: false });
/** Migración 464: cuánto se descuenta en la liquidación por cada entrega en otra moneda. */
export const useDescuentosEntrega = (choferId: number | null) =>
  useQuery({ queryKey: [...CLAVE, 'cuenta', choferId, 'descuentos'], queryFn: () => repo().descuentosEntrega(choferId!), enabled: !!choferId, retry: false });
/** Migración 470: lo que se cubriría al cerrar ese período (solo para quien puede cerrar). */
export const useCubrirFondoPrevia = (choferId: number | null, periodo: string | null, activo: boolean) =>
  useQuery({ queryKey: [...CLAVE, 'cuenta', choferId, 'cubrir', periodo], queryFn: () => repo().cubrirFondoPrevia(choferId!, periodo!), enabled: activo && !!choferId && !!periodo, retry: false });
export const useGastosPorRevisar = () => useQuery({ queryKey: [...CLAVE, 'por-revisar'], queryFn: () => repo().gastosPorRevisar() });
export const useResumenLiquidacion = (periodo: string | null) =>
  useQuery({ queryKey: [...CLAVE, 'resumen', periodo], queryFn: () => repo().resumen(periodo), placeholderData: keepPreviousData });
export const usePeriodoDe = (fecha: string) =>
  useQuery({ queryKey: [...CLAVE, 'periodo', fecha], queryFn: () => repo().periodoDe(fecha), staleTime: 3_600_000 });
export const useCategoriasGasto = () => useQuery({ queryKey: [...CLAVE, 'categorias'], queryFn: () => repo().categorias(), staleTime: 600_000 });

/* Escrituras: al terminar bien se vuelve a leer todo el módulo */
function useEscritura<I, T>(accion: (input: I) => Promise<ActionResult<T>>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: accion,
    onSuccess: (r) => (r.ok ? invalidar(qc, 'chofer_portal') : undefined),
  });
}
export const useSubirDocumentoChofer = () => useEscritura(subirDocumentoChofer);
export const useQuitarDocumentoChofer = () => useEscritura(quitarDocumentoChofer);
export const useSubirDocumentoOficina = () => useEscritura(subirDocumentoOficina);
export const useQuitarDocumentoOficina = () => useEscritura(quitarDocumentoOficina);
export const useSubirGasto = () => useEscritura(subirGasto);
export const useRetirarGasto = () => useEscritura(retirarGasto);
export const useApelarGasto = () => useEscritura(apelarGasto);
export const useRegistrarEntrega = () => useEscritura(registrarEntregaFondo);
export const useCargarGastoOficina = () => useEscritura(cargarGastoOficina);
export const useRevisarGasto = () => useEscritura(revisarGasto);
export const useCambiarMonedaGasto = () => useEscritura(cambiarMonedaGasto);
export const useAnularMovimiento = () => useEscritura(anularMovimientoFondo);
export const useCerrarFondo = () => useEscritura(cerrarFondo);
export const useMarcarClaseFondo = () => useEscritura(marcarClaseFondo);
export const useCorregirMonedaFondo = () => useEscritura(corregirMonedaFondo);
/** Migración 464 */
export const useMarcarDescuentoEntrega = () => useEscritura(marcarDescuentoEntrega);
export const useReabrirFondo = () => useEscritura(reabrirFondo);
export const useCambiarPeriodoFondo = () => useEscritura(cambiarPeriodoFondo);
/**
 * La posición no invalida nada (se manda cada minuto).
 * 15/12/2026: va directo a la base desde el teléfono, sin pasar por el servidor de la web: era la ruta que más
 * procesamiento de Vercel gastaba. La base decide igual que antes si la guarda (tel.fn_registrar_posicion_celular).
 */
const mandarPosicion = async (p: PosicionEntrada): Promise<ActionResult<{ guardada: boolean; motivo: string | null }>> => {
  try {
    return { ok: true, data: await repo().registrarPosicion(p) };
  } catch (e) {
    return { ok: false, error: { codigo: 'desconocido', mensaje: e instanceof Error && e.message ? e.message : 'No se pudo enviar la ubicación.' } };
  }
};
export const useEnviarPosicion = () => useMutation({ mutationFn: mandarPosicion });
