import type { FechaISO } from '@/shared/types/dominio';

/**
 * Migración 485: todos los equipos GPS (Renault, Volvo, Trackerway, IronTrack Telematics)
 * y si cada camión se ve en el mapa. Apagar no corta la importación: solo lo saca del mapa.
 */
export type MarcaEquipo = 'renault' | 'volvo' | 'trackerway' | 'irontrack';

export const NOMBRE_MARCA: Record<MarcaEquipo, string> = {
  renault: 'Renault',
  volvo: 'Volvo',
  trackerway: 'Trackerway',
  irontrack: 'IronTrack Telematics',
};

export const nombreMarca = (m: string) => NOMBRE_MARCA[m as MarcaEquipo] ?? m;

export interface EquipoGps {
  marca: string;
  /** VIN (Renault, Volvo, IronTrack) o IMEI (Trackerway). */
  id: string;
  nombre: string | null;
  modelo: string | null;
  camionId: number | null;
  patente: string | null;
  codigoInterno: string | null;
  enMapa: boolean;
  traeDatos: boolean;
  ultimoDato: FechaISO | null;
}

export interface ConexionGps {
  marca: string;
  tarea: boolean;
  equipos: number;
  ultima: { en: FechaISO; ok: boolean; detalle: string | null } | null;
}

export interface PanelEquiposGps {
  conexiones: ConexionGps[];
  equipos: EquipoGps[];
}

type Obj = Record<string, unknown>;
const txt = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

export function parsearEquiposGps(raw: unknown): PanelEquiposGps {
  const j = (raw ?? {}) as Obj;
  return {
    conexiones: ((j.conexiones as Obj[] | undefined) ?? []).map((c) => {
      const u = c.ultima as Obj | null | undefined;
      return {
        marca: String(c.marca),
        tarea: c.tarea === true,
        equipos: Number(c.equipos ?? 0),
        ultima: u ? { en: String(u.en) as FechaISO, ok: u.ok === true, detalle: txt(u.detalle) } : null,
      };
    }),
    equipos: ((j.equipos as Obj[] | undefined) ?? []).map((e) => ({
      marca: String(e.marca),
      id: String(e.id),
      nombre: txt(e.nombre),
      modelo: txt(e.modelo),
      camionId: e.camion_id === null || e.camion_id === undefined ? null : Number(e.camion_id),
      patente: txt(e.patente),
      codigoInterno: txt(e.codigo_interno),
      enMapa: e.en_mapa !== false,
      traeDatos: e.trae_datos === true,
      ultimoDato: txt(e.ultimo_dato) as FechaISO | null,
    })),
  };
}
