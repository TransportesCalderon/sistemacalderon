'use client';

import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { browserDb } from '@/shared/supabase/browser';

const BUCKET = 'documentos-rrhh';

type Estado = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; hojas: string[] };

/**
 * Migración 509 · El bono de sueldo que se imprime es el que mandó el estudio (el PDF que subió RRHH en el paso 2),
 * no uno armado por el sistema. Cada hoja del PDF se dibuja como imagen para que salga al imprimir, una por página.
 */
export function BonoDelEstudioImpreso({ ruta }: { ruta: string | null }) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });

  useEffect(() => {
    if (!ruta) return;
    let vivo = true;
    (async () => {
      try {
        const { data, error } = await browserDb().storage.from(BUCKET).download(ruta);
        if (error || !data) throw new Error('No se pudo abrir el bono del estudio.');
        let hojas: string[];
        if (/\.pdf$/i.test(ruta) || data.type === 'application/pdf') {
          const pdfjs = await import('pdfjs-dist');
          pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
          const doc = await pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()) }).promise;
          try {
            hojas = [];
            for (let p = 1; p <= doc.numPages; p++) {
              const pagina = await doc.getPage(p);
              const vista = pagina.getViewport({ scale: 2 });
              const lienzo = document.createElement('canvas');
              lienzo.width = Math.ceil(vista.width);
              lienzo.height = Math.ceil(vista.height);
              const ctx = lienzo.getContext('2d');
              if (!ctx) throw new Error('El navegador no pudo dibujar el bono.');
              await pagina.render({ canvasContext: ctx, viewport: vista }).promise;
              hojas.push(lienzo.toDataURL('image/png'));
            }
          } finally {
            await doc.destroy();
          }
        } else {
          hojas = [URL.createObjectURL(data)]; // una foto o imagen del bono
        }
        if (vivo) setEstado({ tipo: 'listo', hojas });
      } catch (e) {
        if (vivo) setEstado({ tipo: 'error', mensaje: e instanceof Error ? e.message : 'No se pudo abrir el bono del estudio.' });
      }
    })();
    return () => {
      vivo = false;
    };
  }, [ruta]);

  if (!ruta) {
    return (
      <p className="rounded-md border border-alerta px-3 py-2 text-sm text-alerta print:hidden">
        Falta el bono de sueldo del estudio: lo sube Administración en el paso 2 de la liquidación. El sistema no imprime uno propio.
      </p>
    );
  }
  if (estado.tipo === 'cargando') {
    return (
      <p className="flex items-center gap-2 text-sm text-tinta-suave print:hidden">
        <LoaderCircle className="size-4 animate-spin" /> Abriendo el bono del estudio…
      </p>
    );
  }
  if (estado.tipo === 'error') return <p className="rounded-md border border-error px-3 py-2 text-sm text-error print:hidden">{estado.mensaje}</p>;
  return (
    <div className="space-y-6 print:space-y-0">
      {estado.hojas.map((src, i) => (
        <section key={i} className="break-after-page">
          {/* eslint-disable-next-line @next/next/no-img-element -- imagen dibujada en el navegador (data: o blob:) */}
          <img src={src} alt={`Bono de sueldo del estudio, hoja ${i + 1}`} className="w-full border border-gray-300 print:border-0" />
        </section>
      ))}
    </div>
  );
}
