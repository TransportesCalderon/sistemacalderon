import type { TextoPdf } from '@/shared/lib/pdf-texto';

/**
 * Migración 443 · Bonos de sueldo del estudio contable en un solo PDF (una página por persona).
 * El navegador solo saca el texto de cada página y arma los renglones; leer los importes, encontrar al chofer y
 * comparar con las novedades lo hace la base (`fin.fn_bonos_cruzar`).
 */
export interface PaginaBono {
  pagina: number;
  texto: string;
}

/** Arma los renglones de cada página: los textos de la misma altura van juntos, de izquierda a derecha. */
export function paginasDeBonos(textos: readonly TextoPdf[]): PaginaBono[] {
  const porPagina = new Map<number, TextoPdf[]>();
  for (const t of textos) porPagina.set(t.pagina, [...(porPagina.get(t.pagina) ?? []), t]);
  return [...porPagina.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([pagina, ts]) => {
      const orden = [...ts].sort((a, b) => b.y - a.y || a.x - b.x);
      const renglones: TextoPdf[][] = [];
      for (const t of orden) {
        const ultimo = renglones[renglones.length - 1];
        // Misma altura (hasta 2,5 puntos de diferencia) = mismo renglón
        if (ultimo && Math.abs((ultimo[0]?.y ?? 0) - t.y) <= 2.5) ultimo.push(t);
        else renglones.push([t]);
      }
      const texto = renglones
        .map((r) =>
          r
            .sort((a, b) => a.x - b.x)
            .map((t) => t.texto.trim())
            .filter(Boolean)
            .join(' '),
        )
        .join('\n');
      return { pagina, texto };
    });
}

export type EstadoBono = 'coincide' | 'diferencia' | 'sin_liquidacion' | 'sin_chofer' | 'cerrada' | 'no_leido';
export interface FilaBono {
  pagina: number;
  estado: EstadoBono;
  nombre: string | null;
  rut: string | null;
  chofer: string | null;
  liquidacionId: number | null;
  numero: string | null;
  /** Ya tenía un bono cargado (se reemplaza si se carga de nuevo). */
  yaCargado: boolean;
  totalHaberes: number | null;
  /** Total imponible del bono, como viene en el papel (con la gratificación). */
  imponible: number | null;
  gratificacion: number | null;
  imponibleSinGratificacion: number | null;
  noImponible: number | null;
  liquido: number | null;
  novedadesImponible: number | null;
  novedadesNoImponible: number | null;
  difImponible: number | null;
  difNoImponible: number | null;
  /** Lo que Iris ve en este bono (frases armadas por la base). */
  iris: string[];
  /** Los importes para guardar en el paso 2 (null si no se pudo leer). */
  datos: DatosBono | null;
}
export interface DatosBono {
  imponible: number;
  noImponible: number;
  gratificacion: number;
  afp: number;
  salud: number;
  cesantia: number;
  impuesto: number;
  otrosDescuentos: number;
  /** Migración 469: de los otros descuentos, los que dicen «fondo» en el bono */
  fondoDescontado: number;
  liquido: number;
}
export interface CruceBonos {
  periodo: string | null;
  periodoTexto: string | null;
  filas: FilaBono[];
  /** Liquidaciones del período que no vinieron en el PDF. */
  faltanEnElPdf: string[];
  iris: string[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const numN = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const strN = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const ESTADOS: readonly EstadoBono[] = ['coincide', 'diferencia', 'sin_liquidacion', 'sin_chofer', 'cerrada', 'no_leido'];

export function parsearCruceBonos(raw: unknown): CruceBonos {
  const j = obj(raw);
  return {
    periodo: strN(j.periodo),
    periodoTexto: strN(j.periodo_texto),
    faltanEnElPdf: arr(j.faltan_en_el_pdf).map(String),
    iris: arr(j.iris).map(String),
    filas: arr(j.filas).map((x) => {
      const f = obj(x);
      const d = f.datos && typeof f.datos === 'object' ? obj(f.datos) : null;
      const estado = ESTADOS.includes(f.estado as EstadoBono) ? (f.estado as EstadoBono) : 'no_leido';
      return {
        pagina: Number(f.pagina),
        estado,
        nombre: strN(f.nombre),
        rut: strN(f.rut),
        chofer: strN(f.chofer),
        liquidacionId: numN(f.liquidacion_id),
        numero: strN(f.numero),
        yaCargado: f.ya_cargado === true,
        totalHaberes: numN(f.total_haberes),
        imponible: numN(f.imponible) ?? numN(d?.imponible),
        gratificacion: numN(f.gratificacion) ?? numN(d?.gratificacion),
        imponibleSinGratificacion: numN(f.imponible_sin_gratificacion),
        noImponible: numN(f.no_imponible),
        liquido: numN(f.liquido),
        novedadesImponible: numN(f.novedades_imponible),
        novedadesNoImponible: numN(f.novedades_no_imponible),
        difImponible: numN(f.dif_imponible),
        difNoImponible: numN(f.dif_no_imponible),
        iris: arr(f.iris).map(String),
        datos:
          d && numN(d.imponible) !== null && numN(d.liquido) !== null
            ? {
                imponible: Number(d.imponible),
                noImponible: Number(d.no_imponible ?? 0),
                gratificacion: Number(d.gratificacion ?? 0),
                afp: Number(d.afp ?? 0),
                salud: Number(d.salud ?? 0),
                cesantia: Number(d.cesantia ?? 0),
                impuesto: Number(d.impuesto ?? 0),
                otrosDescuentos: Number(d.otros_descuentos ?? 0),
                fondoDescontado: Number(d.fondo_descontado ?? 0),
                liquido: Number(d.liquido),
              }
            : null,
      };
    }),
  };
}

/** Se puede cargar al paso 2: se leyó, hay liquidación en borrador y es de un chofer del sistema. */
export const sePuedeCargar = (f: FilaBono) => (f.estado === 'coincide' || f.estado === 'diferencia') && f.liquidacionId !== null && f.datos !== null;
