import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';
import { resolveLogoUrl } from '../../../contexts/ThemeContext';
import { getEmpresaPublicaPortal, perfilGuardadoPortal } from '../../../services/custodiaPortal.service';
import type { EmpresaPortal } from '../../../types/custodiaPortal';

// Marca neutra mientras no se sabe de qué empresa es el portal (no hay nada de ninguna empresa escrito a mano).
const NEUTRA = { primary: '#100F31', secondary: '#12375F', accent: '#EE3B1B', bg: '#f8fafc', text: '#1e293b' };

/** Las variables de color de la app, con los colores de la empresa del portal. */
export function variablesMarca(e: EmpresaPortal | null): Record<string, string> {
  const primary = e?.primaryColor || NEUTRA.primary;
  const secondary = e?.secondaryColor || NEUTRA.secondary;
  const accent = e?.accentColor || NEUTRA.accent;
  const bg = e?.bgColor || NEUTRA.bg;
  const text = e?.textColor || NEUTRA.text;
  return {
    '--azul-oscuro': primary,
    '--azul-claro': secondary,
    '--naranja': accent,
    '--gris-claro': bg,
    '--company-primary': primary,
    '--company-secondary': secondary,
    '--company-accent': accent,
    '--company-bg': bg,
    '--company-text': text,
  };
}

/**
 * Logo y colores de la empresa del portal. Antes de entrar salen del `?empresa=` de los enlaces (o de la última sesión
 * guardada en este navegador); dentro del portal, del perfil. Los colores se aplican al contenedor del portal y también
 * a la raíz del documento mientras está abierto (los menús de «Columnas» y de filtros se pintan en el body), y se
 * devuelven al salir para no cambiarle la marca a quien también usa la app interna.
 */
export function useMarcaPortal(empresaDelPerfil?: EmpresaPortal | null) {
  const { search } = useLocation();
  const slug = useMemo(() => new URLSearchParams(search).get('empresa')?.trim().toLowerCase() || '', [search]);
  const [publica, setPublica] = useState<EmpresaPortal | null>(() => {
    const guardada = perfilGuardadoPortal()?.empresa ?? null;
    return guardada && (!slug || guardada.slug === slug) ? guardada : null;
  });

  useEffect(() => {
    if (empresaDelPerfil || !slug || publica?.slug === slug) return;
    let vigente = true;
    getEmpresaPublicaPortal(slug)
      .then((e) => { if (vigente) setPublica(e); })
      .catch(() => { /* sin marca: se queda la neutra */ });
    return () => { vigente = false; };
  }, [slug, empresaDelPerfil, publica?.slug]);

  const empresa = empresaDelPerfil ?? publica;
  const variables = useMemo(() => variablesMarca(empresa), [empresa]);

  useEffect(() => {
    const raiz = document.documentElement;
    const claves = Object.keys(variables);
    const previos = claves.map((k) => raiz.style.getPropertyValue(k));
    // Un tick después: el proveedor de la app aplica su propia marca guardada al montarse y no debe pisar la del portal.
    const t = window.setTimeout(() => claves.forEach((k) => raiz.style.setProperty(k, variables[k])), 0);
    return () => {
      window.clearTimeout(t);
      claves.forEach((k, i) => { if (previos[i]) raiz.style.setProperty(k, previos[i]); else raiz.style.removeProperty(k); });
    };
  }, [variables]);

  // Una pantalla pública del portal no debe indexarse.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => { document.head.removeChild(meta); };
  }, []);

  const logo = empresa ? resolveLogoUrl(empresa.logoUrl, empresa.slug) : null;
  const estilo = variables as unknown as CSSProperties;
  return { empresa, logo, estilo, slug: empresa?.slug || slug };
}

/** El slug de la empresa del enlace (`?empresa=`) o, si no viene, el de la última sesión de este navegador. */
export function usePortalSlug(): string {
  const { search } = useLocation();
  const delEnlace = new URLSearchParams(search).get('empresa')?.trim().toLowerCase() || '';
  return delEnlace || perfilGuardadoPortal()?.empresa.slug || '';
}

/** `/portal/ingresar` + `?empresa=<slug>` cuando se conoce la empresa (para que el logo salga antes de entrar). */
export const rutaPortal = (ruta: string, slug: string) => (slug ? `${ruta}?empresa=${encodeURIComponent(slug)}` : ruta);
