// Tipos del Cotizador de Ventas y CRM (lo que devuelve y recibe /ventas/cotizador/*).
import type { CotCustodiaLine } from './custodia';

export type CotKind = 'EQUIPO' | 'MATERIAL' | 'SERVICIO';

/** Producto del catálogo. El `code` (EQ-0001...) lo asigna el servidor y no cambia nunca. */
export interface CotProduct {
  id: number;
  kind: CotKind;
  code: string;
  category: string;
  subcategory: string;
  model: string;
  name: string;
  description: string;
  unit: string;
  defaultQty: number;
  unitCost: number;
  monthlyCost: number;
  annualCost: number;
  hasProfit: boolean;
  hasInstall: boolean;
  supplier: string;
  lastUpdate: string | null;
  notes: string;
  /** Precio mínimo de venta antes de IVA; null = sin mínimo. Solo genera un aviso. */
  minPrice: number | null;
  isActive: boolean;
  /** Última vez que se editó el producto en el catálogo (ISO). */
  updatedAt?: string | null;
}

export interface CotInstall {
  id: number;
  code: string;
  category: string;
  subcategory: string;
  name: string;
  unitCost: number;
  notes: string;
  isActive: boolean;
  updatedAt?: string | null;
}

/** Precio con el que se cotizó un producto: la cotización lo conserva aunque el catálogo cambie. */
export interface CotSnap {
  cost: number;
  hasGanancia: boolean;
  hasInstalacion: boolean;
  isService: boolean;
  supplier: string;
}

export interface CotProductLine {
  code: string;
  qty: number;
  installActive: boolean;
  techCost: number;
  customMargin: number | null;
  snap?: CotSnap;
  /**
   * Plazo en meses de un servicio que se cobra por mes (GPS ×12, ×24, ×36…). `qty` son los equipos o unidades
   * y el total de la línea es precio mensual × qty × meses. Sin plazo (cotizaciones viejas, equipos, materiales)
   * cuenta como 1, así que el total de lo ya guardado no cambia.
   */
  meses?: number;
  /** Solo líneas importadas del cotizador antiguo que se guardaron por posición y no por código. */
  legacyPosition?: number;
}

export interface CotKitLine {
  isKit: true;
  kitName: string;
  qty: number;
  kitComponents: CotProductLine[];
}

export interface CotInstallLine {
  isInstallService: true;
  id: string;
  description: string;
  category: string;
  subcategory: string;
  cost: number;
  qty: number;
  customCost: number | null;
  customMargin: number | null;
}

export type CotLine = CotProductLine | CotKitLine | CotInstallLine | CotCustodiaLine;

export const isKitLine = (l: CotLine): l is CotKitLine => 'isKit' in l && l.isKit === true;
export const isInstallLine = (l: CotLine): l is CotInstallLine =>
  'isInstallService' in l && l.isInstallService === true;
/** Servicio de custodia móvil con su cálculo guardado (ver utils/cotizador/custodia.ts). */
export const isCustodiaLine = (l: CotLine): l is CotCustodiaLine => 'isCustodia' in l && l.isCustodia === true;
export const isProductLine = (l: CotLine): l is CotProductLine =>
  !isKitLine(l) && !isInstallLine(l) && !isCustodiaLine(l);

export type DiscountType = 'none' | 'percent' | 'fixed';

export type CotStatus = 'borrador' | 'enviada' | 'vista' | 'aceptada' | 'rechazada' | 'vencida';

export const COT_STATUS_ORDER: CotStatus[] = [
  'borrador',
  'enviada',
  'vista',
  'aceptada',
  'rechazada',
  'vencida',
];

export const COT_STATUS_LABEL: Record<CotStatus, string> = {
  borrador: 'Borrador',
  enviada: 'Enviada',
  vista: 'Vista',
  aceptada: 'Aceptada',
  rechazada: 'Rechazada',
  vencida: 'Vencida',
};

export const COT_STATUS_COLOR: Record<CotStatus, string> = {
  borrador: '#718096',
  enviada: '#2b6cb0',
  vista: '#805ad5',
  aceptada: '#2f855a',
  rechazada: '#c53030',
  vencida: '#b7791f',
};

export interface CotClientData {
  name: string;
  ruc: string;
  address: string;
  contact: string;
  phone: string;
  email: string;
}

export const EMPTY_CLIENT: CotClientData = {
  name: '',
  ruc: '',
  address: '',
  contact: '',
  phone: '',
  email: '',
};

/** Cómo ve el usuario una cotización: dueño, edición total, compartida o administrador (solo lectura). */
export type CotQuoteAccess = 'owner' | 'editor' | 'shared' | 'admin';

export interface CotQuote {
  id: number;
  quoteNumber: string;
  quoteDate: string;
  ownerId: number;
  ownerName: string;
  /** Teléfono actual del dueño (encabezado del PDF); null si no tiene. */
  ownerPhone: string | null;
  vendorName: string;
  client: CotClientData;
  items: CotLine[];
  status: CotStatus;
  installMargin: number;
  supplierMargins: Record<string, number>;
  discountType: DiscountType;
  discountValue: number;
  conditions: string;
  notes: string;
  /** Pilar del que se tomaron las condiciones generales precargadas (null en cotizaciones viejas). */
  pilar: string | null;
  createdAt: string;
  updatedAt: string;
  access: CotQuoteAccess | null;
  canEdit: boolean;
  canDelete: boolean;
  canShare: boolean;
}

export interface CotKitComponent {
  code: string;
  qty: number;
  included: boolean;
}

export interface CotKit {
  id: number;
  name: string;
  components: CotKitComponent[];
  createdBy: number | null;
  createdAt: string;
}

export interface CotTemplate {
  id: number;
  name: string;
  description: string;
  clientType: string;
  industry: string;
  client: Partial<CotClientData>;
  items: CotLine[];
  supplierMargins: Record<string, number>;
  installMargin: number;
  isSample: boolean;
  createdBy: number | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CotShareUser {
  userId: number;
  fullName: string;
  createdAt?: string;
}

export interface CotUserOption {
  id: number;
  fullName: string;
  position: string | null;
}

// ---------- Fichas comerciales (2026-12-02) ----------

export type CotFichaEstado = 'BORRADOR' | 'REVISION' | 'APROBADA';
export type CotFichaAlcance = 'PRODUCTO' | 'FAMILIA';

/** Textos de una ficha: orientación comercial SIN precios (los precios salen del catálogo). */
export interface CotFichaTextos {
  queEs: string;
  paraQuien: string;
  cuandoConviene: string;
  ofrecerJunto: string;
  preguntarAlCliente: string;
  noPrometer: string;
}

export interface CotFicha extends CotFichaTextos {
  id: number;
  alcance: CotFichaAlcance;
  productCode: string | null;
  familia: string | null;
  /** Nombre del producto o de la familia que describe. */
  titulo: string;
  subcategoria: string;
  estado: CotFichaEstado;
  origen: 'MANUAL' | 'AGENTE' | string;
  aprobadaPorNombre: string | null;
  aprobadaEn: string | null;
  creadaPorNombre: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CotFichasPendientes {
  familias: { familia: string; productos: number; cotizado: number }[];
  productos: { code: string; name: string; subcategoria: string; cotizado: number }[];
}
