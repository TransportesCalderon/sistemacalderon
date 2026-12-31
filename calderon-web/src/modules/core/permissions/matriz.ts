import type { RolApp } from './roles';

/**
 * Matriz de permisos — transcripción literal de la especificación funcional §16.
 *
 * Códigos por celda:
 *   '—'   sin acceso
 *   'L'   lectura
 *   'E'   crear y editar (implica lectura)
 *   'A'   acciones de estado: validar, aprobar, cerrar, anular y reemplazar (implica lectura)
 *   'E A' editar + acciones de estado      'L A' lectura + acciones de estado
 *   'P'   solo registros propios del chofer (lectura + edición propia)
 *   'L*'  lectura condicionada al parámetro ana.gerencia_detalle_alertas = 'detalle'
 *
 * Orden de columnas: Ger, Ope, BMz, Cho, AdC, Ana, RH, Fin, TI, Aud, Ven, MJe, Mec.
 *
 * 06/11/2026 (migración 198): columnas MJe (Jefe de mantenimiento) y Mec (Mecánico) y la pantalla
 * mantenimiento.vencimientos. Mantenimiento ve además Hoy, camiones, Pizarra y mapa (dónde están los equipos).
 *
 * 23/10/2026 (migración 73): pantallas finanzas.resumen, gastos, cobros_pagos, bancos, informes y plan_cuentas.
 *
 * 22/10/2026 (migración 67): columna Ven (rol «comercial», Ventas) y las pantallas ventas.*.
 *
 * 22/10/2026 (migración 60): el chofer solo tiene sus dos pantallas propias (chofer.*).
 *
 * Decisión de la empresa (18/10/2026): TI tiene 'E A' en todas las pantallas de negocio para poder
 * probar el sistema completo. Se exceptúa Auditoría (bitácora y accesos sensibles: solo lectura o
 * auditor). La base sigue exigiendo que lo aprobado lo apruebe otro usuario.
 */
export type CodigoCelda = '—' | 'L' | 'E' | 'A' | 'E A' | 'L A' | 'P' | 'L*';

export const ORDEN_COLUMNAS = [
  'gerencia',
  'operaciones',
  'base_mendoza',
  'chofer',
  'adm_combustible',
  'analista_control',
  'rrhh',
  'finanzas',
  'ti',
  'auditor',
  'comercial',
  'mantenimiento_jefe',
  'mecanico',
] as const satisfies readonly RolApp[];

type Fila = readonly [
  CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda, CodigoCelda,
  CodigoCelda, CodigoCelda,
];

export const PANTALLAS = {
  //                                         Ger   Ope    BMz  Cho  AdC    Ana    RH     Fin    TI     Aud
  'inicio.dashboard':        { etiqueta: 'Dashboard', fila: ['L', 'L', '—', '—', 'L', 'L', 'L', 'L', 'E A', 'L', 'L', '—', '—'] },
  'inicio.pendientes':       { etiqueta: 'Mis pendientes', fila: ['—', 'L', 'L', '—', 'L', 'L', 'L', 'L', 'E A', '—', '—', '—', '—'] },
  // Sprint 3 (migración 116): «Hoy», la lista de lo que le toca a cada uno. Todos menos el chofer, que tiene su pantalla.
  'inicio.hoy':              { etiqueta: 'Hoy', fila: ['L', 'L', 'L', '—', 'L', 'L', 'L', 'L', 'E A', 'L', 'L', 'L', 'L'] },
  'combustible.cargas':      { etiqueta: 'Cargas y ficha de carga', fila: ['L', 'L', 'E', '—', 'E A', 'L', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  // Migración 234: órdenes de carga con QR. Las genera Gerencia; las ven Adm. de combustible, Telemetría, Finanzas y Auditoría.
  'combustible.ordenes':     { etiqueta: 'Órdenes de carga', fila: ['E', '—', '—', '—', 'L', 'L', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  'combustible.documentos':  { etiqueta: 'Documentos de carga', fila: ['—', 'L', 'E', '—', 'E', 'L', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  'combustible.bandejas':    { etiqueta: 'Bandejas de cargas', fila: ['—', '—', '—', '—', 'A', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'combustible.mediciones':  { etiqueta: 'Mediciones manuales', fila: ['—', 'L', 'E', '—', 'E', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'combustible.consumo':     { etiqueta: 'Consumo, conciliación, costo medio', fila: ['L', 'L', '—', '—', 'L', 'L', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  // Agregada con el módulo Cierre de viaje (reemplaza la planilla de Excel); no figura en la especificación original.
  // Incluye la lista de viajes (fue.v_viaje): editar = crear y completar borradores; transicionar = aprobar y anular.
  'combustible.cierre_viaje': { etiqueta: 'Viajes y cierres de viaje', fila: ['L', 'L', 'E', '—', 'E A', 'L', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  // Agregada con la migración 26 (combustible del camión unificado): descargas a base o a otro camión y
  // movimientos con motivo. editar = registrar y pedir un reverso; transicionar = aprobar o rechazar lo que
  // registró otro usuario (la base además exige un rol aprobador: fue.correccion_roles_aprobadores).
  'combustible.movimientos': { etiqueta: 'Movimientos del camión', fila: ['L', 'L', 'E', '—', 'E A', 'L', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  // Agregada con la migración 24; pantalla Combustible > Base Mendoza (migración 30). editar = controles, compras y
  // otros movimientos con motivo, responsable y traspaso; transicionar = aprobar o rechazar movimientos con motivo y
  // aprobar o anular segmentos (la base además exige rol aprobador y que no sea el responsable del segmento).
  // El alta y la edición del tanque son configuración (configuracion.catalogos: solo TI; la base solo deja a tc_admin).
  'combustible.depositos':   { etiqueta: 'Tanque de base', fila: ['L', 'L', 'E', '—', 'E A', 'L', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  'operacion.servicios':     { etiqueta: 'Servicios comerciales', fila: ['L', 'E A', '—', '—', '—', 'L', 'L', 'L A', 'E A', 'L', 'L', '—', '—'] },
  // 10/11/2026 (cambio 211): las líneas las crean y editan también Telemetría (analista_control); verlas sigue con operacion.servicios.
  'operacion.lineas':        { etiqueta: 'Líneas', fila: ['L', 'E', '—', '—', '—', 'E', 'L', 'L', 'E A', 'L', 'L', '—', '—'] },
  // 21/10/2026: Adm. de combustible ve los viajes (el cierre de combustible está adentro del viaje).
  'operacion.tramos':        { etiqueta: 'Tramos operativos y composición', fila: ['L', 'E A', 'L', '—', 'L', 'L', 'L', 'L', 'E A', 'L', '—', '—', '—'] },
  'operacion.planificacion': { etiqueta: 'Planificación de flota', fila: ['L', 'E', 'L', '—', '—', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'operacion.control_mendoza': { etiqueta: 'Control Mendoza', fila: ['L', 'E', 'E', '—', '—', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'operacion.eventos':       { etiqueta: 'Eventos operativos', fila: ['—', 'E', 'E', '—', '—', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  // Migración 49: Administración de combustible también revisa alertas (la base lo permite).
  'anomalias.alertas':       { etiqueta: 'Bandeja y ficha de alertas', fila: ['L*', '—', '—', '—', 'A', 'A', '—', '—', 'E A', 'L', '—', '—', '—'] },
  // Migración 122: actas de infracción (consumo, daños, velocidad). La base decide además quién pone montos y anula.
  // S4 (16/11/2026): Gerencia entra a la base como solo lectura y no puede leer ni hacer actas: se le quita la pantalla
  'operacion.actas':         { etiqueta: 'Actas de infracción', fila: ['—', 'E A', '—', '—', 'L', 'E', 'L', 'L', 'E A', 'L', '—', '—', '—'] },
  'anomalias.casos':         { etiqueta: 'Casos de revisión', fila: ['L', '—', '—', '—', '—', 'E A', '—', '—', 'E A', 'L', '—', '—', '—'] },
  // Migración 49: Control cambia los umbrales (la base lo permite a Control y TI).
  'anomalias.reglas':        { etiqueta: 'Reglas y umbrales de anomalía', fila: ['—', '—', '—', '—', '—', 'E', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'anomalias.lineas_base':   { etiqueta: 'Líneas base y ejecuciones', fila: ['L', '—', '—', '—', '—', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'telemetria.mapa':         { etiqueta: 'Mapa, recorrido, eventos, paradas', fila: ['L', 'L', 'L', '—', 'L', 'L', '—', '—', 'E A', 'L', '—', 'L', 'L'] },
  'telemetria.sesiones':     { etiqueta: 'Sesiones de conductor, resumen diario', fila: ['L', 'L', '—', '—', '—', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'telemetria.calidad':      { etiqueta: 'Calidad de datos', fila: ['—', 'L', '—', '—', 'L', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  // Agregada con la migración 39 (reemplaza la planilla PIZARRA SEMI GENSET). editar = lugar en playa, observación y
  // accesorios del semi, tipos de accesorio y gensets. El viaje (tractor, chofer, carga) se asigna en Operación.
  'flota.pizarra':           { etiqueta: 'Pizarra Azul, gensets y accesorios', fila: ['L', 'E', 'E', '—', 'L', 'L', '—', 'L', 'E A', 'L', '—', 'L', 'L'] },
  'flota.camiones':          { etiqueta: 'Camiones y semirremolques', fila: ['L', 'E', 'L', '—', 'L', 'L', '—', 'L', 'E A', 'L', '—', 'L', 'L'] },
  'flota.choferes':          { etiqueta: 'Choferes (sin documento)', fila: ['L', 'E', 'L', '—', 'L', 'L', 'E', 'L', 'E A', 'L', '—', '—', '—'] },
  'flota.documento_chofer':  { etiqueta: 'Documento del chofer', fila: ['—', '—', '—', '—', '—', 'L', 'E', '—', 'E A', 'L', '—', '—', '—'] },
  // 06/11/2026: Telemetría (Analista de control) también cambia el chofer fijo de los tractores
  'flota.asignaciones':      { etiqueta: 'Asignaciones camión–chofer', fila: ['L', 'E', 'L', '—', 'L', 'E', 'L', '—', 'E A', 'L', '—', '—', '—'] },
  'flota.dispositivos':      { etiqueta: 'Dispositivos de telemetría', fila: ['—', 'L', '—', '—', '—', 'L', '—', '—', 'E A', 'L', '—', '—', '—'] },
  // Migración 60/61: módulo del chofer. El chofer entra con el rol de base tc_chofer, que solo ejecuta las funciones de
  // su módulo (la base filtra por su propio chofer). Por eso el chofer ya no tiene 'P' en las pantallas de la oficina.
  // TI no las ve: necesitan un usuario vinculado a un chofer.
  'chofer.mi_carga':         { etiqueta: 'Mi carga (chofer): documentos y ubicación', fila: ['—', '—', '—', 'P', '—', '—', '—', '—', '—', '—', '—', '—', '—'] },
  'chofer.mis_gastos':       { etiqueta: 'Mis gastos y fondo (chofer)', fila: ['—', '—', '—', 'P', '—', '—', '—', '—', '—', '—', '—', '—', '—'] },
  'chofer.mis_liquidaciones': { etiqueta: 'Mis liquidaciones (chofer, aprobadas)', fila: ['—', '—', '—', 'P', '—', '—', '—', '—', '—', '—', '—', '—', '—'] },
  // Fondo fijo de los choferes: entregas, vueltos, revisión de gastos y cierre del período (la base exige RRHH, Finanzas o TI).
  'rrhh.fondos':             { etiqueta: 'Fondos y gastos de choferes', fila: ['L', 'L', '—', '—', '—', 'L', 'E A', 'E A', 'E A', 'L', '—', '—', '—'] },
  'comercial.clientes':      { etiqueta: 'Clientes', fila: ['L', 'E', '—', '—', '—', '—', '—', 'E', 'E A', 'L', 'E', '—', '—'] },
  'comercial.ubicaciones':   { etiqueta: 'Ubicaciones y geocercas', fila: ['L', 'E', 'L', '—', 'L', 'L', '—', '—', 'E A', 'L', 'L', '—', '—'] },
  'comercial.proveedores':   { etiqueta: 'Proveedores y estaciones', fila: ['—', 'L', 'L', '—', 'E', 'L', '—', 'E', 'E A', 'L', '—', '—', '—'] },
  'liquidacion.tramos':      { etiqueta: 'Tramos liquidables', fila: ['—', 'L', '—', '—', '—', '—', 'E A', 'L', 'E A', 'L', '—', '—', '—'] },
  'liquidacion.liquidaciones': { etiqueta: 'Liquidaciones', fila: ['L A', '—', '—', '—', '—', '—', 'E A', 'L A', 'E A', 'L', '—', '—', '—'] },
  'liquidacion.reglas':      { etiqueta: 'Reglas de liquidación', fila: ['—', '—', '—', '—', '—', '—', 'E', 'L', 'E A', 'L', '—', '—', '—'] },
  'finanzas.ingresos':       { etiqueta: 'Ingresos', fila: ['L', 'E', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  'finanzas.costos_directos': { etiqueta: 'Costos directos', fila: ['L', 'E', '—', '—', 'E', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  'finanzas.costos_indirectos': { etiqueta: 'Costos indirectos, índices de ajuste', fila: ['L', '—', '—', '—', '—', '—', '—', 'E', 'E A', 'L', '—', '—', '—'] },
  'finanzas.tipos_cambio':   { etiqueta: 'Tipos de cambio', fila: ['L', '—', '—', '—', 'L', '—', 'L', 'E', 'E A', 'L', '—', '—', '—'] },
  'finanzas.rentabilidad':   { etiqueta: 'Asignación de costos y rentabilidad', fila: ['L', 'L', '—', '—', '—', '—', '—', 'L', 'E A', 'L', '—', '—', '—'] },
  // IA-3 (migración 126): Iris, el asistente de IA. La base decide quién lo usa (Gerencia y los usuarios de
  // prueba de ia.asistente_usuarios_prueba); la matriz solo deja pedir (el chofer no) y ver el informe de uso.
  'ia.asistente':            { etiqueta: 'Iris (asistente)', fila: ['E', 'E', 'E', '—', 'E', 'E', 'E', 'E', 'E A', 'L', 'E', '—', '—'] },
  // Migraciones 135-136: ruta para el chofer de cada operación. Cargan Operaciones, telemetría (Analista de control) y TI.
  'operacion.rutas':         { etiqueta: 'Rutas para los choferes', fila: ['L', 'E', 'L', '—', 'L', 'E', '—', '—', 'E A', 'L', '—', '—', '—'] },
  'finanzas.cierre':         { etiqueta: 'Cierre de período', fila: ['L', '—', '—', '—', '—', '—', '—', 'A', 'E A', 'L', '—', '—', '—'] },
  // Migración 73: finanzas y contabilidad (Chile, pesos). Cargan Finanzas y TI; ven Gerencia y Auditoría.
  'finanzas.resumen':        { etiqueta: 'Resumen financiero (tablero)', fila: ['L', '—', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  'finanzas.gastos':         { etiqueta: 'Gastos y gastos fijos', fila: ['L', '—', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  // 31/12/2026: cargar gastos y compras; también Gerencia. No incluye pagar, anular, gastos fijos ni bancos (finanzas.gastos y las otras).
  'finanzas.carga_gastos':   { etiqueta: 'Cargar gastos y compras', fila: ['E', '—', '—', '—', '—', '—', '—', 'E A', 'E A', '—', '—', '—', '—'] },
  'finanzas.cobros_pagos':   { etiqueta: 'Cobros y pagos', fila: ['L', '—', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  'finanzas.bancos':         { etiqueta: 'Bancos, cajas y cartola', fila: ['L', '—', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  'finanzas.informes':       { etiqueta: 'Estado de resultados, flujo de caja y libro diario', fila: ['L', '—', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  'finanzas.plan_cuentas':   { etiqueta: 'Plan de cuentas', fila: ['L', '—', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', '—', '—', '—'] },
  'configuracion.catalogos': { etiqueta: 'Monedas, países, catálogos, parámetros', fila: ['L', 'L', '—', '—', 'L', 'L', 'L', 'L', 'E A', 'L', '—', '—', '—'] },
  // Agregada con la migración 34: alta, roles y desactivación de usuarios. Solo TI (la base lo vuelve a exigir).
  'configuracion.usuarios':  { etiqueta: 'Usuarios y roles', fila: ['—', '—', '—', '—', '—', '—', '—', '—', 'E A', '—', '—', '—', '—'] },
  'configuracion.politica_tc': { etiqueta: 'Política de tipo de cambio', fila: ['—', '—', '—', '—', '—', '—', '—', 'E', 'E A', 'L', '—', '—', '—'] },
  'auditoria.bitacora':      { etiqueta: 'Bitácora de cambios', fila: ['—', '—', '—', '—', '—', '—', '—', '—', 'L', 'L', '—', '—', '—'] },
  'auditoria.accesos':       { etiqueta: 'Accesos sensibles', fila: ['—', '—', '—', '—', '—', '—', '—', '—', '—', 'L', '—', '—', '—'] },
  'auditoria.historial_alertas': { etiqueta: 'Historial de alertas', fila: ['—', '—', '—', '—', '—', 'L', '—', '—', 'L', 'L', '—', '—', '—'] },
  'auditoria.usuarios':      { etiqueta: 'Usuarios', fila: ['—', '—', '—', '—', '—', '—', '—', '—', 'E', 'L', '—', '—', '—'] },
  'auditoria.particiones':   { etiqueta: 'Mantenimiento de particiones', fila: ['—', '—', '—', '—', '—', '—', '—', '—', 'E', 'L', '—', '—', '—'] },
  // Migración 67: Ventas (seguimiento de clientes, cotizaciones, tarifas y facturación).
  'ventas.tablero':          { etiqueta: 'Tablero de ventas', fila: ['L', '—', '—', '—', '—', '—', '—', 'L', 'E A', 'L', 'E A', '—', '—'] },
  'ventas.empresas':         { etiqueta: 'Clientes y prospectos', fila: ['L', '—', '—', '—', '—', '—', '—', 'L', 'E A', 'L', 'E A', '—', '—'] },
  'ventas.cotizaciones':     { etiqueta: 'Cotizaciones', fila: ['E A', '—', '—', '—', '—', '—', '—', 'L', 'E A', 'L', 'E A', '—', '—'] },
  'ventas.tarifas':          { etiqueta: 'Tarifas y costos', fila: ['L', '—', '—', '—', '—', '—', '—', 'L', 'E A', 'L', 'E A', '—', '—'] },
  'ventas.facturacion':      { etiqueta: 'Facturación y cobranzas', fila: ['L', '—', '—', '—', '—', '—', '—', 'E A', 'E A', 'L', 'L', '—', '—'] },
  // Migración 198 · Mantenimiento (M1): vencimientos de revisiones técnicas y matafuegos. Cargan Operaciones,
  // Telemetría (migración 201), Mantenimiento y TI; anulan (A) el Jefe de mantenimiento y TI; los demás que ven la flota, lectura.
  'mantenimiento.vencimientos': { etiqueta: 'Vencimientos (técnicas y matafuegos)', fila: ['L', 'E', 'L', '—', 'L', 'E', '—', 'L', 'E A', 'L', '—', 'E A', 'E'] },
  // Migración 199 · Mantenimiento (M2): órdenes de trabajo. Piden Gerencia, Operaciones, Telemetría, el Jefe y TI; las
  // trabajan los mecánicos y el Jefe; verifica el Jefe (A). La base decide cada paso (asignada, quién la pidió…).
  'mantenimiento.ordenes':   { etiqueta: 'Órdenes de trabajo', fila: ['E A', 'E', 'L', '—', 'L', 'E', '—', 'L', 'E A', 'L', '—', 'E A', 'E'] },
  // Plan de mantenimiento: lo arman el Jefe de mantenimiento y TI; los demás lo ven.
  'mantenimiento.plan':      { etiqueta: 'Plan de mantenimiento', fila: ['L', 'L', 'L', '—', 'L', 'L', '—', 'L', 'E A', 'L', '—', 'E A', 'L'] },
  // Migración 216 · Stock de insumos: lo manejan el Jefe de mantenimiento y TI; Finanzas detalla las facturas de compra
  // (la base no la deja tocar lo demás); los mecánicos lo ven y anotan lo que usan desde la OT.
  'mantenimiento.stock':     { etiqueta: 'Stock de insumos', fila: ['L', '—', 'L', '—', '—', '—', '—', 'E', 'E A', 'L', '—', 'E A', 'L'] },
} as const satisfies Record<string, { etiqueta: string; fila: Fila }>;

export type PantallaId = keyof typeof PANTALLAS;
export const IDS_PANTALLA = Object.keys(PANTALLAS) as PantallaId[];
