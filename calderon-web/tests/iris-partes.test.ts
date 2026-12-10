import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cosasParaHacer, ordenarAreas, parteSimple, esChatDeIris, nombreDeArea, parsearChatsDeIris, parsearPartes, semaforoSinVer, temaDeIris, ultimoParte } from '@/modules/ia/asistente/asistente';

const crudo = {
  puede_revisar: true,
  activo: true,
  areas: [
    {
      codigo: 'operaciones',
      nombre: 'Operaciones',
      pantalla: '/analisis/tablero-operaciones',
      revisando: false,
      error: null,
      parte: {
        id: 7,
        estado: 'rojo',
        titulo: 'ZZ hay 4 operaciones sin datos',
        hallazgos: [{ gravedad: 'alta', que: 'ZZ 4 operaciones sin cliente', por_que: 'no se pueden cerrar', que_haria: 'que Operaciones las complete hoy' }, { gravedad: 'rara', que: 'ZZ otra' }],
        preguntas: [{ para: 'operaciones', pregunta: '¿Con qué vuelve el ZZ01?' }],
        creado_en: '2026-12-07T13:00:00Z',
        revisado_en: '2026-12-07T13:30:00Z',
      },
    },
    { codigo: 'telemetria', nombre: 'Combustible y telemetría', pantalla: null, revisando: true, error: null, parte: { id: 5, estado: 'verde', titulo: 'ZZ todo en orden', hallazgos: [], preguntas: [] } },
    { codigo: 'finanzas', nombre: 'Finanzas', pantalla: null, revisando: false, error: 'Iris estaba saturada', parte: null },
  ],
};

describe('Iris 25 · los partes por área', () => {
  it('lee el parte de cada área, con hallazgos y preguntas', () => {
    const p = parsearPartes(crudo);
    expect(p.puedeRevisar).toBe(true);
    expect(p.areas.map((a) => a.codigo)).toEqual(['operaciones', 'telemetria', 'finanzas']);
    const ops = p.areas[0]?.parte;
    expect(ops?.estado).toBe('rojo');
    expect(ops?.hallazgos[0]).toEqual({ gravedad: 'alta', que: 'ZZ 4 operaciones sin cliente', porQue: 'no se pueden cerrar', queHaria: 'que Operaciones las complete hoy' });
    expect(ops?.hallazgos[1]?.gravedad).toBe('media'); // una gravedad desconocida no rompe
    expect(ops?.preguntas[0]?.pregunta).toBe('¿Con qué vuelve el ZZ01?');
    expect(p.areas[2]?.parte).toBeNull();
    expect(p.areas[2]?.error).toBe('Iris estaba saturada');
  });

  it('Iris 27: un mensaje y una sola cosa para hacer; lo demás queda en «ver más»', () => {
    const { areas } = parsearPartes(crudo);
    const v = parteSimple(areas[0]!.parte!);
    expect(v.mensaje).toBe('ZZ hay 4 operaciones sin datos');
    expect(v.accion).toBe('que Operaciones las complete hoy');
    expect(v.porQue).toBe('no se pueden cerrar');
    expect(v.pregunta?.pregunta).toBe('¿Con qué vuelve el ZZ01?');
    expect(v.mas).toEqual(['ZZ 4 operaciones sin cliente', 'ZZ otra']);
    // lo que está en orden no pide nada
    expect(parteSimple(areas[1]!.parte!)).toMatchObject({ accion: null, pregunta: null, mas: [] });
    // primero lo que no puede esperar, al final lo que está en orden
    expect(ordenarAreas([areas[1]!, areas[2]!, areas[0]!]).map((a) => a.codigo)).toEqual(['operaciones', 'finanzas', 'telemetria']);
    expect(cosasParaHacer(areas)).toBe(1);
    const pantalla = readFileSync('src/modules/ia/asistente/asistente-boton.tsx', 'utf8');
    expect(pantalla).toContain('Para hacer hoy');
    expect(pantalla).not.toContain('Iris haría:');
  });

  it('sin datos no muestra nada (falta la migración o el rol no ve ningún área)', () => {
    expect(parsearPartes(null)).toEqual({ areas: [], puedeRevisar: false, activo: false });
  });

  it('el punto del botón: el peor semáforo de lo que todavía no se vio; los verdes no avisan', () => {
    const { areas } = parsearPartes(crudo);
    expect(ultimoParte(areas)).toBe(7);
    expect(semaforoSinVer(areas, 0)).toBe('rojo');
    expect(semaforoSinVer(areas, 6)).toBe('rojo');
    expect(semaforoSinVer(areas, 7)).toBeNull();
    expect(semaforoSinVer(areas.slice(1), 0)).toBeNull();
  });

  it('nombra el área a la que Iris le quiere preguntar', () => {
    expect(nombreDeArea('operaciones')).toBe('Operaciones');
    expect(nombreDeArea('telemetria')).toBe('Combustible y telemetría');
    expect(nombreDeArea('zz')).toBe('Zz');
  });

  it('la pantalla muestra los partes también a quien no puede preguntarle a Iris', () => {
    const boton = readFileSync('src/modules/ia/asistente/asistente-boton.tsx', 'utf8');
    expect(boton).toContain('PanelSoloPartes');
    expect(boton).toContain('Para hacer hoy');
    expect(boton).toContain('Iris le pregunta a');
  });
});

describe('Iris 26 · Iris le abre un chat a una persona', () => {
  it('lee los chats pendientes y descarta los que vienen rotos', () => {
    const c = parsearChatsDeIris([
      { id: 3, conversacion_id: 90, area: 'finanzas', tema: 'ZZ sueldos', mensaje: 'ZZ ¿qué día los pagamos?', creado_en: '2026-12-07T15:00:00Z' },
      { id: 4, conversacion_id: null, mensaje: 'ZZ sin conversación' },
      { id: 5, conversacion_id: 91, mensaje: '' },
    ]);
    expect(c).toEqual([{ id: 3, conversacionId: 90, area: 'finanzas', tema: 'ZZ sueldos', mensaje: 'ZZ ¿qué día los pagamos?', creadoEn: '2026-12-07T15:00:00Z' }]);
    expect(parsearChatsDeIris(null)).toEqual([]);
  });

  it('distingue el tema que puso Iris de una pregunta de la persona', () => {
    expect(esChatDeIris('[Iris abrió este chat] ZZ sueldos')).toBe(true);
    expect(temaDeIris('[Iris abrió este chat] ZZ sueldos')).toBe('ZZ sueldos');
    expect(esChatDeIris('¿cuánto facturamos?')).toBe(false);
    expect(temaDeIris('¿cuánto facturamos?')).toBe('¿cuánto facturamos?');
  });

  it('la pantalla tiene el cartel flotante con Responder y Después', () => {
    const boton = readFileSync('src/modules/ia/asistente/asistente-boton.tsx', 'utf8');
    expect(boton).toContain('Iris te escribió');
    expect(boton).toContain('Responder');
    expect(boton).toContain('conversacionInicial');
  });
});
