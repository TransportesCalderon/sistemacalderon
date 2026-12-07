/**
 * Página pública de IronTrack (irontrack.com.ar). Textos, capturas y datos de contacto en un solo lugar.
 * Las capturas son pantallas reales del sistema con datos de prueba (sin clientes, choferes ni patentes reales).
 */

/** Número de WhatsApp para pedir una demo: código de país + área + número, sin «+», espacios ni guiones. */
export const NUMERO_WHATSAPP = '5492615519683';

/** Dirección del sistema (sitio privado). */
export const URL_SISTEMA = 'https://app.irontrack.com.ar';

/** Dominios que muestran la página pública. */
export const HOSTS_SITIO = ['irontrack.com.ar', 'www.irontrack.com.ar'] as const;

export function linkWhatsapp(texto = 'Hola, quiero ver una demo de IronTrack.'): string {
  const numero = NUMERO_WHATSAPP.replace(/\D/g, '');
  return numero ? `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` : '#contacto';
}

export interface Funcion {
  titulo: string;
  texto: string;
  puntos: string[];
}

export const FUNCIONES: Funcion[] = [
  {
    titulo: 'Operaciones y pizarra',
    texto: 'Cada carga, del pedido del cliente a la factura, con su equipo, chofer y estado a la vista.',
    puntos: ['Pizarra de semis y tractores en tiempo real', 'Aduanas, cruces y entregas', 'Avisos de lo que falta para facturar'],
  },
  {
    titulo: 'Combustible bajo control',
    texto: 'Cada litro cargado, en la base o en ruta, conciliado contra la telemetría y la factura del proveedor.',
    puntos: ['Cierre de viaje a tanque lleno', 'Tarjetas de flota y remitos de estación', 'Faltantes imputados al chofer con acta'],
  },
  {
    titulo: 'Telemetría y seguridad',
    texto: 'Las lecturas del camión entran solas y se convierten en alertas que alguien resuelve.',
    puntos: ['Seguimiento de viajes y consumo', 'Horario de manejo y paradas seguras', 'Ranking de conducción por chofer'],
  },
  {
    titulo: 'Choferes',
    texto: 'Fondos de viaje, gastos con comprobante y liquidación del sueldo, sin planillas sueltas.',
    puntos: ['Pedido y rendición de fondos', 'Liquidación por tramo y por operación', 'Vista propia para el chofer en el teléfono'],
  },
  {
    titulo: 'Finanzas multimoneda',
    texto: 'Pesos argentinos, pesos chilenos y dólares en la misma contabilidad, con el tipo de cambio de cada día.',
    puntos: ['Cuentas corrientes de clientes y proveedores', 'Órdenes de pago y conciliación bancaria', 'Plan de caja y tablero financiero'],
  },
  {
    titulo: 'Ventas y rentabilidad',
    texto: 'Cotizá un viaje con tu costo real por km y mirá cuánto dejó cada operación cuando termina.',
    puntos: ['Cotizador por origen y destino', 'Margen por viaje, camión y chofer', 'Informes y estado de resultados'],
  },
];

export interface Pantalla {
  imagen: string;
  etiqueta: string;
  titulo: string;
  texto: string;
}

/** Capturas grandes, alternadas a izquierda y derecha. */
export const DESTACADAS: Pantalla[] = [
  {
    imagen: '/sitio/hoy.webp',
    etiqueta: 'Hoy',
    titulo: 'Cada uno ve lo que le toca hacer',
    texto:
      'Al entrar, el sistema arma la lista de pendientes de cada usuario según su puesto: operaciones sin precio, cierres de viaje vencidos, gastos por aprobar. Lo urgente va primero y nada queda en el olvido.',
  },
  {
    imagen: '/sitio/operaciones.webp',
    etiqueta: 'Operaciones',
    titulo: 'Todas las cargas, en una sola lista',
    texto:
      'Cliente, línea, equipo, chofer y próximo paso de cada operación. Los colores marcan lo que está trabado y el botón de cada fila lleva directo a lo que falta hacer.',
  },
  {
    imagen: '/sitio/pizarra.webp',
    etiqueta: 'Pizarra',
    titulo: 'La flota de un vistazo',
    texto:
      'Qué semis están disponibles, cargando, en viaje, en aduana o en taller. Pensada para tenerla abierta en la pantalla grande de la oficina.',
  },
  {
    imagen: '/sitio/tablero-financiero.webp',
    etiqueta: 'Finanzas',
    titulo: 'La plata, clara y al día',
    texto:
      'Bancos, cobros, deudas con proveedores, fondos de choferes y el resultado de cada mes, en pesos o en dólares. Además avisa qué documentos todavía no entraron a la contabilidad.',
  },
];

/** Capturas chicas de la galería. */
export const GALERIA: Pantalla[] = [
  {
    imagen: '/sitio/combustible.webp',
    etiqueta: 'Combustible',
    titulo: 'Cargas de combustible',
    texto: 'Cada carga con su camión, estación, litros y si fue corte de viaje.',
  },
  {
    imagen: '/sitio/viajes.webp',
    etiqueta: 'Viajes',
    titulo: 'Viajes de chofer',
    texto: 'Salida, llegada, operaciones, km y canon de cada viaje.',
  },
  {
    imagen: '/sitio/fondos-choferes.webp',
    etiqueta: 'Choferes',
    titulo: 'Fondos de choferes',
    texto: 'Saldo de cada chofer y gastos para aprobar con su comprobante.',
  },
  {
    imagen: '/sitio/cobros-pagos.webp',
    etiqueta: 'Cobranzas',
    titulo: 'Cobros y pagos',
    texto: 'Facturas por cobrar y por pagar, vencidas y por vencer, en cada moneda.',
  },
  {
    imagen: '/sitio/informes.webp',
    etiqueta: 'Informes',
    titulo: 'Estado de resultados',
    texto: 'Ingresos y costos de operación mes a mes, listo para bajar a Excel.',
  },
];

export const PASOS = [
  { titulo: 'Nos escribís', texto: 'Contanos cuántos camiones tenés y cómo trabajás hoy.' },
  { titulo: 'Te mostramos el sistema', texto: 'Una demo con tus rutas y tu forma de operar.' },
  { titulo: 'Cargamos tu flota', texto: 'Camiones, choferes, clientes y saldos iniciales: arrancás con todo listo.' },
];
