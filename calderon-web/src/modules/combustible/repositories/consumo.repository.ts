import { RepoError, type Db } from '@/shared/repository/types';
import type { CamionId, CargaId, CierreViajeId, FechaISO } from '@/shared/types/dominio';
import { parsearDiferenciasChoferes, type DiferenciasChoferes } from '../domain/decision.types';
import { parsearVientos, type VientoViaje } from '../domain/viento.types';
import { parsearDetalleEstacion, parsearPatronesEstaciones, type CargaConIncidente, type PatronesEstaciones } from '../domain/estaciones.types';
import { situacionDe, type ConsumoCamion, type PeriodoParams, type ViajeConciliado } from '../domain/consumo.types';
import { parsearResumenCvm, type ResumenCvm } from '../domain/cargado-vs-motor';

const n = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));

/** Tableros de control del consumo (funciones de la migración 36). */
export const consumoRepository = (db: Db) => ({
  /** Migración 191: ranking de anomalías por estación (30, 90 o 365 días). */
  async patronesEstaciones(dias: number): Promise<PatronesEstaciones> {
    const { data, error } = await db.schema('fue').rpc('fn_patrones_estaciones', { p_dias: dias });
    if (error) throw new RepoError(error);
    return parsearPatronesEstaciones(data);
  },
  /** Migración 191: cargas con incidente de una estación. */
  async detalleEstacion(estacionId: number, dias: number): Promise<CargaConIncidente[]> {
    const { data, error } = await db.schema('fue').rpc('fn_patrones_estacion_detalle', { p_estacion: estacionId, p_dias: dias });
    if (error) throw new RepoError(error);
    return parsearDetalleEstacion(data);
  },
  /** Migración 185: diferencias acumuladas por chofer en un período. */
  async diferenciasChoferes(desde: string, hasta: string): Promise<DiferenciasChoferes> {
    const { data, error } = await db.schema('fue').rpc('fn_diferencias_choferes', { p_desde: desde, p_hasta: hasta });
    if (error) throw new RepoError(error);
    return parsearDiferenciasChoferes(data);
  },
  /** Migración 181: el viento en contra de los viajes del período. */
  async vientos(p: PeriodoParams): Promise<VientoViaje[]> {
    const { data, error } = await db.schema('fue').rpc('fn_vientos', { p_desde: p.desde, p_hasta: p.hasta });
    if (error) throw new RepoError(error);
    return parsearVientos(data);
  },
  /** Migración 440: cargado vs. motor por semana, por mes, por camión y por chofer. null = la base todavía no la tiene. */
  /** `mes` («AAAA-MM-01»): un mes anterior (migración 441); null = las últimas 4 semanas. */
  async resumenCargadoVsMotor(mes: string | null = null): Promise<ResumenCvm | null> {
    let { data, error } = await db.schema('fue').rpc('fn_cargado_vs_motor_resumen', { p_mes: mes });
    // Con la 440 pero sin la 441, la función todavía no recibe el mes: lo de hoy se sigue pudiendo ver
    if (error && mes === null && (error.code === 'PGRST202' || error.code === '42883')) {
      ({ data, error } = await db.schema('fue').rpc('fn_cargado_vs_motor_resumen'));
    }
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') return null;
      throw new RepoError(error);
    }
    return parsearResumenCvm(data);
  },
  async viajes(p: PeriodoParams): Promise<ViajeConciliado[]> {
    const { data, error } = await db
      .schema('fue')
      .rpc('fn_conciliacion_viajes', { p_desde: p.desde, p_hasta: p.hasta, p_camion: p.camionId ?? null });
    if (error) throw new RepoError(error);
    return (data ?? []).map((v) => ({
      camionId: v.camion_id as CamionId,
      patente: v.patente,
      cargaSalidaId: v.carga_salida_id as CargaId,
      salidaTs: v.salida_ts as FechaISO,
      llegadaTs: v.llegada_ts as FechaISO,
      situacion: situacionDe(v.situacion),
      cierreId: v.cierre_id as CierreViajeId | null,
      cierreNumero: v.cierre_numero,
      cargadoL: n(v.cargado_l),
      consumoMotorL: n(v.consumo_motor_l),
      fuenteConsumo: v.fuente_consumo,
      diferenciaL: n(v.diferencia_l),
      toleranciaL: n(v.tolerancia_l),
      km: n(v.km),
      fuenteKm: v.fuente_km,
      l100Cargado: n(v.l_100km_cargado),
      l100Motor: n(v.l_100km_motor),
      pendientes: v.pendientes ?? 0,
    }));
  },

  async camiones(p: PeriodoParams): Promise<ConsumoCamion[]> {
    const { data, error } = await db.schema('fue').rpc('fn_consumo_camiones', { p_desde: p.desde, p_hasta: p.hasta });
    if (error) throw new RepoError(error);
    return (data ?? []).map((c) => ({
      camionId: c.camion_id as CamionId,
      patente: c.patente,
      codigoInterno: c.codigo_interno,
      cargas: c.cargas,
      litrosCargados: Number(c.litros_cargados),
      importeBase: n(c.importe_base),
      monedaBase: c.moneda_base,
      costoLitro: n(c.costo_litro),
      km: n(c.km),
      fuenteKm: c.fuente_km,
      consumoMotorL: n(c.consumo_motor_l),
      l100Motor: n(c.l_100km_motor),
      l100Cargado: n(c.l_100km_cargado),
      costoKm: n(c.costo_km),
      ultimaLectura: c.ultima_lectura as FechaISO | null,
    }));
  },
});
