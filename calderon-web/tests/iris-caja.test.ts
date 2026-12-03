import { describe, expect, it } from 'vitest';
import { leerMonto, parsearConsejoIris, plataClara } from '@/modules/finanzas/domain/iris-caja';

/** Migración 418 · «Iris recomienda» (la base arma el consejo y los textos; acá se lee). */
const BASE = {
  hoy: '2026-12-03', estado: 'rojo', titulo: 'Operar y sueldos están cubiertos…', plata: 154790000, entra: 150000000, fecha_sueldos: '2026-12-04',
  reglas: { texto: 'Iris ordena así: …' },
  datos_que_faltan: ['La última cartola importada es vieja', 3],
  prioridades: [
    { orden: 2, codigo: 'sueldos', estado: 'verde', titulo: 'Sueldos del viernes 4/12', texto: 'Cubiertos…', por_que: 'Los sueldos…', fecha: '2026-12-04', falta: 0 },
    { orden: 1, codigo: 'operar', estado: 'verde', titulo: 'Combustible y fondos de los choferes', texto: 'Cubierto…', por_que: 'Es lo primero…', falta: '0' },
    { orden: 3, codigo: 'leasing', estado: 'rojo', titulo: 'Leasing y créditos', texto: '2 contratos…', falta: 0,
      contratos: [{ contrato: 'ZZ Leasing SA · tractor', vencidas: 3, estado: 'rojo', texto: '3 cuotas atrasadas…', para_dejarlo_en_1: 9000000, alcanza: true }, { vencidas: 1 }] },
    { orden: 4, codigo: 'resto', estado: 'verde', titulo: 'Con lo que sobra', texto: 'Pagá en este orden:', pagos: [{ a_quien: 'ZZ Combustibles SA', monto: 6000000, por_que: 'Es un proveedor de combustible.' }], despues: 'Después quedan…' },
    { orden: 5, codigo: 'raro', titulo: 'x' },
  ],
};

describe('Iris recomienda', () => {
  it('lee el consejo y lo ordena por prioridad', () => {
    const c = parsearConsejoIris(BASE)!;
    expect(c.prioridades.map((p) => p.codigo)).toEqual(['operar', 'sueldos', 'leasing', 'resto']);
    expect(c.prioridades[2]!.contratos).toHaveLength(1);
    expect(c.prioridades[2]!.contratos[0]).toMatchObject({ vencidas: 3, paraDejarloEn1: 9000000, alcanza: true });
    expect(c.prioridades[3]!.pagos[0]).toEqual({ aQuien: 'ZZ Combustibles SA', monto: 6000000, porQue: 'Es un proveedor de combustible.' });
    expect(c.datosQueFaltan).toEqual(['La última cartola importada es vieja']);
    expect(c.fechaSueldos).toBe('2026-12-04');
    expect(c.reglas).toBe('Iris ordena así: …');
  });
  it('sin título no hay consejo', () => {
    expect(parsearConsejoIris({})).toBeNull();
    expect(parsearConsejoIris(null)).toBeNull();
  });
  it('escribe la plata como la lee Gerencia', () => {
    expect(plataClara(4790000)).toBe('$ 4,8 millones');
    expect(plataClara(60000000)).toBe('$ 60 millones');
    expect(plataClara(950000)).toBe('$ 950.000');
  });
  it('entiende la plata escrita a mano', () => {
    expect(leerMonto('150 millones')).toBe(150000000);
    expect(leerMonto('4,5 millones')).toBe(4500000);
    expect(leerMonto('150.000.000')).toBe(150000000);
    expect(leerMonto('$ 12.000.000')).toBe(12000000);
    expect(leerMonto('mucha')).toBeNaN();
    expect(leerMonto('')).toBeNaN();
  });
});
