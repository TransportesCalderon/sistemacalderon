'use client';

import { useRef, useState } from 'react';
import { CircleCheck, FileCheck2, LoaderCircle, PenLine, Upload } from 'lucide-react';
import { useEnvio } from '@/modules/catalogos/components/comun';
import { ErrorBase } from '@/modules/combustible/components/comun/ui';
import { useCan } from '@/modules/core/permissions/can';
import { useSesion } from '@/modules/core/session/session-provider';
import { formatearFechaHora } from '@/shared/lib/fechas';
import { idAleatorio, prepararArchivo } from '@/shared/lib/archivo';
import { browserDb } from '@/shared/supabase/browser';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/shared/ui/clases';
import type { Liquidacion } from '../domain/liquidacion.types';
import { useAdjuntarFirmada } from '../queries/hooks';

const BUCKET = 'documentos-rrhh';

/**
 * 17/12/2026 · «Ya está firmada» sin el escaneo: se guarda como copia firmada una marca (esta ruta, sin archivo). Así
 * queda registrado que el chofer firmó y cuándo; el escaneo se sube después y reemplaza la marca.
 */
const SIN_ESCANEAR = 'FIRMADA-SIN-ESCANEAR';
export const marcaSinEscanear = (id: number) => `liquidaciones/${id}/${SIN_ESCANEAR}`;
export const esSinEscanear = (ruta: string | null) => !!ruta && ruta.endsWith(`/${SIN_ESCANEAR}`);

/** Confirmar que los papeles están firmados y subir / ver la copia firmada (escaneada). Bucket privado de RRHH. */
export function CopiaFirmada({ l }: { l: Liquidacion }) {
  const { zonaHoraria } = useSesion();
  const puede = useCan('liquidacion.liquidaciones:transicionar');
  const adjuntar = useAdjuntarFirmada();
  const envio = useEnvio();
  const input = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [preguntando, setPreguntando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  if (l.estado !== 'aprobada' && l.estado !== 'pagada') return null;

  const sinEscanear = esSinEscanear(l.firmadaRuta);
  const conEscaneo = !!l.firmadaRuta && !sinEscanear;
  const cuando = l.firmadaEn ? ` el ${formatearFechaHora(l.firmadaEn, zonaHoraria)}` : '';

  const abrir = async () => {
    if (!conEscaneo || !l.firmadaRuta) return;
    const ventana = window.open('', '_blank');
    const { data, error } = await browserDb().storage.from(BUCKET).createSignedUrl(l.firmadaRuta, 300);
    if (error || !data) {
      ventana?.close();
      setAviso(error?.message ?? 'No se pudo abrir el archivo.');
    } else if (ventana) ventana.location.href = data.signedUrl;
  };

  const confirmar = async () => {
    setAviso(null);
    await envio.enviar(adjuntar.mutateAsync({ id: l.id, ruta: marcaSinEscanear(l.id) }), () => setPreguntando(false));
  };

  const subir = async (archivo: File) => {
    setAviso(null);
    setSubiendo(true);
    try {
      const { blob, extension, tipo } = await prepararArchivo(archivo);
      if (blob.size > 15 * 1024 * 1024) throw new Error('El archivo supera los 15 MB.');
      const ruta = `liquidaciones/${l.id}/${idAleatorio()}.${extension.toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf'}`;
      const r = await browserDb().storage.from(BUCKET).upload(ruta, blob, { contentType: tipo, upsert: false });
      if (r.error) throw new Error(`No se pudo subir el archivo: ${r.error.message}`);
      await envio.enviar(adjuntar.mutateAsync({ id: l.id, ruta }), () => undefined);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo subir el archivo.');
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        {conEscaneo ? (
          <button type="button" className="inline-flex items-center gap-1 text-marca hover:underline" onClick={() => void abrir()}>
            <FileCheck2 className="size-4" /> Ver la copia firmada
          </button>
        ) : sinEscanear ? (
          <span className="inline-flex items-center gap-1 font-medium text-exito">
            <CircleCheck className="size-4" /> Firmada{cuando}. <span className="font-normal text-alerta">Falta subir el escaneo.</span>
          </span>
        ) : (
          <span className="text-tinta-suave">Sin firmar todavía.</span>
        )}

        {puede && !l.firmadaRuta && !preguntando && (
          <button type="button" className={BOTON_PRIMARIO} onClick={() => setPreguntando(true)}>
            <PenLine className="size-4" /> Ya está firmada
          </button>
        )}

        {puede && (
          <>
            <input
              ref={input}
              type="file"
              accept="application/pdf,image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void subir(f);
              }}
            />
            <button type="button" className={BOTON_SECUNDARIO} disabled={subiendo} onClick={() => input.current?.click()}>
              {subiendo ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}
              {conEscaneo ? 'Reemplazar la copia firmada' : 'Subir el escaneo firmado'}
            </button>
          </>
        )}
      </div>

      {preguntando && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-borde bg-fondo px-3 py-2">
          <span className="text-tinta">¿El chofer ya firmó los papeles de esta liquidación? El escaneo lo podés subir después.</span>
          <button type="button" className={BOTON_PRIMARIO} disabled={adjuntar.isPending} onClick={() => void confirmar()}>
            {adjuntar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <CircleCheck className="size-4" />} Sí, ya firmó
          </button>
          <button type="button" className={BOTON_SECUNDARIO} onClick={() => setPreguntando(false)}>
            Cancelar
          </button>
        </div>
      )}

      {aviso && <p className="text-error">{aviso}</p>}
      <ErrorBase error={envio.error} />
    </div>
  );
}
