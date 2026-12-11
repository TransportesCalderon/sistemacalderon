import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('pantalla de carga con el logo animado (10/12/2026)', () => {
  it('la aplicación tiene pantalla de carga y usa el logo animado', () => {
    expect(existsSync('src/app/loading.tsx')).toBe(true);
    expect(readFileSync('src/app/loading.tsx', 'utf8')).toContain('<PantallaDeCarga />');
  });
  it('la animación es solo CSS y respeta «reducir movimiento»', () => {
    const css = readFileSync('src/shared/ui/pantalla-de-carga.module.css', 'utf8');
    expect(css).toContain('@keyframes senal');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(readFileSync('src/shared/ui/pantalla-de-carga.tsx', 'utf8')).not.toContain("'use client'");
  });
});
