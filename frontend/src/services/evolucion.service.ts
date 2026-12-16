import { api, getUser } from './auth.service';

export type UnidadEvolucion = 'usd' | 'n' | 'kg' | 'pct' | 'dias';
export type TipoGraficoEvolucion = 'linea' | 'barras' | 'barras-apiladas';

export interface PuntoMes {
  mes: string; // YYYY-MM
  valor: number | null;
  origen?: 'FOTO' | 'RECONSTRUIDO';
}

export interface SerieEvolucion {
  clave: string;
  nombre: string;
  color: string;
  puntos: PuntoMes[];
  anioAnterior: PuntoMes[];
}

export interface IndicadorEvolucion {
  modulo: string;
  clave: string;
  titulo: string;
  ayuda: string | null;
  unidad: UnidadEvolucion;
  tipo: TipoGraficoEvolucion;
  valor: 'flujo' | 'stock';
  ruta: string;
  mesActual: string;
  meses: number;
  aproximada: boolean;
  cuentaDesde: string | null;
  series: SerieEvolucion[];
}

export interface ResumenEvolucion extends IndicadorEvolucion {
  /** Clave de la serie cuya cifra se muestra; `*` = suma de todas. */
  serieResumen: string;
}

export interface CatalogoEvolucion {
  modulo: string;
  clave: string;
  titulo: string;
  unidad: UnidadEvolucion;
  tipo: TipoGraficoEvolucion;
  ruta: string;
  principal: boolean;
}

// El super administrador no tiene empresa propia: elige una en Gerencia y se manda como `companyId` (el servidor
// lo ignora para el resto de personas). Se recuerda mientras dure la pestaña.
const CLAVE_EMPRESA = 'gerencia_empresa';
export const getEmpresaEvolucion = (): number | null => {
  const n = Number(sessionStorage.getItem(CLAVE_EMPRESA));
  return Number.isInteger(n) && n > 0 ? n : null;
};
export const setEmpresaEvolucion = (id: number | null) => {
  if (id) sessionStorage.setItem(CLAVE_EMPRESA, String(id)); else sessionStorage.removeItem(CLAVE_EMPRESA);
};
const empresa = () => (getUser()?.companyId ? {} : { companyId: getEmpresaEvolucion() ?? undefined });

// Contrato único: GET /evolucion/<modulo>/<clave>/serie?meses=6|12|24
export const getSerieEvolucion = (modulo: string, clave: string, meses: number): Promise<IndicadorEvolucion> =>
  api.get(`/evolucion/${modulo}/${clave}/serie`, { params: { meses, ...empresa() } }).then((r) => r.data);

export const getResumenEvolucion = (): Promise<ResumenEvolucion[]> => api.get('/evolucion/resumen', { params: empresa() }).then((r) => r.data);

export const getCatalogoEvolucion = (): Promise<CatalogoEvolucion[]> => api.get('/evolucion/catalogo').then((r) => r.data);
