import { describe, expect, it } from 'vitest';
import {
  armarLinea,
  distanciaM,
  avisoDeVoz,
  enDistancia,
  giroContinuo,
  nombreVia,
  paradasEnRuta,
  paradasSegurasEnRuta,
  parsearParadasSeguras,
  parsearPasos,
  pasosEnRuta,
  proximaSegura,
  textoManiobra,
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
    expect(c).toEqual({ rutaId: 7, km: 190.5, camino: [[-33, -70], [-32.9, -68.8]] as LatLng[], pasos: [] });
    expect(parsearMiCamino({ ruta_id: 7, km: null, camino: null })!.camino).toBeNull();
  });

  describe('indicaciones (migración 490)', () => {
    const paso = (tipo: string, giro: string | null, extra: Partial<{ salida: number; calle: string; ref: string }> = {}) =>
      parsearPasos([{ lat: -33, lng: -69.9, tipo, giro, ...extra }])[0]!;

    it('dice cada maniobra en palabras', () => {
      expect(textoManiobra(paso('turn', 'right', { calle: 'Av. San Martín' })).texto).toBe('Doblá a la derecha por Avenida San Martín');
      expect(textoManiobra(paso('turn', 'slight left')).texto).toBe('Tomá levemente a la izquierda');
      expect(textoManiobra(paso('turn', 'sharp right')).texto).toBe('Doblá cerrado a la derecha');
      expect(textoManiobra(paso('roundabout', 'right', { salida: 2, ref: 'RN 7' })).texto).toBe('En la rotonda, tomá la segunda salida por la Ruta Nacional 7');
      expect(textoManiobra(paso('fork', 'slight left')).texto).toBe('En la bifurcación, mantenete a la izquierda');
      expect(textoManiobra(paso('end of road', 'left')).texto).toBe('Al final del camino, doblá a la izquierda');
      expect(textoManiobra(paso('off ramp', 'right')).icono).toBe('derecha');
      expect(textoManiobra(paso('turn', 'uturn')).icono).toBe('u');
      expect(nombreVia(null, 'RP 82;RN 7')).toBe('la Ruta Provincial 82');
      expect(nombreVia('Ruta 60', null)).toBe('la Ruta 60');
    });

    it('distancias para decir', () => {
      expect(enDistancia(430)).toBe('En 400 metros');
      expect(enDistancia(60)).toBe('En 100 metros');
      expect(enDistancia(1_020)).toBe('En 1 kilómetro');
      expect(enDistancia(1_740)).toBe('En 1,5 kilómetros');
      expect(enDistancia(2_100)).toBe('En 2 kilómetros');
    });

    it('ordena maniobras y paradas y avisa lejos, cerca y ahora sin repetir', () => {
      const P = (nombre: string, lat: number, lng: number) => ({ nombre, lat, lng });
      const paradas = paradasEnRuta(L, [P('Base', -33, -70), P('Depósito', -33, -69.8)]);
      const pasos = pasosEnRuta(L, parsearPasos([{ lat: -33, lng: -69.9, tipo: 'turn', giro: 'right', calle: 'Ruta 7' }]), paradas);
      expect(pasos.map((p) => p.texto)).toEqual(['Doblá a la derecha por la Ruta 7', 'Llegás al destino: Depósito']);
      const a = pasos[0]!.a;
      const dichos = new Set<string>();
      const decir = (avance: number, kmh: number | null) => {
        const v = avisoDeVoz(pasos, avance, kmh, dichos);
        v?.claves.forEach((c) => dichos.add(c));
        return v?.texto ?? null;
      };
      expect(decir(a - 3_000, 80)).toBeNull();
      expect(decir(a - 2_000, 80)).toBe('En 2 kilómetros, doblá a la derecha por la Ruta 7');
      expect(decir(a - 1_900, 80)).toBeNull(); // ya lo dijo
      expect(decir(a - 550, 80)).toBe('En 600 metros, doblá a la derecha por la Ruta 7');
      expect(decir(a - 1_500, 80)).toBeNull(); // nunca uno más lejano después
      expect(decir(a - 100, 40)).toBe('Doblá a la derecha por la Ruta 7');
      expect(decir(a - 50, 40)).toBeNull();
      // Despacio en la ciudad no avisa a 2 km
      expect(avisoDeVoz(pasos, pasos[1]!.a - 2_000, 30, dichos)).toBeNull();
      expect(decir(pasos[1]!.a - 120, 30)).toBe('Llegás al destino: Depósito');
    });

    it('si enseguida viene otra maniobra, la suma', () => {
      const pasos = pasosEnRuta(
        L,
        parsearPasos([
          { lat: -33, lng: -69.9, tipo: 'turn', giro: 'right' },
          { lat: -33, lng: -69.898, tipo: 'turn', giro: 'left' },
        ]),
        [],
      );
      expect(avisoDeVoz(pasos, pasos[0]!.a - 100, 30, new Set())!.texto).toBe('Doblá a la derecha y enseguida, doblá a la izquierda');
    });
  });

  describe('puntos de la ruta y paradas seguras (migración 493)', () => {
    it('los puntos del medio no se anuncian: solo el destino', () => {
      const P = (nombre: string, lat: number, lng: number) => ({ nombre, lat, lng });
      const paradas = paradasEnRuta(L, [P('Base', -33, -70), P('Parada 1', -33, -69.9), P('Depósito', -33, -69.8)]);
      expect(pasosEnRuta(L, [], paradas).map((p) => p.texto)).toEqual(['Llegás al destino: Depósito']);
    });

    it('muestra las paradas seguras a menos de 3 km de la ruta, en orden, y la próxima por delante', () => {
      const lista = parsearParadasSeguras([
        { id: 1, nombre: 'YPF lejos', lat: -33.2, lng: -69.9 }, // ~22 km
        { id: 2, nombre: 'Shell', lat: -33.01, lng: -69.85 }, // ~1,1 km
        { id: 3, nombre: 'Axion', lat: -33, lng: -69.95 },
        { id: 4, nombre: 'Sin ubicación', lat: null, lng: null },
      ]);
      const s = paradasSegurasEnRuta(L, lista);
      expect(s.map((x) => x.nombre)).toEqual(['Axion', 'Shell']);
      expect(proximaSegura(s, 0)?.nombre).toBe('Axion');
      expect(proximaSegura(s, s[0]!.a)?.nombre).toBe('Shell');
      expect(proximaSegura(s, L.total)).toBeNull();
    });
  });
});
