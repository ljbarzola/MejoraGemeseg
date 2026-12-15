export interface Tool {
  id: number;
  name: string;
  category: string | null;
  _count?: { assignments: number };
}

export interface ToolAssignment {
  id: number;
  toolId: number;
  userId: number;
  version: string | null;
  licenseKey: string | null;
  assignedAt: string;
  createdAt: string;
  tool: { id: number; name: string; category: string | null };
  user: { id: number; fullName: string; email: string };
}

export interface UserWithTools {
  id: number;
  fullName: string;
  email: string;
  role: string;
  toolAssignments: {
    id: number;
    tool: { id: number; name: string; category: string | null };
    version: string | null;
    licenseKey: string | null;
  }[];
}

export interface ToolAuditLog {
  id: number;
  assignmentId: number;
  action: string;
  performedBy: number;
  details: string | null;
  createdAt: string;
  performer: { id: number; fullName: string; email: string };
}

/** Licencia de software con fecha de renovación y aviso (p. ej. el software contable). `renovacion` es `AAAA-MM-DD`. */
export interface LicenciaRenovacion {
  id: number;
  companyId: number;
  nombre: string;
  /** Empresa o sucursal a la que pertenece (Matriz, Sucursal…). */
  empresa: string | null;
  renovacion: string;
  /** Cuántos días antes de la renovación se avisa. */
  avisoDias: number;
  notas: string | null;
}

/** Días que faltan para renovar (negativo = ya venció), contando días de calendario de hoy. */
export function diasParaRenovar(renovacion: string, hoy = new Date()): number {
  const [a, m, d] = renovacion.split('-').map(Number);
  const objetivo = Date.UTC(a, m - 1, d);
  const base = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.round((objetivo - base) / 86400000);
}

/** Estado de una licencia según sus días: vencida, por renovar (dentro del aviso) o vigente. */
export function estadoLicencia(l: LicenciaRenovacion, hoy = new Date()): 'VENCIDA' | 'POR_RENOVAR' | 'VIGENTE' {
  const dias = diasParaRenovar(l.renovacion, hoy);
  if (dias < 0) return 'VENCIDA';
  return dias <= l.avisoDias ? 'POR_RENOVAR' : 'VIGENTE';
}

export const ESTADO_LICENCIA_ETIQUETA = { VENCIDA: 'Vencida', POR_RENOVAR: 'Por renovar', VIGENTE: 'Vigente' } as const;
export const ESTADO_LICENCIA_COLOR = {
  VENCIDA: { bg: '#fed7d7', fg: '#c53030' },
  POR_RENOVAR: { bg: '#feebc8', fg: '#c05621' },
  VIGENTE: { bg: '#c6f6d5', fg: '#276749' },
} as const;

export const textoDias = (dias: number): string =>
  dias < 0 ? `Venció hace ${-dias} ${-dias === 1 ? 'día' : 'días'}` : dias === 0 ? 'Vence hoy' : `En ${dias} ${dias === 1 ? 'día' : 'días'}`;
