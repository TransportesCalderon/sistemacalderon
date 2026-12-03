import { describe, expect, it } from 'vitest';
import { cuandoConversacion, parsearConversaciones, parsearTurnos } from '@/modules/ia/asistente/asistente';

describe('Iris 23: conversaciones anteriores', () => {
  it('lee la lista y aguanta datos faltantes', () => {
    const l = parsearConversaciones([
      { id: 33, creada: '2026-11-15T14:55:22Z', ultima: '2026-11-15T15:10:00Z', preguntas: 3, primera: 'ZZ ¿cuánto facturamos?', ultima_pregunta: 'ZZ ¿y el mes pasado?', pensando: true },
      { id: 32, creada: '2026-11-14T10:00:00Z', preguntas: 1, primera: 'ZZ hola' },
    ]);
    expect(l[0]).toEqual({ id: 33, creada: '2026-11-15T14:55:22Z', ultima: '2026-11-15T15:10:00Z', preguntas: 3, primera: 'ZZ ¿cuánto facturamos?', ultimaPregunta: 'ZZ ¿y el mes pasado?', pensando: true });
    expect(l[1]).toMatchObject({ ultima: '2026-11-14T10:00:00Z', ultimaPregunta: 'ZZ hola', pensando: false });
    expect(parsearConversaciones(null)).toEqual([]);
  });

  it('lee los turnos de una conversación guardada', () => {
    const ts = parsearTurnos([
      { id: 1, conversacion_id: 33, pregunta: 'ZZ uno', estado: 'lista', respuesta: 'ZZ r1' },
      { id: 2, conversacion_id: 33, pregunta: 'ZZ dos', estado: 'herramientas' },
    ]);
    expect(ts.map((t) => [t.id, t.estado, t.conversacionId])).toEqual([
      [1, 'lista', 33],
      [2, 'pensando', 33],
    ]);
  });

  it('dice cuándo fue: hoy, ayer o la fecha', () => {
    const ahora = new Date(2026, 11, 3, 18, 0);
    expect(cuandoConversacion(new Date(2026, 11, 3, 14, 5).toISOString(), ahora)).toBe('hoy 14:05');
    expect(cuandoConversacion(new Date(2026, 11, 2, 9, 30).toISOString(), ahora)).toBe('ayer 09:30');
    expect(cuandoConversacion(new Date(2026, 10, 28, 18, 40).toISOString(), ahora)).toBe('28/11 18:40');
    expect(cuandoConversacion(new Date(2025, 10, 28, 18, 40).toISOString(), ahora)).toBe('28/11/2025 18:40');
    expect(cuandoConversacion('no', ahora)).toBe('');
  });
});
