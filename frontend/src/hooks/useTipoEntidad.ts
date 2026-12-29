import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../services/auth.service';
import { getUserPreference, setUserPreference } from '../services/user.service';

/**
 * «Tipo: Públicos y privados / Públicos / Privados» (2026-12-24, Leidy: «siempre debe haber un filtro de público o privado»).
 * Un solo valor para Contratación Pública y Operaciones, guardado en la cuenta de cada persona: lo que elige en una pantalla
 * se mantiene en las demás. El prefijo `columnas:` es porque el servidor solo acepta prefijos de una lista cerrada.
 */
export type TipoEntidad = '' | 'PUBLICA' | 'PRIVADA';

const CLAVE = 'columnas:tipo-entidad';
const EVENTO = 'gemeseg:tipo-entidad';
const valido = (v: unknown): TipoEntidad => (v === 'PUBLICA' || v === 'PRIVADA' ? v : '');
const leerCache = (): TipoEntidad => {
  try { return valido(localStorage.getItem(CLAVE)); } catch { return ''; }
};

export function useTipoEntidad(): [TipoEntidad, (v: string) => void] {
  const [tipo, setTipo] = useState<TipoEntidad>(leerCache);

  useEffect(() => {
    let vivo = true;
    const otro = (e: Event) => setTipo(valido((e as CustomEvent).detail));
    window.addEventListener(EVENTO, otro);
    getUserPreference(CLAVE)
      .then((v) => {
        if (!vivo || !Array.isArray(v)) return;
        const t = valido(v[0]);
        setTipo(t);
        try { localStorage.setItem(CLAVE, t); } catch { /* sin caché en este navegador */ }
      })
      .catch((err) => console.error(err));
    return () => { vivo = false; window.removeEventListener(EVENTO, otro); };
  }, []);

  const cambiar = useCallback((v: string) => {
    const t = valido(v);
    try { localStorage.setItem(CLAVE, t); } catch { /* idem */ }
    window.dispatchEvent(new CustomEvent(EVENTO, { detail: t }));
    setUserPreference(CLAVE, [t || 'TODOS']).catch((err) => console.error(err));
  }, []);

  return [tipo, cambiar];
}

interface EntidadTipo { id: number; nombre: string; tipo: string | null }

const clave = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Última lista de entidades leída: así el filtro se aplica al instante y no «carga después» de haberlo elegido. */
let listaEntidades: EntidadTipo[] | null = null;

/** Para las listas que solo traen la entidad (por número o por nombre): dice si una fila pasa el filtro elegido. */
export function useFiltroEntidad() {
  const [tipo, setTipo] = useTipoEntidad();
  const [lista, setLista] = useState<EntidadTipo[] | null>(listaEntidades);
  useEffect(() => {
    // Se lee al entrar (aunque no haya filtro) y se refresca al elegirlo. Sin permiso para la lista, el error
    // queda en la consola y el filtro no descarta nada, como antes.
    let vivo = true;
    api.get<EntidadTipo[]>('/contratacion-publica/entidades/tipos')
      .then((r) => { listaEntidades = r.data; if (vivo) setLista(r.data); })
      .catch((err) => console.error(err));
    return () => { vivo = false; };
  }, [tipo]);

  const mapas = useMemo(() => ({
    porId: new Map((lista ?? []).map((e) => [e.id, valido(e.tipo) || 'PUBLICA'])),
    porNombre: new Map((lista ?? []).map((e) => [clave(e.nombre), valido(e.tipo) || 'PUBLICA'])),
  }), [lista]);

  /** Con un filtro puesto, lo que no es de ninguna entidad (general de la empresa) no es ni público ni privado. */
  const coincide = useCallback((ref: { id?: number | null; nombre?: string | null; tipo?: string | null }): boolean => {
    if (!tipo) return true;
    if (ref.tipo) return ref.tipo === tipo;
    if (lista === null) return true;
    const t = (ref.id ? mapas.porId.get(ref.id) : undefined) ?? (ref.nombre ? mapas.porNombre.get(clave(ref.nombre)) : undefined);
    return t === tipo;
  }, [tipo, lista, mapas]);

  return { tipo, setTipo, coincide };
}

/** Para las listas que solo traen el puesto (armas, movimientos…). Lo que no está en ningún puesto no es ni público ni privado. */
export function useFiltroPuesto() {
  const [tipo, setTipo] = useTipoEntidad();
  const [mapa, setMapa] = useState<Map<number, TipoEntidad> | null>(null);
  useEffect(() => {
    if (!tipo) return;
    let vivo = true;
    api.get<{ id: number; tipo: string | null }[]>('/contratacion-publica/entidades/tipos-puesto')
      .then((r) => { if (vivo) setMapa(new Map(r.data.map((p) => [p.id, valido(p.tipo) || 'PUBLICA']))); })
      .catch((err) => console.error(err));
    return () => { vivo = false; };
  }, [tipo]);

  const coincide = useCallback(
    (puestoId: number | null | undefined) => !tipo || mapa === null || (!!puestoId && mapa.get(puestoId) === tipo),
    [tipo, mapa],
  );

  return { tipo, setTipo, coincide };
}
