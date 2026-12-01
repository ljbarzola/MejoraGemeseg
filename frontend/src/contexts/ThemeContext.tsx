import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { getCompanyBySlug, getCompanyByDomain, getMyTheme, type Company } from '../services/company.service';
import { isAuthenticated } from '../services/auth.service';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

function resolveLogoUrl(logoUrl: string | null, _slug: string): string | null {
  // Sin logo cargado no se inventa un archivo: antes se armaba `/resources/logo-<slug>.png`, que solo
  // existe para GEMESEG, así que una empresa nueva mostraba una imagen rota en el login y en el menú.
  if (!logoUrl) return null;
  if (logoUrl.startsWith('/uploads/')) return `${API_URL}${logoUrl}`;
  return logoUrl;
}

interface CompanyTheme extends Company {}

const DEFAULT_THEME: CompanyTheme = {
  id: 1,
  name: 'GEMESEG',
  slug: 'gemeseg',
  logoUrl: null,
  primaryColor: '#100F31',
  secondaryColor: '#12375F',
  accentColor: '#EE3B1B',
  bgColor: '#f8fafc',
  textColor: '#1e293b',
  domain: '@gemeseg.com',
  createdAt: '',
  updatedAt: '',
};

interface ThemeContextType {
  theme: CompanyTheme;
  loading: boolean;
  applyTheme: (theme: CompanyTheme) => void;
  loadThemeBySlug: (slug: string) => Promise<void>;
  loadThemeByDomain: (domain: string) => Promise<boolean>;
  /** Marca de la empresa a la que PERTENECE quien tiene la sesión (no la del dominio de su correo). */
  loadThemeForSession: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: DEFAULT_THEME,
  loading: false,
  applyTheme: () => {},
  loadThemeBySlug: async () => {},
  loadThemeByDomain: async () => false,
  loadThemeForSession: async () => {},
});

const THEME_CACHE_KEY = 'company_theme_by_domain';

function domainKey(domain: string): string {
  return domain.replace(/^@/, '').trim().toLowerCase();
}

function readThemeCache(): Record<string, CompanyTheme> {
  try {
    const raw = localStorage.getItem(THEME_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function cachedThemeForDomain(domain: string): CompanyTheme | null {
  return readThemeCache()[domainKey(domain)] || null;
}

function writeThemeCache(domain: string, theme: CompanyTheme) {
  const all = readThemeCache();
  all[domainKey(domain)] = theme;
  localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(all));
}

export function CompanyProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<CompanyTheme>(() => {
    const saved = localStorage.getItem('company_theme');
    if (saved) {
      try { return JSON.parse(saved); } catch { /* ignore */ }
    }
    return DEFAULT_THEME;
  });
  const [loading, setLoading] = useState(false);
  const domainRequest = useRef('');

  const applyTheme = useCallback((t: CompanyTheme) => {
    const root = document.documentElement;
    root.style.setProperty('--azul-oscuro', t.primaryColor);
    root.style.setProperty('--azul-claro', t.secondaryColor);
    root.style.setProperty('--naranja', t.accentColor);
    root.style.setProperty('--gris-claro', t.bgColor);
    root.style.setProperty('--company-primary', t.primaryColor);
    root.style.setProperty('--company-secondary', t.secondaryColor);
    root.style.setProperty('--company-accent', t.accentColor);
    root.style.setProperty('--company-bg', t.bgColor);
    root.style.setProperty('--company-text', t.textColor);
    localStorage.setItem('company_theme', JSON.stringify(t));
    setTheme(t);
  }, []);

  const loadThemeBySlug = useCallback(async (slug: string) => {
    setLoading(true);
    try {
      const company = await getCompanyBySlug(slug);
      applyTheme({ ...company, logoUrl: resolveLogoUrl(company.logoUrl, slug) });
    } catch {
      // Si el slug no existe, no cambiar el tema — mantener el actual
    } finally {
      setLoading(false);
    }
  }, [applyTheme]);

  const loadThemeByDomain = useCallback(async (domain: string) => {
    const key = domainKey(domain);
    if (!key.includes('.') || (key.split('.').pop() || '').length < 2) return false;
    domainRequest.current = key;
    const cached = readThemeCache()[key];
    if (cached) applyTheme(cached);
    try {
      const company = await getCompanyByDomain(key);
      if (domainRequest.current !== key) return true;
      const next = { ...company, logoUrl: resolveLogoUrl(company.logoUrl, company.slug) };
      writeThemeCache(key, next);
      applyTheme(next);
      return true;
    } catch {
      return !!cached && domainRequest.current === key;
    }
  }, [applyTheme]);

  // La marca de una persona con sesión sale de SU empresa (`companyId`), nunca del dominio de su correo:
  // una empresa puede no tener dominio y sus cuentas ser gmail, hotmail, outlook o cualquier otro. El
  // dominio solo sirve en la pantalla de acceso, antes de saber quién es (ver LoginPage).
  const loadThemeForSession = useCallback(async () => {
    // Una consulta por dominio que siga en vuelo no debe pisar la marca real al llegar tarde.
    domainRequest.current = '';
    try {
      const company = await getMyTheme();
      if (!company) {
        // Super administrador: no pertenece a ninguna empresa, va con la marca por defecto.
        applyTheme(DEFAULT_THEME);
        return;
      }
      applyTheme({ ...company, logoUrl: resolveLogoUrl(company.logoUrl, company.slug) });
    } catch {
      // Sin red o sesión caída: se queda la marca que ya estaba, no se inventa otra.
    }
  }, [applyTheme]);

  useEffect(() => {
    applyTheme(theme);
    // Al recargar la página, la marca guardada puede estar vieja (otro usuario la cambió, o es de otra sesión).
    if (isAuthenticated()) void loadThemeForSession();
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, loading, applyTheme, loadThemeBySlug, loadThemeByDomain, loadThemeForSession }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useCompany() {
  return useContext(ThemeContext);
}

export { resolveLogoUrl };
