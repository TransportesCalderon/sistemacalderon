/**
 * Tipos de la base de datos.
 *
 * ESTE ARCHIVO SE REGENERA con `npm run gen:types` (Supabase CLI) a partir del proyecto
 * desplegado. Esta versión inicial es un subconjunto escrito a mano con lo que usan el
 * núcleo (sesión y topbar) y los módulos Flota (Camiones, Choferes), Comercial (Clientes) y Combustible (cargas,
 * mochilas, controles, viajes y cierres de la migración 24), con la misma forma que produce
 * la CLI. Al regenerar se reemplaza completo; no editar a mano.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type TablaSoloLectura<Row> = {
  Row: Row;
  Insert: never;
  Update: never;
  Relationships: [];
};

/** mae.tanque_combustible (migraciones 03 y 27). */
type TanqueCombustibleRow = {
  id: number;
  camion_id: number;
  numero_tanque: number;
  tipo: string;
  descripcion: string | null;
  capacidad_nominal_l: number;
  capacidad_util_l: number;
  tolerancia_sobrecarga_pct: number;
  vigente_desde: string;
  vigente_hasta: string | null;
  creado_en: string;
  creado_por: number | null;
  actualizado_en: string;
  actualizado_por: number | null;
  eliminado_en: string | null;
  eliminado_por: number | null;
  version_fila: number;
};

/** Tabla editable sencilla: Insert y Update parciales sobre la fila (columnas de control las pone la base). */
type TablaEditable<Row, Ins> = {
  Row: Row;
  Insert: Ins;
  Update: Partial<Ins> & { version_fila?: number; eliminado_en?: string | null };
  Relationships: [];
};

/** mae.proveedor (migraciones 03 y 28). */
type ProveedorIns = {
  codigo: string;
  razon_social: string;
  identificador_fiscal?: string | null;
  pais: string;
  tipo: string;
  moneda_defecto?: string | null;
};
/** mae.estacion_servicio. */
type EstacionIns = {
  codigo: string;
  nombre: string;
  proveedor_id?: number | null;
  ubicacion_id?: number | null;
  es_tanque_propio?: boolean;
  pais: string;
  /** Migración 234: correo para las órdenes de carga. */
  correo?: string | null;
};
/** fin.tipo_cambio: tasa = unidades de moneda_destino por 1 de moneda_origen. */
type TipoCambioIns = {
  fecha: string;
  moneda_origen: string;
  moneda_destino: string;
  tasa: number;
  tipo: string;
  fuente?: string | null;
};

type CamionRow = {
  id: number;
  codigo_interno: string;
  patente: string;
  pais_patente: string;
  vin: string | null;
  marca: string | null;
  modelo: string | null;
  anio: number | null;
  tipo_combustible_id: number;
  fecha_alta: string;
  fecha_baja: string | null;
  estado: string;
  propietario_tipo: string;
  consumo_referencia_l_100km: number | null;
  id_optifleet: string | null;
  creado_en: string;
  creado_por: number | null;
  actualizado_en: string;
  actualizado_por: number | null;
  eliminado_en: string | null;
  eliminado_por: number | null;
  version_fila: number;
};

type ChoferRow = {
  id: number;
  legajo: string;
  nombre: string;
  apellido: string;
  documento_tipo: string;
  documento_numero: string;
  pais_residencia: string;
  base_ubicacion_id: number | null;
  categoria_liquidacion: string | null;
  fecha_ingreso: string;
  fecha_egreso: string | null;
  estado: string;
  id_conductor_optifleet: string | null;
  /** Migración 43: datos de trabajo. */
  telefono: string | null;
  licencia_vencimiento: string | null;
  visa_estado: string | null;
  /** Migración 43: datos reservados (se leen solo registrando el acceso). */
  rut_chile: string | null;
  fecha_nacimiento: string | null;
  contacto_emergencia: string | null;
  creado_en: string;
  creado_por: number | null;
  actualizado_en: string;
  actualizado_por: number | null;
  eliminado_en: string | null;
  eliminado_por: number | null;
  version_fila: number;
};

/** Insert / Update con la forma de la CLI: obligatorias sin default, el resto opcionales. */
type ChoferInsert = {
  legajo: string;
  nombre: string;
  apellido: string;
  documento_tipo: string;
  documento_numero: string;
  pais_residencia: string;
  fecha_ingreso: string;
} & Partial<Omit<ChoferRow, 'id' | 'legajo' | 'nombre' | 'apellido' | 'documento_tipo' | 'documento_numero' | 'pais_residencia' | 'fecha_ingreso'>>;

type ClienteRow = {
  id: number;
  codigo: string;
  razon_social: string;
  /** Migración 154 (opcional). */
  nombre_fantasia?: string | null;
  identificador_fiscal: string;
  pais: string;
  moneda_facturacion: string;
  condicion_pago_dias: number;
  segmento: string | null;
  estado: string;
  creado_en: string;
  creado_por: number | null;
  actualizado_en: string;
  actualizado_por: number | null;
  eliminado_en: string | null;
  eliminado_por: number | null;
  version_fila: number;
};

type ClienteInsert = {
  codigo: string;
  razon_social: string;
  identificador_fiscal: string;
  pais: string;
  moneda_facturacion: string;
} & Partial<Omit<ClienteRow, 'id' | 'codigo' | 'razon_social' | 'identificador_fiscal' | 'pais' | 'moneda_facturacion'>>;

/** Columnas de control comunes (aud.fn_columnas_control). */
type Control = {
  creado_en: string;
  creado_por: number | null;
  actualizado_en: string;
  actualizado_por: number | null;
  eliminado_en: string | null;
  eliminado_por: number | null;
  version_fila: number;
};

/** fue.cierre_viaje (migración 24: cierre con componentes tractor y mochila). */
type CierreViajeRow = {
  id: number;
  numero: string;
  camion_id: number;
  carga_salida_id: number;
  carga_llegada_id: number;
  salida_ts: string;
  llegada_ts: string;
  estado: string;
  chofer_responsable_id: number | null;
  motivo_chofer: string | null;
  programador_velocidad_pct: number | null;
  test_alcohol: string | null;
  km_manual: number | null;
  consumo_plataforma_manual_l: number | null;
  motivo_ajuste: string | null;
  tractor_no_imputable_l: number;
  tractor_no_imputable_ralenti_h: number;
  tractor_no_imputable_motivo: string | null;
  tractor_justificacion: string | null;
  mochila_no_imputable_l: number;
  mochila_no_imputable_motivo: string | null;
  mochila_justificacion: string | null;
  observaciones: string | null;
  km_recorridos: number | null;
  fuente_km: string | null;
  litros_carga_salida: number | null;
  litros_llenados_l: number | null;
  litros_desde_mochila_l: number | null;
  consumo_llenado_l: number | null;
  consumo_plataforma_l: number | null;
  fuente_consumo_plataforma: string | null;
  horas_motor: number | null;
  horas_ralenti: number | null;
  ralenti_mes_h: number | null;
  dias_parado: number | null;
  capacidad_util_l: number | null;
  consumo_l_100km: number | null;
  tractor_diferencia_l: number | null;
  tractor_tolerancia_l: number | null;
  tractor_imputable_l: number | null;
  usa_mochila: boolean | null;
  deposito_id: number | null;
  control_ancla_id: number | null;
  control_llegada_id: number | null;
  mochila_ancla_l: number | null;
  mochila_entradas_l: number | null;
  mochila_transferencias_entrada_l: number | null;
  mochila_transferencias_salida_l: number | null;
  mochila_a_tractor_l: number | null;
  mochila_con_motivo_l: number | null;
  mochila_real_l: number | null;
  mochila_teorico_l: number | null;
  mochila_fisico_l: number | null;
  mochila_diferencia_l: number | null;
  mochila_tolerancia_l: number | null;
  mochila_imputable_l: number | null;
  imputable_total_l: number | null;
  /** 1 = tractor + mochila (24, historial); 2 = combustible del camión unificado (26). */
  version_calculo: number;
  cargas_l: number | null;
  entradas_l: number | null;
  salidas_l: number | null;
  faltante_salida_l: number | null;
  faltante_llegada_l: number | null;
  libro_l: number | null;
  diferencia_l: number | null;
  tolerancia_l: number | null;
  linea_viaje: string | null;
  huella: string | null;
  detalle: Json | null;
  calculado_en: string | null;
  aprobado_por: number | null;
  aprobado_en: string | null;
  motivo_anulacion: string | null;
  anulado_por: number | null;
  anulado_en: string | null;
} & Control;

/** Columnas que la aplicación escribe en un borrador (permisos por columna de la migración 24). */
type CierreViajeBorrador = Partial<
  Pick<
    CierreViajeRow,
    | 'chofer_responsable_id'
    | 'motivo_chofer'
    | 'programador_velocidad_pct'
    | 'test_alcohol'
    | 'km_manual'
    | 'consumo_plataforma_manual_l'
    | 'motivo_ajuste'
    | 'tractor_no_imputable_l'
    | 'tractor_no_imputable_ralenti_h'
    | 'tractor_no_imputable_motivo'
    | 'tractor_justificacion'
    | 'observaciones'
  >
>;

/** fue.carga_combustible (05, 22 y 24). */
type CargaRow = {
  id: number;
  camion_id: number;
  tanque_id: number | null;
  tanque_reefer_id: number | null;
  chofer_id: number | null;
  estacion_id: number | null;
  fecha_hora: string;
  tipo_combustible_id: number;
  litros: number;
  precio_unitario: number;
  moneda: string;
  importe_original: number;
  tipo_cambio_id: number | null;
  importe_moneda_base: number;
  odometro_km: number | null;
  nivel_antes_pct: number | null;
  nivel_despues_pct: number | null;
  tanque_lleno: boolean;
  medio_pago: string;
  tiene_documento: boolean;
  origen_dato: string;
  estado_validacion: string;
  motivo_observacion: string | null;
  lote_importacion_id: number | null;
  anula_id: number | null;
  motivo_anulacion: string | null;
  deposito_id: number | null;
  carga_principal_id: number | null;
  es_frontera: boolean;
  aparte_confirmada: boolean;
  mismo_ticket: boolean;
  faltante_lleno_l: number;
  faltante_observacion: string | null;
  /** Migración 268: parte del faltante que es de la mochila (vacío = sin repartir). */
  faltante_mochila_l: number | null;
  validada_por: number | null;
  validada_en: string | null;
  motivo_validacion: string | null;
} & Control;

/** fue.documento_carga (05 y 34): ticket, factura, remito o voucher de la carga. Se escribe con funciones. */
type DocumentoCargaRow = {
  id: number;
  carga_id: number;
  tipo: string;
  numero_documento: string;
  emisor_id: number | null;
  fecha_documento: string;
  archivo_uri: string | null;
  hash_archivo: string | null;
} & Control;

type CargaInsert = Pick<
  CargaRow,
  'camion_id' | 'fecha_hora' | 'tipo_combustible_id' | 'litros' | 'precio_unitario' | 'moneda' | 'importe_original' | 'medio_pago' | 'origen_dato'
> &
  Partial<
    Pick<
      CargaRow,
      | 'chofer_id'
      | 'estacion_id'
      | 'odometro_km'
      | 'tanque_lleno'
      | 'es_frontera'
      | 'faltante_lleno_l'
      | 'faltante_observacion'
      | 'faltante_mochila_l'
      | 'anula_id'
    >
  >;

/** fue.deposito_combustible (22 y 24). */
type DepositoRow = {
  id: number;
  codigo: string;
  nombre: string;
  tipo: string;
  camion_id: number | null;
  estacion_id: number | null;
  tipo_combustible_id: number;
  capacidad_l: number;
  estado: string;
  observaciones: string | null;
  parada_desde_id: number | null;
  parada_hasta_id: number | null;
  vigente_desde: string | null;
  vigente_hasta: string | null;
} & Control;

/** fue.movimiento_camion (26): descargas y movimientos con motivo del camión. */
type MovimientoCamionRow = {
  id: number;
  camion_id: number;
  fecha_hora: string;
  tipo: string;
  litros: number;
  operacion: string;
  tipo_combustible_id: number;
  deposito_destino_id: number | null;
  camion_contraparte_id: number | null;
  categoria: string | null;
  evidencia: string | null;
  motivo: string | null;
  chofer_id: number | null;
  estado_aprobacion: string | null;
  resuelto_por: number | null;
  resuelto_en: string | null;
  resuelto_roles: string[] | null;
  motivo_resolucion: string | null;
  anula_id: number | null;
} & Control;

/** fue.solicitud_correccion (24). */
type SolicitudRow = {
  id: number;
  tipo: string;
  carga_id: number | null;
  movimiento_id: number | null;
  movimiento_camion_id: number | null;
  motivo: string;
  estado: string;
  resuelto_por: number | null;
  resuelto_en: string | null;
  resuelto_roles: string[] | null;
  motivo_resolucion: string | null;
} & Control;

/** fue.v_viaje (24): viajes entre cortes de viaje consecutivos. */
type ViajeRow = {
  camion_id: number;
  patente: string;
  carga_salida_id: number;
  salida_ts: string;
  carga_llegada_id: number | null;
  llegada_ts: string | null;
  cierre_id: number | null;
  cierre_numero: string | null;
  cierre_estado: string | null;
  situacion: string;
};

/** fue.v_saldo_deposito (24 y 25). */
type SaldoDepositoRow = {
  deposito_id: number;
  codigo: string;
  nombre: string;
  tipo: string;
  camion_id: number | null;
  estacion_id: number | null;
  tipo_combustible_id: number;
  capacidad_l: number;
  estado: string;
  vigente_desde: string | null;
  vigente_hasta: string | null;
  saldo_l: number;
  ultimo_movimiento: string | null;
  ultimo_control_id: number | null;
  ultimo_control_en: string | null;
  ultimo_control_l: number | null;
  ultimo_control_fuente: string | null;
  ultimo_control_rol: string | null;
  control_vencido: boolean;
  movimientos_pendientes: number;
  responsable_usuario_id: number | null;
};

/** fue.control_saldo_deposito (24). Se escribe con fue.fn_registrar_control_base (30). */
type ControlDepositoRow = {
  id: number;
  deposito_id: number;
  fecha_hora: string;
  litros: number;
  fuente: string;
  metodo: string | null;
  rol: string;
  origen: string;
  saldo_libro_l: number;
  diferencia_l: number | null;
  observaciones: string | null;
  medido_por: number | null;
  estado: string;
  reemplaza_id: number | null;
  motivo_reemplazo: string | null;
} & Control;

/** fue.v_control_base (30): controles vigentes de un tanque de base con su segmento. */
type ControlBaseRow = {
  id: number;
  deposito_id: number;
  fecha_hora: string;
  litros: number;
  rol: string;
  origen: string;
  metodo: string | null;
  observaciones: string | null;
  saldo_libro_l: number;
  diferencia_l: number;
  medido_por: number | null;
  medido_por_nombre: string | null;
  reemplaza_id: number | null;
  motivo_reemplazo: string | null;
  control_anterior_id: number | null;
  control_anterior_en: string | null;
  responsable_usuario_id: number | null;
  responsable_nombre: string | null;
  aprobacion_id: number | null;
  aprobado_diferencia_l: number | null;
  aprobado_imputable_l: number | null;
  aprobado_por: number | null;
  aprobado_por_nombre: string | null;
  aprobado_en: string | null;
  creado_en: string;
};

/** fue.movimiento_combustible (22, 24): libro de un depósito. Solo lo escriben las funciones de la base. */
type MovimientoDepositoRow = {
  id: number;
  deposito_id: number;
  fecha_hora: string;
  tipo: string;
  litros: number;
  operacion: string;
  carga_id: number | null;
  deposito_contraparte_id: number | null;
  camion_id: number | null;
  control_id: number | null;
  chofer_id: number | null;
  motivo: string | null;
  anula_id: number | null;
  categoria: string | null;
  evidencia: string | null;
  estado_aprobacion: string | null;
  resuelto_por: number | null;
  resuelto_en: string | null;
  motivo_resolucion: string | null;
} & Control;

/** fue.responsable_deposito (24): responsable del tanque de base, vigencia (desde, hasta]. */
type ResponsableIns = { deposito_id: number; usuario_id: number; desde_ts: string; observaciones?: string | null };
type ResponsableRow = ResponsableIns & { id: number; hasta_ts: string | null } & Control;

/** fue.aprobacion_control_base (24). */
type AprobacionBaseRow = {
  id: number;
  deposito_id: number;
  control_id: number;
  control_anterior_id: number;
  estado: string;
  diferencia_l: number;
  imputable_l: number;
  aprobado_por: number | null;
  aprobado_en: string;
} & Control;

/** mae.semirremolque (migraciones 03 y 39). */
type SemiIns = {
  codigo_interno: string;
  patente: string;
  pais_patente: string;
  tipo: string;
  capacidad_kg: number;
  tiene_equipo_frio?: boolean;
  estado?: string;
  tara_fecha?: string | null;
  ubicacion_playa_id?: number | null;
  observacion_operativa?: string | null;
};
type SemiRow = Required<SemiIns> &
  Control & { id: number; ubicacion_playa_desde: string | null; observacion_por: number | null; observacion_en: string | null };
/** mae.ubicacion (migración 03). */
type UbicacionIns = {
  codigo: string;
  nombre: string;
  tipo: string;
  pais: string;
  region?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  radio_geocerca_m?: number | null;
};
/** ref.tipo_accesorio y mae.genset (migración 39). */
type TipoAccesorioIns = { nombre: string; sigla: string; orden?: number; activo?: boolean };
type GensetIns = {
  codigo: string;
  marca?: string | null;
  modelo?: string | null;
  numero_serie?: string | null;
  estado?: string;
  observaciones?: string | null;
  /** Migración 48: capacidad del tanque (L) y consumo promedio (L/h). */
  capacidad_l?: number | null;
  consumo_lh?: number | null;
};
/** ana.fn_bandeja_alertas (migración 49). */
type AlertaRow = {
  id: number;
  codigo: string;
  tipo: string;
  categoria: string;
  severidad: string;
  estado: string;
  resolucion: string | null;
  camion_id: number | null;
  patente: string | null;
  chofer_id: number | null;
  chofer: string | null;
  carga_id: number | null;
  ocurrio_desde: string | null;
  ocurrio_hasta: string | null;
  detectada_en: string;
  valor_observado: number | null;
  valor_esperado: number | null;
  unidad: string | null;
  evidencia: Json;
  descuento_l: number | null;
  descuento_importe: number | null;
  moneda: string | null;
  descuento_chofer: string | null;
  comentarios: number;
};
/** tel.fn_puntaje_choferes (migración 49). */
type PuntajeChoferRow = {
  chofer_id: number;
  chofer: string;
  km: number;
  litros: number | null;
  l_100km: number | null;
  programador_pct: number | null;
  ralenti_pct: number | null;
  sobre_velocidad_min_100km: number | null;
  frenada_fuerte_s_100km: number | null;
  rpm_alta_pct: number | null;
  alertas: number;
  puntaje: number | null;
  dias: number;
  camiones: string | null;
  con_acumulados: boolean;
};
/** tel.conduccion_diaria (migración 49). */
type ConduccionDiariaRow = {
  camion_id: number;
  chofer_id: number | null;
  fecha: string;
  km: number;
  litros: number | null;
  horas_motor: number | null;
  movimiento_h: number | null;
  ralenti_h: number | null;
  ralenti_l: number | null;
  programador_km: number | null;
  programador_h: number | null;
  sobre_velocidad_min: number | null;
  rpm_alta_min: number | null;
  frenada_fuerte_s: number | null;
  frenadas: number | null;
  velocidad_max: number | null;
  peso_medio_kg: number | null;
  lecturas: number;
  acumulados: boolean;
  calculado_en: string;
};
/** ops.fn_costos_viajes (migración 51). */
type CostoViajeRow = {
  viaje_id: number;
  numero: string;
  estado: string;
  salida_ts: string;
  llegada_ts: string | null;
  patente: string;
  chofer: string;
  km_linea: number | null;
  km_reales: number | null;
  litros: number | null;
  combustible: number | null;
  canon: number | null;
  costo_km: number | null;
  gastos: number | null;
  total: number;
  por_km: number | null;
  operaciones: number;
  moneda: string;
  en_curso: boolean;
  incompleto: boolean;
  /** Migración 203: combustible de los gensets que llevó el tractor. */
  combustible_genset: number | null;
};
/** fue.fn_ralenti_mes (migración 50). */
type RalentiMesRow = {
  chofer_id: number | null;
  chofer: string | null;
  ralenti_l: number;
  ralenti_h: number | null;
  dias: number;
  dias_sin_litros: number;
  camiones: string | null;
  permitido_l: number;
  exceso_l: number;
  precio_promedio: number | null;
  precio_propuesto: number | null;
  moneda: string;
  importe: number | null;
  cierre_id: number | null;
  cierre_numero: string | null;
  cierre_justificado_l: number | null;
  cierre_exceso_l: number | null;
  cierre_precio: number | null;
  cierre_importe: number | null;
};
/** fue.fn_gensets_combustible (migración 48). */
type GensetCombustibleRow = {
  genset_id: number;
  codigo: string;
  semi: string | null;
  capacidad_l: number | null;
  consumo_lh: number | null;
  consumo_real_lh: number | null;
  ultimo_ts: string | null;
  ultimo_horometro_h: number | null;
  vuelta_inicio_id: number | null;
  vuelta_desde: string | null;
  vuelta_chofer: string | null;
  por_cerrar: number;
  descuentos_l: number;
};
/** mae.linea y mae.transportista (migración 41). */
type LineaIns = {
  codigo: string;
  lugar_retiro_id: number;
  lugar_entrega_id: number;
  lugar_aduana_id?: number | null;
  distancia_km?: number | null;
  cruza_frontera?: boolean;
  transit_horas?: number | null;
  activa?: boolean;
  /** Migración 46: canon del chofer por la línea (con su moneda, o ninguno de los dos). */
  canon_chofer?: number | null;
  canon_moneda?: string | null;
  /** Migración 75: consumo objetivo (L/100 km). */
  consumo_objetivo_l_100km?: number | null;
};
/** ops.fn_tractores (migración 46). */
type TractorRow = {
  camion_id: number;
  codigo_interno: string;
  patente: string;
  estado_camion: string;
  chofer_id: number | null;
  chofer_nombre: string | null;
  chofer_estado: string | null;
  licencia_vencimiento: string | null;
  asignado_desde: string | null;
  viaje_id: number | null;
  viaje_numero: string | null;
  viaje_salida_ts: string | null;
  viaje_chofer_nombre: string | null;
  situacion: string;
  corte_disponible_id: number | null;
  corte_disponible_ts: string | null;
};
/** ops.fn_viajes_chofer (migración 46). */
type ViajeChoferRow = {
  id: number;
  numero: string;
  camion_id: number;
  patente: string;
  chofer_id: number;
  chofer_nombre: string;
  salida_ts: string;
  llegada_ts: string | null;
  situacion: string;
  operaciones: string | null;
  km: number | null;
  canon: string | null;
  relevo: boolean | null;
  cierre_id: number | null;
  cierre_estado: string | null;
};
type TransportistaIns = { razon_social: string; cuit?: string | null; telefono?: string | null; observaciones?: string | null; activo?: boolean };
/** ops.fn_operaciones (migración 41). */
export type OperacionRow = {
  servicio_id: number;
  numero_operacion: number;
  fecha_operacion: string;
  tipo_operacion: string | null;
  estado: string;
  estado_logistica: string;
  cliente_id: number;
  cliente: string;
  linea_id: number | null;
  linea: string | null;
  lugar_retiro_id: number | null;
  lugar_retiro: string | null;
  origen_id: number;
  origen: string | null;
  lugar_aduana_id: number | null;
  lugar_aduana: string | null;
  destino_id: number;
  destino: string | null;
  destino_es_puerto: boolean | null;
  fecha_presentacion: string | null;
  fecha_entrega: string | null;
  inicio_real: string | null;
  fin_real: string | null;
  producto: string | null;
  peso_kg: number | null;
  tipo_contenedor: string | null;
  contenedor: string | null;
  /** Migración 76. */
  contenedor_vacio?: boolean | null;
  /** Migración 79. */
  redline?: { numero: number; estado: string; camion: string | null; semi: string | null; chofer: string | null } | null;
  precinto: string | null;
  tara_max_dias: number | null;
  booking: string | null;
  referencia_cliente: string | null;
  buque: string | null;
  crt: string | null;
  mic: string | null;
  /** Migración 125. */
  guia?: string | null;
  /** Migración 137. */
  agente_transporte_id?: number | null;
  agente_transporte?: string | null;
  observacion: string | null;
  motivo_cancelacion: string | null;
  transportista_id: number | null;
  transportista: string | null;
  tercero_chofer: string | null;
  tercero_tractor: string | null;
  tercero_semi: string | null;
  tramo_id: number | null;
  tramo_estado: string | null;
  paso: string | null;
  semi_id: number | null;
  semi: string | null;
  camion_id: number | null;
  tractor: string | null;
  chofer_id: number | null;
  chofer: string | null;
  hitos: Json;
  version_fila: number;
  /** Migración 42: paso sugerido y pasos posibles (ops.fn_pasos). */
  siguiente: string | null;
  posibles: string[];
  /** Migración 101. */
  activa?: boolean | null;
  puede_volver?: boolean | null;
  genset_id?: number | null;
  genset?: string | null;
  facturacion?: Json | null;
  /** Migración 213: lo que le falta a la operación (línea, km de la línea, precio, tipo). */
  faltan?: string[] | null;
};
/** ops.fn_pizarra (migración 39). */
type PizarraSigueRow = {
  semi_id: number;
  servicio_id: number | null;
  numero_operacion: number | null;
  siguiente: string | null;
  posibles: string[] | null;
  puede_volver: boolean;
  camion_id: number | null;
  situacion_tractor: string | null;
  chofer_fijo: string | null;
  viaje_id: number | null;
  viaje_numero: string | null;
  carga_salida_ts: string | null;
  item_id: number | null;
  continua: Json | null;
};
type PizarraRow = {
  semi_id: number;
  patente: string;
  codigo_interno: string;
  tipo: string;
  semi_estado: string;
  estado: string;
  tara_fecha: string | null;
  tara_dias: number | null;
  accesorios: Json;
  genset_id: number | null;
  genset_codigo: string | null;
  genset_desde: string | null;
  tramo_id: number | null;
  camion_id: number | null;
  tractor_patente: string | null;
  chofer_id: number | null;
  chofer_nombre: string | null;
  servicio_id: number | null;
  numero_servicio: string | null;
  cliente_id: number | null;
  cliente: string | null;
  producto: string | null;
  contenedor: string | null;
  tara_max_dias: number | null;
  salida_ts: string | null;
  salida_lugar: string | null;
  destino: string | null;
  descarga_programada: string | null;
  proximo_servicio_id: number | null;
  proxima_cliente: string | null;
  proxima_producto: string | null;
  proxima_fecha: string | null;
  proxima_lugar: string | null;
  proxima_tara_max_dias: number | null;
  ubicacion: string | null;
  ubicacion_fuente: string | null;
  ubicacion_ts: string | null;
  latitud: number | null;
  longitud: number | null;
  observacion: string | null;
  observacion_por: string | null;
  observacion_en: string | null;
  alertas: Json;
  version_fila: number;
  // Migración 176
  numero_operacion: number | null;
  en_aduana: string | null;
  /** Migración 184: el tractor y el chofer vienen del último viaje (siguen enganchados). */
  enganchado: boolean | null;
};

type Vista<Row> = { Row: { [K in keyof Row]: Row[K] | null }; Relationships: [] };

export type Database = {
  ref: {
    Tables: {
      moneda: TablaSoloLectura<{
        codigo: string;
        nombre: string;
        simbolo: string | null;
        decimales: number;
        es_base: boolean;
        eliminado_en: string | null;
      }>;
      parametro: {
        Row: { codigo: string; valor: Json; descripcion: string; eliminado_en: string | null; actualizado_en: string; actualizado_por: number | null; version_fila: number };
        Insert: never;
        /** Solo valor y descripción (la base controla el tipo del valor; el código no cambia). */
        Update: { valor?: Json; descripcion?: string; version_fila?: number };
        Relationships: [];
      };
      tipo_combustible: TablaSoloLectura<{
        id: number;
        codigo: string;
        nombre: string;
        densidad_kg_l: number | null;
        unidad_codigo: string;
        participa_alertas: boolean;
        eliminado_en: string | null;
      }>;
      tipo_accesorio: TablaEditable<Required<TipoAccesorioIns> & Control & { id: number }, TipoAccesorioIns>;
      pais: TablaSoloLectura<{
        iso2: string;
        nombre: string;
        moneda_defecto: string;
        zona_horaria_operativa: string;
        eliminado_en: string | null;
      }>;
    };
    Views: { [_ in never]: never };
    Functions: {
      fn_moneda_base: { Args: Record<string, never>; Returns: string | null };
      /** Migración 113 (Sprint 0 · T05): última migración aplicada. */
      fn_version_base: { Args: Record<string, never>; Returns: number };
      fn_definir_moneda_base: { Args: { p_codigo: string }; Returns: string };
      // Migración 121: tipos de carga (mercadería)
      fn_tipos_carga: { Args: Record<string, never>; Returns: Json };
      fn_guardar_tipo_carga: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  mae: {
    Tables: {
      camion: {
        Row: CamionRow;
        Insert: {
          codigo_interno: string;
          patente: string;
          pais_patente: string;
          vin?: string | null;
          marca?: string | null;
          modelo?: string | null;
          anio?: number | null;
          tipo_combustible_id: number;
          fecha_alta: string;
          fecha_baja?: string | null;
          estado?: string;
          propietario_tipo?: string;
          consumo_referencia_l_100km?: number | null;
          id_optifleet?: string | null;
          creado_en?: string;
          creado_por?: number | null;
          actualizado_en?: string;
          actualizado_por?: number | null;
          eliminado_en?: string | null;
          eliminado_por?: number | null;
          version_fila?: number;
        };
        Update: {
          codigo_interno?: string;
          patente?: string;
          pais_patente?: string;
          vin?: string | null;
          marca?: string | null;
          modelo?: string | null;
          anio?: number | null;
          tipo_combustible_id?: number;
          fecha_alta?: string;
          fecha_baja?: string | null;
          estado?: string;
          propietario_tipo?: string;
          consumo_referencia_l_100km?: number | null;
          id_optifleet?: string | null;
          creado_en?: string;
          creado_por?: number | null;
          actualizado_en?: string;
          actualizado_por?: number | null;
          eliminado_en?: string | null;
          eliminado_por?: number | null;
          version_fila?: number;
        };
        Relationships: [];
      };
      chofer: {
        Row: ChoferRow;
        Insert: ChoferInsert;
        Update: Partial<Omit<ChoferRow, 'id'>>;
        Relationships: [];
      };
      cliente: {
        Row: ClienteRow;
        Insert: ClienteInsert;
        Update: Partial<Omit<ClienteRow, 'id'>>;
        Relationships: [];
      };
      estacion_servicio: TablaEditable<EstacionIns & Control & { id: number; proveedor_id: number | null; proveedor_directo_id: number | null; ubicacion_id: number | null; es_tanque_propio: boolean }, EstacionIns>;
      proveedor: TablaEditable<ProveedorIns & Control & { id: number; identificador_fiscal: string | null; moneda_defecto: string | null }, ProveedorIns>;
      ubicacion: TablaEditable<Required<UbicacionIns> & Control & { id: number }, UbicacionIns>;
      semirremolque: TablaEditable<SemiRow, SemiIns>;
      semi_accesorio: TablaSoloLectura<Control & { id: number; semirremolque_id: number; tipo_accesorio_id: number; cantidad: number }>;
      genset: TablaEditable<Required<GensetIns> & Control & { id: number }, GensetIns>;
      linea: TablaEditable<Required<LineaIns> & Control & { id: number }, LineaIns>;
      transportista: TablaEditable<Required<TransportistaIns> & Control & { id: number }, TransportistaIns>;
      genset_instalacion: TablaSoloLectura<Control & { id: number; genset_id: number; semirremolque_id: number; desde: string; hasta: string | null }>;
      tanque_combustible: {
        Row: TanqueCombustibleRow;
        /** numero_tanque lo asigna la base si no se informa (migración 27). */
        Insert: {
          camion_id: number;
          tipo: string;
          descripcion?: string | null;
          numero_tanque?: number;
          capacidad_nominal_l: number;
          capacidad_util_l: number;
          tolerancia_sobrecarga_pct?: number;
          vigente_desde: string;
          vigente_hasta?: string | null;
        };
        /** Solo descripción, cierre de la vigencia y eliminación lógica: el resto es inmutable. */
        Update: {
          descripcion?: string | null;
          vigente_hasta?: string | null;
          eliminado_en?: string | null;
          version_fila?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      v_capacidad_camion: {
        Row: { camion_id: number | null; tanques: number | null; capacidad_util_l: number | null; capacidad_nominal_l: number | null };
        Relationships: [];
      };
      v_cliente: {
        Row: { [K in keyof ClienteRow]: ClienteRow[K] | null };
        Relationships: [];
      };
      v_chofer: {
        Row: { [K in keyof ChoferRow]: ChoferRow[K] | null };
        Relationships: [];
      };
      v_camion: {
        Row: { [K in keyof CamionRow]: CamionRow[K] | null };
        Relationships: [];
      };
    };
    Functions: {
      /** Migración 255: el próximo legajo correlativo (orientativo; el final lo pone la base al guardar). */
      fn_siguiente_legajo: { Args: Record<string, never>; Returns: string };
      /** Migración 45: elimina un chofer (borrado si nunca se usó, ocultado si ya se usó). */
      fn_eliminar_chofer: { Args: { p_chofer: number; p_motivo: string }; Returns: string };
      fn_chofer_pendientes: { Args: { p_chofer: number }; Returns: Json };
      fn_crear_cliente: { Args: { p_datos: Json; p_origen?: string }; Returns: Json };
      /** Migración 46: chofer fijo del tractor desde una fecha (null = sin chofer). */
      fn_asignar_tractor: { Args: { p_camion: number; p_chofer: number | null; p_desde?: string | null }; Returns: undefined };
      fn_chofer_de_tractor: { Args: { p_camion: number; p_fecha?: string | null }; Returns: number | null };
      fn_instalar_genset: { Args: { p_genset: number; p_semi: number; p_desde?: string | null }; Returns: number };
      fn_retirar_genset: { Args: { p_semi: number; p_hasta?: string | null }; Returns: number };
      fn_cambiar_capacidad_tanque: {
        Args: { p_tanque: number; p_desde: string; p_capacidad_nominal_l: number; p_capacidad_util_l: number };
        Returns: number;
      };
      /** Migración 143: punto de una estación de servicio (null = sin punto). */
      fn_ubicar_estacion: { Args: { p_estacion: number; p_latitud: number | null; p_longitud: number | null }; Returns: undefined };
      // Migración 444: vencimientos administrativos
      fn_vencimientos_admin: { Args: Record<string, never>; Returns: Json };
      fn_guardar_vencimiento_admin: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_renovar_vencimiento_admin: { Args: { p_id: number; p_vence: string; p_observacion?: string | null }; Returns: number };
      fn_anular_vencimiento_admin: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      // Migración 198: vencimientos de técnicas y matafuegos
      fn_vencimientos: { Args: Record<string, never>; Returns: Json };
      fn_historial_vencimientos: { Args: { p_equipo: string; p_id: number }; Returns: Json };
      fn_registrar_vencimiento: {
        Args: {
          p_tipo: string;
          p_equipo: string;
          p_equipo_id: number;
          p_detalle: string | null;
          p_realizado: string | null;
          p_vence: string;
          p_observacion?: string | null;
        };
        Returns: number;
      };
      fn_anular_vencimiento: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_avisos_vencimiento: { Args: Record<string, never>; Returns: Json };
      fn_vencimiento_visto: { Args: { p_id: number }; Returns: undefined };
      // Migración 201: certificado adjunto
      fn_adjuntar_vencimiento: { Args: { p_id: number; p_ruta: string; p_nombre: string | null }; Returns: string | null };
      // Migración 204: corregir las fechas de un vencimiento cargado mal
      fn_corregir_vencimiento: { Args: { p_id: number; p_realizado: string | null; p_vence: string; p_motivo: string }; Returns: undefined };
      // Migración 199: plan de mantenimiento y órdenes de trabajo
      fn_zonas_equipo: { Args: Record<string, never>; Returns: Json };
      fn_equipos_mantenimiento: { Args: Record<string, never>; Returns: Json };
      fn_mecanicos: { Args: Record<string, never>; Returns: Json };
      fn_ordenes_trabajo: { Args: { p_cerradas_dias?: number | null }; Returns: Json };
      fn_plan_mantenimiento: { Args: Record<string, never>; Returns: Json };
      fn_avisos_ot: { Args: Record<string, never>; Returns: Json };
      // Migración 239: foto de perfil del chofer
      fn_foto_chofer: { Args: { p_chofer: number; p_ruta: string | null; p_mini?: string | null }; Returns: Json };
      fn_foto_chofer_mini: { Args: { p_chofer: number; p_mini: string }; Returns: undefined };
      // Migración 234: correo de la estación (órdenes de carga)
      fn_estacion_correo: { Args: { p_estacion: number; p_correo: string }; Returns: undefined };
      fn_estacion_proveedor_directo: { Args: { p_estacion: number; p_proveedor: number | null }; Returns: number };
      fn_ot_visto: { Args: { p_id: number }; Returns: undefined };
      fn_guardar_tarea: {
        Args: {
          p_id: number | null;
          p_version: number | null;
          p_nombre: string;
          p_descripcion: string | null;
          p_aplica: string;
          p_marca: string | null;
          p_tipo_semi: string | null;
          p_cada_dias: number | null;
          p_cada_km: number | null;
          p_aviso_dias: number;
          p_aviso_km: number;
          p_zonas: string[];
          p_prioridad: string;
          p_activo?: boolean;
          /** Migración 215: gensets */
          p_cada_horas?: number | null;
          p_aviso_horas?: number | null;
        };
        Returns: number;
      };
      // Migración 215: km del tractor para su ficha
      fn_km_camion: { Args: { p_camion: number }; Returns: Json };
      /** Migración 218 */
      fn_tarea_no_aplica: { Args: { p_tarea: number; p_equipo: string; p_equipo_id: number; p_no_aplica: boolean; p_motivo?: string | null }; Returns: undefined };
      // Migración 216 · Stock de insumos
      fn_stock_insumos: { Args: Record<string, never>; Returns: Json };
      fn_kardex_insumo: { Args: { p_insumo: number; p_panol?: number | null; p_limite?: number | null }; Returns: Json };
      fn_facturas_insumos: { Args: { p_solo_pendientes?: boolean | null }; Returns: Json };
      fn_insumos_ot: { Args: { p_ot: number }; Returns: Json };
      fn_cuadre_insumos: { Args: Record<string, never>; Returns: Json };
      fn_guardar_panol: { Args: { p_id: number | null; p_nombre: string; p_ubicacion: string | null; p_activo?: boolean }; Returns: number };
      fn_guardar_insumo: {
        Args: {
          p_id: number | null;
          p_codigo: string;
          p_nombre: string;
          p_unidad: string;
          p_categoria: string;
          p_stock_minimo: number;
          p_observacion: string | null;
          p_activo?: boolean;
        };
        Returns: number;
      };
      fn_ingreso_insumo: { Args: { p_insumo: number; p_panol: number; p_cantidad: number; p_costo_unitario: number; p_motivo: string }; Returns: number };
      fn_ingreso_compra: { Args: { p_gasto: number; p_renglones: Json }; Returns: number };
      fn_consumir_insumo: { Args: { p_ot: number; p_insumo: number; p_panol: number; p_cantidad: number }; Returns: number };
      fn_devolver_insumo: { Args: { p_consumo: number; p_cantidad: number }; Returns: number };
      fn_traspasar_insumo: { Args: { p_insumo: number; p_desde: number; p_hasta: number; p_cantidad: number; p_motivo: string | null }; Returns: number };
      fn_ajustar_insumo: { Args: { p_insumo: number; p_panol: number; p_contado: number; p_motivo: string; p_costo_unitario?: number | null }; Returns: number };
      fn_base_tarea: { Args: { p_tarea: number; p_equipo: string; p_equipo_id: number; p_fecha: string; p_km: number | null }; Returns: undefined };
      fn_crear_ot: {
        Args: {
          p_equipo: string;
          p_equipo_id: number;
          p_titulo: string;
          p_descripcion: string | null;
          p_zonas: string[];
          p_prioridad: string;
          p_fecha_limite: string | null;
          p_asignado?: number | null;
        };
        Returns: number;
      };
      fn_asignar_ot: { Args: { p_id: number; p_usuario: number | null }; Returns: undefined };
      fn_iniciar_ot: { Args: { p_id: number }; Returns: undefined };
      fn_terminar_ot: {
        Args: {
          p_id: number;
          p_trabajo: string;
          p_km: number | null;
          p_repuestos: string | null;
          p_costo: number | null;
          p_moneda: string | null;
          p_proveedor: string | null;
        };
        Returns: undefined;
      };
      fn_verificar_ot: { Args: { p_id: number; p_ok: boolean; p_comentario: string | null }; Returns: undefined };
      fn_anular_ot: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_nota_ot: { Args: { p_id: number; p_texto: string }; Returns: undefined };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  ops: {
    Tables: { [_ in never]: never };
    Views: { [_ in never]: never };
    Functions: {
      // Migración 196: libro de salidas de la base operativa
      fn_libro_salidas: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      // Migración 486: enlace de seguimiento para el cliente
      fn_crear_enlace_seguimiento: { Args: { p_servicio: number; p_dias?: number }; Returns: Json };
      fn_anular_enlaces_seguimiento: { Args: { p_servicio: number }; Returns: number };
      fn_enlaces_seguimiento: { Args: { p_servicio: number }; Returns: Json };
      fn_datos_salida: { Args: { p_camion: number; p_ts?: string }; Returns: Json };
      fn_guardar_salida: {
        Args: {
          p_id: number | null;
          p_camion: number;
          p_fecha: string;
          p_hora: string | null;
          p_chofer: number | null;
          p_semi: number | null;
          p_genset: number | null;
          p_producto: string | null;
          p_destino: string | null;
          p_observacion: string | null;
          /** Migración 205 */
          p_devolucion?: string | null;
        };
        Returns: number;
      };
      fn_descartar_salida: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      // Migración 68: Ventas (ops.fn_ven_* llama a ven.*)
      fn_ven_tablero: { Args: Record<string, never>; Returns: Json };
      fn_ven_empresas: { Args: { p_texto?: string | null; p_solo?: string | null }; Returns: Json };
      fn_ven_empresa: { Args: { p_id: number }; Returns: Json };
      fn_ven_tarifario: { Args: Record<string, never>; Returns: Json };
      // Migración 305: cotizador simple · 308: cotizador como las presentaciones (costo por tramos)
      fn_ven_cotizar_viaje: { Args: { p_origen: number; p_destino: number; p_opciones?: Json }; Returns: Json };
      fn_ven_base_cotizador: { Args: Record<string, never>; Returns: Json };
      fn_ven_guardar_base_cotizador: { Args: { p_datos: Json }; Returns: Json };
      fn_ven_guardar_tramo_estandar: { Args: { p_datos: Json }; Returns: Json };
      fn_ven_cotizar_guardar: { Args: { p_datos: Json }; Returns: number };
      fn_ven_sugerir: {
        Args: { p_linea: number; p_empresa: number; p_unidad?: string; p_contenedor?: string | null; p_vuelta_vacia?: boolean };
        Returns: Json;
      };
      fn_ven_cotizaciones: { Args: { p_estado?: string | null; p_texto?: string | null }; Returns: Json };
      fn_ven_cotizacion: { Args: { p_id: number }; Returns: Json };
      fn_ven_por_facturar: { Args: Record<string, never>; Returns: Json };
      fn_ven_facturas: { Args: { p_estado?: string | null }; Returns: Json };
      fn_ven_factura: { Args: { p_id: number }; Returns: Json };
      fn_ven_guardar_empresa: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_ven_guardar_contacto: { Args: { p_id: number | null; p_empresa: number; p_datos: Json }; Returns: number };
      fn_ven_quitar_contacto: { Args: { p_id: number }; Returns: undefined };
      fn_ven_guardar_negocio: { Args: { p_id: number | null; p_empresa: number; p_datos: Json }; Returns: number };
      fn_ven_mover_negocio: { Args: { p_id: number; p_etapa: string; p_motivo?: string | null }; Returns: undefined };
      fn_ven_guardar_actividad: { Args: { p_id: number | null; p_empresa: number; p_datos: Json }; Returns: number };
      fn_ven_completar_actividad: { Args: { p_id: number; p_resultado?: string | null }; Returns: undefined };
      fn_ven_quitar_actividad: { Args: { p_id: number }; Returns: undefined };
      fn_ven_hacer_cliente: { Args: { p_empresa: number; p_cliente_existente?: number | null; p_datos?: Json | null }; Returns: number };
      fn_ven_guardar_tarifa: {
        Args: {
          p_linea: number;
          p_cliente: number | null;
          p_unidad: string;
          p_precio: number;
          p_desde: string;
          p_contenedor?: string | null;
          p_observacion?: string | null;
        };
        Returns: number;
      };
      fn_ven_quitar_tarifa: { Args: { p_id: number }; Returns: undefined };
      fn_ven_guardar_adicional: {
        Args: { p_codigo: string | null; p_nombre: string; p_unidad: string; p_precio: number | null; p_activo?: boolean };
        Returns: undefined;
      };
      fn_ven_guardar_parametros: {
        Args: { p_margen: number; p_validez: number; p_condiciones: string | null; p_costo_km_manual: number | null };
        Returns: undefined;
      };
      fn_ven_recalcular_costo_km: { Args: Record<string, never>; Returns: Json };
      fn_ven_guardar_cotizacion: { Args: { p_id: number | null; p_version: number | null; p_datos: Json }; Returns: number };
      fn_ven_enviar_cotizacion: { Args: { p_id: number; p_version: number }; Returns: undefined };
      fn_ven_responder_cotizacion: {
        Args: { p_id: number; p_aceptada: boolean; p_motivo?: string | null; p_guardar_tarifas?: boolean };
        Returns: number;
      };
      fn_ven_anular_cotizacion: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_ven_duplicar_cotizacion: { Args: { p_id: number }; Returns: number };
      fn_ven_crear_factura: { Args: { p_cliente: number; p_servicios: number[] }; Returns: number };
      /** Migración 154: datos del cliente para la factura electrónica. */
      fn_ven_cliente_sii: { Args: { p_cliente: number }; Returns: Json };
      /** Migración 144: factura sin operación. */
      fn_ven_crear_factura_libre: { Args: { p_cliente: number; p_renglones: Json; p_observacion?: string | null }; Returns: number };
      fn_ven_guardar_factura: { Args: { p_id: number; p_version: number; p_renglones: Json; p_observacion?: string | null }; Returns: undefined };
      // Migración 401: pasar la prefactura a pesos chilenos o a dólares
      fn_ven_moneda_factura: { Args: { p_id: number; p_version: number; p_moneda: string }; Returns: Json };
      fn_ven_emitir_factura: { Args: { p_id: number; p_version: number; p_numero_fiscal: string; p_fecha: string }; Returns: undefined };
      fn_ven_cobrar_factura: { Args: { p_id: number; p_fecha: string; p_cuenta?: number | null }; Returns: undefined };
      // Migración 273: cambiar la fecha del cobro
      fn_ven_cambiar_fecha_cobro: { Args: { p_id: number; p_fecha: string; p_motivo: string }; Returns: undefined };
      fn_ven_anular_factura: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_pizarra: { Args: Record<string, never>; Returns: PizarraRow[] };
      // Migración 118: «lo que sigue» de cada fila de la Pizarra
      fn_pizarra_sigue: { Args: Record<string, never>; Returns: PizarraSigueRow[] };
      // Migración 46: viajes de chofer
      fn_tractores: { Args: Record<string, never>; Returns: TractorRow[] };
      fn_viajes_chofer: { Args: { p_desde?: string | null; p_hasta?: string | null }; Returns: ViajeChoferRow[] };
      fn_viaje_chofer: { Args: { p_viaje: number }; Returns: Json };
      fn_iniciar_viaje_chofer: {
        Args: { p_camion: number; p_chofer?: number | null; p_carga?: number | null; p_items?: Json; p_observacion?: string | null };
        Returns: number;
      };
      fn_cambiar_chofer_viaje: { Args: { p_viaje: number; p_chofer: number }; Returns: undefined };
      fn_agregar_item_viaje: { Args: { p_viaje: number; p_servicio?: number | null; p_linea?: number | null }; Returns: number };
      fn_ajustar_item_viaje: {
        Args: { p_item: number; p_canon: number | null; p_moneda: string | null; p_km: number | null; p_motivo?: string | null };
        Returns: undefined;
      };
      fn_quitar_item_viaje: { Args: { p_item: number }; Returns: undefined };
      /** Migración 109. */
      fn_continuar_operacion: { Args: { p_item: number }; Returns: number };
      fn_preparar_cierre_combustible: { Args: { p_viaje: number }; Returns: number };
      fn_cerrar_viaje_chofer: { Args: { p_viaje: number; p_version: number }; Returns: undefined };
      fn_reabrir_viaje_chofer: { Args: { p_viaje: number; p_motivo: string }; Returns: undefined };
      fn_anular_viaje_chofer: { Args: { p_viaje: number; p_motivo: string }; Returns: undefined };
      /** Migración 55: cierra el viaje y aprueba su combustible en un paso. */
      fn_cerrar_y_aprobar: { Args: { p_viaje: number; p_version: number }; Returns: undefined };
      // Migración 51: km reales y costos del viaje
      fn_telemetria_viaje: { Args: { p_viaje: number }; Returns: Json };
      fn_costos_viaje: { Args: { p_viaje: number }; Returns: Json };
      // Lectura de tickets con IA (64)
      fn_ia_estado: { Args: Record<string, never>; Returns: Json };
      // Migración 126 (IA-2/IA-3): el asistente
      fn_ia_asistente_estado: { Args: Record<string, never>; Returns: Json };
      fn_ia_preguntar: { Args: { p_pregunta: string | null; p_conversacion?: number | null; p_sugerida?: string | null }; Returns: number };
      fn_ia_respuesta: { Args: { p_turno: number }; Returns: Json };
      fn_ia_valorar: { Args: { p_turno: number; p_util: boolean; p_comentario?: string | null }; Returns: undefined };
      fn_ia_chat_visto: { Args: { p_id: number }; Returns: undefined };
      fn_ia_chats_pendientes: { Args: Record<string, never>; Returns: Json };
      fn_ia_conversacion: { Args: { p_conversacion: number }; Returns: Json };
      // Iris 23: las conversaciones anteriores de quien pregunta
      fn_ia_conversaciones: { Args: { p_limite?: number }; Returns: Json };
      fn_ia_uso_asistente: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      // Migración 127 (IA-4): informe semanal
      fn_ia_informes: { Args: { p_limite?: number }; Returns: Json };
      fn_ia_informe: { Args: { p_id: number }; Returns: Json };
      fn_ia_informe_generar: { Args: { p_desde?: string | null }; Returns: number };
      fn_ia_parte_revisar: { Args: { p_area?: string | null }; Returns: number };
      fn_ia_partes: { Args: Record<string, never>; Returns: Json };
      fn_ia_leer: { Args: { p_tipo: string; p_imagen_base64: string; p_media_type?: string }; Returns: number };
      fn_ia_resultado: { Args: { p_lectura: number }; Returns: Json };
      fn_ia_marcar_usada: { Args: { p_lectura: number; p_guardado: Json }; Returns: undefined };
      fn_ia_uso: { Args: { p_dias?: number }; Returns: Json };
      // Cierres por hacer (63)
      fn_cierres_por_hacer: { Args: { p_dias?: number }; Returns: Json };
      fn_cerrar_y_aprobar_varios: { Args: { p_viajes: number[] }; Returns: Json };
      fn_completar_operaciones_viaje: { Args: { p_viaje: number }; Returns: number };
      fn_crear_viaje_pasado: { Args: { p_carga_salida: number; p_chofer?: number }; Returns: number };
      fn_agentes_transporte: { Args: { p_todos?: boolean }; Returns: Json };
      fn_guardar_agente_transporte: { Args: { p_id: number | null; p_version: number | null; p_nombre: string; p_activo?: boolean }; Returns: number };
      fn_ruta_de_servicio: { Args: { p_servicio: number }; Returns: Json };
      /** Migración 156 */
      fn_rutas_operaciones: { Args: Record<string, never>; Returns: Json };
      /** Migración 166 */
      fn_precio_de_operacion: { Args: { p_servicio: number }; Returns: Json };
      /** Migración 158 */
      fn_rutas_de_servicio: { Args: { p_servicio: number }; Returns: Json };
      fn_guardar_ruta_tramo: { Args: { p_servicio: number; p_id: number | null; p_version: number | null; p_datos: Json }; Returns: number };
      fn_quitar_ruta_tramo: { Args: { p_id: number; p_version: number }; Returns: undefined };
      fn_mover_ruta_tramo: { Args: { p_id: number; p_dir: number }; Returns: undefined };
      fn_llegada_ruta: { Args: { p_servicio: number; p_llego: boolean }; Returns: undefined };
      fn_llegue_destino: { Args: { p_servicio: number }; Returns: Json };
      /** Migración 161 */
      fn_rutas_choferes: { Args: Record<string, never>; Returns: Json };
      // Migración 473 (prueba piloto): rutas guardadas para transporte pesado
      fn_rutas_guardadas: { Args: Record<string, never>; Returns: Json };
      fn_guardar_ruta_guardada: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_baja_ruta_guardada: { Args: { p_id: number }; Returns: undefined };
      fn_rutas_de_chofer: { Args: { p_chofer: number }; Returns: Json };
      fn_guardar_ruta_chofer: { Args: { p_chofer: number; p_id: number | null; p_version: number | null; p_servicio: number | null; p_datos: Json }; Returns: number };
      fn_quitar_ruta_chofer: { Args: { p_chofer: number; p_id: number; p_version: number }; Returns: undefined };
      fn_mover_ruta_chofer: { Args: { p_chofer: number; p_id: number; p_dir: number }; Returns: undefined };
      fn_llegada_ruta_chofer: { Args: { p_chofer: number; p_llego: boolean }; Returns: undefined };
      fn_mi_ruta: { Args: Record<string, never>; Returns: Json };
      /** Migración 489: el camino de la ruta en curso, para el modo guía */
      fn_mi_camino: { Args: Record<string, never>; Returns: Json };
      // Migración 499: IronNav pide el camino en el momento
      fn_calcular_mi_camino: { Args: Record<string, never>; Returns: Json };
      /** Migración 493: las paradas seguras para la guía del chofer */
      fn_paradas_seguras_chofer: { Args: Record<string, never>; Returns: Json };
      fn_desenganchar_semi: { Args: { p_semi: number; p_lugar: number; p_ts?: string | null }; Returns: number };
      fn_deshacer_desenganche: { Args: { p_semi: number }; Returns: undefined };
      // Migración 261: OK para pasar a la siguiente operación en la Pizarra
      fn_pizarra_pasar_siguiente: { Args: { p_semi: number }; Returns: undefined };
      fn_llegue_mi_destino: { Args: { p_lat?: number | null; p_lng?: number | null }; Returns: Json };
      fn_guardar_ruta_operacion: { Args: { p_servicio: number; p_version: number | null; p_datos: Json }; Returns: undefined };
      fn_quitar_ruta_operacion: { Args: { p_servicio: number; p_version: number }; Returns: undefined };
      // Módulo del chofer (60)
      fn_mi_chofer: { Args: Record<string, never>; Returns: number | null };
      fn_mis_cargas: { Args: Record<string, never>; Returns: Json };
      fn_documentos_operacion: { Args: { p_servicio: number }; Returns: Json };
      fn_subir_documento_operacion: {
        Args: {
          p_servicio: number;
          p_tipo: string;
          p_archivo: string;
          p_hash?: string | null;
          p_nombre_archivo?: string | null;
          p_nota?: string | null;
          p_latitud?: number | null;
          p_longitud?: number | null;
        };
        Returns: number;
      };
      fn_quitar_documento_operacion: { Args: { p_documento: number }; Returns: string };
      fn_seguimiento_operacion: { Args: { p_servicio: number; p_horas?: number }; Returns: Json };
      fn_costos_viajes: { Args: { p_desde: string; p_hasta: string }; Returns: CostoViajeRow[] };
      // Migración 122: actas de infracción
      fn_actas: { Args: { p_desde?: string | null; p_hasta?: string | null; p_chofer?: number | null; p_tipo?: string | null }; Returns: Json };
      fn_acta: { Args: { p_id: number }; Returns: Json };
      fn_crear_acta: { Args: { p_datos: Json }; Returns: number };
      fn_tipos_acta: { Args: Record<string, never>; Returns: Json };
      fn_agregar_tipo_acta: { Args: { p_nombre: string }; Returns: string };
      fn_cambiar_acta: { Args: { p_id: number; p_version: number; p_datos: Json }; Returns: undefined };
      fn_agregar_foto_acta: { Args: { p_acta: number; p_ruta: string; p_nombre?: string | null }; Returns: number };
      fn_quitar_foto_acta: { Args: { p_foto: number }; Returns: string };
      fn_firmar_acta: { Args: { p_id: number; p_ruta: string | null; p_descargo?: string | null; p_se_nego?: boolean }; Returns: undefined };
      fn_anular_acta: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_categorias_gasto_viaje: { Args: Record<string, never>; Returns: { codigo: string; nombre: string }[] };
      fn_agregar_gasto_viaje: {
        Args: { p_viaje: number; p_categoria: string; p_fecha: string; p_importe: number; p_moneda: string; p_documento?: string | null; p_observacion?: string | null };
        Returns: number;
      };
      fn_anular_gasto_viaje: { Args: { p_gasto: number; p_motivo: string }; Returns: undefined };
      fn_operaciones: { Args: { p_desde?: string | null; p_hasta?: string | null }; Returns: OperacionRow[] };
      /** Migración 114 (Sprint 1): una operación, mismas columnas. */
      fn_operacion: { Args: { p_servicio: number }; Returns: OperacionRow[] };
      fn_alta_operaciones: { Args: { p_datos: Json; p_cantidad: number }; Returns: number[] };
      fn_avanzar: {
        Args: { p_servicio: number; p_paso: string; p_ts?: string | null; p_odometro_km?: number | null; p_detalle?: string | null };
        Returns: undefined;
      };
      /** Migración 217: corregir el odómetro de salida del viaje en curso. */
      fn_corregir_odometro_salida: { Args: { p_servicio: number; p_km: number }; Returns: undefined };
      fn_sugerencia_cliente: { Args: { p_cliente: number }; Returns: Json };
      /** Migración 81. */
      fn_tramos_de_operacion: { Args: { p_servicio: number }; Returns: Json };
      /** Migración 153: lo que hizo cada chofer y quién llevó cada operación. */
      fn_tramos_del_viaje: { Args: { p_viaje: number }; Returns: Json };
      fn_historial_chofer: { Args: { p_chofer: number; p_desde: string; p_hasta: string }; Returns: Json };
      fn_historial_operacion: { Args: { p_servicio: number }; Returns: Json };
      fn_guardar_operacion: { Args: { p_servicio: number | null; p_version: number | null; p_datos: Json }; Returns: number };
      fn_confirmar_operacion: { Args: { p_servicio: number }; Returns: undefined };
      fn_asignar_equipo: {
        Args: { p_servicio: number; p_semi: number; p_camion: number; p_chofer: number; p_observacion?: string | null };
        Returns: number;
      };
      fn_quitar_equipo: { Args: { p_servicio: number; p_motivo?: string | null }; Returns: undefined };
      fn_asignar_tercero: {
        Args: { p_servicio: number; p_transportista: number | null; p_chofer?: string | null; p_tractor?: string | null; p_semi?: string | null };
        Returns: undefined;
      };
      fn_registrar_hito: { Args: { p_servicio: number; p_tipo: string; p_ts?: string | null; p_detalle?: string | null }; Returns: number };
      fn_terminar_demora: { Args: { p_servicio: number; p_hasta?: string | null }; Returns: undefined };
      fn_anular_hito: { Args: { p_hito: number }; Returns: undefined };
      /** Migración 101. */
      fn_volver_paso: { Args: { p_servicio: number }; Returns: string };
      fn_asignar_genset: { Args: { p_servicio: number; p_genset: number | null }; Returns: undefined };
      fn_gensets_operacion: { Args: { p_servicio: number }; Returns: Json };
      fn_ven_numero_factura: { Args: { p_id: number; p_numero_fiscal: string }; Returns: undefined };
      fn_ven_resumen_facturacion: { Args: Record<string, never>; Returns: Json };
      // Migración 124: facturación electrónica (Facturacion.cl)
      fn_ven_sii_estado: { Args: Record<string, never>; Returns: Json };
      fn_ven_sii_probar: { Args: Record<string, never>; Returns: Json };
      fn_ven_sii_factura: { Args: { p_id: number }; Returns: Json };
      fn_ven_sii_vista_previa: { Args: { p_id: number; p_fecha: string }; Returns: Json };
      fn_ven_guardar_glosa_sii: { Args: { p_id: number; p_glosa: string | null }; Returns: string | null };
      fn_ven_guardar_oc_sii: { Args: { p_id: number; p_numero: string; p_fecha: string | null }; Returns: Json };
      fn_ven_cuenta_corriente: { Args: { p_cliente: number | null; p_desde: string | null; p_hasta: string | null }; Returns: Json };
      fn_enex_pendientes: { Args: Record<string, never>; Returns: Json };
      // Migración 277: remitos de las estaciones que llegan por mail
      fn_remitos_pendientes: { Args: Record<string, never>; Returns: Json };
      fn_remito_registrar: { Args: { p_id: number; p_estacion?: number | null }; Returns: Json };
      fn_remito_corregir: { Args: { p_id: number }; Returns: Json };
      fn_remito_descartar: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_remito_pdf: { Args: { p_id: number }; Returns: Json };
      fn_operaciones_incompletas: { Args: Record<string, never>; Returns: Json };
      fn_tablero_operaciones: { Args: Record<string, never>; Returns: Json };
      fn_tablero_operaciones_mes: { Args: { p_mes: string | null }; Returns: Json };
      fn_ven_cliente_resumen: { Args: { p_cliente: number }; Returns: Json };
      fn_enex_registrar: { Args: { p_id: number; p_estacion: number | null }; Returns: Json };
      fn_enex_corregir: { Args: { p_id: number }; Returns: Json };
      fn_enex_descartar: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_ven_guardar_cliente_sii: { Args: { p_cliente: number; p_datos: Json }; Returns: undefined };
      fn_ven_emitir_sii: { Args: { p_id: number; p_version: number; p_fecha: string }; Returns: Json };
      fn_ven_nota_credito_sii: { Args: { p_dte: number; p_motivo: string }; Returns: Json };
      fn_ven_resolver_dte: { Args: { p_dte: number; p_folio: number | null }; Returns: undefined };
      // Migración 125: detalle de la factura por cliente, comprobante del cobro, cambio de tractor
      fn_ven_detalle_cliente: { Args: { p_cliente: number; p_servicio?: number | null }; Returns: Json };
      fn_ven_vista_detalle: { Args: { p_servicio: number; p_campos: string[] }; Returns: string };
      fn_ven_guardar_detalle_cliente: { Args: { p_cliente: number; p_campos: string[] }; Returns: undefined };
      fn_ven_rearmar_detalle: { Args: { p_factura: number; p_campos: string[] }; Returns: undefined };
      fn_ven_guardar_comprobante_cobro: { Args: { p_id: number; p_ruta: string; p_nombre: string }; Returns: string | null };
      fn_bases_operativas: { Args: Record<string, never>; Returns: Json };
      fn_dejar_en_base: { Args: { p_servicio: number; p_base: number; p_ts?: string | null; p_odometro_km?: number | null }; Returns: undefined };
      fn_seguir_con_otro_tractor: {
        Args: { p_servicio: number; p_camion: number; p_chofer: number; p_ts?: string | null; p_odometro_km?: number | null };
        Returns: number;
      };
      // Migración 176: llegó el conforme de descarga
      // Migraciones 234 y 236: envío de mails (Microsoft) y permiso de la cuenta
      fn_estado_mail: { Args: Record<string, never>; Returns: Json };
      fn_mail_url_permiso: { Args: { p_volver: string }; Returns: string };
      fn_mail_conectar: { Args: { p_codigo: string; p_estado: string; p_volver: string }; Returns: Json };
      fn_mail_probar: { Args: Record<string, never>; Returns: Json };
      // Migración 238: alertas en el teléfono
      fn_push_clave_publica: { Args: Record<string, never>; Returns: string };
      fn_push_estado: { Args: Record<string, never>; Returns: Json };
      fn_push_suscribir: { Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_dispositivo?: string | null }; Returns: Json };
      fn_push_desuscribir: { Args: { p_endpoint: string }; Returns: undefined };
      fn_push_probar: { Args: Record<string, never>; Returns: undefined };
      // Migración 306: notificaciones del teléfono sin abrir
      fn_mis_notificaciones: { Args: { p_limite?: number }; Returns: Json };
      fn_notificacion_vista: { Args: { p_id: number }; Returns: number };
      fn_notificaciones_vistas: { Args: Record<string, never>; Returns: number };
      // Migración 243: la orden de carga del chofer
      fn_mis_ordenes_carga: { Args: Record<string, never>; Returns: Json };
      // Migración 496: la orden de la bomba del transporte del chofer
      fn_mis_ordenes_bomba: { Args: Record<string, never>; Returns: Json };
      fn_terminar_orden_carga: { Args: { p_id: number; p_fotos: Json; p_lecturas?: number[]; p_litros?: number | null; p_horometro?: number | null }; Returns: Json };
      // Migración 304: Chile, la carga con tarjeta de flota que avisa el chofer
      fn_opciones_carga_tarjeta: { Args: Record<string, never>; Returns: Json };
      fn_informar_carga_tarjeta: {
        Args: { p_camion: number; p_estacion: number; p_lleno: boolean; p_fotos: Json; p_lecturas?: number[]; p_litros?: number | null };
        Returns: Json;
      };
      // Cambio 360: «No cargué» de una orden de Chile vencida sin ticket
      fn_no_cargue_orden: { Args: { p_id: number }; Returns: Json };
      fn_fotos_chofer: { Args: { p_ids: number[] }; Returns: Json };
      fn_marcar_conforme: { Args: { p_servicio: number; p_llego: boolean; p_motivo?: string | null }; Returns: Json };
      // Migración 174: pasa a un fletero en ruta (trasbordo)
      fn_pasar_a_fletero: {
        Args: {
          p_servicio: number;
          p_lugar: number;
          p_transportista: number;
          p_chofer?: string | null;
          p_tractor?: string | null;
          p_semi?: string | null;
          p_ts?: string | null;
          p_odometro_km?: number | null;
          p_costo_trasbordo?: number | null;
          p_moneda_trasbordo?: string | null;
          p_costo_fletero?: number | null;
          p_moneda_fletero?: string | null;
        };
        Returns: number;
      };
      // Migración 173: cambio de tractor en ruta (sin dejar en la base)
      fn_cambiar_tractor_en_ruta: {
        Args: {
          p_servicio: number;
          p_lugar: number;
          p_camion: number;
          p_chofer: number;
          p_ts?: string | null;
          p_odometro_sale?: number | null;
          p_odometro_entra?: number | null;
        };
        Returns: number;
      };
      fn_cancelar_operacion: { Args: { p_servicio: number; p_motivo: string }; Returns: undefined };
      fn_pizarra_totales: {
        Args: Record<string, never>;
        Returns: { tipo_accesorio_id: number; nombre: string; sigla: string; orden: number; total: number; semis_con_dato: number }[];
      };
      fn_viajes_abiertos: {
        Args: Record<string, never>;
        Returns: {
          tramo_id: number;
          estado: string;
          paso: string;
          con_carga: boolean;
          semi_id: number | null;
          semi_patente: string | null;
          camion_id: number;
          tractor_patente: string;
          chofer_id: number;
          chofer_nombre: string;
          servicio_id: number | null;
          numero_servicio: string | null;
          cliente_id: number | null;
          cliente: string | null;
          producto: string | null;
          contenedor: string | null;
          tara_max_dias: number | null;
          origen_id: number;
          origen: string | null;
          destino_id: number;
          destino: string | null;
          fecha_carga: string | null;
          fecha_descarga: string | null;
          inicio_real: string | null;
          odometro_inicio_km: number | null;
          observacion: string | null;
          version_fila: number;
          numero_operacion: number | null;
          tipo_operacion: string | null;
        }[];
      };
      fn_asignar_viaje: {
        Args: {
          p_semi: number;
          p_camion: number;
          p_chofer: number;
          p_cliente: number;
          p_producto: string | null;
          p_origen: number;
          p_destino: number;
          p_fecha_carga: string;
          p_fecha_descarga?: string | null;
          p_contenedor?: string | null;
          p_tara_max_dias?: number | null;
          p_observacion?: string | null;
        };
        Returns: number;
      };
      fn_asignar_vuelta_vacia: {
        Args: { p_semi: number; p_camion: number; p_chofer: number; p_origen: number; p_destino: number; p_fecha: string; p_observacion?: string | null };
        Returns: number;
      };
      fn_modificar_viaje: {
        Args: {
          p_tramo: number;
          p_semi: number;
          p_camion: number;
          p_chofer: number;
          p_cliente: number | null;
          p_producto: string | null;
          p_origen: number;
          p_destino: number;
          p_fecha_carga: string;
          p_fecha_descarga?: string | null;
          p_contenedor?: string | null;
          p_tara_max_dias?: number | null;
          p_observacion?: string | null;
        };
        Returns: undefined;
      };
      fn_reprogramar_descarga: { Args: { p_tramo: number; p_fecha_descarga: string | null }; Returns: undefined };
      fn_cambiar_chofer: { Args: { p_tramo: number; p_chofer: number; p_desde?: string | null }; Returns: undefined };
      fn_cancelar_viaje: { Args: { p_tramo: number; p_motivo: string }; Returns: undefined };
      fn_iniciar_viaje: { Args: { p_tramo: number; p_inicio?: string | null; p_odometro_km?: number | null }; Returns: undefined };
      fn_iniciar_carga: { Args: { p_tramo: number; p_ubicacion?: number | null; p_inicio?: string | null; p_odometro_km?: number | null }; Returns: undefined };
      fn_terminar_carga: { Args: { p_tramo: number; p_fin?: string | null }; Returns: undefined };
      fn_iniciar_descarga: { Args: { p_tramo: number; p_ubicacion?: number | null; p_inicio?: string | null }; Returns: undefined };
      fn_terminar_descarga: { Args: { p_tramo: number; p_fin?: string | null; p_odometro_km?: number | null }; Returns: undefined };
      fn_terminar_viaje: { Args: { p_tramo: number; p_fin?: string | null; p_odometro_km?: number | null }; Returns: undefined };
      fn_guardar_semi_pizarra: {
        Args: { p_semi: number; p_version: number; p_ubicacion_playa: number | null; p_observacion: string | null; p_accesorios: Json };
        Returns: number;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  seg: {
    Tables: {
      usuario: TablaSoloLectura<{ id: number; nombre: string; activo: boolean }>;
    };
    Views: { [_ in never]: never };
    Functions: {
      /** Migración 116 (Sprint 3): la lista de «Hoy». */
      fn_lo_mio_de_hoy: {
        Args: Record<string, never>;
        Returns: {
          grupo: string;
          tipo: string;
          objeto_tipo: string | null;
          objeto_id: number | null;
          fecha: string | null;
          titulo: string;
          detalle: string | null;
          ruta: string | null;
          pantalla: string | null;
          cantidad: number;
        }[];
      };
      /** Migración 115 (Sprint 2): buscador de la barra superior. */
      fn_buscar: {
        Args: { p_texto: string };
        Returns: { tipo: string; id: number; titulo: string; detalle: string | null; pantalla: string }[];
      };
      // Usuarios y roles (34), solo TI
      fn_usuarios: {
        Args: Record<string, never>;
        Returns: {
          id: number;
          nombre: string;
          email: string | null;
          activo: boolean;
          roles: string[];
          chofer_id: number | null;
          ultimo_ingreso: string | null;
          creado_en: string;
        }[];
      };
      fn_cuentas_sin_vincular: { Args: Record<string, never>; Returns: { email: string; creada_en: string }[] };
      // Migración 170: quién aprueba cierres de viaje (TI)
      fn_aprobadores_cierre: { Args: Record<string, never>; Returns: number[] };
      fn_marcar_aprobador_cierre: { Args: { p_usuario: number; p_aprueba: boolean }; Returns: undefined };
      // Migración 200: segunda aprobación de cierres
      fn_aprobadores_segundo_nivel: { Args: Record<string, never>; Returns: number[] };
      fn_marcar_aprobador_segundo_nivel: { Args: { p_usuario: number; p_aprueba: boolean }; Returns: undefined };
      fn_avisados_tanque_bajo: { Args: Record<string, never>; Returns: number[] };
      fn_autorizan_cargas: { Args: Record<string, never>; Returns: number[] };
      fn_marcar_autoriza_cargas: { Args: { p_usuario: number; p_autoriza: boolean }; Returns: undefined };
      /** Migración 256: quién aprueba los pedidos de FF Chofer. */
      fn_aprueban_fondos: { Args: Record<string, never>; Returns: number[] };
      fn_marcar_aprueba_fondos: { Args: { p_usuario: number; p_aprueba: boolean }; Returns: undefined };
      // Migración 286: quién habilita manejo fuera de horario
      fn_habilitan_fuera_horario: { Args: Record<string, never>; Returns: number[] };
      fn_marcar_habilita_fuera_horario: { Args: { p_usuario: number; p_habilita: boolean }; Returns: undefined };
      fn_marcar_aviso_tanque_bajo: { Args: { p_usuario: number; p_recibe: boolean }; Returns: undefined };
      // Migración 189: quién recibe las alertas vencidas (escalamiento)
      fn_reciben_escalamiento: { Args: Record<string, never>; Returns: number[] };
      fn_marcar_recibe_escalamiento: { Args: { p_usuario: number; p_recibe: boolean }; Returns: undefined };
      // Migración 192: contraseña provisoria puesta por TI
      fn_restablecer_clave: { Args: { p_usuario: number; p_clave: string }; Returns: undefined };
      fn_eliminar_usuario: { Args: { p_usuario: number; p_motivo: string }; Returns: undefined };
      fn_debo_cambiar_clave: { Args: Record<string, never>; Returns: boolean };
      fn_clave_cambiada: { Args: Record<string, never>; Returns: undefined };
      fn_guardar_usuario: { Args: { p_email: string; p_nombre: string; p_roles: string[]; p_activo?: boolean; p_chofer?: number | null }; Returns: number };
      /** Migración 150: crea la cuenta de acceso (Supabase Auth, con la llave de Vault) y el usuario. Solo TI. */
      fn_crear_usuario: {
        Args: { p_email: string; p_nombre: string; p_roles: string[]; p_activo?: boolean; p_chofer?: number | null; p_clave?: string | null };
        Returns: number;
      };
      /** Migración 288: usuario de un cliente (solo el rol Cliente y de qué cliente es; p_nuevo crea la cuenta). Solo TI. */
      fn_guardar_usuario_cliente: {
        Args: { p_email: string; p_nombre: string; p_cliente: number | null; p_activo?: boolean; p_nuevo?: boolean; p_clave?: string | null };
        Returns: number;
      };
      fn_usuarios_clientes: { Args: Record<string, never>; Returns: { usuario_id: number; cliente_id: number; cliente: string }[] };
      fn_clientes_para_usuario: { Args: Record<string, never>; Returns: { id: number; nombre: string }[] };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  aud: {
    Tables: { [_ in never]: never };
    Views: { [_ in never]: never };
    Functions: {
      fn_registrar_acceso_sensible: {
        Args: {
          p_tipo_acceso: string;
          p_esquema: string;
          p_tabla: string;
          p_fila_ids?: number[];
          p_cantidad?: number;
          p_motivo?: string;
          p_ip?: string;
        };
        Returns: number;
      };
      // Migración 235: registro de actividad en palabras
      fn_actividad: {
        Args: {
          p_desde?: string | null;
          p_hasta?: string | null;
          p_tabla?: string | null;
          p_fila?: number | null;
          p_usuario?: number | null;
          p_grupo?: string | null;
          p_limite?: number;
        };
        Returns: Json;
      };
      fn_actividad_usuarios: { Args: Record<string, never>; Returns: Json };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  fin: {
    Tables: {
      tipo_cambio: TablaEditable<TipoCambioIns & Control & { id: number; fuente: string | null }, TipoCambioIns>;
      importacion_cotizacion: TablaSoloLectura<{
        id: number;
        ejecutado_en: string;
        origen: string;
        desde: string;
        hasta: string;
        ok: boolean;
        insertadas: number;
        detalle: string | null;
      }>;
    };
    Views: { [_ in never]: never };
    Functions: {
      fn_actualizar_cotizaciones: { Args: { p_dias?: number; p_origen?: string; p_bcra?: Json }; Returns: Json };
      // Migración 119 (IA-1): margen de contribución por viaje, chofer o camión
      fn_rentabilidad: { Args: { p_desde: string; p_hasta: string; p_agrupar?: string }; Returns: Json };
      // Migración 123: cambios de moneda armados desde las cartolas
      fn_cambios_sugeridos: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      fn_confirmar_cambios: { Args: { p_pares: { salida: number; entrada: number }[] }; Returns: Json };
      fn_costo_cambios: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      // Migración 73: finanzas y contabilidad
      fn_plan_cuentas: { Args: Record<string, never>; Returns: Json };
      fn_cuentas_dinero: { Args: Record<string, never>; Returns: Json };
      // Migración 429: pago de un período con la cartola ya cargada
      fn_cartola_cubre: { Args: { p_cuenta: number; p_fecha: string }; Returns: Json };
      // Migración 388: las cuentas en «Hoy» y transferir entre cuentas (también dólares a pesos)
      fn_cuentas_hoy: { Args: Record<string, never>; Returns: Json };
      fn_pasar_plata: { Args: { p_datos: Json }; Returns: Json };
      fn_pasar_plata_anular: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      // Migración 400: venta de activos (tractores, semis, generadores y vehículos)
      fn_activos_venta: { Args: Record<string, never>; Returns: Json };
      fn_registrar_venta_activo: { Args: { p_datos: Json }; Returns: Json };
      fn_anular_venta_activo: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_gastos: { Args: { p_filtro?: Json }; Returns: Json };
      fn_gasto: { Args: { p_id: number }; Returns: Json };
      fn_gastos_fijos: { Args: Record<string, never>; Returns: Json };
      fn_movimientos: { Args: { p_cuenta: number | null; p_desde: string | null; p_hasta: string | null }; Returns: Json };
      fn_por_cobrar: { Args: Record<string, never>; Returns: Json };
      fn_por_pagar: { Args: Record<string, never>; Returns: Json };
      fn_cartola: { Args: { p_cuenta: number; p_solo_pendientes?: boolean }; Returns: Json };
      fn_estado_resultados: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      fn_iva_por_recuperar: { Args: Record<string, never>; Returns: Json };
      fn_guardar_iva_recuperacion: { Args: { p_datos: Json }; Returns: Json };
      fn_resolver_iva_recuperacion: { Args: { p_id: number; p_recuperada: boolean; p_fecha: string; p_monto: number; p_nota?: string | null }; Returns: undefined };
      fn_anular_iva_recuperacion: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_flujo_caja: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      fn_libro_diario: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      fn_tablero_finanzas: { Args: Record<string, never>; Returns: Json };
      fn_guardar_cuenta_contable: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_guardar_proveedor_rapido: { Args: { p_razon_social: string; p_rut: string | null }; Returns: number };
      fn_guardar_cuenta_dinero: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_guardar_gasto: { Args: { p_id: number | null; p_version: number | null; p_datos: Json }; Returns: number };
      // Migración 406: gasto al contado (el gasto y su pago juntos)
      fn_guardar_gasto_contado: { Args: { p_datos: Json; p_pago: Json }; Returns: number };
      // Migración 408: el resultado por lo devengado
      fn_revisar_devengado: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      fn_mes_devengado: { Args: { p_tipo: string; p_id: number; p_mes: string | null }; Returns: undefined };
      fn_egreso_a_pago: { Args: { p_mov: number; p_gasto: number }; Returns: undefined };
      // Migración 410: un monto en otra moneda
      fn_equivalente: { Args: { p_monto: number; p_de: string; p_a: string; p_fecha: string }; Returns: Json };
      // Migración 411: apartado de órdenes de pago
      fn_ordenes_pago: { Args: { p_desde?: string | null; p_hasta?: string | null }; Returns: Json };
      fn_anular_gasto: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_guardar_gasto_fijo: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_guardar_gasto_fijo_equipos: { Args: { p_id: number | null; p_datos: Json; p_camiones?: number[]; p_semis?: number[] }; Returns: number };
      // Compra de vehículos con documentos (17/11/2026)
      fn_compras_rodados: { Args: Record<string, never>; Returns: Json };
      // Migración 280: compras (pedido, cotizaciones, recomendación de Iris y orden de compra)
      fn_pedidos_compra: { Args: { p_todos: boolean }; Returns: Json };
      fn_pedido_compra: { Args: { p_id: number }; Returns: Json };
      fn_guardar_pedido_compra: { Args: { p_id: number | null; p_version: number | null; p_datos: Json }; Returns: number };
      fn_guardar_cotizacion_compra: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_anular_cotizacion_compra: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_elevar_pedido_compra: { Args: { p_pedido: number; p_nota: string | null }; Returns: undefined };
      fn_resolver_pedido_compra: { Args: { p_pedido: number; p_accion: string; p_cotizacion: number | null; p_nota: string | null }; Returns: Json };
      fn_unir_orden_compra: { Args: { p_orden: number; p_gasto: number }; Returns: undefined };
      fn_anular_pedido_compra: { Args: { p_pedido: number; p_motivo: string }; Returns: undefined };
      fn_registrar_compra_rodado: { Args: { p_datos: Json }; Returns: number };
      fn_anular_compra_rodado: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_generar_gastos_fijos: { Args: { p_periodo: string }; Returns: number };
      fn_pagar_gasto_con_recargos: { Args: { p_datos: Json }; Returns: Json };
      // Migración 403: pagar varias cuotas de un proveedor juntas
      fn_pagar_varios_gastos: { Args: { p_datos: Json }; Returns: Json };
      fn_registrar_movimiento: { Args: { p_datos: Json }; Returns: number };
      fn_anular_movimiento: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      // Migración 273: cambiar la fecha de un cobro
      fn_cambiar_fecha_cobro: { Args: { p_movimiento: number; p_fecha: string; p_motivo: string }; Returns: undefined };
      // Migración 274: cuenta corriente con estaciones
      fn_cuenta_estaciones: { Args: Record<string, never>; Returns: Json };
      // Migración 275: recibos de cobranza
      fn_registrar_recibo: { Args: { p_datos: Json }; Returns: Json };
      fn_anular_recibo: { Args: { p_recibo: number; p_motivo: string }; Returns: undefined };
      fn_recibos: { Args: { p_desde?: string | null; p_hasta?: string | null }; Returns: Json };
      // Migración 281: órdenes de pago y cuenta corriente de proveedores
      fn_cuenta_proveedores: { Args: Record<string, never>; Returns: Json };
      fn_cuenta_proveedor: { Args: { p_proveedor: number; p_moneda: string }; Returns: Json };
      // Migración 417: movimientos del proveedor por fecha y factura nueva con sus remitos
      fn_cuenta_proveedor_movimientos: { Args: { p_proveedor: number; p_moneda: string; p_desde?: string; p_hasta?: string; p_remitos?: boolean }; Returns: Json };
      fn_guardar_gasto_con_cargas: { Args: { p_datos: Json; p_pago: Json; p_cargas: number[] }; Returns: number };
      fn_registrar_orden_pago: { Args: { p_datos: Json }; Returns: Json };
      fn_aplicar_pagos_a_cuenta: { Args: { p_proveedor: number }; Returns: number };
      fn_anular_orden_pago: { Args: { p_op: number; p_motivo: string }; Returns: undefined };
      // Migración 279: comprobante del recibo
      fn_adjuntar_comprobante_recibo: { Args: { p_recibo: number; p_ruta: string; p_nombre: string | null }; Returns: string | null };
      fn_importar_cartola: { Args: { p_cuenta: number; p_filas: Json }; Returns: Json };
      fn_conciliar: { Args: { p_linea: number; p_movimiento: number }; Returns: undefined };
      // 29/12/2026: conciliar una línea del banco con un recibo de cobranza
      fn_recibos_para_linea: { Args: { p_linea: number }; Returns: Json };
      fn_conciliar_con_recibo: { Args: { p_linea: number; p_recibo: number; p_cuenta_descuento?: number | null }; Returns: Json };
      // 30/12/2026: un recibo que entró en más de un depósito
      fn_conciliar_recibo_con_lineas: { Args: { p_recibo: number; p_lineas: number[]; p_cuenta_descuento?: number | null }; Returns: Json };
      // 30/12/2026: movimientos que salieron de otro banco
      fn_movimientos_sin_cartola: { Args: { p_cuenta: number }; Returns: Json };
      fn_cambiar_banco: { Args: { p_items: Json }; Returns: Json };
      fn_conciliar_varios: { Args: { p_cuenta: number; p_lineas: number[]; p_movimientos: number[] }; Returns: Json };
      fn_desconciliar: { Args: { p_linea: number }; Returns: undefined };
      fn_ignorar_linea: { Args: { p_linea: number; p_ignorar: boolean }; Returns: undefined };
      fn_crear_desde_linea: { Args: { p_linea: number; p_datos: Json }; Returns: number };
      fn_recontabilizar_todo: { Args: Record<string, never>; Returns: Json };
      // Migración 74: contabilidad integrada
      fn_cuentas_para_elegir: { Args: Record<string, never>; Returns: Json };
      fn_mayor: { Args: { p_cuenta: number; p_desde: string; p_hasta: string; p_tercero_tipo?: string | null; p_tercero_id?: number | null }; Returns: Json };
      fn_auxiliares: { Args: { p_hasta?: string | null }; Returns: Json };
      fn_traza: { Args: { p_origen: string; p_id: number }; Returns: Json };
      fn_combustible_finanzas: { Args: Record<string, never>; Returns: Json };
      fn_cargas_por_facturar: { Args: { p_proveedor: number; p_gasto?: number | null }; Returns: Json };
      fn_pendientes_contables: { Args: Record<string, never>; Returns: Json };
      fn_guardar_medio_pago: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_vincular_cargas: { Args: { p_gasto: number; p_cargas: number[] }; Returns: number };
      // Migración 365: factura de la estación por remitos
      fn_cruzar_remitos: { Args: { p_gasto: number; p_remitos: Json }; Returns: Json };
      // Migración 366: estimado de los choferes del mes
      fn_estimado_choferes_mes: { Args: { p_recalcular?: boolean }; Returns: Json };
      // Migración 367 · Planificador de caja: el plan por semana, la fecha esperada de cada partida y lo que se carga a mano
      fn_plan_caja: { Args: { p_opciones?: Json }; Returns: Json };
      // Migración 368: qué hacer con la plata (propuesta), las reglas del reparto y el interés de cada deuda
      fn_plan_caja_reparto: { Args: { p_opciones?: Json }; Returns: Json };
      fn_iris_caja: { Args: { p_opciones?: Json }; Returns: Json };
      fn_plan_caja_reglas_guardar: { Args: { p_datos: Json }; Returns: Json };
      fn_plan_caja_mora_guardar: { Args: { p_tipo: string; p_id: number; p_datos: Json }; Returns: Json };
      fn_plan_caja_ajustar: { Args: { p_origen: string; p_id: number; p_datos: Json }; Returns: Json };
      fn_guardar_partida_caja: { Args: { p_id: number; p_datos: Json }; Returns: Json };
      fn_cerrar_partida_caja: { Args: { p_id: number; p_accion: string; p_fecha?: string }; Returns: string };
      // Fondo fijo del chofer, gastos y resumen para liquidar (61)
      fn_mi_fondo: { Args: Record<string, never>; Returns: Json };
      /** Migración 257: el chofer sube el gasto con la lectura de la IA; si el comprobante ya está cargado, devuelve repetido. */
      fn_subir_gasto_verificado: {
        Args: {
          p_categoria: string;
          p_moneda: string;
          p_importe: number;
          p_fecha: string;
          p_comprobante: string | null;
          p_hash: string | null;
          p_nombre_archivo: string | null;
          p_detalle: string | null;
          p_lugar: string | null;
          p_latitud: number | null;
          p_longitud: number | null;
          p_lectura: number | null;
        };
        Returns: Json;
      };
      fn_intentos_gasto_repetido: { Args: { p_dias?: number }; Returns: Json };
      fn_revisar_intento_repetido: { Args: { p_intento: number; p_nota: string | null }; Returns: undefined };
      fn_subir_gasto: {
        Args: {
          p_categoria: string;
          p_moneda: string;
          p_importe: number;
          p_fecha: string;
          p_comprobante?: string | null;
          p_hash?: string | null;
          p_nombre_archivo?: string | null;
          p_detalle?: string | null;
          p_lugar?: string | null;
          p_latitud?: number | null;
          p_longitud?: number | null;
        };
        Returns: number;
      };
      fn_retirar_gasto: { Args: { p_gasto: number }; Returns: string | null };
      fn_fondos_choferes: {
        Args: Record<string, never>;
        Returns: {
          chofer_id: number;
          chofer: string;
          legajo: string | null;
          saldos: Json;
          por_revisar: number;
          ultimo_movimiento: string | null;
          ultimo_cierre: string | null;
        }[];
      };
      fn_fondo_chofer: { Args: { p_chofer: number; p_desde?: string | null; p_hasta?: string | null }; Returns: Json };
      // Migración 446: resumen por período y clase de las entregas (viaje o extraordinario)
      fn_fondo_periodos: { Args: { p_chofer: number }; Returns: Json };
      fn_fondo_marcar_clase: { Args: { p_movimiento: number; p_clase: string }; Returns: undefined };
      // Migración 450: la entrega en la moneda que recibió el chofer
      fn_entregar_fondo_cuenta: {
        Args: { p_chofer: number; p_moneda: string; p_importe: number; p_fecha: string; p_detalle: string | null; p_cuenta: number | null; p_monto_cuenta: number | null };
        Returns: number;
      };
      // Migración 464: cuánto se descuenta en la liquidación por una entrega en otra moneda
      fn_fondo_al_costo_de: { Args: { p_chofer: number }; Returns: Json };
      fn_fondo_marcar_al_costo: { Args: { p_movimiento: number; p_marcar: boolean; p_monto_fijo: number | null }; Returns: undefined };
      fn_fondo_corregir_moneda: { Args: { p_movimiento: number; p_moneda: string; p_importe: number; p_motivo: string }; Returns: Json };
      fn_gastos_por_revisar: { Args: Record<string, never>; Returns: Json };
      /** Migración 164 */
      fn_apelar_gasto: { Args: { p_gasto: number; p_explicacion: string }; Returns: undefined };
      /** Migración 256: pedidos de FF Chofer. */
      fn_pedir_fondo: { Args: { p_chofer: number; p_moneda: string; p_importe: number; p_detalle: string }; Returns: Json };
      fn_resolver_pedido_fondo: { Args: { p_pedido: number; p_aprobar: boolean; p_motivo?: string | null }; Returns: Json };
      fn_depositar_pedido_fondo: { Args: { p_pedido: number; p_fecha: string; p_ruta?: string | null; p_nombre?: string | null }; Returns: Json };
      fn_anular_pedido_fondo: { Args: { p_pedido: number; p_motivo: string }; Returns: undefined };
      fn_pedidos_fondo: { Args: { p_todos?: boolean }; Returns: Json };
      // Migración 278: el chofer pide, Operaciones revisa, Gerencia autoriza y deja pagado
      fn_pedir_fondo_chofer: { Args: { p_moneda: string; p_importe: number; p_detalle: string }; Returns: Json };
      // Migración 303: varias cuentas por chofer
      fn_pedir_fondo_chofer_a_cuenta: { Args: { p_moneda: string; p_importe: number; p_detalle: string; p_cuenta: number }; Returns: Json };
      fn_pedir_fondo_a_cuenta: { Args: { p_chofer: number; p_moneda: string; p_importe: number; p_detalle: string; p_cuenta: number }; Returns: Json };
      fn_quitar_cuenta_transferencia: { Args: { p_cuenta: number }; Returns: Json };
      fn_elegir_cuenta_pedido: { Args: { p_pedido: number; p_cuenta: number }; Returns: Json };
      fn_mis_pedidos_fondo: { Args: Record<string, never>; Returns: Json };
      fn_mi_cuenta_transferencia: { Args: { p_moneda: string }; Returns: Json };
      fn_guardar_cuenta_transferencia: { Args: { p_chofer: number | null; p_moneda: string; p_datos: Json }; Returns: Json };
      fn_cuentas_destino_pedidos: { Args: Record<string, never>; Returns: Json };
      fn_cuentas_transferencia: { Args: { p_chofer: number | null }; Returns: Json };
      fn_registrar_cargo_chofer: { Args: { p_datos: Json }; Returns: Json };
      fn_terminar_cargo_chofer: { Args: { p_id: number; p_motivo: string }; Returns: string };
      fn_cargos_chofer: { Args: { p_chofer: number }; Returns: Json };
      fn_pagos_carga: { Args: { p_todos?: boolean }; Returns: Json };
      fn_pago_carga_tarjeta: { Args: { p_id: number; p_nota?: string | null }; Returns: undefined };
      fn_pago_carga_era_tarjeta: { Args: { p_id: number }; Returns: undefined };
      fn_pago_carga_transferir: {
        Args: { p_id: number; p_cuenta: number; p_fecha: string; p_monto: number; p_monto_deuda?: number | null; p_observacion?: string | null };
        Returns: Json;
      };
      fn_pago_carga_anular: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_mis_trabas_pedido_fondo: { Args: Record<string, never>; Returns: Json };
      fn_trabas_de_pedidos: { Args: Record<string, never>; Returns: Json };
      fn_mi_tope_fondo: { Args: { p_moneda?: string | null; p_importe?: number | null }; Returns: Json };
      fn_tope_fondo_chofer: { Args: { p_chofer: number; p_moneda?: string | null; p_importe?: number | null }; Returns: Json };
      fn_analisis_de_pedidos: { Args: Record<string, never>; Returns: Json };
      fn_revisar_pedido_fondo: { Args: { p_pedido: number; p_elevar: boolean; p_nota?: string | null }; Returns: Json };
      fn_autorizar_pedido_fondo: {
        Args: { p_pedido: number; p_importe: number; p_cuenta: number; p_medio: string; p_fecha: string; p_monto_cuenta?: number | null; p_nota?: string | null; p_ruta?: string | null; p_nombre?: string | null };
        Returns: Json;
      };
      fn_pagar_pedido_fondo: {
        Args: { p_pedido: number; p_cuenta: number; p_medio: string; p_fecha: string; p_monto_cuenta?: number | null; p_ruta?: string | null; p_nombre?: string | null };
        Returns: Json;
      };
      fn_entregar_fondo: {
        Args: { p_chofer: number; p_moneda: string; p_importe: number; p_fecha: string; p_detalle?: string | null; p_servicio?: number | null; p_cuenta?: number | null };
        Returns: number;
      };
      fn_registrar_devolucion: {
        Args: { p_chofer: number; p_moneda: string; p_importe: number; p_fecha: string; p_detalle?: string | null; p_cuenta?: number | null };
        Returns: number;
      };
      fn_cargar_gasto_chofer: {
        Args: {
          p_chofer: number;
          p_categoria: string;
          p_moneda: string;
          p_importe: number;
          p_fecha: string;
          p_detalle?: string | null;
          p_comprobante?: string | null;
          p_hash?: string | null;
          p_nombre_archivo?: string | null;
        };
        Returns: Json;
      };
      fn_revisar_gasto: { Args: { p_gasto: number; p_aprobar: boolean; p_motivo?: string | null }; Returns: Json };
      fn_cambiar_moneda_gasto: { Args: { p_gasto: number; p_moneda: string }; Returns: Json };
      fn_anular_movimiento_fondo: { Args: { p_movimiento: number; p_motivo: string }; Returns: undefined };
      fn_cerrar_fondo: { Args: { p_chofer: number; p_periodo: string }; Returns: Json };
      /** Migración 470 */
      fn_cerrar_fondo_cubriendo: { Args: { p_chofer: number; p_periodo: string }; Returns: Json };
      fn_fondo_cubrir_previa: { Args: { p_chofer: number; p_periodo: string }; Returns: Json };
      fn_reabrir_fondo: { Args: { p_chofer: number; p_periodo: string; p_motivo: string }; Returns: undefined };
      fn_cambiar_periodo_fondo: { Args: { p_movimientos: number[]; p_periodo: string; p_motivo: string }; Returns: Json };
      fn_resumen_liquidacion: { Args: { p_periodo: string | null }; Returns: Json };
      fn_periodo_de: { Args: { p_fecha: string }; Returns: string };
      fn_categorias_gasto_chofer: { Args: Record<string, never>; Returns: { codigo: string; nombre: string }[] };
      // Liquidaciones (62)
      fn_tarifas: { Args: Record<string, never>; Returns: Json };
      fn_guardar_tarifa: {
        Args: { p_chofer: number | null; p_desde: string; p_sueldo_fijo: number | null; p_precio_km: number | null; p_observacion?: string | null };
        Returns: number;
      };
      fn_quitar_tarifa: { Args: { p_tarifa: number }; Returns: undefined };
      fn_conceptos_liquidacion: { Args: Record<string, never>; Returns: Json };
      fn_guardar_concepto: {
        Args: {
          p_id: number | null;
          p_codigo: string;
          p_nombre: string;
          p_tipo: string;
          p_calculo: string;
          p_valor: number | null;
          p_base: string | null;
          p_automatico: boolean;
          p_activo: boolean;
          p_orden?: number;
        };
        Returns: number;
      };
      fn_preparar_liquidacion: { Args: { p_chofer: number; p_periodo: string }; Returns: number };
      fn_preparar_liquidaciones: { Args: { p_periodo: string }; Returns: Json };
      fn_choferes_a_preparar: { Args: { p_periodo: string }; Returns: Json };
      fn_dias_trabajados: { Args: { p_chofer: number; p_desde: string; p_hasta?: string | null }; Returns: Json };
      fn_guardar_dia_trabajado: { Args: { p_chofer: number; p_fecha: string; p_trabajado: boolean; p_motivo: string }; Returns: Json };
      fn_guardar_bono_desempeno: { Args: { p_liq: number; p_cuidado: boolean; p_limpieza: boolean; p_otorgar: boolean; p_motivo: string }; Returns: Json };
      fn_bonos_cruzar: { Args: { p_paginas: Json }; Returns: Json };
      fn_guardar_bono_colaboradores: { Args: { p_liq: number; p_datos: Json }; Returns: Json };
      fn_quitar_bono_colaboradores: { Args: { p_liq: number }; Returns: undefined };
      fn_novedades_periodo: { Args: { p_periodo: string }; Returns: Json };
      fn_valores_gerencia: { Args: { p_periodo: string }; Returns: Json };
      // Migración 452: combustible a descontar de una liquidación
      fn_combustible_de_liquidacion: { Args: { p_liq: number }; Returns: Json };
      fn_combustible_pasar: { Args: { p_cierre: number; p_sentido: string; p_motivo: string }; Returns: Json };
      // Migración 468: reintegros de gastos pagados de su bolsillo
      fn_reintegros: { Args: Record<string, never>; Returns: Json };
      fn_pedir_reintegro: { Args: { p_datos: Json }; Returns: Json };
      fn_resolver_reintegro: { Args: { p_id: number; p_aprobar: boolean; p_motivo: string | null }; Returns: Json };
      fn_pagar_reintegro: { Args: { p_id: number; p_fecha: string; p_cuenta: number; p_monto_cuenta: number | null }; Returns: Json };
      fn_anular_reintegro: { Args: { p_id: number; p_motivo: string }; Returns: Json };
      // Migración 467: traer a esta liquidación un tramo posterior al corte
      fn_tramos_para_traer: { Args: { p_liq: number }; Returns: Json };
      fn_traer_tramo: { Args: { p_liq: number; p_tramo: number; p_traer: boolean; p_motivo: string | null }; Returns: Json };
      // Migración 465: lo mismo para el exceso de ralentí
      fn_ralenti_de_liquidacion: { Args: { p_liq: number }; Returns: Json };
      fn_ralenti_pasar: { Args: { p_cierre: number; p_sentido: string; p_motivo: string }; Returns: Json };
      fn_guardar_valores_gerencia: { Args: { p_periodo: string; p_combustible: number; p_clp_por_1000_ars: number }; Returns: Json };
      fn_guardar_tramo_liquidacion: {
        Args: { p_item: number; p_liquidar: boolean; p_canon: number; p_moneda: string; p_km: number; p_motivo: string; p_liq?: number | null };
        Returns: undefined;
      };
      fn_agregar_renglon: {
        Args: { p_liq: number; p_tipo: string | null; p_descripcion: string | null; p_importe: number; p_concepto?: number | null; p_cantidad?: number | null };
        Returns: number;
      };
      fn_quitar_renglon: { Args: { p_renglon: number }; Returns: undefined };
      fn_aprobar_liquidacion: { Args: { p_liq: number; p_version: number }; Returns: undefined };
      fn_pagar_liquidacion: {
        Args: { p_liq: number; p_fecha: string; p_forma?: string | null; p_banco?: string | null; p_numero?: string | null; p_cuenta?: number | null };
        Returns: string;
      };
      // Migración 66: liquidación de sueldo (Chile) y comprobante de egreso
      fn_datos_legales: { Args: Record<string, never>; Returns: Json };
      fn_guardar_empresa: { Args: { p_razon_social: string; p_rut: string; p_direccion: string | null; p_comuna: string | null }; Returns: undefined };
      fn_guardar_indicadores: {
        Args: { p_periodo: string; p_uf: number; p_utm: number; p_tope_imponible_uf: number; p_tope_cesantia_uf: number };
        Returns: number;
      };
      fn_guardar_ficha_laboral: {
        Args: {
          p_chofer: number;
          p_rut: string;
          p_extranjero: boolean;
          p_cargo: string;
          p_afp: string;
          p_afp_comision_pct: number;
          p_salud: string;
          p_isapre: string | null;
          p_isapre_plan_uf: number | null;
          p_contrato: string;
          p_contrato_firmado: boolean;
          p_observacion?: string | null;
        };
        Returns: number;
      };
      fn_guardar_legal: {
        Args: { p_liq: number; p_dias_licencia: number; p_dias_sin_licencia: number; p_dias_vacaciones: number; p_haberes: Json };
        Returns: Json;
      };
      fn_firmas_liquidaciones: { Args: { p_ids: number[] }; Returns: Json };
      fn_adjuntar_firmada: { Args: { p_liq: number; p_ruta: string }; Returns: undefined };
      fn_reabrir_liquidacion: { Args: { p_liq: number; p_motivo: string }; Returns: undefined };
      fn_anular_liquidacion: { Args: { p_liq: number; p_motivo: string }; Returns: undefined };
      fn_liquidacion: { Args: { p_liq: number }; Returns: Json };
      fn_liquidaciones: { Args: { p_periodo: string }; Returns: Json };
      fn_mis_liquidaciones: { Args: Record<string, never>; Returns: Json };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  tel: {
    Tables: {
      registro_api: TablaSoloLectura<{
        id: number;
        ejecutado_en: string;
        marca: string;
        operacion: string;
        url: string;
        formato: string | null;
        http_estado: number | null;
        ok: boolean;
        duracion_ms: number | null;
        detalle: string | null;
      }>;
    };
    Views: {
      v_flota_actual: Vista<{
        camion_id: number;
        codigo_interno: string;
        patente: string;
        vin: string;
        nombre_api: string;
        marca: string;
        ts: string;
        latitud: number;
        longitud: number;
        velocidad_kmh: number;
        rumbo_grados: number;
        odometro_km: number;
        nivel_combustible_pct: number;
        nivel_combustible_l: number;
        consumo_acumulado_l: number;
        horas_motor: number;
        motor_encendido: boolean;
        chofer_externo_id: string;
        chofer_id: number;
        calidad: number;
      }>;
      v_vehiculo_api: Vista<{
        marca: string;
        vin: string;
        nombre: string;
        modelo: string;
        camion_id: number;
        patente: string;
        codigo_interno: string;
        visto_en: string;
      }>;
    };
    Functions: {
      // Migración 307: velocidades por tramo de montaña
      fn_zonas_velocidad: { Args: Record<string, never>; Returns: Json };
      fn_guardar_zona_velocidad: { Args: { p_id: number | null; p_datos: Json }; Returns: Json };
      fn_estado_zona_velocidad: { Args: { p_id: number; p_estado: string }; Returns: undefined };
      // Ubicación del celular del chofer (60)
      fn_registrar_posicion_celular: {
        Args: {
          p_latitud: number;
          p_longitud: number;
          p_precision_m?: number | null;
          p_velocidad_kmh?: number | null;
          p_rumbo?: number | null;
          p_ts?: string | null;
        };
        Returns: Json;
      };
      fn_celulares_en_vivo: {
        Args: { p_horas?: number };
        Returns: {
          chofer_id: number;
          chofer: string;
          servicio_id: number | null;
          numero_operacion: number | null;
          camion_id: number | null;
          patente: string | null;
          ts: string;
          latitud: number;
          longitud: number;
          velocidad_kmh: number | null;
          precision_m: number | null;
        }[];
      };
      fn_importar_api_camiones: { Args: { p_marca?: string; p_origen?: string }; Returns: Json };
      fn_importar_todas: { Args: { p_origen?: string }; Returns: Json };
      /** Migración 84. */
      fn_mapa_flota: { Args: { p_minutos?: number }; Returns: Json };
      // Migración 385: la ruta asignada al chofer, en azul en el mapa
      fn_objetivos_bono: { Args: Record<string, never>; Returns: Json };
      /** 28/12/2026: la misma lista para un período anterior (0 = el que corre, 1 = el anterior…). */
      fn_objetivos_bono_periodo: { Args: { p_atras: number }; Returns: Json };
      fn_ruta_asignada: { Args: { p_chofer: number }; Returns: Json };
      // Migración 486: salud de los camiones (luces del tablero) y paradas del día
      fn_salud_flota: { Args: { p_dias?: number }; Returns: Json };
      fn_paradas_dia: { Args: { p_camion: number; p_dia?: string; p_minimo_min?: number }; Returns: Json };
      // Migración 513: recorrido del camión entre dos fechas (como OptiFleet)
      fn_recorrido: { Args: { p_camion: number; p_desde: string; p_hasta: string }; Returns: Json };
      fn_clima_mapa: { Args: { p_sur: number; p_oeste: number; p_norte: number; p_este: number }; Returns: Json };
      // Migración 194: seguimiento de los viajes en curso
      fn_seguimiento_viajes: { Args: Record<string, never>; Returns: Json };
      fn_controles_viaje: { Args: { p_viaje: number }; Returns: Json };
      fn_registrar_seguimiento: {
        Args: { p_viaje: number; p_km?: number | null; p_litros?: number | null; p_programador?: number | null; p_desde?: string | null };
        Returns: Json;
      };
      // Migración 240: control con la foto de la computadora de a bordo
      fn_seguimiento_lectura: { Args: { p_lectura: number }; Returns: Json };
      fn_registrar_seguimiento_foto: {
        Args: {
          p_viaje: number;
          p_lectura: number;
          p_foto: string;
          p_desde?: string | null;
          p_km?: number | null;
          p_litros?: number | null;
          p_programador?: number | null;
        };
        Returns: Json;
      };
      // Migración 197: medir desde un momento elegido
      fn_seguimiento_desde: { Args: { p_viaje: number; p_desde: string }; Returns: Json };
      fn_tramo_telemetria: { Args: { p_camion: number; p_desde: string; p_hasta: string }; Returns: Json };
      // Migración 195: pedido de carga de combustible
      fn_preparar_pedido_carga: { Args: { p_viaje: number; p_estacion?: number | null }; Returns: Json };
      // Migración 309: cuánto cargar para llegar (recorrido con paradas)
      fn_cuanto_cargar: { Args: { p_camion: number; p_datos?: Json }; Returns: Json };
      // Migración 503: solicitud de carga de un camión sin viaje o sin chofer
      fn_pedir_carga_camion: { Args: { p_camion: number; p_estacion: number; p_litros: number; p_detalle: Json; p_observacion?: string | null }; Returns: Json };
      fn_pedir_carga: {
        Args: {
          p_viaje: number;
          p_estacion: number;
          p_litros: number;
          p_precio?: number | null;
          p_km?: number | null;
          p_gasto?: number | null;
          p_tanques?: number | null;
          p_mochila?: number | null;
          p_programador?: number | null;
          /** Migración 259: qué se carga, cómo se manda (mensaje o sistema) y la observación. */
          p_detalle?: Json | null;
          p_via?: string;
          p_observacion?: string | null;
        };
        Returns: Json;
      };
      fn_pedidos_carga_viaje: { Args: { p_viaje: number }; Returns: Json };
      // Migración 88: tablero del camión (fotos leídas por IA)
      fn_tablero_combinar: { Args: { p_lecturas: number[]; p_camion?: number | null }; Returns: Json };
      /** Migración 224 */
      fn_tableros_carga: { Args: { p_carga: number }; Returns: Json };
      fn_guardar_tablero_carga: { Args: { p_carga: number; p_datos: Json; p_lecturas?: number[]; p_fotos?: Json; p_tomada_en?: string | null }; Returns: Json };
      fn_tablero_pendiente_chofer: { Args: Record<string, never>; Returns: Json };
      fn_guardar_tablero: {
        Args: { p_camion: number; p_datos: Json; p_lecturas?: number[]; p_fotos?: Json; p_tomada_en?: string | null };
        Returns: number;
      };
      fn_anular_tablero: { Args: { p_id: number }; Returns: undefined };
      fn_tableros: { Args: { p_camion?: number | null; p_dias?: number }; Returns: Json };
      fn_tablero_contexto: { Args: Record<string, never>; Returns: Json };
      // Migración 91: lector del motor de Trackerway
      fn_trackerway_datos_motor: { Args: { p_dias?: number }; Returns: Json };
      // Migración 72: equipos GPS de Trackerway
      fn_trackerway_panel: { Args: Record<string, never>; Returns: Json };
      /** Migración 485 */
      fn_equipos_gps: { Args: Record<string, never>; Returns: Json };
      fn_equipo_en_mapa: { Args: { p_vin: string; p_en_mapa: boolean }; Returns: undefined };
      /** Migración 156 */
      fn_avisos_desvio: { Args: Record<string, never>; Returns: Json };
      fn_desvio_visto: { Args: { p_desvio: number }; Returns: undefined };
      fn_avisos_tanque_bajo: { Args: Record<string, never>; Returns: Json };
      fn_tanque_bajo_visto: { Args: { p_aviso: number }; Returns: undefined };
      // Migración 286: horario de manejo (5:30 a 22:00) y habilitación fuera de horario
      fn_fuera_horario: { Args: Record<string, never>; Returns: Json };
      fn_paradas_seguras: { Args: Record<string, never>; Returns: Json };
      fn_guardar_parada_segura: {
        Args: { p_id: number | null; p_nombre: string; p_pais: string; p_link: string | null; p_latitud: number | null; p_longitud: number | null; p_notas: string | null };
        Returns: Json;
      };
      fn_baja_parada_segura: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_reactivar_parada_segura: { Args: { p_id: number }; Returns: undefined };
      fn_paradas_noche: { Args: Record<string, never>; Returns: Json };
      fn_decidir_parada_noche: { Args: { p_id: number; p_parada: number | null; p_motivo: string | null }; Returns: Json };
      fn_habilitar_fuera_horario: { Args: { p_camion: number; p_motivo: string }; Returns: Json };
      fn_labrar_acta_fuera_horario: { Args: { p_id: number; p_descripcion?: string | null; p_lugar?: string | null; p_chofer?: number | null }; Returns: Json };
      fn_sin_sancion_fuera_horario: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_anular_habilitacion_horario: { Args: { p_id: number; p_motivo: string | null }; Returns: undefined };
      // Migración 297: la foto del tablero solo a pedido de Telemetría (Mercedes y Scania)
      fn_pedir_tablero: { Args: { p_viaje: number; p_motivo?: string | null }; Returns: Json };
      fn_anular_pedido_tablero: { Args: { p_id: number }; Returns: undefined };
      fn_pedidos_tablero: { Args: Record<string, never>; Returns: Json };
      fn_mis_pedidos_tablero: { Args: Record<string, never>; Returns: Json };
      fn_mi_manejo: { Args: Record<string, never>; Returns: Json };
      fn_trackerway_buscar: { Args: Record<string, never>; Returns: Json };
      fn_trackerway_enlazar: { Args: { p_imei: string; p_camion: number | null }; Returns: undefined };
      fn_trackerway_importar: { Args: { p_imei: string; p_importar: boolean }; Returns: undefined };
      // Migración 49: datos de los camiones, conducción y puntaje
      fn_inventario_campos: {
        Args: { p_dias?: number };
        Returns: { marca: string; seccion: string; campo: string; lecturas: number; total: number; pct: number; ejemplo: string | null }[];
      };
      fn_choferes_sin_enlace: {
        Args: { p_dias?: number };
        Returns: { chofer_externo_id: string; camion_id: number; patente: string; ultimo_ts: string; lecturas: number }[];
      };
      fn_programador_pct: { Args: { p_camion: number; p_desde: string; p_hasta: string }; Returns: number | null };
      fn_puntaje_choferes: { Args: { p_desde: string; p_hasta: string }; Returns: PuntajeChoferRow[] };
      /** Migración 108. */
      fn_campeonato_choferes: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      fn_conduccion_chofer: { Args: { p_chofer: number; p_desde: string; p_hasta: string }; Returns: ConduccionDiariaRow[] };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  /** Migración 49: alertas (motor de anomalías). Solo funciones. */
  ana: {
    Tables: { [_ in never]: never };
    Views: { [_ in never]: never };
    Functions: {
      // Migración 120: filtros por tractor (p_camion) y gravedad (p_severidad)
      fn_bandeja_alertas: { Args: { p_vista?: string; p_desde?: string | null; p_hasta?: string | null; p_camion?: number | null; p_severidad?: string | null }; Returns: AlertaRow[] };
      fn_alerta_detalle: { Args: { p_alerta: number }; Returns: Json };
      fn_reglas_vigentes: {
        Args: Record<string, never>;
        Returns: { codigo: string; nombre: string; descripcion: string | null; categoria: string; version: number; parametros: Json; activa: boolean; vigente_desde: string }[];
      };
      fn_tomar_alerta: { Args: { p_alerta: number }; Returns: undefined };
      fn_resolver_alerta: {
        Args: { p_alerta: number; p_decision: string; p_justificacion: string; p_chofer?: number | null; p_litros?: number | null };
        Returns: undefined;
      };
      fn_reabrir_alerta: { Args: { p_alerta: number; p_justificacion: string }; Returns: undefined };
      fn_comentar_alerta: { Args: { p_alerta: number; p_texto: string }; Returns: undefined };
      fn_cambiar_umbrales: { Args: { p_codigo: string; p_parametros: Json; p_activa?: boolean }; Returns: string };
      // Migración 189: responsable, vencimiento, prórroga y escalamiento
      fn_gestion_alertas: { Args: { p_ids: number[] }; Returns: Json };
      fn_ficha_cumplimiento: { Args: { p_mes?: string | null; p_chofer?: string | null }; Returns: Json };
      fn_avance_alerta: { Args: { p_alerta: number; p_hecho: string; p_falta: string | null }; Returns: undefined };
      fn_reasignar_alerta: { Args: { p_alerta: number; p_rol: string; p_usuario: number | null; p_motivo: string }; Returns: undefined };
      fn_pedir_prorroga_alerta: { Args: { p_alerta: number; p_horas: number; p_motivo: string }; Returns: undefined };
      fn_resolver_prorroga_alerta: { Args: { p_prorroga: number; p_aprobar: boolean; p_motivo: string | null }; Returns: undefined };
      fn_avisos_escalamiento: { Args: Record<string, never>; Returns: Json };
      fn_escalamiento_visto: { Args: { p_alerta: number }; Returns: undefined };
      fn_responsables_alerta: { Args: Record<string, never>; Returns: Json };
      fn_cambiar_responsable_alerta: { Args: { p_codigo: string; p_rol: string; p_usuario: number | null }; Returns: undefined };
      // Migración 474 · Iris 28: lo que Iris aprendió de las alertas cerradas
      fn_alertas_aprendidas: { Args: Record<string, never>; Returns: Json };
      fn_deshacer_aprendida: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_criticas_pendientes: { Args: Record<string, never>; Returns: Json };
      fn_me_encargo: { Args: { p_alerta: number }; Returns: Json };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  fue: {
    Tables: {
      cierre_viaje: {
        Row: CierreViajeRow;
        Insert: { camion_id: number; carga_salida_id: number } & CierreViajeBorrador;
        Update: CierreViajeBorrador & { version_fila?: number; eliminado_en?: string | null };
        Relationships: [];
      };
      carga_combustible: {
        Row: CargaRow;
        Insert: CargaInsert;
        Update: { version_fila?: number };
        Relationships: [];
      };
      deposito_combustible: {
        Row: DepositoRow;
        Insert: Pick<DepositoRow, 'codigo' | 'nombre' | 'tipo' | 'tipo_combustible_id' | 'capacidad_l'> &
          Partial<Pick<DepositoRow, 'camion_id' | 'estacion_id' | 'parada_desde_id' | 'observaciones'>>;
        Update: Partial<Pick<DepositoRow, 'parada_hasta_id' | 'nombre' | 'capacidad_l' | 'estado' | 'observaciones' | 'version_fila'>>;
        Relationships: [];
      };
      movimiento_camion: TablaSoloLectura<MovimientoCamionRow>;
      documento_carga: TablaSoloLectura<DocumentoCargaRow>;
      movimiento_combustible: TablaSoloLectura<MovimientoDepositoRow>;
      control_saldo_deposito: TablaSoloLectura<ControlDepositoRow>;
      responsable_deposito: TablaEditable<ResponsableRow, ResponsableIns>;
      aprobacion_control_base: TablaSoloLectura<AprobacionBaseRow>;
      solicitud_correccion: TablaSoloLectura<SolicitudRow>;
    };
    Views: {
      v_cierre_viaje: Vista<CierreViajeRow>;
      v_carga_combustible: Vista<CargaRow>;
      v_viaje: Vista<ViajeRow>;
      v_saldo_deposito: Vista<SaldoDepositoRow>;
      v_control_base: Vista<ControlBaseRow>;
      v_movimiento_camion: Vista<MovimientoCamionRow & { revertido: boolean; solicitud_pendiente_id: number | null }>;
    };
    Functions: {
      fn_resultado_cierre: { Args: { p_id: number }; Returns: Json };
      /** Migración 256: firma (escaneo del acta firmada por el chofer) del cierre aprobado. */
      fn_subir_firma_cierre: { Args: { p_cierre: number; p_ruta: string; p_nombre: string | null }; Returns: string | null };
      fn_firmas_cierre: { Args: { p_ids: number[] }; Returns: Json };
      // Migración 206: con cuántos litros salió, cargó y llegó
      fn_tanque_cierre: { Args: { p_id: number }; Returns: Json };
      /** Migración 53: lo que toma el sistema de la telemetría para el cierre, sin los ajustes manuales. */
      fn_telemetria_cierre: { Args: { p_cierre: number }; Returns: Json };
      /** Migración 56: datos del acta del cierre para el chofer. */
      fn_acta_cierre: { Args: { p_cierre: number }; Returns: Json };
      fn_eco_score_cierre: { Args: { p_cierre: number }; Returns: Json };
      // Migración 89: litros a cargar
      fn_litros_sugeridos: { Args: { p_camion: number; p_hasta?: string | null }; Returns: Json };
      // Migración 258: moneda del país de la estación y precio habitual por litro
      fn_referencia_carga: { Args: { p_estacion: number; p_fecha?: string | null }; Returns: Json };
      fn_mis_avisos_carga: { Args: Record<string, never>; Returns: Json };
      // Migración 234: órdenes de carga con QR
      fn_preparar_orden_carga: { Args: { p_camion: number; p_estacion?: number | null }; Returns: Json };
      fn_crear_orden_carga: {
        Args: {
          p_camion: number;
          p_estacion: number;
          p_modo: string;
          p_litros?: number | null;
          p_importe?: number | null;
          p_moneda?: string | null;
          p_chofer?: number | null;
          p_observacion?: string | null;
          /** Migración 248: solo tanques o tanques y mochila. */
          p_detalle?: Json | null;
        };
        Returns: Json;
      };
      fn_anular_orden_carga: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      // Migración 259: solicitudes de carga desde Seguimiento de viaje
      fn_solicitudes_carga: { Args: Record<string, never>; Returns: Json };
      fn_aprobar_solicitud_carga: {
        Args: { p_id: number; p_estacion?: number | null; p_detalle?: Json | null; p_chofer?: number | null; p_observacion?: string | null };
        Returns: Json;
      };
      fn_rechazar_solicitud_carga: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      // Migración 253: carga de la orden, para dar el OK
      fn_ordenes_por_registrar: { Args: Record<string, never>; Returns: Json };
      // Cambio 360: órdenes de Chile vencidas sin ticket
      fn_ordenes_vencidas_sin_ticket: { Args: Record<string, never>; Returns: Json };
      fn_registrar_carga_orden: { Args: { p_orden: number; p_inicia_viaje: boolean; p_ajustes?: Json }; Returns: Json };
      // Migración 424: carga registrada a mano y orden de carga
      fn_registrar_carga_orden_otra: { Args: { p_orden: number; p_inicia_viaje: boolean; p_ajustes?: Json }; Returns: Json };
      fn_unir_orden_con_carga: { Args: { p_orden: number; p_carga: number }; Returns: Json };
      fn_cargas_parecidas: { Args: Record<string, never>; Returns: Json };
      // Migración 252: órdenes de carga para gensets
      fn_gensets_para_orden: { Args: Record<string, never>; Returns: Json };
      fn_preparar_orden_genset: { Args: { p_genset: number; p_estacion?: number | null }; Returns: Json };
      fn_crear_orden_genset: {
        Args: {
          p_genset: number;
          p_estacion: number;
          p_modo: string;
          p_litros?: number | null;
          p_chofer?: number | null;
          p_observacion?: string | null;
          p_medio_pago?: string | null;
        };
        Returns: Json;
      };
      fn_ordenes_carga: { Args: { p_dias?: number }; Returns: Json };
      // Migración 496: órdenes de la bomba del transporte (sin QR ni ticket)
      fn_preparar_orden_bomba: { Args: { p_camion: number }; Returns: Json };
      fn_crear_orden_bomba: {
        Args: { p_camion: number; p_tipo: string; p_modo: string; p_litros?: number | null; p_chofer?: number | null; p_observacion?: string | null };
        Returns: Json;
      };
      fn_anular_orden_bomba: { Args: { p_id: number; p_motivo: string }; Returns: Json };
      fn_terminar_orden_bomba: {
        Args: {
          p_id: number;
          p_litros: number;
          p_fecha_hora: string;
          p_foto: string;
          p_hash: string | null;
          p_lleno?: boolean | null;
          p_odometro?: number | null;
          p_observacion?: string | null;
        };
        Returns: Json;
      };
      fn_ordenes_bomba: { Args: { p_dias?: number }; Returns: Json };
      // Migración 502: más de una foto en la orden de la bomba
      fn_agregar_fotos_orden_bomba: { Args: { p_id: number; p_fotos: Json }; Returns: Json };
      fn_puedo_operar_bomba: { Args: Record<string, never>; Returns: boolean };
      // Migración 507: equipos de la base (autoelevador…)
      fn_crear_orden_bomba_equipo: { Args: { p_equipo: number; p_modo: string; p_litros?: number | null; p_observacion?: string | null }; Returns: Json };
      fn_equipos_base: { Args: Record<string, never>; Returns: Json };
      // Migración 511: Telemetría pide la carga de un equipo; quien autoriza la habilita
      fn_solicitar_orden_bomba_equipo: { Args: { p_equipo: number; p_modo: string; p_litros?: number | null; p_observacion?: string | null }; Returns: Json };
      fn_autorizar_orden_bomba: { Args: { p_id: number }; Returns: Json };
      fn_cargas_equipo: { Args: { p_equipo?: number | null; p_dias?: number }; Returns: Json };
      fn_guardar_equipo_base: { Args: { p_id: number | null; p_datos: Json }; Returns: number };
      fn_cargar_equipo_desde_camion: {
        Args: {
          p_camion: number;
          p_equipo: number;
          p_litros: number;
          p_fecha_hora: string;
          p_horometro?: number | null;
          p_chofer_id?: number | null;
          p_motivo?: string | null;
          p_fotos?: Json;
        };
        Returns: Json;
      };
      // Migración 497: libro del tanque, quién registró y quién autorizó
      fn_libro_base_quien: { Args: { p_ids: number[] }; Returns: Json };
      fn_revisar_orden_carga: { Args: { p_id: number }; Returns: undefined };
      fn_mis_ordenes_carga: { Args: Record<string, never>; Returns: Json };
      fn_terminar_orden_carga: { Args: { p_id: number; p_fotos: Json; p_lecturas?: number[]; p_litros?: number | null; p_horometro?: number | null }; Returns: Json };
      fn_puedo_autorizar_cargas: { Args: Record<string, never>; Returns: boolean };
      fn_aviso_carga_visto: { Args: { p_id: number }; Returns: undefined };
      fn_avisos_carga: { Args: { p_horas?: number }; Returns: Json };
      // Migración 90: Puntaje Calderón
      fn_ranking_calderon: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      /** Migración 103. */
      fn_ranking_mensual: { Args: { p_mes: string }; Returns: Json };
      fn_verificar_cierre: { Args: { p_id: number }; Returns: Json };
      fn_aprobar_cierre: { Args: { p_id: number; p_version: number }; Returns: CierreViajeRow };
      fn_decision_cierre: { Args: { p_cierre: number }; Returns: Json };
      // Migración 202: gensets
      fn_cargas_genset: { Args: { p_desde?: string | null; p_hasta?: string | null; p_genset?: number | null }; Returns: Json };
      fn_contexto_genset: { Args: { p_genset: number; p_ts?: string | null }; Returns: Json };
      // Migración 203: costo del genset a la operación y tablero
      fn_imputacion_genset: { Args: { p_registro: number }; Returns: Json };
      fn_tablero_gensets: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      // Migración 200: segunda aprobación cuando se descuenta menos que la diferencia
      fn_segundo_nivel_cierre: { Args: { p_cierre: number }; Returns: Json };
      fn_esperan_segundo_nivel: { Args: Record<string, never>; Returns: Json };
      fn_decidir_diferencia: { Args: { p_cierre: number; p_decision: string | null; p_motivo?: string | null; p_evidencia?: string | null }; Returns: Json };
      fn_pedir_quitar_descuento: { Args: { p_cierre: number; p_motivo: string; p_evidencia: string }; Returns: number };
      fn_resolver_quitar_descuento: { Args: { p_solicitud: number; p_aprobar: boolean; p_motivo?: string | null }; Returns: Json };
      fn_retirar_quitar_descuento: { Args: { p_solicitud: number }; Returns: undefined };
      fn_diferencias_choferes: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      // Migración 188: carga imposible (resultados y falsos positivos)
      fn_resumen_carga_imposible: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      // Migración 191: patrones por estación
      fn_patrones_estaciones: { Args: { p_dias: number }; Returns: Json };
      fn_patrones_estacion_detalle: { Args: { p_estacion: number; p_dias: number }; Returns: Json };
      // Migración 170: ¿el usuario puede aprobar cierres?
      fn_puedo_aprobar_cierres: { Args: Record<string, never>; Returns: boolean };
      fn_anular_cierre: { Args: { p_id: number; p_version: number; p_motivo: string }; Returns: CierreViajeRow };
      fn_solicitar_anulacion_carga: { Args: { p_carga: number; p_motivo: string }; Returns: number };
      /** Migración 44: elimina del todo una carga cargada por error; devuelve los archivos del ticket. */
      fn_eliminar_carga: { Args: { p_carga: number; p_motivo: string }; Returns: string[] };
      /** Migración 47: corrige una carga en el lugar (p_datos con los nombres de columna). */
      fn_editar_carga: { Args: { p_carga: number; p_version: number; p_datos: Json; p_motivo?: string | null }; Returns: undefined };
      // Migración 48: combustible de los gensets
      fn_gensets_combustible: { Args: Record<string, never>; Returns: GensetCombustibleRow[] };
      fn_genset_ficha: { Args: { p_genset: number }; Returns: Json };
      fn_registrar_genset: { Args: { p_datos: Json }; Returns: number };
      fn_eliminar_registro_genset: { Args: { p_registro: number; p_motivo: string }; Returns: undefined };
      fn_cerrar_genset: {
        Args: { p_inicio: number; p_chofer?: number | null; p_motivo_chofer?: string | null; p_ok_tolerancia?: boolean; p_observacion?: string | null };
        Returns: number;
      };
      fn_anular_cierre_genset: { Args: { p_cierre: number; p_motivo: string }; Returns: undefined };
      // Migración 50: ralentí permitido por mes
      fn_ralenti_mes: { Args: { p_mes: string }; Returns: RalentiMesRow[] };
      // Migración 455: pruebas de ralentí por camión
      fn_pruebas_ralenti: { Args: Record<string, never>; Returns: Json };
      fn_guardar_prueba_ralenti: { Args: { p: Json }; Returns: number };
      fn_anular_prueba_ralenti: { Args: { p_id: number; p_motivo: string }; Returns: undefined };
      fn_precio_promedio_mes: { Args: { p_mes: string }; Returns: number | null };
      fn_cerrar_ralenti: {
        Args: { p_chofer: number; p_mes: string; p_justificado_l?: number; p_motivo_justificado?: string | null; p_precio_litro?: number | null; p_observacion?: string | null };
        Returns: number;
      };
      fn_anular_cierre_ralenti: { Args: { p_cierre: number; p_motivo: string }; Returns: undefined };
      /** Migración 47: odómetro de la telemetría más cercano (±6 h): { odometro_km, ts } o null. */
      fn_odometro_telemetria: { Args: { p_camion: number; p_ts: string }; Returns: Json };
      fn_resolver_solicitud: { Args: { p_id: number; p_aprobar: boolean; p_motivo?: string | null }; Returns: SolicitudRow };
      fn_retirar_solicitud: { Args: { p_id: number }; Returns: SolicitudRow };
      /** Migración 481: costo promedio de la bomba de la base (CLP) y el precio en la moneda pedida. */
      fn_precio_bomba: { Args: { p_fecha?: string; p_moneda?: string }; Returns: Json };
      /** Migración 506: fotos de una descarga cargada a mano. */
      fn_agregar_fotos_descarga: { Args: { p_operacion: string; p_fotos: Json }; Returns: number };
      fn_fotos_descarga: { Args: { p_operaciones: string[] }; Returns: Json };
      fn_descargar_combustible: {
        Args: {
          p_camion: number;
          p_litros: number;
          p_fecha_hora: string;
          p_deposito_base?: number | null;
          p_camion_destino?: number | null;
          p_chofer_id?: number | null;
          p_motivo?: string | null;
        };
        Returns: string;
      };
      fn_movimiento_camion_con_motivo: {
        Args: {
          p_camion: number;
          p_categoria: string;
          p_litros: number;
          p_fecha_hora: string;
          p_motivo: string;
          p_evidencia?: string | null;
          p_chofer_id?: number | null;
        };
        Returns: number;
      };
      fn_resolver_movimiento_camion: { Args: { p_id: number; p_aprobar: boolean; p_motivo?: string | null }; Returns: MovimientoCamionRow };
      fn_solicitar_reverso_camion: { Args: { p_movimiento: number; p_motivo: string }; Returns: number };
      // Base Mendoza (24 y 30)
      fn_registrar_control_base: {
        Args: {
          p_deposito: number;
          p_fecha_hora: string;
          p_litros: number;
          p_metodo: string;
          p_observaciones?: string | null;
          p_reemplaza?: number | null;
          p_motivo_reemplazo?: string | null;
        };
        Returns: number;
      };
      fn_traspasar_responsable: {
        Args: {
          p_deposito: number;
          p_usuario_entrante: number;
          p_fecha_hora: string;
          p_litros: number;
          p_metodo: string;
          p_observaciones?: string | null;
        };
        Returns: number;
      };
      fn_movimiento_con_motivo: {
        Args: {
          p_deposito: number;
          p_categoria: string;
          p_litros: number;
          p_fecha_hora: string;
          p_motivo: string;
          p_evidencia?: string | null;
          p_chofer_id?: number | null;
        };
        Returns: number;
      };
      fn_resolver_movimiento: { Args: { p_movimiento: number; p_aprobar: boolean; p_motivo?: string | null }; Returns: MovimientoDepositoRow };
      fn_resultado_control_base: {
        Args: { p_control: number; p_justificacion?: string | null; p_no_imputable_l?: number; p_no_imputable_motivo?: string | null };
        Returns: Json;
      };
      fn_aprobar_control_base: {
        Args: { p_control: number; p_justificacion?: string | null; p_no_imputable_l?: number; p_no_imputable_motivo?: string | null };
        Returns: AprobacionBaseRow;
      };
      fn_anular_aprobacion_base: { Args: { p_id: number; p_motivo: string }; Returns: AprobacionBaseRow };
      fn_verificar_control_base: { Args: { p_id: number }; Returns: Json };
      // Operación diaria (34)
      fn_validar_carga: { Args: { p_carga: number; p_motivo?: string | null }; Returns: CargaRow };
      fn_agregar_documento_carga: {
        Args: { p_carga: number; p_tipo: string; p_numero: string; p_fecha: string; p_archivo: string | null; p_hash: string | null; p_emisor?: number | null };
        Returns: number;
      };
      fn_quitar_documento_carga: { Args: { p_documento: number }; Returns: undefined };
      // Control del consumo (36)
      fn_comite_consumo: { Args: { p_mes: string }; Returns: Json };
      fn_vientos: { Args: { p_desde: string; p_hasta: string }; Returns: Json };
      fn_revisar_equipo_mes: {
        Args: { p_mes: string; p_tipo: string; p_equipo: number; p_revisado: boolean; p_comentario?: string | null; p_accion?: string | null };
        Returns: undefined;
      };
      fn_cerrar_comite: { Args: { p_mes: string; p_participantes: string; p_conclusiones: string | null }; Returns: Json };
      // Migración 440: cargado vs. motor, resumen por semana y por mes con el análisis de Iris
      fn_cargado_vs_motor_resumen: { Args: { p_mes?: string | null }; Returns: Json };
      fn_conciliacion_viajes: {
        Args: { p_desde: string; p_hasta: string; p_camion?: number | null };
        Returns: {
          camion_id: number;
          patente: string;
          carga_salida_id: number;
          salida_ts: string;
          llegada_ts: string;
          situacion: string;
          cierre_id: number | null;
          cierre_numero: string | null;
          cargado_l: number | null;
          consumo_motor_l: number | null;
          fuente_consumo: string | null;
          diferencia_l: number | null;
          tolerancia_l: number | null;
          km: number | null;
          fuente_km: string | null;
          l_100km_cargado: number | null;
          l_100km_motor: number | null;
          pendientes: number;
        }[];
      };
      fn_consumo_camiones: {
        Args: { p_desde: string; p_hasta: string };
        Returns: {
          camion_id: number;
          patente: string;
          codigo_interno: string;
          cargas: number;
          litros_cargados: number;
          importe_base: number | null;
          moneda_base: string | null;
          costo_litro: number | null;
          km: number | null;
          fuente_km: string | null;
          consumo_motor_l: number | null;
          l_100km_motor: number | null;
          l_100km_cargado: number | null;
          costo_km: number | null;
          ultima_lectura: string | null;
        }[];
      };
      /** Migración 223 */
      fn_consumo_rutas: { Args: Record<string, never>; Returns: Json };
      fn_consumo_choferes: { Args: { p_mes: string }; Returns: Json };
      fn_recalcular_consumo_choferes: { Args: { p_mes: string }; Returns: number };
      fn_revisar_consumo_chofer: { Args: { p_mes: string; p_chofer: number; p_comentario: string }; Returns: undefined };
      fn_analizar_consumo_chofer_ia: { Args: { p_mes: string; p_chofer: number }; Returns: undefined };
      fn_litros_pendientes: { Args: { p_camion: number }; Returns: Json };
      fn_mis_pendientes: {
        Args: Record<string, never>;
        Returns: {
          grupo: string;
          tipo: string;
          ref_id: number | null;
          fecha: string | null;
          titulo: string;
          detalle: string | null;
          ruta: string;
          pantalla: string;
          cantidad: number;
        }[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
  /** Migración 234: las dos funciones del playero (sin usuario), solo con el código del QR. */
  public: {
    Tables: { [_ in never]: never };
    Views: { [_ in never]: never };
    Functions: {
      fn_orden_carga_qr: { Args: { p_token: string }; Returns: Json };
      /** Migración 486: la página pública del enlace de seguimiento (sin usuario). */
      fn_seguimiento_publico: { Args: { p_token: string }; Returns: Json };
      fn_orden_carga_autorizar: { Args: { p_token: string; p_palabra: string; p_dispositivo?: string | null }; Returns: Json };
      /** Migración 288: lo único que ejecuta el usuario de un cliente (rol de base tc_cliente). */
      fn_mapa_cliente: { Args: Record<string, never>; Returns: Json };
      fn_cliente_debo_cambiar_clave: { Args: Record<string, never>; Returns: boolean };
      fn_cliente_clave_cambiada: { Args: Record<string, never>; Returns: undefined };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
