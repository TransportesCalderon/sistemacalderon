import { describe, expect, it } from 'vitest';
import { alEscribirMiles, aTextoConMiles, conPuntosDeMiles, leerNumero } from '@/shared/lib/numeros';

/** 03/12/2026 · Puntos de miles al escribir los montos. */
describe('leerNumero', () => {
  it('entiende la manera local y la de String(n)', () => {
    expect(leerNumero('1.234.567,89')).toBe(1234567.89);
    expect(leerNumero('1.500.000')).toBe(1500000);
    expect(leerNumero('1.500')).toBe(1500);
    expect(leerNumero('1500,5')).toBe(1500.5);
    expect(leerNumero('1500.5')).toBe(1500.5);
    expect(leerNumero('0.345')).toBe(0.345);
    expect(leerNumero('$ 2.000')).toBe(2000);
    expect(leerNumero('-1.200,5')).toBe(-1200.5);
    expect(leerNumero('1.500,')).toBe(1500);
    expect(leerNumero(1500)).toBe(1500);
  });
  it('vacío es null; lo que no es número, NaN', () => {
    expect(leerNumero('')).toBeNull();
    expect(leerNumero('  ')).toBeNull();
    expect(leerNumero(null)).toBeNull();
    expect(leerNumero('abc')).toBeNaN();
    expect(leerNumero('1.50.0')).toBeNaN();
  });
});

describe('conPuntosDeMiles', () => {
  it('pone los puntos cada tres cifras', () => {
    expect(conPuntosDeMiles('1234567')).toBe('1.234.567');
    expect(conPuntosDeMiles('1.23456')).toBe('123.456');
    expect(conPuntosDeMiles('1234567,8')).toBe('1.234.567,8');
    expect(conPuntosDeMiles('1234,')).toBe('1.234,');
    expect(conPuntosDeMiles('-12345')).toBe('-12.345');
    expect(conPuntosDeMiles('0,5')).toBe('0,5');
    expect(conPuntosDeMiles('007')).toBe('7');
    expect(conPuntosDeMiles('')).toBe('');
  });
  it('lo que no es un número no se toca', () => {
    expect(conPuntosDeMiles('150 millones')).toBeNull();
    expect(conPuntosDeMiles('1,2,3')).toBeNull();
  });
});

describe('aTextoConMiles', () => {
  it('acomoda lo precargado o pegado', () => {
    expect(aTextoConMiles('1500000')).toBe('1.500.000');
    expect(aTextoConMiles('1500.5')).toBe('1.500,5');
    expect(aTextoConMiles('1.234,5')).toBe('1.234,5');
    expect(aTextoConMiles('2692628')).toBe('2.692.628');
    expect(aTextoConMiles('')).toBe('');
    expect(aTextoConMiles('hola')).toBeNull();
  });
});

describe('alEscribirMiles', () => {
  const escribe = (valor: string, cursor: number, dato: string, anterior: string) =>
    alEscribirMiles({ valor, cursor, tipo: 'insertText', dato, anterior });
  it('agrega los puntos a medida que se escribe y deja el cursor al final', () => {
    expect(escribe('1234', 4, '4', '123')).toEqual({ valor: '1.234', cursor: 5 });
    expect(escribe('1.2345', 6, '5', '1.234')).toEqual({ valor: '12.345', cursor: 6 });
    expect(escribe('12.3456', 7, '6', '12.345')).toEqual({ valor: '123.456', cursor: 7 });
    expect(escribe('123.4567', 8, '7', '123.456')).toEqual({ valor: '1.234.567', cursor: 9 });
  });
  it('el punto que se escribe es la coma decimal; una sola coma', () => {
    expect(escribe('1.500.', 6, '.', '1.500')).toEqual({ valor: '1.500,', cursor: 6 });
    expect(escribe('1.500,', 6, ',', '1.500')).toEqual({ valor: '1.500,', cursor: 6 });
    expect(escribe('1.500,5.', 8, '.', '1.500,5')).toEqual({ valor: '1.500,5', cursor: 7 });
  });
  it('escribir en el medio deja el cursor después de la cifra', () => {
    // «1.000» → escribe 5 después del 1 → «15.000», el cursor queda después del 5
    expect(escribe('15.000', 2, '5', '1.000')).toEqual({ valor: '15.000', cursor: 2 });
    expect(escribe('1.5000', 3, '5', '1.000')).toEqual({ valor: '15.000', cursor: 2 });
  });
  it('borrar un punto de miles borra la cifra de al lado', () => {
    // «1.500» con el cursor después del punto, borra hacia atrás: queda «500»
    expect(alEscribirMiles({ valor: '1500', cursor: 1, tipo: 'deleteContentBackward', dato: null, anterior: '1.500' })).toEqual({ valor: '500', cursor: 0 });
    // borrar una cifra común
    expect(alEscribirMiles({ valor: '1.50', cursor: 4, tipo: 'deleteContentBackward', dato: null, anterior: '1.500' })).toEqual({ valor: '150', cursor: 3 });
  });
  it('lo pegado se acomoda', () => {
    expect(alEscribirMiles({ valor: '2692628.5', cursor: 9, tipo: 'insertFromPaste', dato: null, anterior: '' })).toEqual({ valor: '2.692.628,5', cursor: 11 });
  });
  it('lo que no es un número no se toca', () => {
    expect(escribe('150 m', 5, 'm', '150 ')).toBeNull();
  });
});
