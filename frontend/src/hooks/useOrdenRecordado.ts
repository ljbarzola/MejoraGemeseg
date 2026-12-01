import { useCallback, useEffect, useRef, useState } from 'react';
import { getUserPreference, setUserPreference } from '../services/user.service';
import type { SortDirection } from './useSortableTable';

export interface OrdenTabla {
  campo: string;
  dir: SortDirection;
}

const claveCache = (clave: string) => `orden:${clave}`;

/** Lo que se guarda: cada columna con su dirección, en el orden en que se aplican (`["status:asc", "priority:desc"]`). */
type OrdenGuardado = string[];

function aGuardado(ordenes: OrdenTabla[]): OrdenGuardado {
  return ordenes.map((o) => `${o.campo}:${o.dir}`);
}

/**
 * Lee lo guardado. Acepta el formato viejo (una sola columna: `["status", "asc"]`) y el nuevo
 * (`["status:asc", "priority:desc"]`). Devuelve `null` si el dato no se entiende.
 */
function desdeGuardado(valor: unknown): OrdenTabla[] | null {
  if (!Array.isArray(valor) || !valor.every((v) => typeof v === 'string')) return null;
  if (valor.length === 0) return [];
  // Formato viejo: [campo, dir].
  if (valor.length === 2 && (valor[1] === 'asc' || valor[1] === 'desc')) {
    return [{ campo: valor[0], dir: valor[1] }];
  }
  const ordenes: OrdenTabla[] = [];
  for (const item of valor) {
    const corte = item.lastIndexOf(':');
    if (corte <= 0) continue;
    const campo = item.slice(0, corte);
    const dir = item.slice(corte + 1);
    if (dir !== 'asc' && dir !== 'desc') continue;
    ordenes.push({ campo, dir });
  }
  return ordenes;
}

function guardarCache(clave: string, valor: OrdenTabla[]) {
  try {
    localStorage.setItem(claveCache(clave), JSON.stringify(aGuardado(valor)));
  } catch {
    /* no se recuerda en este navegador, y ya */
  }
}

/**
 * Orden de una tabla, recordado por persona en SU CUENTA (`UserPreference`, prefijo `orden:`), igual que las
 * columnas de `useColumnPreferences`. localStorage es solo la caché para pintar sin esperar al servidor; si la
 * cuenta responde, manda lo guardado allí.
 *
 * Es una LISTA: la primera columna es la que manda y las siguientes ordenan dentro de las anteriores
 * («prioridad y luego estado» = primero por prioridad y, entre las de igual prioridad, por estado).
 *
 * Una lista vacía significa «sin orden elegido» (se respeta si la persona quitó el orden con el botón de la
 * cabecera). El valor por defecto se usa solo cuando esa persona todavía no eligió nada.
 */
export function useOrdenRecordado(clave: string, porDefecto: OrdenTabla[]) {
  const [ordenes, setOrdenesEstado] = useState<OrdenTabla[]>(() => {
    try {
      const crudo = localStorage.getItem(claveCache(clave));
      if (crudo !== null) {
        const valor = desdeGuardado(JSON.parse(crudo));
        if (valor) return valor;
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
        if (!vigente || cambioLocal.current) return;
        const leido = desdeGuardado(valor);
        if (!leido) return;
        setOrdenesEstado(leido);
        guardarCache(clave, leido);
      })
      .catch(() => {
        /* sin respuesta del servidor: se queda con la caché local o el valor por defecto */
      });
    return () => {
      vigente = false;
    };
  }, [clave]);

  const setOrdenes = useCallback(
    (siguiente: OrdenTabla[]) => {
      cambioLocal.current = true;
      setOrdenesEstado(siguiente);
      guardarCache(clave, siguiente);
      setUserPreference(claveCache(clave), aGuardado(siguiente)).catch(() => {
        /* el orden ya se aplicó en pantalla; si no se pudo guardar en la cuenta, se conserva en este navegador */
      });
    },
    [clave],
  );

  return { ordenes, setOrdenes };
}
