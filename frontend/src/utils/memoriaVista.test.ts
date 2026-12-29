import { beforeEach, describe, expect, it } from 'vitest';
import { claveDeVista, fijarLlegada, guardarVista, leerVista } from './memoriaVista';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), clear: () => m.clear() };
};
const url = { pathname: '/lista', search: '' };
const historia: { state: unknown } = { state: null };
Object.assign(globalThis, { window: { location: url, history: historia }, sessionStorage: almacen(), localStorage: almacen() });

const llegar = (l: Partial<{ pop: boolean; recuperar: boolean }> = {}) => fijarLlegada({ pop: false, regreso: false, recuperar: true, ...l });

describe('memoriaVista', () => {
  beforeEach(() => {
    sessionStorage.clear();
    url.search = '';
    historia.state = null;
    llegar();
  });

  it('recupera lo guardado, también conjuntos', () => {
    const k = claveDeVista('filtros');
    guardarVista(k, { ids: new Set([1, 2]), texto: 'a' });
    expect(leerVista<{ ids: Set<number>; texto: string }>(k)?.v).toEqual({ ids: new Set([1, 2]), texto: 'a' });
  });

  it('un enlace con filtros manda sobre lo guardado', () => {
    const k = claveDeVista('filtros');
    guardarVista(k, 'viejo');
    url.search = '?estado=ACTIVO';
    expect(leerVista(k)).toBeNull();
  });

  it('volver con «atrás» a la URL del enlace sí recupera', () => {
    url.search = '?estado=ACTIVO';
    const k = claveDeVista('filtros');
    guardarVista(k, 'cambiado');
    llegar({ pop: true });
    expect(leerVista(k)?.v).toBe('cambiado');
  });

  it('elegir pestaña en la URL no cuenta como enlace', () => {
    const k = claveDeVista('filtros');
    guardarVista(k, 'x');
    url.search = '?pestana=facturas';
    expect(leerVista(k)?.v).toBe('x');
  });

  it('el `state` de la navegación cuenta como enlace, salvo «de dónde vengo»', () => {
    const k = claveDeVista('filtros');
    guardarVista(k, 'x');
    historia.state = { usr: { from: '/otra' } };
    expect(leerVista(k)?.v).toBe('x');
    historia.state = { usr: { filtroEntidad: 3 } };
    expect(leerVista(k)).toBeNull();
  });

  it('desde un enlace suelto (tablero) la lista abre limpia', () => {
    const k = claveDeVista('filtros');
    guardarVista(k, 'x');
    llegar({ recuperar: false });
    expect(leerVista(k)).toBeNull();
  });
});
