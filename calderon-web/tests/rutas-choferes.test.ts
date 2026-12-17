import { describe, expect, it } from 'vitest';
import { esLinkCorto, esLinkDeMaps, leerLinkMaps, linkCompleto, linkDesde, paradasDelTelefono, parsearRutaChofer, siguientePunto, type PuntoRuta } from '@/modules/logistica/domain/rutas';
import { parsearMisCargas } from '@/modules/chofer/domain/chofer.types';
import { pantallaDeRuta } from '@/modules/core/navigation/rutas';

const P = (nombre: string, lat: number, lng: number): PuntoRuta => ({ nombre, lat, lng });
// Puerto → Santiago → Los Andes → Mendoza (aprox.)
const ruta = [P('Puerto', -33.59, -71.61), P('Santiago', -33.45, -70.66), P('Los Andes', -32.83, -70.6), P('Mendoza', -32.89, -68.84)];

describe('rutas para los choferes (migración 135)', () => {
  it('lee un link de Google Maps con lugares y coordenadas', () => {
    const link =
      'https://www.google.com/maps/dir/Puerto+San+Antonio,+Chile/-33.45,-70.66/Mendoza,+Argentina/@-33.1,-70.1,8z/data=!3m1!4b1!4m15!4m14!1m5!1m1!1s0x1:0x2!2m2!1d-71.61!2d-33.59!1m0!1m5!1m1!1s0x3:0x4!2m2!1d-68.84!2d-32.89!3e0';
    const p = leerLinkMaps(link);
    expect(p.map((x) => x.nombre)).toEqual(['Puerto San Antonio, Chile', '', 'Mendoza, Argentina']);
    expect(p[0]).toMatchObject({ lat: -33.59, lng: -71.61 });
    expect(p[1]).toMatchObject({ lat: -33.45, lng: -70.66 });
    expect(p[2]).toMatchObject({ lat: -32.89, lng: -68.84 });
  });

  it('lee el formato api=1 y deja sin ubicar lo que no trae coordenadas', () => {
    const p = leerLinkMaps('https://www.google.com/maps/dir/?api=1&origin=-33.59,-71.61&destination=Mendoza&waypoints=-33.45,-70.66%7C-32.83,-70.6');
    expect(p).toHaveLength(4);
    expect(p[3]).toMatchObject({ nombre: 'Mendoza', lat: null });
    expect(leerLinkMaps('no es un link')).toEqual([]);
    expect(esLinkCorto('https://maps.app.goo.gl/abc123')).toBe(true);
    expect(esLinkDeMaps('https://maps.app.goo.gl/abc123')).toBe(true);
    expect(esLinkDeMaps('https://evil.example.com/maps/dir/a/b')).toBe(false);
    expect(esLinkDeMaps('http://maps.app.goo.gl/abc')).toBe(false);
  });

  it('si se desvía a mitad de la ruta, sigue hacia adelante (no lo manda a la parada que ya pasó)', () => {
    const recta = Array.from({ length: 5 }, (_, i) => P(`R${i}`, -33, -70 + i * 0.5));
    // A 10 km al costado del tramo R2→R3, a mitad de camino: la próxima es R3
    expect(siguientePunto(recta, { lat: -33.09, lng: -68.75 })).toBe(3);
    // Antes de empezar (lejos, antes de la partida): desde la partida
    expect(siguientePunto(recta, { lat: -33, lng: -70.5 })).toBe(0);
  });

  it('retoma desde donde está el chofer: saltea las paradas que ya pasó', () => {
    expect(siguientePunto(ruta, null)).toBe(0); // sin ubicación: desde la partida
    expect(siguientePunto(ruta, { lat: -33.0, lng: -72.3 })).toBe(0); // todavía no llegó a la partida
    expect(siguientePunto(ruta, { lat: -33.5, lng: -71.1 })).toBe(1); // entre el puerto y Santiago
    expect(siguientePunto(ruta, { lat: -33.1, lng: -70.63 })).toBe(2); // pasó Santiago
    expect(siguientePunto(ruta, { lat: -32.86, lng: -69.7 })).toBe(3); // cruzando a Mendoza
    // 09/11/2026: desde «Tu ubicación» hasta el ÚLTIMO punto (destination), con las paradas que faltan en el medio
    const l = linkDesde(ruta, 2)!;
    expect(l.url).toBe('https://www.google.com/maps/dir/?api=1&destination=-32.89,-68.84&waypoints=-32.83,-70.6&travelmode=driving');
    expect(l.tramoFinal).toBe(true);
    expect(linkDesde(ruta, 0)!.url).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=-32.89,-68.84&waypoints=-33.59,-71.61%7C-33.45,-70.66%7C-32.83,-70.6&travelmode=driving',
    );
  });

  it('con muchos puntos el link igual va hasta el último, con las próximas paradas seguidas', () => {
    const larga = Array.from({ length: 14 }, (_, i) => P(`P${i}`, -33 + i * 0.01, -70));
    const l = linkDesde(larga, 1)!;
    expect(l.paradas).toBe(3);
    expect(l.hasta.nombre).toBe('P13');
    expect(l.tramoFinal).toBe(true);
    expect(l.quedanSinMarcar).toBe(9);
    // 17/12/2026 · iPhone: P1, P2 y P3 (las próximas, seguidas), destino P13
    expect(l.url).toBe('https://www.google.com/maps/dir/?api=1&destination=-32.87,-70&waypoints=-32.99,-70%7C-32.98,-70%7C-32.97,-70&travelmode=driving');
    // Android: hasta 9 seguidas (P1 … P9)
    const a = linkDesde(larga, 1, paradasDelTelefono('Mozilla/5.0 (Linux; Android 14)'))!;
    expect(a.paradas).toBe(9);
    expect(a.quedanSinMarcar).toBe(3);
    expect(paradasDelTelefono('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe(3);
    expect(linkCompleto(ruta)).toBe('https://www.google.com/maps/dir/-33.59,-71.61/-33.45,-70.66/-32.83,-70.6/-32.89,-68.84');
  });

  it('el chofer recibe la ruta con su carga; sin puntos no hay ruta', () => {
    const m = parsearMisCargas({
      chofer: 'ZZ',
      cargas: [{ servicio_id: 1, numero: 6222, ruta: { id: 3, nombre: 'Normal', notas: 'Altura 4,30', linea: 'SAI-MZA', puntos: [{ nombre: 'A', lat: 1, lng: 2 }, { nombre: 'B', lat: 3, lng: 4 }] } }],
    });
    expect(m.cargas[0]?.ruta?.nombre).toBe('Normal');
    expect(parsearRutaChofer({ puntos: [{ lat: 1, lng: 2 }] })).toBeNull();
    expect(parsearRutaChofer(null)).toBeNull();
    expect(pantallaDeRuta('/operacion/lineas')).toBe('operacion.servicios');
  });
});

describe('link de Google Maps con desvíos arrastrados (04/11/2026)', () => {
  it('los lugares con nombre toman su ubicación aunque la ruta tenga desvíos arrastrados en el mapa', () => {
    const link =
      'https://www.google.com/maps/dir/Cmo.+a+Melipilla+11246,+Maip%C3%BA/-33.51,-70.70/-33.53,-70.69/Shell+-+Av.+Lo+Espejo+03150/@-33.5,-70.7,13z/' +
      'data=!3m1!4b1!4m24!4m23!1m10!1m1!1s0x1:0x2!2m2!1d-70.7614!2d-33.5089!3m4!1m2!1d-70.7301!2d-33.5102!3s0x9:0x9!1m0!1m0!1m5!1m1!1s0x3:0x4!2m2!1d-70.6912!2d-33.5401!3e0';
    const p = leerLinkMaps(link);
    expect(p).toHaveLength(4);
    expect(p[0]).toMatchObject({ lat: -33.5089, lng: -70.7614 });
    expect(p[1]).toMatchObject({ lat: -33.51, lng: -70.7 });
    expect(p[3]).toMatchObject({ lat: -33.5401, lng: -70.6912 });
  });
});
