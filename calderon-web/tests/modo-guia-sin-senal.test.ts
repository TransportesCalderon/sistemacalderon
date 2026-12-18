import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { conRespaldo, leerDelTelefono } from '@/modules/chofer/domain/sin-senal';

describe('modo guía sin señal (etapa 3)', () => {
  beforeEach(() => {
    const datos = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => datos.get(k) ?? null,
        setItem: (k: string, v: string) => void datos.set(k, v),
      },
    });
    vi.stubGlobal('navigator', { onLine: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('con señal lee de la base y guarda', async () => {
    expect(await conRespaldo('mi_ruta', async () => ({ id: 1 }))).toEqual({ id: 1 });
    expect(leerDelTelefono('mi_ruta')?.valor).toEqual({ id: 1 });
  });

  it('sin señal usa lo guardado', async () => {
    await conRespaldo('mi_ruta', async () => ({ id: 1 }));
    const r = await conRespaldo('mi_ruta', async () => {
      throw new Error('TypeError: Failed to fetch');
    });
    expect(r).toEqual({ id: 1 });
  });

  it('un error que no es de red no se tapa con lo guardado', async () => {
    await conRespaldo('mi_ruta', async () => ({ id: 1 }));
    await expect(
      conRespaldo('mi_ruta', async () => {
        throw new Error('No sos chofer');
      }),
    ).rejects.toThrow('No sos chofer');
  });

  it('sin señal y sin nada guardado, avisa el error', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await expect(
      conRespaldo('mi_camino', async () => {
        throw new Error('Failed to fetch');
      }),
    ).rejects.toThrow('Failed to fetch');
  });
});
