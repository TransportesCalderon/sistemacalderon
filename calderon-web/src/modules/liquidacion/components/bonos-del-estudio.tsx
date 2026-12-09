'use client';

import { useRef, useState } from 'react';
import { CircleCheck, FileUp, LoaderCircle, TriangleAlert, Upload } from 'lucide-react';
import { Chip, type Tono } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { idAleatorio } from '@/shared/lib/archivo';
import { cn } from '@/shared/lib/cn';
import { textosPdf } from '@/shared/lib/pdf-texto';
import { browserDb } from '@/shared/supabase/browser';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, TARJETA } from '@/shared/ui/clases';
import { paginasDeBonos, sePuedeCargar, type CruceBonos, type EstadoBono, type FilaBono, type PaginaBono } from '../domain/bonos-pdf';
import { clp } from '../domain/legal.types';
import { useGuardarBonoColaboradores } from '../queries/hooks';
import { liquidacionRepository } from '../repositories/liquidacion.repository';

const BUCKET = 'documentos-rrhh';
const ESTADO: Record<EstadoBono, { texto: string; tono: Tono }> = {
  coincide: { texto: 'Coincide', tono: 'exito' },
  diferencia: { texto: 'Con diferencia', tono: 'alerta' },
  sin_liquidacion: { texto: 'Sin liquidación', tono: 'neutro' },
  sin_chofer: { texto: 'No es chofer del sistema', tono: 'neutro' },
  cerrada: { texto: 'Liquidación cerrada', tono: 'neutro' },
  no_leido: { texto: 'No se pudo leer', tono: 'error' },
};
/** De qué archivo y qué hoja salió cada página (se puede subir un PDF con todos o varios de a uno). */
interface Origen {
  archivo: File;
  hoja: number;
}

/**
 * Migración 443 · Los bonos de sueldo que manda el estudio contable, de a uno o todos en un solo PDF.
 * Iris lee cada hoja, encuentra al chofer y compara, antes de los descuentos, lo que declara el bono con las novedades
 * del sistema. Lo que coincide se carga al paso 2 de cada liquidación, con su hoja del PDF adjunta.
 */
export function BonosDelEstudio({ onCargados }: { onCargados: () => void }) {
  const puede = useCan('liquidacion.liquidaciones:editar');
  const input = useRef<HTMLInputElement>(null);
  const guardar = useGuardarBonoColaboradores();
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cruce, setCruce] = useState<CruceBonos | null>(null);
  const [paginas, setPaginas] = useState<PaginaBono[]>([]);
  const [origenes, setOrigenes] = useState<Map<number, Origen>>(new Map());
  const [cargando, setCargando] = useState<{ hechas: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<{ pagina: number; ok: boolean; texto: string }[]>([]);

  const cruzar = async (ps: PaginaBono[]) => setCruce(await liquidacionRepository(browserDb()).cruzarBonos(ps));

  const leer = async (archivos: File[]) => {
    setError(null);
    setResultado([]);
    setCruce(null);
    setLeyendo(true);
    try {
      const todas: PaginaBono[] = [];
      const de = new Map<number, Origen>();
      for (const archivo of archivos) {
        const hojas = paginasDeBonos(await textosPdf(archivo));
        if (hojas.length === 0) throw new Error(`«${archivo.name}» no tiene texto para leer: parece escaneado (una foto). Ese bono cargalo a mano en el paso 2 del chofer.`);
        for (const h of hojas) {
          const n = todas.length + 1;
          todas.push({ pagina: n, texto: h.texto });
          de.set(n, { archivo, hoja: h.pagina });
        }
      }
      setPaginas(todas);
      setOrigenes(de);
      await cruzar(todas);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el PDF.');
    } finally {
      setLeyendo(false);
    }
  };

  /** La hoja de ese bono como un PDF aparte (para que cada liquidación tenga solo el suyo). */
  const hojaSuelta = async (o: Origen): Promise<Blob> => {
    const { PDFDocument } = await import('pdf-lib');
    const original = await PDFDocument.load(await o.archivo.arrayBuffer());
    const nuevo = await PDFDocument.create();
    const [hoja] = await nuevo.copyPages(original, [o.hoja - 1]);
    if (!hoja) throw new Error('No se encontró la hoja en el PDF');
    nuevo.addPage(hoja);
    return new Blob([(await nuevo.save()) as BlobPart], { type: 'application/pdf' });
  };

  const cargar = async (filas: FilaBono[]) => {
    setError(null);
    const hechos: { pagina: number; ok: boolean; texto: string }[] = [];
    setCargando({ hechas: 0, total: filas.length });
    for (const [i, f] of filas.entries()) {
      const quien = f.chofer ?? f.nombre ?? `hoja ${f.pagina}`;
      try {
        const o = origenes.get(f.pagina);
        if (!o || !f.datos || f.liquidacionId === null) throw new Error('Falta la hoja o la liquidación');
        const ruta = `liquidaciones/${f.liquidacionId}/bono-${idAleatorio()}.pdf`;
        const subida = await browserDb().storage.from(BUCKET).upload(ruta, await hojaSuelta(o), { contentType: 'application/pdf', upsert: false });
        if (subida.error) throw new Error(`No se pudo subir la hoja del PDF: ${subida.error.message}`);
        const r = await guardar.mutateAsync({ id: f.liquidacionId, ...f.datos, aporteEmpleador: null, pdfRuta: ruta });
        if (!r.ok) throw new Error(r.error.mensaje);
        hechos.push({ pagina: f.pagina, ok: true, texto: `${quien}: cargado` });
      } catch (e) {
        hechos.push({ pagina: f.pagina, ok: false, texto: `${quien}: ${e instanceof Error ? e.message : 'no se pudo cargar'}` });
      }
      setCargando({ hechas: i + 1, total: filas.length });
    }
    setCargando(null);
    setResultado(hechos);
    onCargados();
    try {
      await cruzar(paginas);
    } catch {
      // el resultado de la carga ya quedó a la vista
    }
  };

  const filas = cruce?.filas ?? [];
  const coinciden = filas.filter((f) => f.estado === 'coincide' && sePuedeCargar(f));
  const ocupado = leyendo || cargando !== null;

  return (
    <section className={cn(TARJETA, 'space-y-3 p-4')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-tinta">Bonos de sueldo del estudio (PDF)</h2>
          <p className="text-sm text-tinta-suave">
            Subí el PDF que manda el estudio, con todos los bonos juntos o de a uno. Iris lee cada hoja, busca al chofer y compara, antes de los descuentos,
            lo que declara el bono con lo cargado en el sistema.
          </p>
        </div>
        <input
          ref={input}
          type="file"
          accept="application/pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            const fs = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (fs.length > 0) void leer(fs);
          }}
        />
        <button type="button" className={BOTON_SECUNDARIO} disabled={ocupado} onClick={() => input.current?.click()}>
          {leyendo ? <LoaderCircle className="size-4 animate-spin" /> : <FileUp className="size-4" />} {leyendo ? 'Iris está leyendo…' : cruce ? 'Subir otro PDF' : 'Subir el PDF de los bonos'}
        </button>
      </div>
      {error && <p className="text-sm text-error">{error}</p>}

      {cruce && (
        <>
          <div className="space-y-1 rounded-md bg-marca-suave p-3 text-sm text-tinta">
            <p className="font-medium">Lo que ve Iris</p>
            {cruce.iris.map((t) => (
              <p key={t}>{t}</p>
            ))}
            {cruce.faltanEnElPdf.length > 0 && <p className="text-tinta-suave">No vinieron: {cruce.faltanEnElPdf.join(' · ')}.</p>}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-y border-borde bg-fondo text-left text-xs uppercase text-tinta-suave">
                <tr>
                  <th className="px-3 py-2 font-semibold">Hoja</th>
                  <th className="px-3 py-2 font-semibold">Persona</th>
                  <th className="px-3 py-2 text-right font-semibold">Imponible sin gratificación</th>
                  <th className="px-3 py-2 text-right font-semibold">No imponible</th>
                  <th className="px-3 py-2 text-right font-semibold">Total haberes</th>
                  <th className="px-3 py-2 font-semibold">Estado</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {filas.map((f) => (
                  <FilaVista key={f.pagina} f={f} puede={puede && !ocupado} onCargar={() => void cargar([f])} />
                ))}
              </tbody>
            </table>
          </div>

          {puede && coinciden.length > 0 && (
            <button type="button" className={BOTON_PRIMARIO} disabled={ocupado} onClick={() => void cargar(coinciden)}>
              {cargando ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}{' '}
              {cargando ? `Cargando ${cargando.hechas} de ${cargando.total}…` : `Cargar ${coinciden.length === 1 ? 'el que coincide' : `los ${coinciden.length} que coinciden`}`}
            </button>
          )}
          {resultado.length > 0 && (
            <ul className="space-y-0.5 text-sm">
              {resultado.map((r) => (
                <li key={r.pagina} className={cn('flex items-center gap-1.5', r.ok ? 'text-exito' : 'text-error')}>
                  {r.ok ? <CircleCheck className="size-4" /> : <TriangleAlert className="size-4" />} {r.texto}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/** «553.553» y, si el sistema dice otra cosa, debajo «sistema 500.000 · 53.553 de más». */
function Comparado({ bono, sistema, dif }: { bono: number | null; sistema: number | null; dif: number | null }) {
  return (
    <td className="px-3 py-2 text-right align-top tabular-nums">
      {bono === null ? '—' : clp(bono)}
      {sistema !== null && dif !== null && dif !== 0 && (
        <span className="block text-xs text-alerta">
          sistema {clp(sistema)} · {clp(Math.abs(dif))} de {dif > 0 ? 'más' : 'menos'}
        </span>
      )}
    </td>
  );
}

function FilaVista({ f, puede, onCargar }: { f: FilaBono; puede: boolean; onCargar: () => void }) {
  const e = ESTADO[f.estado];
  return (
    <>
      <tr>
        <td className="px-3 py-2 align-top tabular-nums text-tinta-suave">{f.pagina}</td>
        <td className="px-3 py-2 align-top">
          <span className="font-medium text-tinta">{f.chofer ?? f.nombre ?? '—'}</span>
          <span className="block text-xs text-tinta-suave">
            {f.rut}
            {f.numero && ` · ${f.numero}`}
          </span>
        </td>
        <Comparado bono={f.imponibleSinGratificacion} sistema={f.novedadesImponible} dif={f.difImponible} />
        <Comparado bono={f.noImponible} sistema={f.novedadesNoImponible} dif={f.difNoImponible} />
        <td className="px-3 py-2 text-right align-top tabular-nums">{f.totalHaberes === null ? '—' : clp(f.totalHaberes)}</td>
        <td className="px-3 py-2 align-top">
          <Chip tono={e.tono}>{e.texto}</Chip>
        </td>
        <td className="px-3 py-2 text-right align-top">
          {puede && sePuedeCargar(f) && f.estado === 'diferencia' && (
            <button type="button" className={BOTON_SECUNDARIO} onClick={onCargar} title="Se carga el bono tal cual vino; la liquidación no se va a poder aprobar hasta que coincida">
              Cargar igual
            </button>
          )}
          {puede && sePuedeCargar(f) && f.estado === 'coincide' && (
            <button type="button" className={BOTON_SECUNDARIO} onClick={onCargar}>
              {f.yaCargado ? 'Cargar de nuevo' : 'Cargar'}
            </button>
          )}
        </td>
      </tr>
      {f.iris.length > 0 && (f.estado !== 'coincide' || f.iris.length > 1) && (
        <tr>
          <td />
          <td colSpan={6} className="px-3 pb-3 text-sm text-tinta-suave">
            <span className="font-medium text-marca">Iris:</span> {f.iris.join(' ')}
          </td>
        </tr>
      )}
    </>
  );
}
