import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsearResumenCvm, tendencia, textoTendencia, tonoDiferencia } from '@/modules/combustible/domain/cargado-vs-motor';

/** Migración 440 · Combustible › Cargado vs. motor › Resumen: semana a semana, mes a mes y lo que ve Iris. */
describe('cargado vs. motor: resumen', () => {
  const fila = { desde: '2026-11-30', hasta: '2026-12-06', en_curso: false, viajes: 3, km: 6000, cargado_l: 2280, motor_l: 2160, dif_l: 120, l100_cargado: 38, l100_motor: 36, dif_l100: 2, dif_pct: 5.6 };

  it('pasa lo que manda la base a nombres de la web', () => {
    const r = parsearResumenCvm({
      hoy: '2026-12-07',
      flota: fila,
      flota_antes: { ...fila, dif_l100: 2.4 },
      semanas: [fila, { ...fila, desde: '2026-12-07', en_curso: true, viajes: 0, l100_cargado: null, l100_motor: null, dif_l100: null, dif_pct: null }],
      meses: [fila],
      camiones: [{ ...fila, id: 7, nombre: 'RLWB45', antes: { ...fila, dif_l100: 3.4 } }],
      choferes: [{ ...fila, id: 3, nombre: 'Reta, Juan', antes: null }],
      umbrales: { atencion_pct: 5, alerta_pct: 8 },
      iris: { estado: 'ambar', titulo: 'La flota carga 5,6 % más de lo que mide el motor, y viene bajando.', general: ['uno'], particular: ['dos'], datos_que_faltan: [] },
    });
    expect(r.flota).toMatchObject({ viajes: 3, l100Cargado: 38, l100Motor: 36, difL100: 2, difPct: 5.6, difL: 120 });
    expect(r.semanas[1]).toMatchObject({ enCurso: true, viajes: 0, difL100: null });
    expect(r.camiones[0]).toMatchObject({ id: 7, nombre: 'RLWB45' });
    expect(r.camiones[0]?.antes?.difL100).toBe(3.4);
    expect(r.choferes[0]?.antes).toBeNull();
    expect(r.iris).toMatchObject({ estado: 'ambar', general: ['uno'], particular: ['dos'] });
    expect(parsearResumenCvm({}).iris.estado).toBe('gris');
    // Migración 441: sin mes, las últimas 4 semanas; con mes, ese mes contra el anterior
    expect(r.periodo).toEqual({ mes: null, ahora: 'las últimas 4 semanas', antes: 'las 4 semanas anteriores' });
    const nov = parsearResumenCvm({ periodo: { mes: '2026-11-01', ahora: 'noviembre de 2026', antes: 'octubre' }, primer_mes: '2026-09-01' });
    expect(nov.periodo).toEqual({ mes: '2026-11-01', ahora: 'noviembre de 2026', antes: 'octubre' });
    expect(nov.primerMes).toBe('2026-09-01');
  });

  it('dice si bajó o subió contra el período anterior (bajar es mejorar)', () => {
    expect(tendencia(2, 2.4)).toBe('bajo');
    expect(tendencia(2.4, 2)).toBe('subio');
    expect(tendencia(2.05, 2)).toBe('igual');
    expect(tendencia(null, 2)).toBeNull();
    const f = (v: number) => v.toFixed(1).replace('.', ',');
    expect(textoTendencia(2, 2.4, f)).toBe('bajó 0,4');
    expect(textoTendencia(3.6, 2.4, f)).toBe('subió 1,2');
    expect(textoTendencia(2, 2, f)).toBe('igual');
    expect(textoTendencia(2, null, f)).toBe('—');
  });

  it('colorea la diferencia con los umbrales de la base', () => {
    const u = { atencionPct: 5, alertaPct: 8 };
    expect(tonoDiferencia(3, u)).toBe('bien');
    expect(tonoDiferencia(6, u)).toBe('atencion');
    expect(tonoDiferencia(9, u)).toBe('alto');
    expect(tonoDiferencia(-6, u)).toBe('raro');
    expect(tonoDiferencia(null, u)).toBeNull();
  });

  it('la pantalla: el resumen es la primera pestaña y tiene el cuadro de Iris', () => {
    const pantalla = readFileSync('src/modules/combustible/components/consumo/conciliacion.tsx', 'utf8');
    expect(pantalla).toContain("useState<'resumen' | 'viajes' | 'choferes' | 'estaciones' | 'comite'>('resumen')");
    const resumen = readFileSync('src/modules/combustible/components/consumo/cargado-vs-motor-resumen.tsx', 'utf8');
    expect(resumen).toContain('role="dialog"');
    expect(resumen).toContain('Semana a semana');
    expect(resumen).toContain('Mes a mes');
    expect(resumen).toContain('<ElegirMes');
    expect(readFileSync('src/modules/combustible/repositories/consumo.repository.ts', 'utf8')).toContain("rpc('fn_cargado_vs_motor_resumen', { p_mes: mes })");
  });
});
