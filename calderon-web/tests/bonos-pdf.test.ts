import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { paginasDeBonos, parsearCruceBonos, sePuedeCargar } from '@/modules/liquidacion/domain/bonos-pdf';

describe('Bonos del estudio en un PDF (443)', () => {
  it('arma los renglones de cada hoja: misma altura, de izquierda a derecha', () => {
    const p = paginasDeBonos([
      { pagina: 2, x: 100, y: 700, texto: 'Sr. Zz , Dos' },
      { pagina: 1, x: 400, y: 650.4, texto: '553.553' },
      { pagina: 1, x: 100, y: 700, texto: 'Sr. Zz , Uno' },
      { pagina: 1, x: 100, y: 650, texto: 'Sueldo Base:' },
      { pagina: 1, x: 400, y: 700.9, texto: 'RUT: 11.111.111-1' },
      { pagina: 1, x: 100, y: 600, texto: 'Total Líquido' },
      { pagina: 1, x: 400, y: 600, texto: '279.418' },
    ]);
    expect(p.map((x) => x.pagina)).toEqual([1, 2]);
    expect(p[0]?.texto).toBe('Sr. Zz , Uno RUT: 11.111.111-1\nSueldo Base: 553.553\nTotal Líquido 279.418');
    expect(p[1]?.texto).toBe('Sr. Zz , Dos');
  });

  it('lee el cruce que devuelve la base y sabe cuáles se pueden cargar', () => {
    const c = parsearCruceBonos({
      periodo: '2026-11-01',
      periodo_texto: 'noviembre de 2026',
      iris: ['Leí 3 bonos…'],
      faltan_en_el_pdf: ['Zz, Tres (LQ-ZZ3)'],
      filas: [
        { pagina: 1, estado: 'coincide', nombre: 'Zz, Uno', chofer: 'Zz, Uno', liquidacion_id: 7, numero: 'LQ-ZZ1', total_haberes: 464665, imponible_sin_gratificacion: 275732, no_imponible: 120000, liquido: 279418, novedades_imponible: 275732, novedades_no_imponible: 120000, dif_imponible: 0, dif_no_imponible: 0, iris: ['Coincide'], datos: { imponible: 344665, no_imponible: 120000, gratificacion: 68933, afp: 36052, salud: 24127, cesantia: 2068, impuesto: 0, otros_descuentos: 123000, liquido: 279418 } },
        { pagina: 2, estado: 'sin_chofer', nombre: 'Zz, Admin', iris: ['No es un chofer'], datos: { imponible: 100, liquido: 100 } },
        { pagina: 3, estado: 'cualquiera' },
      ],
    });
    expect(c.periodoTexto).toBe('noviembre de 2026');
    expect(c.faltanEnElPdf).toEqual(['Zz, Tres (LQ-ZZ3)']);
    expect(c.filas[0]?.datos).toEqual({ imponible: 344665, noImponible: 120000, gratificacion: 68933, afp: 36052, salud: 24127, cesantia: 2068, impuesto: 0, otrosDescuentos: 123000, liquido: 279418 });
    expect(c.filas[0]?.imponible).toBe(344665); // el total imponible, como viene en el papel
    expect(sePuedeCargar(c.filas[0]!)).toBe(true);
    expect(sePuedeCargar(c.filas[1]!)).toBe(false); // no es chofer del sistema
    expect(c.filas[2]?.estado).toBe('no_leido');
    expect(parsearCruceBonos(null).filas).toEqual([]);
  });

  it('la pantalla de liquidaciones tiene la carga del PDF y cada liquidación recibe solo su hoja', () => {
    expect(readFileSync('src/modules/liquidacion/components/liquidaciones-pantalla.tsx', 'utf8')).toContain('<BonosDelEstudio');
    const c = readFileSync('src/modules/liquidacion/components/bonos-del-estudio.tsx', 'utf8');
    expect(c).toContain('copyPages');
    expect(c).toContain('Cargar igual');
  });
});
