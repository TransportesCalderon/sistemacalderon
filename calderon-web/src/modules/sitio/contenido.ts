/**
 * Página pública de IronTrack (irontrack.com.ar): textos aprobados y datos de contacto.
 * El copy está congelado (documento «IronTrack · Página de ventas (diseño definitivo)»): no cambiarlo sin aprobación.
 * 15/12/2026 · Revisión de tono aprobada («que venda, pero que no ofenda»): se habla del problema y no de las personas
 * (camiones y rendiciones, no choferes), los botones van en positivo y los ejemplos de margen cierran con el 30 % sobre el precio.
 * Las respuestas de Iris y la tarjeta del cierre de viaje son de ejemplo, con datos inventados.
 */

/** Número de WhatsApp para pedir una demo: código de país + área + número, sin «+», espacios ni guiones. */
export const NUMERO_WHATSAPP = '5492615519683';

/** Mensaje que abre WhatsApp en todos los botones. */
export const MENSAJE_WHATSAPP = 'Hola, tengo __ camiones y quiero ver cuánto me deja cada viaje.';

/** Dirección del sistema (sitio privado). */
export const URL_SISTEMA = 'https://app.irontrack.com.ar';

/** Plataforma de IronTrack Telematics (equipos GPS y telemática). */
export const URL_TELEMATICS = 'https://telematics.irontrack.com.ar';

/** Mensaje de WhatsApp de los botones de IronTrack Telematics. */
export const MENSAJE_TELEMATICS = 'Hola, quiero equipos de GPS y telemática de IronTrack Telematics para __ camiones.';

/** Dominios que muestran la página pública. */
export const HOSTS_SITIO = ['irontrack.com.ar', 'www.irontrack.com.ar'] as const;

export function linkWhatsapp(texto = MENSAJE_WHATSAPP): string {
  const numero = NUMERO_WHATSAPP.replace(/\D/g, '');
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

/** Conversaciones del teléfono de la portada. `clave` es la parte de la respuesta que se resalta. */
export interface Conversacion {
  pregunta: string;
  antes: string;
  clave: string;
  despues: string;
}

export const CONVERSACIONES: readonly Conversacion[] = [
  {
    pregunta: '¿Estamos ganando plata este mes?',
    antes: 'Vas ',
    clave: '8 % abajo',
    despues:
      ' del mes pasado. Te faltan 14 operaciones para cubrir los costos fijos; al ritmo actual llegás el día 24. El cliente que más te deja es Andina Frutas.',
  },
  {
    pregunta: '¿Qué pago primero esta semana?',
    antes: 'Primero, los sueldos del viernes (',
    clave: '$ 18 millones',
    despues:
      '). Después, la cuota del leasing del 12. La factura de la estación vence el martes y se paga con la cobranza del lunes. Así te quedan $ 6 millones de margen.',
  },
  {
    pregunta: '¿Cuánto combustible perdimos este mes?',
    antes: '',
    clave: '1.240 L',
    despues: ' sin explicar en 9 viajes. 3 camiones concentran el 70 %. Hay 4 cierres esperando tu decisión.',
  },
];

export const FRANJA = ['Saber si ganás plata', 'Decidir qué pagar primero', 'Encontrar el combustible que se pierde'] as const;

export const HOY_CON_IRIS: readonly { hoy: string; conIris: string }[] = [
  {
    hoy: 'Llamás a administración, a combustible y al contador para saber cómo viene el mes',
    conIris: 'Le preguntás a Iris y te contesta en segundos',
  },
  {
    hoy: 'Te enterás de una diferencia de combustible un mes después',
    conIris: 'Cada viaje se cierra litro por litro y, si falta combustible, te enterás esa semana',
  },
  {
    hoy: 'Los pedidos de plata llegan por WhatsApp, sin el saldo a la vista',
    conIris: 'Cada pedido llega con lo que generó y lo que rindió',
  },
  { hoy: 'El lunes, ordenar los pagos te lleva media mañana', conIris: 'Iris te propone en qué orden pagar y por qué' },
];

export const CUENTA_COMBUSTIBLE: readonly { concepto: string; porCamion: string; flota: string; perdida?: boolean }[] = [
  { concepto: 'Kilómetros', porCamion: '10.000 km', flota: '200.000 km' },
  { concepto: 'Combustible consumido (a 35 L cada 100 km)', porCamion: '3.500 L', flota: '70.000 L' },
  { concepto: 'Si se pierde apenas el 5 %', porCamion: '175 L', flota: '3.500 L', perdida: true },
];

export const PREGUNTAS_IRIS: readonly { pregunta: string; respuesta: string }[] = [
  {
    pregunta: '¿Qué rendiciones están pendientes?',
    respuesta: 'Hay 5 rendiciones abiertas de más de 7 días: $ 2,3 millones en total. Dos pasaron el plazo.',
  },
  {
    pregunta: '¿Cuántos viajes necesito para cubrir los costos?',
    respuesta: 'Con fletes de 3.000 USD a Santiago, necesitás 56 viajes al mes: 3 por camión con tus 19 camiones.',
  },
  {
    pregunta: '¿Me conviene este flete a 2.530 USD?',
    respuesta: 'Te deja un 13 % de margen y tu objetivo es 30 %. Para llegar, cotizá 3.150 USD. Por debajo de 2.900 USD no te conviene.',
  },
  {
    pregunta: '¿Qué cliente me deja más y cuál me debe?',
    respuesta: 'Andina Frutas te deja 24 % y paga a 30 días. Cuyo Bebidas te debe $ 4,8 millones vencidos hace 7 días.',
  },
  {
    pregunta: '¿Mejoramos el consumo?',
    respuesta: 'La semana pasada fue de 34,1 L cada 100 km, un 2 % mejor que el promedio de las anteriores. El camión que más empeoró es el AE248TB.',
  },
  {
    pregunta: '¿Qué tengo que decidir hoy?',
    respuesta: 'Tres cosas: 2 cierres de viaje fuera de tolerancia, 1 pedido de dinero pasado del tope y 6 alertas por resolver.',
  },
];

export const AVISO_MANANA =
  'Tres cosas: 2 cierres de viaje fuera de tolerancia, 1 pedido de dinero pasado del tope y 6 alertas por resolver.';

export const CONTRA_GPS: readonly { enVezDe: string; haceBien: string; noHace: string; teQueda: string }[] = [
  {
    enVezDe: 'Un GPS',
    haceBien: 'Te muestra dónde está el camión',
    noHace: 'No sabe si el viaje dejó plata, cuánto combustible se cargó ni quién responde por una diferencia',
    teQueda: 'Tu GPS sigue funcionando y se conecta a IronTrack, sea cual sea la plataforma. Ahora cada viaje tiene su resultado y su combustible cerrado',
  },
  {
    enVezDe: 'Una planilla de Excel',
    haceBien: 'Es flexible y gratis',
    noHace: 'Se arma a mano y no se cruza sola con el GPS ni con el banco',
    teQueda: 'Los números salen solos de lo que ya registrás: cargas, viajes, cobros y pagos',
  },
  {
    enVezDe: 'Un ERP tradicional',
    haceBien: 'Ordena la contabilidad',
    noHace: 'Está hecho para cualquier empresa, no para viajes, choferes y combustible. Te da reportes, no respuestas',
    teQueda: 'Pensado para transporte. Y en vez de un reporte, una respuesta',
  },
  {
    enVezDe: 'Un sistema de telemetría',
    haceBien: 'Mide consumo, velocidad y conducción',
    noHace: 'Mide muy bien; falta conectar cada alerta con un responsable y con la plata',
    teQueda: 'Tu telemetría se conecta a IronTrack: cada alerta tiene un responsable, termina en un cierre de viaje y llega al resultado del mes',
  },
];

/**
 * 16/12/2026 · IronTrack Telematics (venta de GPS y equipos de telemática), presentado como complemento del sistema.
 * Regla: IronTrack se conecta con todo tipo de plataformas; los equipos propios son una opción, nunca una condición.
 */
export const TELEMATICA_TITULO = 'Con el GPS que ya tenés, o con el nuestro';
export const TELEMATICA_BAJADA =
  'IronTrack se conecta con todo tipo de plataformas de GPS y telemetría. Y si necesitás equipos, IronTrack Telematics te los provee, listos para trabajar con el sistema.';

export const TELEMATICA_OPCIONES: readonly { etiqueta: string; titulo: string; texto: string }[] = [
  {
    etiqueta: 'Si ya tenés GPS o telemetría',
    titulo: 'Lo conectamos',
    texto: 'Seguís con tu proveedor y tus equipos. IronTrack toma lo que ya miden y lo cruza con viajes, cargas y plata.',
  },
  {
    etiqueta: 'Si necesitás equipos',
    titulo: 'IronTrack Telematics',
    texto: 'GPS y equipos de telemática para tu flota, conectados con el sistema desde el primer día. Un solo proveedor para los equipos y para la gestión.',
  },
];

export const PASOS: readonly { titulo: string; texto: string }[] = [
  { titulo: 'Nos escribís', texto: 'Contanos cuántos camiones tenés y cómo trabajás hoy.' },
  { titulo: 'Te mostramos el sistema', texto: 'Una demo con tus rutas y tu forma de operar.' },
  {
    titulo: 'Conectamos tu flota',
    texto: 'Conectamos tu GPS o sumamos equipos de IronTrack Telematics, y cargamos camiones, choferes, clientes y saldos: arrancás con todo listo.',
  },
];

/** Sección «Un día en una transportista usando IronTrack» (aprobada). Las imágenes de cada momento están en un-dia.tsx. */
export interface MomentoDia {
  hora: string;
  quien: string;
  texto: string;
}

export const DIA_TITULO = 'Un día con IronTrack en una empresa de transporte';
export const DIA_BAJADA = 'Un viaje de Mendoza a San Antonio, Chile. Del chofer a Gerencia, en un solo día.';
export const DIA_CIERRE = 'Un día. Ninguna planilla. Ninguna llamada para preguntar.';

export const DIA: readonly MomentoDia[] = [
  {
    hora: '6:40',
    quien: 'Martín, el chofer',
    texto:
      'Abre el teléfono antes de arrancar. Ya tiene su viaje a San Antonio, la carga de Andina Frutas y cuántos litros cargar para cruzar la cordillera.',
  },
  {
    hora: '7:35',
    quien: 'Gerencia',
    texto:
      'Antes del primer café, Iris le manda lo que tiene que decidir hoy: dos cierres fuera de tolerancia y un pedido de dinero pasado del tope.',
  },
  {
    hora: '8:10',
    quien: 'Martín, en la estación',
    texto: 'Carga 480 litros en Uspallata y le saca una foto al ticket. Cuando la estación manda su comprobante, el sistema lo compara solo con esa carga.',
  },
  {
    hora: '9:30',
    quien: 'Martín, en la aduana',
    texto:
      'Paga un trámite con la plata del viaje y sube la foto del comprobante. Administración lo aprueba desde la oficina, sin papeles que viajen.',
  },
  {
    hora: '11:00',
    quien: 'La oficina',
    texto: 'Martín pide plata para el regreso. El pedido llega con lo que ya generó y lo que rindió: se aprueba en el momento.',
  },
  {
    hora: '13:20',
    quien: 'El cliente',
    texto: 'Andina Frutas mira dónde va su carga sin llamar a nadie: ya cruzó el paso y llega a San Antonio a las 16.',
  },
  {
    hora: '16:10',
    quien: 'La entrega',
    texto: 'La carga llega. El flete queda listo para facturar en dólares, y el cobro ya figura en la caja prevista para la semana que viene.',
  },
  {
    hora: '18:00',
    quien: 'El cierre',
    texto:
      'Otro camión vuelve a la base y su viaje se cierra litro por litro: lo que se cargó contra lo que consumió el motor. Si hay una diferencia, queda registrada con un responsable y un acta, y Gerencia decide.',
  },
  {
    hora: '19:30',
    quien: 'Gerencia',
    texto:
      'Le pregunta a Iris si le conviene un flete a Asunción a 2.800 dólares. Iris hace la cuenta con los costos reales y le muestra cuánto cotizar para ganar el 30 %. Gerencia decide antes de cenar.',
  },
];

/** Sección «IronTrack Telematics» (16/12/2026): promoción de los equipos y la plataforma propia. */
export const TELEMATICS_SECCION = {
  etiqueta: 'Nuevo · IronTrack Telematics',
  titulo: 'GPS y telemática para tu flota, conectados con IronTrack desde el primer día',
  bajada:
    'Te proveemos los equipos, los dejamos configurados y los ves en la plataforma de IronTrack Telematics. Lo que miden entra solo a IronTrack, sin planillas ni integraciones a mano.',
  aviso: 'IronTrack Telematics ya disponible: GPS y telemática para tu flota',
} as const;

export const TELEMATICS_BENEFICIOS: readonly { titulo: string; texto: string }[] = [
  { titulo: 'Cada unidad en el mapa', texto: 'Dónde está, si tiene el motor en marcha y cuándo reportó por última vez.' },
  { titulo: 'Datos del motor', texto: 'Odómetro, combustible, RPM y temperatura, según el equipo y el camión.' },
  { titulo: 'Comandos desde la web', texto: 'Pedile al equipo su posición o su estado sin ir hasta el camión.' },
  {
    titulo: 'Conectado con tu gestión',
    texto: 'Viajes, cargas y consumo se cruzan solos en IronTrack. Y como usa el estándar de la industria, también se conecta con otros sistemas.',
  },
];
