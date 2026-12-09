import { describe, expect, it } from 'vitest';
import { periodoACerrar, periodoAnterior, sePuedeCambiarPeriodo } from '@/modules/chofer/domain/chofer.types';
import { periodoInicial } from '@/modules/liquidacion/domain/liquidacion.types';

describe('fondo fijo: qué período se cierra', () => {
  it('sin movimientos en el período anterior (octubre 2026, liquidado por fuera) se cierra el de hoy', () => {
    expect(periodoACerrar('2026-11-01', null, [{ periodo: '2026-11-01' }])).toBe('2026-11-01');
  });
  it('si el anterior quedó con movimientos sin cerrar, va ese primero', () => {
    expect(periodoACerrar('2026-12-01', null, [{ periodo: '2026-11-01' }])).toBe('2026-11-01');
    expect(periodoACerrar('2026-12-01', '2026-11-01', [{ periodo: '2026-11-01' }])).toBe('2026-12-01');
  });
  it('si hay dos períodos anteriores abiertos, se cierra el más viejo primero (447)', () => {
    expect(periodoACerrar('2026-12-01', null, [{ periodo: '2026-11-01' }, { periodo: '2026-10-01' }, { periodo: '2026-12-01' }])).toBe('2026-10-01');
    expect(periodoACerrar('2026-12-01', '2026-10-01', [{ periodo: '2026-11-01' }, { periodo: '2026-10-01' }])).toBe('2026-11-01');
  });
  it('una entrega también se puede pasar de período; un cierre no (447)', () => {
    expect(sePuedeCambiarPeriodo({ tipo: 'entrega', estado: 'registrado' })).toBe(true);
    expect(sePuedeCambiarPeriodo({ tipo: 'entrega', estado: 'anulado' })).toBe(false);
    expect(sePuedeCambiarPeriodo({ tipo: 'cierre', estado: 'registrado' })).toBe(false);
    expect(periodoAnterior('2026-11-01')).toBe('2026-10-01');
    expect(periodoAnterior('2027-01-01')).toBe('2026-12-01');
  });
});

describe('liquidaciones: con qué período abre', () => {
  it('octubre sin nada pendiente → noviembre; con borradores → el anterior', () => {
    expect(periodoInicial('2026-11-01', [])).toBe('2026-11-01');
    expect(periodoInicial('2026-11-01', [{ estado: 'anulada' }, { estado: 'pagada' }])).toBe('2026-11-01');
    expect(periodoInicial('2026-12-01', [{ estado: 'borrador' }])).toBe('2026-11-01');
  });
});
