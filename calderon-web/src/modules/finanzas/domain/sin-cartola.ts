/** 30/12/2026 · Movimientos de un banco que no están en su cartola, con las líneas de todos los bancos que pueden ser. */
export interface LineaCandidata {
  linea: number;
  cuenta: number;
  cuentaNombre: string;
  fecha: string;
  descripcion: string;
  /** El nombre de la línea aparece en el movimiento. */
  coincide: boolean;
  /** Única línea con ese nombre e importe: se puede pasar sin mirar una por una. */
  segura: boolean;
  /** Ya registrada a mano como otro egreso/ingreso (número del movimiento): es el mismo pago cargado dos veces. */
  yaComo: string | null;
}

export interface MovimientoSinCartola {
  id: number;
  numero: string;
  fecha: string;
  detalle: string;
  monto: number;
  candidatas: LineaCandidata[];
}

export interface CambioDeBanco {
  movimiento: number;
  cuenta: number;
  linea: number | null;
  reemplaza: boolean;
}

const filas = (raw: unknown) => (Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []);

export const parsearSinCartola = (raw: unknown): MovimientoSinCartola[] =>
  filas(raw).map((m) => ({
    id: Number(m.id),
    numero: String(m.numero ?? ''),
    fecha: String(m.fecha ?? ''),
    detalle: String(m.detalle ?? ''),
    monto: Number(m.monto ?? 0),
    candidatas: filas(m.candidatas).map((c) => ({
      linea: Number(c.linea),
      cuenta: Number(c.cuenta),
      cuentaNombre: String(c.cuenta_nombre ?? ''),
      fecha: String(c.fecha ?? ''),
      descripcion: String(c.descripcion ?? ''),
      coincide: c.coincide === true,
      segura: c.segura === true,
      yaComo: c.ya_como ? String(c.ya_como) : null,
    })),
  }));

/** El valor del desplegable: «l:línea» (pasar y conciliar) o «c:cuenta» (solo cambiar de banco). */
export const cambioDe = (m: MovimientoSinCartola, valor: string): CambioDeBanco | null => {
  const [clase, id] = valor.split(':');
  if (clase === 'c' && id) return { movimiento: m.id, cuenta: Number(id), linea: null, reemplaza: false };
  const c = clase === 'l' ? m.candidatas.find((x) => x.linea === Number(id)) : undefined;
  return c ? { movimiento: m.id, cuenta: c.cuenta, linea: c.linea, reemplaza: c.yaComo !== null } : null;
};

/** Lo que se propone de entrada: solo si coincide el nombre. */
export const propuesta = (m: MovimientoSinCartola): string => {
  const c = m.candidatas[0];
  return c && c.coincide ? `l:${c.linea}` : '';
};

/** Los que tienen una única línea posible. */
export const cambiosSeguros = (ms: MovimientoSinCartola[]): CambioDeBanco[] =>
  ms.flatMap((m) => {
    const c = m.candidatas.find((x) => x.segura);
    return c ? [{ movimiento: m.id, cuenta: c.cuenta, linea: c.linea, reemplaza: false }] : [];
  });
