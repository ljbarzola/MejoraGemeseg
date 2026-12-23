import { api } from './auth.service';

export interface Company {
  id: number;
  name: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
  domain: string | null;
  // Datos legales que se usan en los documentos de RRHH (variables «RUC» y «Representante legal»).
  ruc?: string | null;
  representanteLegal?: string | null;
  /** Solo lectura (GET /companies/mine): lo que ya está en Facturación electrónica. */
  rucFacturacion?: string | null;
  razonSocialFacturacion?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { users: number };
}

export async function getCompanies(): Promise<Company[]> {
  const res = await api.get<Company[]>('/companies');
  return res.data;
}

export async function getCompany(id: number): Promise<Company> {
  const res = await api.get<Company>(`/companies/${id}`);
  return res.data;
}

export async function getCompanyBySlug(slug: string): Promise<Company> {
  const res = await api.get<Company>(`/companies/slug/${slug}`);
  return res.data;
}

/** null = ninguna empresa usa ese dominio (el servidor responde 200 vacío). */
export async function getCompanyByDomain(domain: string): Promise<Company | null> {
  const res = await api.get<Company | null>(`/companies/domain/${encodeURIComponent(domain)}`);
  return res.data && typeof res.data === 'object' ? res.data : null;
}

/** La empresa de quien tiene la sesión abierta (`GET /companies/mine`). */
export async function getMyCompany(): Promise<Company> {
  const res = await api.get<Company>('/companies/mine');
  return res.data;
}

/**
 * La marca (logo y colores) de la empresa de quien tiene la sesión abierta, o `null` si es super
 * administrador (no pertenece a ninguna). La puede pedir cualquier persona de la empresa, a
 * diferencia de `getMyCompany`, que exige poder abrir «Mi Empresa».
 */
export async function getMyTheme(): Promise<Company | null> {
  const res = await api.get<Company | null>('/companies/mine/theme');
  return res.data || null;
}

export interface CreateCompanyPayload extends Partial<Company> {
  adminFullName: string;
  adminEmail: string;
  adminPassword: string;
}

export async function createCompany(data: CreateCompanyPayload): Promise<Company> {
  const res = await api.post<Company>('/companies', data);
  return res.data;
}

export async function updateCompany(id: number, data: Partial<Company>): Promise<Company> {
  const res = await api.patch<Company>(`/companies/${id}`, data);
  return res.data;
}

export async function deleteCompany(id: number): Promise<void> {
  await api.delete(`/companies/${id}`);
}

export async function uploadCompanyLogo(id: number, file: File): Promise<Company> {
  const formData = new FormData();
  formData.append('logo', file);
  const res = await api.post<Company>(`/companies/${id}/logo`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data;
}
