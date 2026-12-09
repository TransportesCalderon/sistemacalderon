import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsearVencimientosAdmin, porCategoria, resumenVencAdmin } from '@/modules/finanzas/domain/vencimientos-admin';

const crudo = {
  hoy: '2026-12-09',
  categorias: ['Carnet de conducir', 'Dominio web'],
  responsables: [{ id: 5, nombre: 'ZZ Finanzas' }],
  items: [
    { id: 1, categoria: 'Dominio web', nombre: 'zz-uno.cl', vence: '2027-06-01', dias: 174, dias_aviso: 30, estado: 'al_dia', responsable_id: null, historial: [{ vence: '2026-06-01', renovado_en: '2026-05-20T10:00:00Z' }] },
    { id: 2, categoria: 'Carnet de conducir', nombre: 'ZZ Persona', titular: 'Gerencia', vence: '2026-12-12', dias: 3, dias_aviso: 30, estado: 'por_vencer', responsable_id: 5, responsable: 'ZZ Finanzas' },
    { id: 3, categoria: 'Dominio web', nombre: 'zz-dos.cl', vence: '2026-12-01', dias: -8, dias_aviso: 30, estado: 'vencido' },
    { id: 4, categoria: 'Dominio web', nombre: 'zz-raro.cl', vence: '2028-01-01', dias: 388, estado: 'cualquiera' },
  ],
};

describe('Vencimientos administrativos (444)', () => {
  it('lee la lista con responsable, historial y estado', () => {
    const d = parsearVencimientosAdmin(crudo);
    expect(d.items.length).toBe(4);
    expect(d.items[1]).toMatchObject({ nombre: 'ZZ Persona', titular: 'Gerencia', responsableId: 5, responsable: 'ZZ Finanzas', estado: 'por_vencer', diasAviso: 30 });
    expect(d.items[0]?.historial).toEqual([{ vence: '2026-06-01', renovadoEn: '2026-05-20T10:00:00Z' }]);
    expect(d.items[3]?.estado).toBe('al_dia'); // un estado desconocido no rompe
    expect(parsearVencimientosAdmin(null).items).toEqual([]);
  });

  it('cuenta por estado y agrupa por tipo, primero lo más urgente', () => {
    const { items } = parsearVencimientosAdmin(crudo);
    expect(resumenVencAdmin(items)).toEqual({ vencido: 1, por_vencer: 1, al_dia: 2 });
    const g = porCategoria(items);
    expect(g.map((x) => x.categoria)).toEqual(['Dominio web', 'Carnet de conducir']); // el dominio vencido va primero
    expect(g[0]?.items.map((x) => x.nombre)).toEqual(['zz-dos.cl', 'zz-uno.cl', 'zz-raro.cl']);
  });

  it('está en el menú de Administración, como vista de una página que ya existe', () => {
    expect(readFileSync('src/modules/core/navigation/navigation.ts', 'utf8')).toContain("'/ajustes/gastos-fijos?vista=vencimientos'");
    expect(readFileSync('src/app/(app)/finanzas/gastos-fijos/page.tsx', 'utf8')).toContain("sp.vista === 'vencimientos'");
  });
});
