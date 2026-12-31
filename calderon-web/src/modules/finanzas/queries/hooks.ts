'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActionResult } from '@/server/actions/result';
import { browserDb } from '@/shared/supabase/browser';
import {
  anularGasto,
  anularMovimiento,
  anularRecibo,
  adjuntarComprobanteRecibo,
  registrarRecibo,
  cambiarFechaCobro,
  conciliar,
  conciliarConRecibo,
  cambiarBanco,
  conciliarVarios,
  crearDesdeLinea,
  desconciliar,
  generarGastosFijos,
  guardarCuentaContable,
  guardarCuentaDinero,
  guardarGasto,
  guardarGastoFijo,
  guardarMedioPago,
  vincularCargas,
  guardarProveedorRapido,
  ignorarLinea,
  importarCartola,
  confirmarCambios,
  recontabilizar,
  registrarMovimiento,
  pagarConRecargos,
} from '../actions/finanzas.actions';
import { finanzasRepository, type FiltroGastos } from '../repositories/finanzas.repository';
import { rentabilidadRepository } from '../repositories/rentabilidad.repository';
import { cambiosRepository } from '../repositories/cambios.repository';
import type { Agrupacion } from '../domain/rentabilidad';
import type { RenglonRemito } from '../domain/listado-remitos';
import { invalidar } from '@/shared/query/invalidar';

const CLAVE = ['finanzas'] as const;
const repo = () => finanzasRepository(browserDb());

export const useTableroFinanzas = () => useQuery({ queryKey: [...CLAVE, 'tablero'], queryFn: () => repo().tablero(), refetchInterval: 300_000 });
export const usePlanCuentas = () => useQuery({ queryKey: [...CLAVE, 'plan'], queryFn: () => repo().plan(), staleTime: 300_000 });
export const useCuentasDinero = (enabled = true) =>
  useQuery({ queryKey: [...CLAVE, 'cuentas-dinero'], queryFn: () => repo().cuentasDinero(), enabled, staleTime: 60_000 });
// Migración 429: ¿la cartola de la cuenta ya llega a esa fecha?
export const useCartolaCubre = (cuentaId: number | null, fecha: string | null) =>
  useQuery({
    queryKey: [...CLAVE, 'cartola-cubre', cuentaId, fecha],
    queryFn: () => repo().cartolaCubre(cuentaId!, fecha!),
    enabled: cuentaId !== null && cuentaId > 0 && !!fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha),
    staleTime: 60_000,
    retry: false,
  });
export const useGastos = (f: FiltroGastos) =>
  useQuery({ queryKey: [...CLAVE, 'gastos', f], queryFn: () => repo().gastos(f), placeholderData: keepPreviousData });
export const useGasto = (id: number | null) => useQuery({ queryKey: [...CLAVE, 'gasto', id], queryFn: () => repo().gasto(id!), enabled: !!id });
export const useGastosFijos = () => useQuery({ queryKey: [...CLAVE, 'fijos'], queryFn: () => repo().gastosFijos() });
export const useMovimientos = (cuenta: number | null, desde: string | null, hasta: string | null) =>
  useQuery({ queryKey: [...CLAVE, 'movimientos', cuenta, desde, hasta], queryFn: () => repo().movimientos(cuenta, desde, hasta), placeholderData: keepPreviousData });
export const useCamionesFinanzas = () => useQuery({ queryKey: [...CLAVE, 'camiones'], queryFn: () => repo().camiones(), staleTime: 600_000 });
export const usePorCobrar = () => useQuery({ queryKey: [...CLAVE, 'por-cobrar'], queryFn: () => repo().porCobrar() });
export const usePorPagar = () => useQuery({ queryKey: [...CLAVE, 'por-pagar'], queryFn: () => repo().porPagar() });
// Migración 274: cuenta corriente con estaciones
export const useCuentaEstaciones = () => useQuery({ queryKey: [...CLAVE, 'cuenta-estaciones'], queryFn: () => repo().cuentaEstaciones() });
// Migración 275: recibos de cobranza
export const useRecibos = (desde: string | null, hasta: string | null, enabled = true) =>
  useQuery({ queryKey: [...CLAVE, 'recibos', desde, hasta], queryFn: () => repo().recibos(desde, hasta), enabled, placeholderData: keepPreviousData });
export const useCartola = (cuenta: number, soloPendientes: boolean) =>
  useQuery({ queryKey: [...CLAVE, 'cartola', cuenta, soloPendientes], queryFn: () => repo().cartola(cuenta, soloPendientes), placeholderData: keepPreviousData });
export const useEstadoResultados = (desde: string, hasta: string) =>
  useQuery({ queryKey: [...CLAVE, 'resultados', desde, hasta], queryFn: () => repo().estadoResultados(desde, hasta), placeholderData: keepPreviousData });
export const useFlujoCaja = (desde: string, hasta: string) =>
  useQuery({ queryKey: [...CLAVE, 'flujo', desde, hasta], queryFn: () => repo().flujoCaja(desde, hasta), placeholderData: keepPreviousData });
export const useLibroDiario = (desde: string, hasta: string, enabled: boolean) =>
  useQuery({ queryKey: [...CLAVE, 'diario', desde, hasta], queryFn: () => repo().libroDiario(desde, hasta), enabled });

// Migración 74
export const useCuentasParaElegir = (enabled = true) =>
  useQuery({ queryKey: [...CLAVE, 'cuentas-elegir'], queryFn: () => repo().cuentasParaElegir(), enabled, staleTime: 60_000, retry: false });
export const useMayor = (cuenta: number | null, desde: string, hasta: string, terceroTipo: string | null, terceroId: number | null) =>
  useQuery({
    queryKey: [...CLAVE, 'mayor', cuenta, desde, hasta, terceroTipo, terceroId],
    queryFn: () => repo().mayor(cuenta!, desde, hasta, terceroTipo, terceroId),
    enabled: !!cuenta,
    placeholderData: keepPreviousData,
  });
export const useAuxiliares = (hasta: string | null) => useQuery({ queryKey: [...CLAVE, 'auxiliares', hasta], queryFn: () => repo().auxiliares(hasta) });
export const useTraza = (origen: string, id: number | null) =>
  useQuery({ queryKey: [...CLAVE, 'traza', origen, id], queryFn: () => repo().traza(origen, id!), enabled: !!id });
export const useCombustibleFinanzas = () => useQuery({ queryKey: [...CLAVE, 'combustible'], queryFn: () => repo().combustible() });
/** Migración 366 · Estimado de bono y km de los choferes del mes (tarda unos segundos: va aparte del tablero). */
export const useEstimadoChoferes = () =>
  useQuery({ queryKey: [...CLAVE, 'estimado-choferes'], queryFn: () => repo().estimadoChoferes(), staleTime: 600_000, retry: false });
/** Migración 365 · Cruza los remitos del listado de la estación con las cargas (solo lee: no invalida nada). */
export const useCruzarRemitos = () =>
  useMutation({ mutationFn: (d: { gastoId: number; remitos: RenglonRemito[] }) => repo().cruzarRemitos(d.gastoId, d.remitos) });
export const useCargasPorFacturar = (proveedor: number | null, gasto: number | null) =>
  useQuery({ queryKey: [...CLAVE, 'cargas-por-facturar', proveedor, gasto], queryFn: () => repo().cargasPorFacturar(proveedor!, gasto), enabled: !!proveedor });
export const usePendientesContables = () => useQuery({ queryKey: [...CLAVE, 'pendientes'], queryFn: () => repo().pendientes() });

function useEscritura<I, T>(accion: (input: I) => Promise<ActionResult<T>>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: accion,
    // Un cobro cambia también Ventas › Facturación
    onSuccess: (r) => (r.ok ? invalidar(qc, 'finanzas') : undefined),
  });
}
export const useGuardarCuentaContable = () => useEscritura(guardarCuentaContable);
export const useGuardarProveedorRapido = () => useEscritura(guardarProveedorRapido);
export const useGuardarCuentaDinero = () => useEscritura(guardarCuentaDinero);
export const useGuardarGasto = () => useEscritura(guardarGasto);
export const useAnularGasto = () => useEscritura(anularGasto);
export const useGuardarGastoFijo = () => useEscritura(guardarGastoFijo);
export const useGenerarGastosFijos = () => useEscritura(generarGastosFijos);
export const useRegistrarMovimiento = () => useEscritura(registrarMovimiento);
export const usePagarConRecargos = () => useEscritura(pagarConRecargos);
export const useAnularMovimiento = () => useEscritura(anularMovimiento);
export const useCambiarFechaCobro = () => useEscritura(cambiarFechaCobro);
export const useRegistrarRecibo = () => useEscritura(registrarRecibo);
export const useAnularRecibo = () => useEscritura(anularRecibo);
export const useAdjuntarComprobanteRecibo = () => useEscritura(adjuntarComprobanteRecibo);
export const useImportarCartola = () => useEscritura(importarCartola);
export const useConfirmarCambios = () => useEscritura(confirmarCambios);
export const useConciliar = () => useEscritura(conciliar);
// 29/12/2026: una línea del banco con un recibo de cobranza
export const useConciliarConRecibo = () => useEscritura(conciliarConRecibo);
export const useRecibosParaLinea = (lineaId: number, enabled: boolean) =>
  useQuery({ queryKey: [...CLAVE, 'recibos-para-linea', lineaId], queryFn: () => repo().recibosParaLinea(lineaId), enabled, staleTime: 30_000 });
// 30/12/2026: movimientos que no están en la cartola de su banco
export const useCambiarBanco = () => useEscritura(cambiarBanco);
export const useSinCartola = (cuenta: number, enabled: boolean) =>
  useQuery({ queryKey: [...CLAVE, 'sin-cartola', cuenta], queryFn: () => repo().sinCartola(cuenta), enabled, retry: false });
// 31/12/2026: varias líneas del banco con varios pagos
export const useConciliarVarios = () => useEscritura(conciliarVarios);
export const useDesconciliar = () => useEscritura(desconciliar);
export const useIgnorarLinea = () => useEscritura(ignorarLinea);
export const useCrearDesdeLinea = () => useEscritura(crearDesdeLinea);
export const useRecontabilizar = () => useEscritura(recontabilizar);
export const useGuardarMedioPago = () => useEscritura(guardarMedioPago);
export const useVincularCargas = () => useEscritura(vincularCargas);

/** IA-1 · Rentabilidad (migración 119). Solo lectura; se pide solo si la base ya la tiene. */
export const useRentabilidad = (desde: string, hasta: string, agrupar: Agrupacion, activo: boolean) =>
  useQuery({
    queryKey: ['finanzas', 'rentabilidad', desde, hasta, agrupar] as const,
    queryFn: () => rentabilidadRepository(browserDb()).leer(desde, hasta, agrupar),
    enabled: activo,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

/** Migración 123: cambios de moneda propuestos y lo que costó cambiar (solo si la base ya los tiene). */
export const useCambiosSugeridos = (desde: string, hasta: string, activo: boolean) =>
  useQuery({
    queryKey: [...CLAVE, 'cambios', 'sugeridos', desde, hasta],
    queryFn: () => cambiosRepository(browserDb()).sugeridos(desde, hasta),
    enabled: activo,
    placeholderData: keepPreviousData,
  });
export const useCostoCambios = (desde: string, hasta: string, activo: boolean) =>
  useQuery({
    queryKey: [...CLAVE, 'cambios', 'costo', desde, hasta],
    queryFn: () => cambiosRepository(browserDb()).costo(desde, hasta),
    enabled: activo,
    placeholderData: keepPreviousData,
  });
