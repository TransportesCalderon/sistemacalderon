import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { desdeHace, entroYSalio, separarCuentas, ultimosMovimientos } from '@/modules/finanzas/domain/bancos';
import { parsearCuentasDinero, type Movimiento } from '@/modules/finanzas/domain/finanzas.types';

const mov = (id: number, fecha: string, monto: number, estado: Movimiento['estado'] = 'vigente'): Movimiento => ({
  id,
  numero: `MV-${id}`,
  fecha,
  tipo: monto >= 0 ? 'ingreso' : 'egreso',
  estado,
  motivo: null,
  cuenta: 'Banco',
  cuentaDineroId: 1,
  moneda: 'CLP',
  monto,
  destino: null,
  detalle: '',
  conciliado: false,
});

/** Migración 422 · Bancos: solo las cuentas reales, y en cada cuenta lo pendiente y los últimos movimientos. */
describe('Bancos: cuentas reales y últimos movimientos', () => {
  it('la marca «de ajuste» viene de la base; sin la migración, ninguna la tiene', () => {
    const base = { id: 1, nombre: 'Santander', tipo: 'banco', moneda: 'CLP', saldo_inicial: 0, saldo_inicial_fecha: '2026-11-01', saldo: 10, por_conciliar: 0 };
    const cuentas = parsearCuentasDinero([base, { ...base, id: 2, nombre: 'Pagos sin banco', tipo: 'caja', de_ajuste: true }]);
    expect(cuentas.map((c) => c.deAjuste)).toEqual([false, true]);
    const { reales, deAjuste } = separarCuentas(cuentas);
    expect(reales.map((c) => c.id)).toEqual([1]);
    expect(deAjuste.map((c) => c.id)).toEqual([2]);
  });

  it('los últimos movimientos: vigentes, del más nuevo al más viejo, con lo que entró y salió', () => {
    const lista = ultimosMovimientos([mov(1, '2026-11-30', -500), mov(2, '2026-12-02', 1000), mov(3, '2026-12-02', -200), mov(4, '2026-12-03', 9999, 'anulado')], 2);
    expect(lista.map((m) => m.id)).toEqual([3, 2]);
    expect(entroYSalio(lista)).toEqual({ entro: 1000, salio: 200 });
    expect(desdeHace('2026-12-03', 60)).toBe('2026-10-04');
  });

  it('las pantallas: Bancos esconde las de ajuste y la cuenta muestra los dos lados', () => {
    const bancos = readFileSync('src/modules/finanzas/components/bancos-pantalla.tsx', 'utf8');
    expect(bancos).toContain('separarCuentas(data)');
    expect(bancos).toContain('Ver las cuentas de ajuste');
    const cuenta = readFileSync('src/modules/finanzas/components/cartola-pantalla.tsx', 'utf8');
    expect(cuenta).toContain('Pendientes de conciliar');
    expect(cuenta).toContain('titulo="Últimos movimientos"');
    expect(cuenta).toContain('!x.deAjuste');
  });
});
