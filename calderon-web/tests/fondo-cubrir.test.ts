import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hayMonedasCruzadas, parsearCubrirFondo } from '@/modules/chofer/domain/fondo-cubrir';
import { parsearPeriodosFondo } from '@/modules/chofer/domain/fondo-periodos';
import { esCambioDeMoneda, ETIQUETA_MOVIMIENTO } from '@/modules/chofer/domain/chofer.types';

const previa = {
  periodo: '2026-11-01',
  fecha_cambio: '2026-11-26',
  saldos: [
    { moneda: 'ARS', saldo: -268998.63 },
    { moneda: 'CLP', saldo: 1229920.4 },
  ],
  cambios: [{ falta: 'ARS', cubre: 268998.63, sobra: 'CLP', usa: 169469.14, tasa: 0.63, texto: 'Cubre ARS 268.998,63 con CLP 169.469,14' }],
  quedan: [{ moneda: 'CLP', saldo: 1060451.26 }],
  traba: null,
};

describe('Fondos de choferes: cubrir una moneda con la otra al cerrar (470)', () => {
  it('lee la cuenta que hace la base', () => {
    const d = parsearCubrirFondo(previa);
    expect(d.fechaCambio).toBe('2026-11-26');
    expect(d.cambios).toEqual([{ falta: 'ARS', cubre: 268998.63, sobra: 'CLP', usa: 169469.14, texto: 'Cubre ARS 268.998,63 con CLP 169.469,14' }]);
    expect(d.quedan).toEqual([{ moneda: 'CLP', saldo: 1060451.26 }]);
    expect(d.traba).toBeNull();
    expect(hayMonedasCruzadas(d)).toBe(true);
  });
  it('sin monedas cruzadas no hay nada que decidir', () => {
    expect(hayMonedasCruzadas(parsearCubrirFondo({ saldos: [{ moneda: 'CLP', saldo: 1000 }], cambios: [], quedan: [] }))).toBe(false);
    expect(hayMonedasCruzadas(null)).toBe(false);
    expect(parsearCubrirFondo(null)).toEqual({ fechaCambio: null, saldos: [], cambios: [], quedan: [], traba: null });
  });
  it('con una traba se avisa y no se cubre', () => {
    const d = parsearCubrirFondo({ ...previa, cambios: [], traba: 'Falta el tipo de cambio de ARS al 26/11/2026' });
    expect(d.traba).toContain('Falta el tipo de cambio');
    expect(hayMonedasCruzadas(d)).toBe(true);
  });
  it('el resumen del período trae lo cubierto y los movimientos nuevos tienen nombre', () => {
    const p = parsearPeriodosFondo({ periodos: [{ periodo: '2026-11-01', cerrado: true, monedas: [{ moneda: 'CLP', cambio: -169469.14, cierre: 1060451.26 }, { moneda: 'ARS' }] }] });
    expect(p.periodos[0]!.monedas[0]!.cambio).toBe(-169469.14);
    expect(p.periodos[0]!.monedas[1]!.cambio).toBe(0);
    expect(esCambioDeMoneda('cambio_entra') && esCambioDeMoneda('cambio_sale')).toBe(true);
    expect(esCambioDeMoneda('cierre')).toBe(false);
    expect(ETIQUETA_MOVIMIENTO.cambio_sale).toBeTruthy();
  });
  it('la pantalla ofrece cubrir al cerrar y no deja anular esos movimientos', () => {
    const pantalla = readFileSync('src/modules/chofer/components/fondos-pantalla.tsx', 'utf8');
    expect(pantalla).toContain('CubrirAlCerrar');
    expect(pantalla).toContain('cubrir: seCubre');
    expect(pantalla).toContain('!esCambioDeMoneda(m.tipo)');
    const repo = readFileSync('src/modules/chofer/repositories/chofer.repository.ts', 'utf8');
    expect(repo).toContain("cubrir ? 'fn_cerrar_fondo_cubriendo' : 'fn_cerrar_fondo'");
  });
});
