/** Tarjetas de ejemplo de la página pública (datos inventados). Se usan en Combustible y en «Un día con IronTrack». */

/** Resultado de un cierre de viaje: el mismo en las dos secciones, para que el lector lo reconozca. */
export function CierreViaje() {
  return (
    <figure className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-[0_22px_48px_-26px_rgba(11,31,58,0.4)]">
      <div className="flex justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500 sm:px-5">
        <span className="font-bold text-[#0B1F3A]">Cierre CV-000123 · AD905QX</span>
        <span className="hidden sm:inline">Mendoza → Asunción, ida y vuelta</span>
      </div>
      <div className="grid grid-cols-3 items-end gap-3 px-4 py-5 sm:px-5">
        <div>
          <p className="text-[11px] text-slate-500 sm:text-xs">Cargado</p>
          <p className="text-lg font-extrabold sm:text-[22px]">1.715 L</p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 sm:text-xs">Consumió el motor</p>
          <p className="text-lg font-extrabold sm:text-[22px]">1.540 L</p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 sm:text-xs">Diferencia</p>
          <p className="text-lg font-extrabold text-[#C2570C] sm:text-[22px]">175 L</p>
        </div>
      </div>
      <div className="mx-4 mb-4 flex justify-between gap-3 rounded-xl bg-[#FFF4EA] px-3.5 py-3 text-sm text-[#7A3A06] sm:mx-5">
        <span>Con responsable asignado · con acta</span>
        <span className="font-bold">Para decidir</span>
      </div>
      <figcaption className="border-t border-slate-200 px-4 py-2.5 text-[11px] text-slate-400 sm:px-5">Ejemplo con datos inventados</figcaption>
    </figure>
  );
}
