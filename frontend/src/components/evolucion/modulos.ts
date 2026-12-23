/** Nombre y entrada de cada módulo en la Dashboard de Gerencia (la clave es la del endpoint `/evolucion/<modulo>/…`). */
export const MODULOS_EVOLUCION: Record<string, { label: string; ruta: string }> = {
  contabilidad: { label: 'Contabilidad', ruta: '/contabilidad' },
  rrhh: { label: 'Recursos Humanos', ruta: '/rrhh' },
  custodias: { label: 'Custodias', ruta: '/custodias' },
  cacao: { label: 'Cacao', ruta: '/cacao' },
  operaciones: { label: 'Operaciones', ruta: '/operaciones' },
  ventas: { label: 'Ventas y CRM', ruta: '/ventas' },
  buzon: { label: 'Quejas y sugerencias', ruta: '/rrhh/quejas/gestion' },
  encuestas: { label: 'Encuestas', ruta: '/rrhh/encuestas/gestion' },
  sistemas: { label: 'Sistemas', ruta: '/sistemas/dashboard' },
  marketing: { label: 'Marketing', ruta: '/marketing' },
  tareas: { label: 'Tareas y proyectos', ruta: '/projects' },
};

export const ORDEN_MODULOS = ['contabilidad', 'rrhh', 'custodias', 'cacao', 'operaciones', 'ventas', 'marketing', 'buzon', 'encuestas', 'sistemas', 'tareas'];
