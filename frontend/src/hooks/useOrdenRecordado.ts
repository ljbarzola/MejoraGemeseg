import { useCallback, useEffect, useRef, useState } from 'react';
import { getUserPreference, setUserPreference } from '../services/user.service';
import type { SortDirection } from './useSortableTable';

export interface OrdenTabla {
  campo: string;
  dir: SortDirection;
}

const claveCache = (clave: string) => `orden:${clave}`;

function guardarCache(clave: string, valor: OrdenTabla | null) {
  try {
    localStorage.setItem(claveCache(clave), JSON.stringify(valor ? [valor.campo, valor.dir] : []));
  } catch {
    /* no se recuerda en este navegador, y ya */
  }
}

/**
 * Orden elegido en una tabla, recordado por persona en SU CUENTA (`UserPreference`, prefijo `orden:`),
 * igual que las columnas de `useColumnPreferences`. localStorage es solo la caché para pintar sin
 * esperar al servidor; si la cuenta responde, manda lo guardado allí.
 *
 * `null` significa «sin orden elegido» (se respeta si la persona quitó el orden con el botón de la
 * cabecera). El valor inicial se usa solo cuando esa persona todavía no eligió nada.
 */
export function useOrdenRecordado(clave: string, porDefecto: OrdenTabla | null) {
  const [orden, setOrdenEstado] = useState<OrdenTabla | null>(() => {
    try {
      const crudo = localStorage.getItem(claveCache(clave));
      if (crudo !== null) {
        const valor = JSON.parse(crudo);
        if (Array.isArray(valor) && valor.length === 0) return null;
        if (Array.isArray(valor) && valor.length === 2) {
          const [campo, dir] = valor;
          if (typeof campo === 'string' && (dir === 'asc' || dir === 'desc')) return { campo, dir };
        }
      }
    } catch {
      /* localStorage no disponible o dato corrupto: se usa el valor por defecto */
    }
    return porDefecto;
  });

  // Si la persona cambia el orden antes de que responda el servidor, esa respuesta vieja no lo pisa.
  const cambioLocal = useRef(false);

  useEffect(() => {
    let vigente = true;
    getUserPreference(claveCache(clave))
      .then((valor) => {
        if (!vigente || cambioLocal.current || !Array.isArray(valor)) return;
        if (valor.length === 0) {
          setOrdenEstado(null);
          guardarCache(clave, null);
          return;
        }
        const [campo, dir] = valor;
        if (typeof campo !== 'string' || (dir !== 'asc' && dir !== 'desc')) return;
        const siguiente: OrdenTabla = { campo, dir: dir === 'asc' ? 'asc' : 'desc' };
        setOrdenEstado(siguiente);
        guardarCache(clave, siguiente);
      })
      .catch(() => {
        /* sin respuesta del servidor: se queda con la caché local o el valor por defecto */
      });
    return () => {
      vigente = false;
    };
  }, [clave]);

  const setOrden = useCallback(
    (siguiente: OrdenTabla | null) => {
      cambioLocal.current = true;
      setOrdenEstado(siguiente);
      guardarCache(clave, siguiente);
      setUserPreference(claveCache(clave), siguiente ? [siguiente.campo, siguiente.dir] : []).catch(() => {
        /* el orden ya se aplicó en pantalla; si no se pudo guardar en la cuenta, se conserva en este navegador */
      });
    },
    [clave],
  );

  return { orden, setOrden };
}
