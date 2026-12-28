/**
 * Grupos de pestañas: pantallas hermanas que comparten una sola entrada del menú.
 * Cada pestaña se muestra solo si el rol puede ver esa pantalla (ver Pestanas).
 */
/**
 * Sprint 8: las direcciones son las nuevas de Análisis y Ajustes (rutas.ts › RUTAS_NUEVAS); la pantalla
 * de cada pestaña es la misma de antes.
 */

/** Análisis › Cargas: las cargas y sus bandejas, y los movimientos del camión. */
export const PESTANAS_REVISAR = [
  { href: '/analisis/cargas', etiqueta: 'Cargas' },
  { href: '/analisis/cargas/por-validar', etiqueta: 'Por validar' },
  { href: '/analisis/cargas/sin-ticket', etiqueta: 'Sin ticket' },
  { href: '/analisis/movimientos', etiqueta: 'Movimientos del camión' },
  // Migración 234: órdenes de carga con QR (Gerencia)
  { href: '/analisis/cargas?vista=ordenes', etiqueta: 'Órdenes de carga' },
] as const;

/** Las cargas y sus bandejas. */
export const PESTANAS_CARGAS = PESTANAS_REVISAR;

/** Análisis › Viajes y cierres: los viajes de chofer, sus cierres y sus costos. */
export const PESTANAS_TRACTORES = [
  { href: '/analisis/viajes', etiqueta: 'Viajes de chofer' },
  { href: '/analisis/cierres/por-hacer', etiqueta: 'Cierres por hacer' },
  { href: '/analisis/cierres', etiqueta: 'Cierres de combustible' },
  { href: '/analisis/cierres/viajes', etiqueta: 'Viajes y cierres' },
  { href: '/analisis/costos', etiqueta: 'Costos de viajes' },
] as const;

export const PESTANAS_VIAJES = PESTANAS_TRACTORES;

/** Análisis › Consumo. */
export const PESTANAS_CONSUMO = [
  { href: '/analisis/consumo', etiqueta: 'Consumo por camión' },
  { href: '/analisis/consumo/cargado-vs-motor', etiqueta: 'Cargado vs. motor' },
  { href: '/analisis/consumo/ralenti', etiqueta: 'Ralentí del mes' },
  // Migración 223: lo que midió el motor en cada ruta y los litros que necesita cada camión
  { href: '/analisis/consumo?vista=rutas', etiqueta: 'Consumo por ruta' },
] as const;

/** Análisis › Ranking: el del mes y el puntaje de manejo por período. */
export const PESTANAS_RANKING = [
  { href: '/analisis/ranking', etiqueta: 'Ranking del mes' },
  // 17/12/2026 · Migración 483: cómo viene cada chofer con el objetivo del bono por desempeño
  { href: '/analisis/ranking?vista=bono', etiqueta: 'Objetivos del bono' },
  { href: '/analisis/ranking/periodo', etiqueta: 'Puntaje por período' },
  // Migración 223: cada chofer contra los demás en el mismo camión y ruta
  { href: '/analisis/ranking?vista=consumo', etiqueta: 'Choferes con consumo alto' },
] as const;

/** Ajustes › Flota: equipos y choferes. */
export const PESTANAS_EQUIPOS = [
  { href: '/ajustes/flota', etiqueta: 'Camiones' },
  { href: '/ajustes/flota/semirremolques', etiqueta: 'Semirremolques' },
  { href: '/ajustes/flota/gensets', etiqueta: 'Gensets' },
  { href: '/ajustes/flota/accesorios', etiqueta: 'Accesorios' },
  { href: '/ajustes/flota/choferes', etiqueta: 'Choferes' },
] as const;

export const PESTANAS_PROVEEDORES = [
  { href: '/ajustes/proveedores', etiqueta: 'Proveedores' },
  { href: '/ajustes/proveedores/estaciones', etiqueta: 'Estaciones de servicio' },
] as const;

export const PESTANAS_MONEDAS = [
  { href: '/ajustes/monedas/tipos-cambio', etiqueta: 'Tipos de cambio' },
  { href: '/ajustes/monedas', etiqueta: 'Monedas' },
] as const;

export const PESTANAS_AJUSTES = [
  { href: '/ajustes/parametros', etiqueta: 'Parámetros' },
  { href: '/ajustes/parametros/catalogos', etiqueta: 'Catálogos' },
  // Migración 121: la mercadería que se elige en operaciones, tarifas y cotizaciones
  { href: '/ajustes/parametros/tipos-carga', etiqueta: 'Tipos de carga' },
] as const;

/** Ajustes › Integraciones: datos de los camiones y equipos GPS. */
export const PESTANAS_INTEGRACIONES = [
  { href: '/ajustes/integraciones', etiqueta: 'Datos de los camiones' },
  { href: '/ajustes/integraciones/equipos', etiqueta: 'Equipos GPS' },
] as const;

/**
 * Sprint 7: Liquidaciones, con el resumen y los fondos (cierre del período) como pestañas.
 * 20/11/2026 (navegación de Finanzas, cambio 8): «Datos para liquidar» y «Tarifas del chofer» (antes «Resumen para
 * liquidar» y «Tarifas y conceptos»).
 */
export const PESTANAS_LIQUIDACIONES = [
  { href: '/liquidaciones', etiqueta: 'Liquidaciones' },
  { href: '/liquidaciones/resumen', etiqueta: 'Datos para liquidar' },
  { href: '/liquidaciones/fondos', etiqueta: 'Fondos de choferes' },
  // Migración 256: pedidos de FF Chofer (los piden Operaciones y Telemetría, aprueba el gerente, deposita Administración)
  { href: '/liquidaciones/fondos?vista=pedidos', etiqueta: 'Pedidos de FF' },
  { href: '/ajustes/liquidacion', etiqueta: 'Tarifas del chofer' },
  { href: '/ajustes/liquidacion/datos-legales', etiqueta: 'Datos legales' },
] as const;

/** Tarifas y datos legales (Ajustes › Liquidación) usan las mismas pestañas. */
export const PESTANAS_RRHH = PESTANAS_LIQUIDACIONES;

/** Sprint 7: Cotizaciones, con los clientes y las tarifas como pestañas. 20/11/2026 (cambio 8): «Tarifas a clientes» (antes «Tarifas y costos»). */
export const PESTANAS_COTIZACIONES = [
  { href: '/cotizaciones', etiqueta: 'Cotizaciones' },
  { href: '/cotizaciones/clientes', etiqueta: 'Clientes y prospectos' },
  { href: '/cotizaciones/datos-clientes', etiqueta: 'Datos de los clientes' },
  { href: '/cotizaciones/tarifas', etiqueta: 'Tarifas a clientes' },
] as const;

/** Migración 73: gastos y su plantilla mensual. */
export const PESTANAS_GASTOS = [
  { href: '/analisis/gastos', etiqueta: 'Gastos' },
  { href: '/ajustes/gastos-fijos', etiqueta: 'Gastos fijos' },
  { href: '/analisis/gastos/combustible', etiqueta: 'Combustible' },
  // Migración 280: pedidos de compra, cotizaciones (Iris recomienda) y orden de compra
  { href: '/analisis/gastos?vista=compras', etiqueta: 'Compras' },
] as const;

/**
 * Migración 123 · Bancos (antes Conciliación): las cuentas con su cartola, y los cambios de moneda armados desde ellas.
 * 20/11/2026 (plan de simplificación, cambio 4): Movimientos (antes Cobros y pagos › Entradas y salidas) es una vista de
 * la misma página.
 */
export const PESTANAS_CONCILIACION = [
  { href: '/conciliacion', etiqueta: 'Cuentas' },
  { href: '/conciliacion?vista=movimientos', etiqueta: 'Movimientos' },
  { href: '/conciliacion/cambios', etiqueta: 'Cambios de moneda' },
] as const;
