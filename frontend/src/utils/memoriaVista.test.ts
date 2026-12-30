import { beforeEach, describe, expect, it } from 'vitest';
import { claveDeVista, fijarLlegada, guardarVista, leerVista, type Llegada } from './memoriaVista';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), clear: () => m.clear() };
};
const url = { pathname: '/lista', search: '' };
const historia: { state: unknown } = { state: null };
Object.assign(globalThis, { window: { location: url, history: historia }, sessionStorage: almacen(), localStorage: almacen() });

const llegar = (l: Partial<Llegada> = {}) => fijarLlegada({ pop: false, regreso: false, recuperar: true, ...l });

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

  it('lo que pone un enlace no pisa lo que la persona eligió', () => {
    llegar({ menu: true });
    const k = claveDeVista('filtros');
    guardarVista(k, 'mio');

    // Tarjeta del tablero: abre limpia, aplica su filtro y la pantalla quita los parámetros de la URL.
    url.search = '?cobro=PENDIENTE';
    llegar({ recuperar: false, push: true });
    expect(leerVista(k)).toBeNull();
    guardarVista(k, 'del enlace');
    url.search = '';
    llegar({ mismaRuta: true });
    guardarVista(k, 'del enlace');

    // «Atrás» desde una ficha: sigue lo de esa visita.
    url.pathname = '/lista/7';
    llegar({ recuperar: false, push: true });
    url.pathname = '/lista';
    llegar({ pop: true, regreso: true });
    expect(leerVista(k)?.v).toBe('del enlace');

    // Por el menú: vuelve lo propio.
    llegar({ menu: true });
    expect(leerVista(k)?.v).toBe('mio');
  });

  it('otro enlace abre limpio aunque haya una visita anterior', () => {
    const k = claveDeVista('filtros');
    llegar({ recuperar: false });
    guardarVista(k, 'uno');
    llegar({ recuperar: false });
    expect(leerVista(k)).toBeNull();
  });
});
