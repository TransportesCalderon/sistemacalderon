import { describe, expect, it } from 'vitest';
import {
  armarLinea,
  distanciaM,
  giroContinuo,
  paradasEnRuta,
  parsearMiCamino,
  proximaParada,
  rumbo,
  seguir,
  textoDistancia,
  textoTiempo,
  tramoHasta,
  type LatLng,
} from '@/modules/chofer/domain/navegacion';
import type { PuntoRuta } from '@/modules/logistica/domain/rutas';

// Una ruta recta de oeste a este sobre la latitud -33 (cada 0,01° de longitud son ~933 m)
const L = armarLinea([
  [-33, -70],
  [-33, -69.9],
  [-33, -69.8],
]);
const km = (lng: number) => distanciaM([-33, -70], [-33, lng]);

describe('modo guía del chofer (migración 489)', () => {
  it('mide la ruta y el rumbo', () => {
    expect(L.total).toBeGreaterThan(18_000);
    expect(L.total).toBeLessThan(19_000);
    expect(rumbo([-33, -70], [-33, -69.9])).toBeCloseTo(90, 0);
    expect(rumbo([-33, -70], [-32.9, -70])).toBeCloseTo(0, 0);
  });

  it('avanza mientras va por la ruta y no vuelve para atrás', () => {
    let s = seguir(L, [-33.0005, -69.95], null)!;
    expect(s.fuera).toBe(false);
    expect(s.avance).toBeCloseTo(km(-69.95), -2);
    // El GPS salta un poco para atrás: el avance no baja
    s = seguir(L, [-33, -69.952], s)!;
    expect(s.avance).toBeCloseTo(km(-69.95), -2);
    s = seguir(L, [-33, -69.85], s)!;
    expect(s.avance).toBeCloseTo(km(-69.85), -2);
  });

  it('avisa cuando se sale (más de 300 m) y lo manda hacia adelante, nunca para atrás', () => {
    let s = seguir(L, [-33, -69.9], null)!;
    s = seguir(L, [-33.005, -69.89], s)!; // ~550 m al sur
    expect(s.fuera).toBe(true);
    expect(s.avance).toBeCloseTo(km(-69.9), -2); // no avanza estando afuera
    expect(s.volverA![1]).toBeGreaterThanOrEqual(-69.9);
    // A 200 m sigue afuera (vuelve recién a menos de 150 m)
    s = seguir(L, [-33.0018, -69.88], s)!;
    expect(s.fuera).toBe(true);
    s = seguir(L, [-33.0005, -69.87], s)!;
    expect(s.fuera).toBe(false);
    expect(s.avance).toBeCloseTo(km(-69.87), -2);
  });

  it('al abrir la guía fuera de la ruta, a mitad de camino, se ubica ahí y lo manda hacia adelante', () => {
    let s = seguir(L, [-33.007, -69.85], null)!; // ~780 m al sur, a la altura de -69.85
    expect(s.fuera).toBe(true);
    expect(s.dist).toBeGreaterThan(700);
    expect(s.dist).toBeLessThan(850);
    expect(s.avance).toBeCloseTo(km(-69.85), -2);
    expect(s.volverA![1]).toBeGreaterThanOrEqual(-69.851);
    // Sigue afuera y se aleja: la distancia es la real, no la de lo último recorrido
    s = seguir(L, [-33.009, -69.84], s)!;
    expect(s.dist).toBeLessThan(1_100);
    expect(s.volverA![1]).toBeGreaterThanOrEqual(-69.851);
  });

  it('en una ida y vuelta por el mismo camino no salta a la vuelta', () => {
    const iv = armarLinea([
      [-33, -70],
      [-33, -69.9],
      [-33.0001, -70],
    ]);
    let s = seguir(iv, [-33, -69.95], null)!;
    const ida = s.avance;
    expect(ida).toBeLessThan(iv.total / 2);
    s = seguir(iv, [-33, -69.94], s)!;
    expect(s.avance).toBeLessThan(iv.total / 2);
    expect(s.avance).toBeGreaterThan(ida);
  });

  it('ubica las paradas, la próxima y lo recorrido', () => {
    const P = (nombre: string, lat: number | null, lng: number | null): PuntoRuta => ({ nombre, lat, lng });
    const paradas = paradasEnRuta(L, [P('Base', -33, -70), P('Cliente', -33, -69.9), P('Sin ubicar', null, null), P('Depósito', -33, -69.8)]);
    expect(paradas.map((p) => p.nombre)).toEqual(['Base', 'Cliente', 'Depósito']);
    expect(proximaParada(paradas, 0)?.nombre).toBe('Cliente');
    expect(proximaParada(paradas, km(-69.9) - 100)?.nombre).toBe('Depósito'); // a 100 m ya cuenta como pasada
    expect(proximaParada(paradas, L.total)).toBeNull();
    const hecho = tramoHasta(L, km(-69.95));
    expect(hecho[0]).toEqual([-33, -70]);
    expect(hecho[hecho.length - 1]![1]).toBeCloseTo(-69.95, 3);
  });

  it('textos y giro', () => {
    expect(textoDistancia(347)).toBe('350 m');
    expect(textoDistancia(12_430)).toBe('12,4 km');
    expect(textoTiempo(60_000)).toBe('1 h');
    expect(textoTiempo(15_000)).toBe('15 min');
    expect(giroContinuo(350, 10)).toBe(370);
    expect(giroContinuo(10, 350)).toBe(-10);
  });

  it('lee el camino de la base', () => {
    expect(parsearMiCamino(null)).toBeNull();
    const c = parsearMiCamino({ ruta_id: 7, km: 190.5, camino: [[-33, -70], [-32.9, -68.8]] })!;
    expect(c).toEqual({ rutaId: 7, km: 190.5, camino: [[-33, -70], [-32.9, -68.8]] as LatLng[] });
    expect(parsearMiCamino({ ruta_id: 7, km: null, camino: null })!.camino).toBeNull();
  });
});
