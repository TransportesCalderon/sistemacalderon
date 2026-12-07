/**
 * Página pública de IronTrack (irontrack.com.ar): textos aprobados y datos de contacto.
 * El copy está congelado (documento «IronTrack · Página de ventas (diseño definitivo)»): no cambiarlo sin aprobación.
 * Las respuestas de Iris y la tarjeta del cierre de viaje son de ejemplo, con datos inventados.
 */

/** Número de WhatsApp para pedir una demo: código de país + área + número, sin «+», espacios ni guiones. */
export const NUMERO_WHATSAPP = '5492615519683';

/** Mensaje que abre WhatsApp en todos los botones. */
export const MENSAJE_WHATSAPP = 'Hola, tengo __ camiones y quiero saber dónde estoy perdiendo plata.';

/** Dirección del sistema (sitio privado). */
export const URL_SISTEMA = 'https://app.irontrack.com.ar';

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
      ' del mes pasado. Con 14 operaciones más cubrís los fijos; al ritmo de hoy llegás el día 24. El cliente que más te deja es Andina Frutas.',
  },
  {
    pregunta: '¿Qué pago primero esta semana?',
    antes: 'Primero sueldos del viernes (',
    clave: '$ 18 M',
    despues:
      '), después la cuota del leasing del 12. La deuda con la estación puede esperar a la cobranza del lunes. Con eso te quedan $ 6 M de colchón.',
  },
  {
    pregunta: '¿Cuánto combustible perdimos este mes?',
    antes: '',
    clave: '1.240 L',
    despues: ' sin explicar en 9 viajes. 3 choferes concentran el 70 %. Hay 4 cierres esperando tu decisión.',
  },
];

export const FRANJA = ['Sabé si ganás plata', 'Decidí qué pagar primero', 'Encontrá el combustible que se pierde'] as const;

export const HOY_CON_IRIS: readonly { hoy: string; conIris: string }[] = [
  {
    hoy: 'Llamás al administrativo, al encargado de combustible y al contador para saber cómo viene el mes',
    conIris: 'Le preguntás a Iris y te contesta en segundos',
  },
  { hoy: 'Te enterás del faltante de combustible cuando ya pasó un mes', conIris: 'Cada viaje se cierra litro por litro y te avisa' },
  {
    hoy: 'Los choferes piden plata por WhatsApp y nadie sabe cuánto deben rendir',
    conIris: 'Cada pedido llega con lo que generó y lo que rindió',
  },
  { hoy: 'El lunes no sabés qué pagar primero', conIris: 'Iris te dice el orden y por qué' },
];

export const CUENTA_COMBUSTIBLE: readonly { concepto: string; porCamion: string; flota: string; perdida?: boolean }[] = [
  { concepto: 'Kilómetros', porCamion: '10.000 km', flota: '200.000 km' },
  { concepto: 'Combustible consumido (a 35 L cada 100 km)', porCamion: '3.500 L', flota: '70.000 L' },
  { concepto: 'Si se pierde apenas el 5 %', porCamion: '175 L', flota: '3.500 L', perdida: true },
];

export const PREGUNTAS_IRIS: readonly { pregunta: string; respuesta: string }[] = [
  {
    pregunta: '¿Qué choferes me deben rendiciones?',
    respuesta: '5 choferes tienen plata de hace más de 7 días sin rendir: $ 2,3 M en total. Dos están en rojo.',
  },
  {
    pregunta: '¿Cuántos viajes necesito para cubrir los costos?',
    respuesta: 'Con fletes de 3.000 USD a Mar del Plata, 56 viajes al mes con 19 camiones: 3 por camión.',
  },
  {
    pregunta: '¿Me conviene este flete a 2.530 USD?',
    respuesta: 'Te deja 9 % de margen; tu objetivo es 30 %. Para llegar pedí 3.150 y no bajes de 2.900.',
  },
  {
    pregunta: '¿Qué cliente me deja más y cuál me debe?',
    respuesta: 'Andina Frutas te deja 24 % y paga a 30 días. Cuyo Bebidas te debe 4,8 M vencidos hace 7 días.',
  },
  {
    pregunta: '¿Mejoramos el consumo?',
    respuesta: 'La semana pasada 34,1 L/100 km, 2 % mejor que el promedio de las anteriores. El que más empeoró es el AE248TB.',
  },
  {
    pregunta: '¿Qué tengo que decidir hoy?',
    respuesta: 'Tres cosas: 2 cierres de viaje fuera de tolerancia, 1 pedido de dinero pasado del tope y 6 alertas sin responsable.',
  },
];

export const AVISO_MANANA =
  'Tres cosas: 2 cierres de viaje fuera de tolerancia, 1 pedido de dinero pasado del tope y 6 alertas sin responsable.';

export const CONTRA_GPS: readonly { enVezDe: string; haceBien: string; noHace: string; teQueda: string }[] = [
  {
    enVezDe: 'Un GPS',
    haceBien: 'Te muestra dónde está el camión',
    noHace: 'No sabe si el viaje dejó plata, ni cuánto se cargó, ni quién lo paga',
    teQueda:
      'Tu GPS sigue andando (hoy se conectan Renault y Trackerway; otras marcas, a confirmar en la demo). Ahora cada viaje tiene su resultado y su combustible cerrado',
  },
  {
    enVezDe: 'Una planilla de Excel',
    haceBien: 'Es flexible y gratis',
    noHace: 'Depende de una persona, llega tarde y nadie la cruza con el GPS ni con el banco',
    teQueda: 'Los números se arman solos con lo que ya pasa: cargas, viajes, cobros, pagos',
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
    noHace: 'Te deja mil alertas que nadie resuelve y no las conecta con la plata',
    teQueda: 'Cada alerta tiene un responsable, termina en un cierre de viaje y llega al resultado del mes',
  },
];

export const PASOS: readonly { titulo: string; texto: string }[] = [
  { titulo: 'Nos escribís', texto: 'Contanos cuántos camiones tenés y cómo trabajás hoy.' },
  { titulo: 'Te mostramos el sistema', texto: 'Una demo con tus rutas y tu forma de operar.' },
  { titulo: 'Cargamos tu flota', texto: 'Camiones, choferes, clientes y saldos iniciales: arrancás con todo listo.' },
];
