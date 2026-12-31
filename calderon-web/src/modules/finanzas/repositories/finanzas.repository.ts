import { RepoError, type Db } from '@/shared/repository/types';
import type { Json } from '@/shared/types/database.generated';
import { parsearRecibosParaLinea } from '../domain/recibo-linea';
import { parsearSinCartola, type CambioDeBanco } from '../domain/sin-cartola';
import { parsearCruceRemitos, type CruceRemitos, type RenglonRemito } from '../domain/listado-remitos';
import { parsearEstimadoChoferes, type EstimadoChoferes } from '../domain/estimado-choferes';
import {
  parsearAuxiliares,
  parsearCargas,
  parsearCombustible,
  parsearCuentasElegibles,
  parsearMayor,
  parsearPendientes,
  parsearTraza,
  parsearCartola,
  parsearCuentasDinero,
  parsearEstadoResultados,
  parsearFlujoCaja,
  parsearGasto,
  parsearGastos,
  parsearGastosFijos,
  parsearImportacion,
  parsearLibroDiario,
  parsearMovimientos,
  parsearPlan,
  parsearPorCobrar,
  parsearPorPagar,
  parsearCuentaEstaciones,
  parsearReciboCreado,
  parsearRecibos,
  parsearTablero,
} from '../domain/finanzas.types';
import type {
  CrearDesdeLineaEntrada,
  CuentaContableEntrada,
  CuentaDineroEntrada,
  GastoEntrada,
  GastoFijoEntrada,
  ImportarCartolaEntrada,
  MedioPagoEntrada,
  MovimientoEntrada,
  PagoRecargosEntrada,
  ReciboEntrada,
  ProveedorEntrada,
} from '../domain/finanzas.schemas';

export interface FiltroGastos {
  estado: string | null;
  desde: string | null;
  hasta: string | null;
  texto: string | null;
  cuentaId: number | null;
}

/** Finanzas (migración 73). Todo pasa por funciones de la base; su mensaje se muestra tal cual. */
export const finanzasRepository = (db: Db) => {
  const fin = () => db.schema('fin');
  const leer = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
    const { data, error } = await p;
    if (error) throw new RepoError(error as never);
    return data as T;
  };
  return {
    // Lecturas
    async tablero() {
      return parsearTablero(await leer(fin().rpc('fn_tablero_finanzas')));
    },
    async plan() {
      return parsearPlan(await leer(fin().rpc('fn_plan_cuentas')));
    },
    async cuentasDinero() {
      return parsearCuentasDinero(await leer(fin().rpc('fn_cuentas_dinero')));
    },
    /** Migración 429: si la cartola de la cuenta ya llega a esa fecha (null si la base todavía no lo tiene o no hay permiso). */
    async cartolaCubre(cuentaId: number, fecha: string): Promise<{ cubre: boolean; hasta: string | null } | null> {
      const r = await fin().rpc('fn_cartola_cubre', { p_cuenta: cuentaId, p_fecha: fecha });
      if (r.error) return null;
      const x = (r.data ?? {}) as { cubre?: unknown; hasta?: unknown };
      return { cubre: x.cubre === true, hasta: typeof x.hasta === 'string' ? x.hasta : null };
    },
    async gastos(f: FiltroGastos) {
      return parsearGastos(
        await leer(fin().rpc('fn_gastos', { p_filtro: { estado: f.estado, desde: f.desde, hasta: f.hasta, texto: f.texto, cuenta_id: f.cuentaId } as Json })),
      );
    },
    async gasto(id: number) {
      return parsearGasto(await leer(fin().rpc('fn_gasto', { p_id: id })));
    },
    async gastosFijos() {
      return parsearGastosFijos(await leer(fin().rpc('fn_gastos_fijos')));
    },
    async movimientos(cuenta: number | null, desde: string | null, hasta: string | null) {
      return parsearMovimientos(await leer(fin().rpc('fn_movimientos', { p_cuenta: cuenta, p_desde: desde, p_hasta: hasta })));
    },
    async porCobrar() {
      return parsearPorCobrar(await leer(fin().rpc('fn_por_cobrar')));
    },
    async porPagar() {
      return parsearPorPagar(await leer(fin().rpc('fn_por_pagar')));
    },
    /** Migración 274: cuenta corriente con estaciones (cargas sin factura + facturas sin pagar). */
    async cuentaEstaciones() {
      return parsearCuentaEstaciones(await leer(fin().rpc('fn_cuenta_estaciones')));
    },
    async cartola(cuenta: number, soloPendientes: boolean) {
      return parsearCartola(await leer(fin().rpc('fn_cartola', { p_cuenta: cuenta, p_solo_pendientes: soloPendientes })));
    },
    async estadoResultados(desde: string, hasta: string) {
      return parsearEstadoResultados(await leer(fin().rpc('fn_estado_resultados', { p_desde: desde, p_hasta: hasta })));
    },
    async flujoCaja(desde: string, hasta: string) {
      return parsearFlujoCaja(await leer(fin().rpc('fn_flujo_caja', { p_desde: desde, p_hasta: hasta })));
    },
    /** Camiones para elegir en un gasto (opcional). */
    async camiones(): Promise<{ id: number; patente: string; codigo: string }[]> {
      const { data, error } = await db.schema('mae').from('camion').select('id, patente, codigo_interno').is('eliminado_en', null).order('patente');
      if (error) throw new RepoError(error);
      return (data ?? []).map((c) => ({ id: c.id, patente: c.patente, codigo: c.codigo_interno }));
    },
    async libroDiario(desde: string, hasta: string) {
      return parsearLibroDiario(await leer(fin().rpc('fn_libro_diario', { p_desde: desde, p_hasta: hasta })));
    },

    // Escrituras
    async guardarCuentaContable(c: CuentaContableEntrada): Promise<number> {
      return leer(fin().rpc('fn_guardar_cuenta_contable', { p_id: c.id, p_datos: { codigo: c.codigo, nombre: c.nombre, activa: c.activa } as Json }));
    },
    async guardarProveedor(p: ProveedorEntrada): Promise<number> {
      return leer(fin().rpc('fn_guardar_proveedor_rapido', { p_razon_social: p.razonSocial, p_rut: p.rut }));
    },
    async guardarCuentaDinero(c: CuentaDineroEntrada): Promise<number> {
      return leer(
        fin().rpc('fn_guardar_cuenta_dinero', {
          p_id: c.id,
          p_datos: {
            nombre: c.nombre,
            tipo: c.tipo,
            banco: c.banco,
            numero: c.numero,
            moneda: c.moneda,
            saldo_inicial: c.saldoInicial ?? 0,
            saldo_inicial_fecha: c.saldoInicialFecha,
            activa: c.activa,
            ...(c.deAjuste === undefined ? {} : { de_ajuste: c.deAjuste }),
          } as Json,
        }),
      );
    },
    async guardarGasto(g: GastoEntrada): Promise<number> {
      const datos = {
        fecha: g.fecha,
        vence: g.vence,
        proveedor_id: g.proveedorId,
        proveedor_nombre: g.proveedorNombre,
        tipo_documento: g.tipoDocumento,
        numero_documento: g.numeroDocumento,
        descripcion: g.descripcion,
        cuenta_id: g.cuentaId,
        camion_id: g.camionId,
        moneda: g.moneda,
        neto: g.neto,
        exento: g.exento,
        total: g.total,
        // Migración 408: siempre va (vacío = el mes del documento)
        devengado: g.devengado ?? null,
      } as Json;
      // Migración 417: factura nueva con sus remitos → todo junto (si un remito no corresponde, no se guarda nada)
      if (g.id === null && g.cargas && g.cargas.length > 0)
        return leer(
          fin().rpc('fn_guardar_gasto_con_cargas', {
            p_datos: datos,
            p_pago: (g.pago ? { cuenta_dinero_id: g.pago.cuentaDineroId, monto: g.pago.monto } : null) as Json,
            p_cargas: g.cargas,
          }),
        );
      // Migración 406: gasto nuevo al contado → se guarda con su pago, todo junto
      if (g.id === null && g.pago)
        return leer(fin().rpc('fn_guardar_gasto_contado', { p_datos: datos, p_pago: { cuenta_dinero_id: g.pago.cuentaDineroId, monto: g.pago.monto } as Json }));
      return leer(fin().rpc('fn_guardar_gasto', { p_id: g.id, p_version: g.version, p_datos: datos }));
    },
    async anularGasto(id: number, motivo: string) {
      await leer(fin().rpc('fn_anular_gasto', { p_id: id, p_motivo: motivo }));
    },
    async guardarGastoFijo(f: GastoFijoEntrada): Promise<number> {
      // Con lista de unidades (leasing de varios equipos) se guarda todo junto con la función que también guarda la lista
      const conUnidades = f.camiones !== undefined || f.semis !== undefined;
      return leer(
        fin().rpc(conUnidades ? 'fn_guardar_gasto_fijo_equipos' : 'fn_guardar_gasto_fijo', {
          p_id: f.id,
          ...(conUnidades ? { p_camiones: f.camiones ?? [], p_semis: f.semis ?? [] } : {}),
          p_datos: {
            nombre: f.nombre,
            proveedor_id: f.proveedorId,
            cuenta_id: f.cuentaId,
            tipo_documento: f.tipoDocumento,
            moneda: f.moneda,
            monto: f.monto,
            dia_vence: f.diaVence,
            camion_id: f.camionId,
            desde: f.desde,
            hasta: f.hasta,
            cuotas: f.cuotas ?? null,
            cuotas_previas: f.cuotas ? (f.cuotasPrevias ?? 0) : null,
            activo: f.activo,
            observacion: f.observacion,
          } as Json,
        }),
      );
    },
    async generarGastosFijos(periodo: string): Promise<number> {
      return leer(fin().rpc('fn_generar_gastos_fijos', { p_periodo: periodo }));
    },
    async registrarMovimiento(m: MovimientoEntrada): Promise<number> {
      return leer(
        fin().rpc('fn_registrar_movimiento', {
          p_datos: {
            tipo: m.tipo,
            fecha: m.fecha,
            cuenta_dinero_id: m.cuentaDineroId,
            monto: m.monto,
            factura_id: m.facturaId,
            gasto_id: m.gastoId,
            cuenta_id: m.cuentaId,
            destino_id: m.destinoId,
            monto_destino: m.montoDestino,
            monto_documento: m.montoDocumento,
            descripcion: m.descripcion,
            ...(m.devengado ? { devengado: m.devengado } : {}),
          } as Json,
        }),
      );
    },
    /** Paga un gasto y carga los recargos por atraso como gastos aparte, unidos al original. */
    async pagarConRecargos(p: PagoRecargosEntrada): Promise<void> {
      await leer(
        fin().rpc('fn_pagar_gasto_con_recargos', {
          p_datos: {
            gasto_id: p.gastoId,
            fecha: p.fecha,
            cuenta_dinero_id: p.cuentaDineroId,
            monto: p.monto,
            monto_documento: p.montoDocumento,
            mora: p.mora,
            cobranza: p.cobranza,
            otros: p.otros,
            otros_detalle: p.otrosDetalle,
          } as Json,
        }),
      );
    },
    async anularMovimiento(id: number, motivo: string) {
      await leer(fin().rpc('fn_anular_movimiento', { p_id: id, p_motivo: motivo }));
    },
    /** Migración 273: cambia la fecha de un cobro de factura. */
    async cambiarFechaCobro(id: number, fecha: string, motivo: string) {
      await leer(fin().rpc('fn_cambiar_fecha_cobro', { p_movimiento: id, p_fecha: fecha, p_motivo: motivo }));
    },
    /** Migración 275: recibo de cobranza con varias facturas del mismo cliente. */
    async registrarRecibo(d: ReciboEntrada) {
      return parsearReciboCreado(
        await leer(
          fin().rpc('fn_registrar_recibo', {
            p_datos: {
              fecha: d.fecha,
              cuenta_dinero_id: d.cuentaDineroId,
              observacion: d.observacion,
              facturas: d.facturas.map((f) => ({ factura_id: f.facturaId, monto: f.monto })),
              comprobante_ruta: d.comprobanteRuta ?? null,
              comprobante_nombre: d.comprobanteNombre ?? null,
            } as Json,
          }),
        ),
      );
    },
    /** Migración 279: adjunta o cambia el comprobante del recibo; devuelve el archivo anterior (para borrarlo). */
    async adjuntarComprobanteRecibo(id: number, ruta: string, nombre: string | null): Promise<string | null> {
      return leer(fin().rpc('fn_adjuntar_comprobante_recibo', { p_recibo: id, p_ruta: ruta, p_nombre: nombre }));
    },
    async anularRecibo(id: number, motivo: string) {
      await leer(fin().rpc('fn_anular_recibo', { p_recibo: id, p_motivo: motivo }));
    },
    async recibos(desde: string | null, hasta: string | null) {
      return parsearRecibos(await leer(fin().rpc('fn_recibos', { p_desde: desde, p_hasta: hasta })));
    },
    async importarCartola(c: ImportarCartolaEntrada) {
      return parsearImportacion(await leer(fin().rpc('fn_importar_cartola', { p_cuenta: c.cuentaId, p_filas: c.filas as Json })));
    },
    async conciliar(linea: number, movimiento: number) {
      await leer(fin().rpc('fn_conciliar', { p_linea: linea, p_movimiento: movimiento }));
    },
    // 29/12/2026: una línea del banco con un recibo de cobranza (el descuento del banco va a la cuenta que se elija)
    async recibosParaLinea(linea: number) {
      return parsearRecibosParaLinea(await leer(fin().rpc('fn_recibos_para_linea', { p_linea: linea })));
    },
    // 30/12/2026: el recibo puede haber entrado en más de un depósito (otras = las demás líneas)
    async conciliarConRecibo(linea: number, recibo: number, cuenta: number | null, otras: number[]) {
      await leer(fin().rpc('fn_conciliar_recibo_con_lineas', { p_recibo: recibo, p_lineas: [linea, ...otras], p_cuenta_descuento: cuenta }));
    },
    // 30/12/2026: lo que no está en la cartola de su banco, buscado en todos los bancos
    async sinCartola(cuenta: number) {
      return parsearSinCartola(await leer(fin().rpc('fn_movimientos_sin_cartola', { p_cuenta: cuenta })));
    },
    async cambiarBanco(items: CambioDeBanco[]) {
      await leer(fin().rpc('fn_cambiar_banco', { p_items: items as unknown as Json }));
    },
    // 31/12/2026: varias líneas del banco con varios pagos que suman lo mismo
    async conciliarVarios(cuenta: number, lineas: number[], movimientos: number[]) {
      await leer(fin().rpc('fn_conciliar_varios', { p_cuenta: cuenta, p_lineas: lineas, p_movimientos: movimientos }));
    },
    async desconciliar(linea: number) {
      await leer(fin().rpc('fn_desconciliar', { p_linea: linea }));
    },
    async ignorarLinea(linea: number, ignorar: boolean) {
      await leer(fin().rpc('fn_ignorar_linea', { p_linea: linea, p_ignorar: ignorar }));
    },
    async crearDesdeLinea(c: CrearDesdeLineaEntrada): Promise<number> {
      return leer(
        fin().rpc('fn_crear_desde_linea', {
          p_linea: c.lineaId,
          p_datos: {
            tipo: c.tipo,
            factura_id: c.facturaId,
            gasto_id: c.gastoId,
            cuenta_id: c.cuentaId,
            destino_id: c.destinoId,
            monto_destino: c.montoDestino,
            descripcion: c.descripcion,
          } as Json,
        }),
      );
    },
    // Migración 74
    async cuentasParaElegir() {
      return parsearCuentasElegibles(await leer(fin().rpc('fn_cuentas_para_elegir')));
    },
    async mayor(cuenta: number, desde: string, hasta: string, terceroTipo: string | null, terceroId: number | null) {
      return parsearMayor(
        await leer(fin().rpc('fn_mayor', { p_cuenta: cuenta, p_desde: desde, p_hasta: hasta, p_tercero_tipo: terceroTipo, p_tercero_id: terceroId })),
      );
    },
    async auxiliares(hasta: string | null) {
      return parsearAuxiliares(await leer(fin().rpc('fn_auxiliares', { p_hasta: hasta })));
    },
    async traza(origen: string, id: number) {
      return parsearTraza(await leer(fin().rpc('fn_traza', { p_origen: origen, p_id: id })));
    },
    async combustible() {
      return parsearCombustible(await leer(fin().rpc('fn_combustible_finanzas')));
    },
    async cargasPorFacturar(proveedor: number, gasto: number | null) {
      return parsearCargas(await leer(fin().rpc('fn_cargas_por_facturar', { p_proveedor: proveedor, p_gasto: gasto })));
    },
    async pendientes() {
      return parsearPendientes(await leer(fin().rpc('fn_pendientes_contables')));
    },
    async guardarMedioPago(m: MedioPagoEntrada): Promise<number> {
      return leer(
        fin().rpc('fn_guardar_medio_pago', {
          p_id: m.id,
          p_datos: { nombre: m.nombre, medio: m.medio, tipo: m.tipo, proveedor_id: m.proveedorId, cuenta_dinero_id: m.cuentaDineroId, activo: m.activo } as Json,
        }),
      );
    },
    /** Migración 366: bono y km de los choferes del mes sin liquidar (estimado; la base lo guarda 30 minutos). */
    async estimadoChoferes(): Promise<EstimadoChoferes> {
      return parsearEstimadoChoferes(await leer(fin().rpc('fn_estimado_choferes_mes', {})));
    },
    /** Migración 365: busca la carga de cada remito del listado de la estación (no guarda nada). */
    async cruzarRemitos(gasto: number, remitos: RenglonRemito[]): Promise<CruceRemitos> {
      return parsearCruceRemitos(await leer(fin().rpc('fn_cruzar_remitos', { p_gasto: gasto, p_remitos: remitos as unknown as Json })));
    },
    async vincularCargas(gasto: number, cargas: number[]): Promise<number> {
      return leer(fin().rpc('fn_vincular_cargas', { p_gasto: gasto, p_cargas: cargas }));
    },
    async recontabilizar() {
      return leer(fin().rpc('fn_recontabilizar_todo'));
    },
  };
};
