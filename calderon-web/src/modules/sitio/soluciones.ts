/**
 * Páginas por solución de la página pública (17/12/2026): irontrack.com.ar/soluciones/<slug>.
 * Pedido: «una página para cada necesidad (combustible, rutas, mantenimiento, choferes), como tiene WARA».
 * Reglas de tono de la página (15/12/2026): se habla del problema y no de las personas; las diferencias quedan con
 * responsable y acta y decide Gerencia; no se promete descontar nada; no se nombran marcas, modelos ni precios de
 * equipos; cada cifra dice de dónde sale (estas páginas no llevan cifras).
 * Todo lo que se describe ya existe en IronTrack (lo «nuevo» se marca con `nuevo`).
 */

export type IconoSolucion =
  | 'fuel'
  | 'route'
  | 'wrench'
  | 'users'
  | 'radio'
  | 'trending'
  | 'receipt'
  | 'gauge'
  | 'bell'
  | 'map'
  | 'clipboard'
  | 'calendar'
  | 'alert'
  | 'shield'
  | 'smartphone'
  | 'wallet'
  | 'plug'
  | 'send'
  | 'package'
  | 'sparkles'
  | 'moon';

export interface Solucion {
  slug: string;
  /** Nombre corto para menús y tarjetas. */
  nombre: string;
  icono: IconoSolucion;
  /** Una línea para la tarjeta de la portada y del índice. */
  resumen: string;
  titulo: string;
  bajada: string;
  /** Tres problemas, uno por tarjeta (sin hablar de personas). */
  problemas: readonly string[];
  /** Lo que hace IronTrack, en tarjetas. */
  funciones: readonly { titulo: string; texto: string; icono: IconoSolucion; nuevo?: boolean }[];
  /** Frase de cierre de la página. */
  cierre: string;
  /** Mensaje de WhatsApp del botón de esta página. */
  mensaje: string;
  /** Texto del botón principal. */
  boton: string;
}

export const SOLUCIONES: readonly Solucion[] = [
  {
    slug: 'combustible',
    nombre: 'Combustible',
    icono: 'fuel',
    resumen: 'Cada litro que se paga, comparado con lo que usó el motor.',
    titulo: 'Cada litro que pagás, comparado con lo que usó el motor',
    bajada:
      'IronTrack junta las cargas, los comprobantes de la estación y lo que mide el camión. Al cerrar cada viaje sabés cuántos litros se cargaron, cuántos usó el motor y si hay una diferencia.',
    problemas: [
      'Una carga anotada de apuro o con los litros mal copiados',
      'Un comprobante de la estación que nadie compara con el consumo',
      'Un ralentí largo que no se midió',
    ],
    funciones: [
      {
        titulo: 'Orden de carga antes de cargar',
        texto: 'Se pide desde la oficina o desde el teléfono del chofer, con cuántos litros hacen falta para llegar al destino.',
        icono: 'clipboard',
      },
      {
        titulo: 'Comprobante y foto del tablero',
        texto: 'El chofer sube el comprobante de la estación y la foto del tablero. El precio y los litros se controlan solos.',
        icono: 'receipt',
      },
      {
        titulo: 'Cierre de viaje litro por litro',
        texto: 'Lo cargado contra lo que usó el motor, viaje por viaje. Si hay diferencia, queda con responsable asignado y con acta, y decide Gerencia.',
        icono: 'gauge',
      },
      {
        titulo: 'Ralentí medido en cada viaje',
        texto: 'Cuántas horas estuvo el motor en marcha con el camión quieto y cuántos litros se fueron en eso.',
        icono: 'moon',
      },
      {
        titulo: 'Aviso si baja el tanque con el camión detenido',
        texto: 'Y si el sensor marca más combustible del que dice el sistema, avisa que falta registrar una carga.',
        icono: 'alert',
      },
      {
        titulo: 'Bomba propia de la base',
        texto: 'Lo que entra y sale del tanque de la base, con el precio promedio de lo que hay adentro.',
        icono: 'package',
      },
    ],
    cierre: 'Y al camión que rinde bien, el cierre lo respalda con números.',
    mensaje: 'Hola, tengo __ camiones y quiero ver cuánto combustible se me va en cada viaje.',
    boton: 'Quiero ver mi combustible',
  },
  {
    slug: 'rutas-y-alertas',
    nombre: 'Rutas y alertas',
    icono: 'route',
    resumen: 'La ruta de cada viaje en el teléfono del chofer y aviso en el momento si algo se sale de lo previsto.',
    titulo: 'La ruta de cada viaje, y un aviso en el momento si algo se sale de lo previsto',
    bajada:
      'La oficina arma la ruta, el chofer la sigue en su teléfono y el sistema mira el GPS mientras tanto. Si hay un desvío o una situación de riesgo, avisa enseguida a quien tiene que actuar.',
    problemas: [
      'Rutas que se pasan por mensaje y cambian en cada viaje',
      'Un desvío que se descubre al día siguiente, en el informe',
      'Alertas que llegan a todos y no atiende nadie',
    ],
    funciones: [
      {
        titulo: 'Rutas guardadas',
        texto: 'La ruta de cada línea se arma una vez, con los puntos donde el camión tiene que doblar, y queda para los próximos viajes.',
        icono: 'map',
      },
      {
        titulo: 'La ruta en el teléfono del chofer',
        texto: 'Se abre en Google Maps con las próximas paradas. Si el camión se aparta, «Continuar viaje» lo vuelve a encaminar.',
        icono: 'smartphone',
      },
      {
        titulo: 'Alerta de desvío que no se pierde',
        texto: 'Si el camión se sale de la ruta, el aviso se repite cada minuto hasta que alguien toca «Me encargo». Si nadie la toma, le llega también a Gerencia.',
        icono: 'bell',
      },
      {
        titulo: 'Horario de manejo y velocidad',
        texto: 'Aviso si se circula fuera del horario permitido o por encima de la velocidad máxima en las zonas de montaña.',
        icono: 'shield',
      },
      {
        titulo: 'Paradas seguras',
        texto: 'Lugares recomendados para parar en el camino, para que la parada no quede librada al azar.',
        icono: 'route',
      },
      {
        titulo: 'Tus clientes ven su carga',
        texto: 'Cada cliente puede entrar y ver dónde está su carga, sin llamar para preguntar.',
        icono: 'package',
      },
    ],
    cierre: 'El viaje sigue el plan, y cuando no, te enterás en el momento.',
    mensaje: 'Hola, tengo __ camiones y quiero ver cómo funcionan las rutas y las alertas de IronTrack.',
    boton: 'Quiero ver las alertas',
  },
  {
    slug: 'mantenimiento',
    nombre: 'Mantenimiento',
    icono: 'wrench',
    resumen: 'Órdenes de trabajo que se abren solas por kilómetros, horas, vencimientos o fallas del motor.',
    titulo: 'Mantenimiento que se programa solo, con los datos de cada camión',
    bajada:
      'IronTrack toma los kilómetros, las horas de motor y los vencimientos de cada equipo y abre la orden de trabajo cuando corresponde. El taller sabe qué hacer y Gerencia ve qué falta.',
    problemas: [
      'Un service que se pasó porque nadie miró el odómetro',
      'Una revisión técnica que vence con el camión en viaje',
      'Una luz en el tablero que se ve recién en el taller',
    ],
    funciones: [
      {
        titulo: 'Plan por kilómetros, horas o fecha',
        texto: 'Cada tarea se repite cada tantos kilómetros, horas de motor o días. Cuando se acerca, la orden de trabajo se abre sola.',
        icono: 'calendar',
      },
      {
        titulo: 'Vencimientos de cada equipo',
        texto: 'Revisión técnica, matafuego y los demás vencimientos de tractores y semis abren su orden antes de vencer.',
        icono: 'clipboard',
      },
      {
        titulo: 'Fallas del motor que abren una orden',
        texto: 'Cuando el GPS informa un código de falla del motor, se abre la orden de trabajo con el código y qué significa. Si el tablero marca luz roja, sale como urgente.',
        icono: 'alert',
        nuevo: true,
      },
      {
        titulo: 'Órdenes de trabajo en el teléfono',
        texto: 'El jefe de taller asigna, el mecánico la ve en su teléfono, la termina con lo que hizo y alguien la verifica.',
        icono: 'smartphone',
      },
      {
        titulo: 'Aviso cuando el camión está en la base',
        texto: 'Si un camión con órdenes pendientes llega a la base, el taller recibe el aviso para aprovechar la parada.',
        icono: 'bell',
      },
      {
        titulo: 'Repuestos y costo por camión',
        texto: 'Lo que se usó, lo que costó y quién lo hizo queda en la historia de cada equipo.',
        icono: 'package',
      },
    ],
    cierre: 'El camión para en el taller cuando lo decidís vos, no cuando se rompe.',
    mensaje: 'Hola, tengo __ camiones y quiero ver el módulo de mantenimiento de IronTrack.',
    boton: 'Quiero ver Mantenimiento',
  },
  {
    slug: 'choferes-y-liquidaciones',
    nombre: 'Choferes y liquidaciones',
    icono: 'users',
    resumen: 'El viaje, los gastos y la liquidación del chofer, desde su teléfono hasta el recibo.',
    titulo: 'El viaje del chofer, desde su teléfono hasta la liquidación',
    bajada:
      'El chofer tiene su viaje, su ruta y sus gastos en el teléfono. La oficina recibe todo ordenado y la liquidación se arma con los viajes que hizo.',
    problemas: [
      'Anticipos de viaje que se rinden semanas después',
      'Comprobantes en papel que se pierden en la cabina',
      'Liquidaciones armadas a mano, viaje por viaje',
    ],
    funciones: [
      {
        titulo: 'Mi viaje, en el teléfono',
        texto: 'La carga, la ruta, los documentos y la orden de combustible del viaje, en una sola pantalla.',
        icono: 'smartphone',
      },
      {
        titulo: 'Gastos y comprobantes con foto',
        texto: 'Cada gasto se carga en el momento, con la foto del comprobante y en la moneda en que se pagó.',
        icono: 'receipt',
      },
      {
        titulo: 'Pedidos de dinero y fondo del viaje',
        texto: 'El chofer pide desde el teléfono y ve cuánto le queda por rendir. La oficina aprueba y lo transfiere.',
        icono: 'wallet',
      },
      {
        titulo: 'Liquidación armada con los viajes',
        texto: 'Los viajes del período, los bonos y los valores que fija Gerencia entran solos. El borrador queda al día, listo para revisar y cerrar.',
        icono: 'clipboard',
      },
      {
        titulo: 'Cómo voy manejando',
        texto: 'Cada chofer ve su puntaje de manejo y en qué puede mejorar.',
        icono: 'gauge',
      },
      {
        titulo: 'Firmas y recibos',
        texto: 'Qué liquidaciones ya están firmadas, a la vista en la lista.',
        icono: 'shield',
      },
    ],
    cierre: 'Menos papeles para el chofer, menos planillas para la oficina.',
    mensaje: 'Hola, tengo __ camiones y quiero ver cómo funcionan los viajes y las liquidaciones de choferes en IronTrack.',
    boton: 'Quiero ver las liquidaciones',
  },
  {
    slug: 'gps-y-telemetria',
    nombre: 'GPS y telemetría',
    icono: 'radio',
    resumen: 'Con el GPS que ya tenés o con equipos de IronTrack Telematics.',
    titulo: 'Con el GPS que ya tenés, o con equipos de IronTrack Telematics',
    bajada:
      'IronTrack se conecta a tu plataforma de GPS o de telemetría, sea cual sea. Si necesitás equipos, IronTrack Telematics te los provee configurados y conectados desde el primer día.',
    problemas: [
      'Un sistema de GPS por un lado y la gestión por otro',
      'Datos del motor que nadie cruza con las cargas',
      'Equipos que hay que ir a revisar al camión',
    ],
    funciones: [
      {
        titulo: 'Se conecta a tu plataforma',
        texto: 'Si tu GPS o la telemetría de tu marca de camión tienen acceso por API, IronTrack los lee solo.',
        icono: 'plug',
      },
      {
        titulo: 'Equipos de IronTrack Telematics',
        texto: 'Te los proveemos, los dejamos configurados y los ves en la plataforma de IronTrack Telematics.',
        icono: 'radio',
      },
      {
        titulo: 'Cada unidad en el mapa',
        texto: 'Dónde está, si tiene el motor en marcha y cuándo reportó por última vez.',
        icono: 'map',
      },
      {
        titulo: 'Datos del motor',
        texto: 'Odómetro, combustible, RPM, temperatura y códigos de falla, según el equipo y el camión.',
        icono: 'gauge',
      },
      {
        titulo: 'Comandos desde la web',
        texto: 'Pedile al equipo su posición o su estado sin ir hasta el camión.',
        icono: 'send',
      },
      {
        titulo: 'El estándar de la industria',
        texto: 'Los datos salen en el mismo formato que usan los fabricantes de camiones, para conectarlos también con otros sistemas.',
        icono: 'plug',
      },
    ],
    cierre: 'Los equipos son una opción, nunca una condición: IronTrack trabaja con lo que ya tenés.',
    mensaje: 'Hola, tengo __ camiones y quiero conectar mi GPS a IronTrack (o equipos de IronTrack Telematics).',
    boton: 'Quiero conectar mi GPS',
  },
  {
    slug: 'rentabilidad',
    nombre: 'Rentabilidad y caja',
    icono: 'trending',
    resumen: 'Cuánto te deja cada viaje y qué conviene pagar primero.',
    titulo: 'Cuánto te deja cada viaje, y qué conviene pagar primero',
    bajada:
      'IronTrack arma la cuenta de cada viaje con lo que ya cargaste: el flete, el combustible, los peajes, el chofer y los costos fijos del camión. Y te muestra cómo viene la caja de las próximas semanas.',
    problemas: [
      'Fletes que no cubren su costo y nadie lo nota',
      'El resultado del mes, recién cuando cierra el estudio contable',
      'Pagos que se deciden mirando el saldo del banco de hoy',
    ],
    funciones: [
      {
        titulo: 'La cuenta de cada viaje',
        texto: 'Lo que cobraste menos lo que costó, viaje por viaje y cliente por cliente.',
        icono: 'trending',
      },
      {
        titulo: 'Cotizar con el costo real',
        texto: 'El precio para un flete nuevo sale de los costos reales de tu flota, con el margen que elijas.',
        icono: 'receipt',
      },
      {
        titulo: 'Tablero de operaciones',
        texto: 'Cuántas operaciones lleva el mes, cuántas faltan para cubrir los costos y cuál es la meta.',
        icono: 'gauge',
      },
      {
        titulo: 'Caja de las próximas semanas',
        texto: 'Lo que entra y lo que sale, y qué conviene pagar primero para no quedarte corto.',
        icono: 'wallet',
      },
      {
        titulo: 'Iris responde',
        texto: 'Preguntale «¿estamos ganando plata este mes?» y te muestra los números. Propone; la decisión es tuya.',
        icono: 'sparkles',
      },
    ],
    cierre: 'Cuando medís cada viaje, el mes lo manejás vos.',
    mensaje: 'Hola, tengo __ camiones y quiero ver cuánto me deja cada viaje.',
    boton: 'Quiero ver cuánto me deja',
  },
];

export function solucionPorSlug(slug: string): Solucion | undefined {
  return SOLUCIONES.find((s) => s.slug === slug);
}
