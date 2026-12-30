import { formatearFechaHora } from '@/shared/lib/fechas';
import { formatearNumero } from '@/shared/lib/numeros';
import type { ActaExtra } from '../../domain/acta.types';
import type { CierreViaje } from '../../domain/cierre.types';
import { BotonImprimir } from './boton-imprimir';

/** Cláusula CUARTO del contrato de los choferes, texto literal del contrato firmado (páginas 4 y 5). */
const CLAUSULAS: [string, string][] = [
  ['e)', 'Velar por los intereses del Empleador, procurando evitarle todo daño o perjuicio, sea en sus servicios, bienes y/o instalaciones.'],
  [
    'f)',
    'Proteger los recursos de la Empresa y/o mandante que sean puestos a su disposición, ya sea que éstos consistan en camiones, vehículos, equipamiento o herramientas, software, archivos y/o documentos.',
  ],
  ['k)', 'Antes de cada salida o partida revisar el estado mecánico y funcionamiento del vehículo a su cargo, tales como estado de frenos, luces, carga combustible (…).'],
  ['m)', 'Efectuar y preocuparse de la vigilancia del camión y su carga, en cada lugar que se encuentre estacionado, pernocte y durante la ruta.'],
];

export interface DatosAmonestacion {
  cierre: Pick<CierreViaje, 'numero' | 'salidaTs' | 'llegadaTs'>;
  camion: string;
  chofer: string;
  extra: Pick<ActaExtra, 'salida' | 'llegada' | 'km' | 'diferenciaL' | 'justificadosL' | 'toleranciaL'>;
  /** Lo que quedó sin justificar. */
  litros: number;
  zonaHoraria: string;
}

/**
 * 30/12/2026 · Carta de amonestación por extravío de combustible, con el formato de las cartas de la empresa. Describe lo
 * medido (la diferencia del cierre), sin afirmar qué pasó con el combustible, y no habla del descuento. El texto se puede
 * corregir en la pantalla antes de imprimir; lo corregido no se guarda.
 */
export function CartaAmonestacion({ cierre, camion, chofer, extra: x, litros, zonaHoraria }: DatosAmonestacion) {
  const hoy = new Intl.DateTimeFormat('es-CL', { dateStyle: 'long', timeZone: zonaHoraria }).format(new Date());
  const fecha = (v: string | null) => formatearFechaHora(v, zonaHoraria);
  const L = (v: number) => `${formatearNumero(v, 1)} litros`;
  const lugar = (e: string | null) => (e ? `, ${e}` : '');
  const filas: [string, string][] = [
    ['Cierre de viaje', cierre.numero],
    ['Camión', camion],
    ['Salida', `${fecha(x.salida.fecha ?? cierre.salidaTs)}${lugar(x.salida.estacion)}`],
    ['Llegada', `${fecha(x.llegada.fecha ?? cierre.llegadaTs)}${lugar(x.llegada.estacion)}`],
    ...(x.km === null ? [] : [['Recorrido', `${formatearNumero(x.km, 0)} km`] as [string, string]]),
    ...(x.diferenciaL === null ? [] : [['Diferencia medida', L(x.diferenciaL)] as [string, string]]),
    ...((x.justificadosL ?? 0) > 0 ? [['Litros justificados', L(x.justificadosL ?? 0)] as [string, string]] : []),
    ...((x.toleranciaL ?? 0) > 0 ? [['Tolerancia', L(x.toleranciaL ?? 0)] as [string, string]] : []),
    ['Sin justificar', L(litros)],
  ];

  return (
    <div className="mx-auto max-w-[190mm] bg-white p-6 text-[12.5px] leading-snug text-black print:max-w-none print:p-0" style={{ page: 'carta' }}>
      <style>{'@page carta { size: A4; margin: 18mm 20mm; } @media print { body { background: white; } }'}</style>

      <div className="mb-6 space-y-2 rounded border border-amber-500 bg-amber-50 p-3 text-sm print:hidden">
        <div className="flex items-center justify-between gap-4">
          <p className="font-medium">Antes de imprimir</p>
          <BotonImprimir />
        </div>
        <ul className="list-inside list-disc space-y-0.5 text-neutral-700">
          <li>Se imprime la carta y, en otra hoja, el acta del cierre.</li>
          <li>Controlá que el contrato firmado por este chofer tenga estas mismas cláusulas: hay contratos con otro texto.</li>
          <li>Escribí el nombre de quien firma por la empresa.</li>
          <li>Podés tocar el texto y corregirlo. Los cambios salen impresos, pero no se guardan.</li>
        </ul>
      </div>

      <article contentEditable suppressContentEditableWarning spellCheck={false} className="space-y-3 outline-none">
        <p className="text-right">Santiago, {hoy}</p>
        <div>
          <p>Señor(a):</p>
          <p className="font-bold">{chofer}</p>
          <p>PRESENTE</p>
        </div>
        <p className="font-bold">REF.: AMONESTACIÓN POR EXTRAVÍO DE COMBUSTIBLE</p>
        <p>De nuestra consideración:</p>
        <p className="text-justify">
          Por medio de la presente, la empresa <b>TRANSPORTES CALDERÓN LTDA.</b> le comunica una amonestación escrita, debido a que en el cierre del viaje que se
          indica se constató una diferencia de <b>{L(litros)}</b> entre el combustible cargado en el camión a su cargo y el consumido por el motor, sin que se haya
          justificado su destino:
        </p>
        <table className="w-full border-collapse">
          <tbody>
            {filas.map(([k, v], i) => (
              <tr key={k} className={i === filas.length - 1 ? 'font-bold' : undefined}>
                <td className="w-[42mm] border border-neutral-400 px-2 py-0.5">{k}</td>
                <td className="border border-neutral-400 px-2 py-0.5">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-justify">El detalle de la medición consta en el acta de cierre {cierre.numero}, que se acompaña.</p>
        <p>
          Se le recuerdan las obligaciones de su contrato de trabajo, <b>cláusula CUARTO</b> (páginas 4 y 5):
        </p>
        <div className="space-y-1 pl-6 text-[11.5px] italic">
          {CLAUSULAS.map(([letra, texto]) => (
            <p key={letra} className="text-justify">
              {letra} {texto}
            </p>
          ))}
        </div>
        <p className="text-justify">
          En consecuencia, se le pide el estricto cumplimiento de estas obligaciones, controlar el combustible del camión a su cargo e informar de inmediato a la
          empresa cualquier diferencia, pérdida o desperfecto que detecte.
        </p>
        <p className="text-justify">
          Se deja constancia de que, ante la reiteración de este tipo de situaciones, la empresa podrá adoptar las medidas que correspondan conforme al contrato, al
          reglamento interno y a la normativa laboral vigente.
        </p>
        <p className="text-justify">Usted puede presentar por escrito los descargos o antecedentes que estime pertinentes.</p>
        <p>Sin otro particular, atentamente,</p>
        <div className="grid grid-cols-2 gap-12 pt-14 text-center break-inside-avoid">
          <div className="border-t border-black pt-1">
            <p>(nombre de quien firma)</p>
            <p>p.p. Transportes Calderón Limitada</p>
          </div>
          <div className="border-t border-black pt-1">
            <p>{chofer}</p>
            <p>Recibí copia. Fecha: ____ / ____ / ______</p>
          </div>
        </div>
        <p className="pt-2 text-[11px]">CC. Inspección del Trabajo</p>
      </article>
    </div>
  );
}
