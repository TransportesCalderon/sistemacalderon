import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('pantalla de carga con el logo animado (10/12/2026)', () => {
  it('la aplicación tiene pantalla de carga y usa el logo animado', () => {
    expect(existsSync('src/app/loading.tsx')).toBe(true);
    expect(readFileSync('src/app/loading.tsx', 'utf8')).toContain('<PantallaDeCarga />');
  });
  it('la aplicación instalada abre por una página fija con el logo animado, que no pasa por la sesión', () => {
    expect(readFileSync('src/app/manifest.ts', 'utf8')).toContain("start_url: '/abrir.html'");
    const entrada = readFileSync('public/abrir.html', 'utf8');
    expect(entrada).toContain('@keyframes senal');
    expect(entrada).toContain("location.replace('/hoy')");
    expect(readFileSync('src/middleware.ts', 'utf8')).toMatch(/matcher:.*abrir\.html/);
    expect(readFileSync('public/sw.js', 'utf8')).toContain("'/abrir.html'");
  });
  it('la animación es solo CSS y respeta «reducir movimiento»', () => {
    const css = readFileSync('src/shared/ui/pantalla-de-carga.module.css', 'utf8');
    expect(css).toContain('@keyframes senal');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(readFileSync('src/shared/ui/pantalla-de-carga.tsx', 'utf8')).not.toContain("'use client'");
  });
  it('sigue al logo quieto del teléfono: fondo blanco, mismo tamaño, sin nombre ni puntos, y espera al logo antes de pasar', () => {
    const entrada = readFileSync('public/abrir.html', 'utf8');
    const css = readFileSync('src/shared/ui/pantalla-de-carga.module.css', 'utf8');
    for (const t of [entrada, css]) {
      expect(t).toContain('background: #ffffff');
      expect(t).toContain('width: min(60.5vw, 20rem)');
      expect(t).not.toContain('.puntos');
    }
    expect(entrada).toContain('/icono-512.png');
    expect(entrada).toContain('logo.decode()');
    expect(readFileSync('public/sw.js', 'utf8')).toContain("'/icono-512.png'");
  });
});
