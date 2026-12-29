/**
 * De qué sección de permisos es una ruta de la app. Espejo de los `SectionRoute` de `App.tsx`: una ruta nueva o que
 * cambie de sección se actualiza en los dos. `null` = cualquiera con sesión puede abrirla (o no es de ningún módulo).
 * «OFICINA» es la regla especial de Sistemas → Agentes (ver `OficinaRoute`).
 */
const REGLAS: [RegExp, string | null][] = [
  // Redirecciones y excepciones primero.
  [/^\/operaciones\/(viajes|clientes)(\/|$)/, 'CUSTODIAS'],
  [/^\/custodias\/nomina(\/|$)/, 'CONTABILIDAD'],
  [/^\/contratacion-publica\/(horarios|bitacoras)(\/|$)/, 'OPERACIONES'],
  [/^\/rrhh\/quejas\/?$/, 'QUEJAS'],
  [/^\/rrhh\/encuestas\/?$/, 'ENCUESTAS'],
  [/^\/sistemas\/(agentes|oficina)(\/|$)/, 'OFICINA'],
  [/^\/admin\/agents(\/|$)/, 'OFICINA'],
  [/^\/admin\/companies(\/|$)/, 'COMPANIES'],
  [/^\/admin\/company-settings(\/|$)/, 'COMPANY_SETTINGS'],
  [/^\/cacao\/(settlements|price-fixings|anticipos|payables|receivables|shipments\/new)(\/|$)/, 'CACAO_PAGOS'],
  [/^\/bitacora\/(mi-hoja|configuracion)(\/|$)/, null],
  // Módulos.
  [/^\/rrhh(\/|$)/, 'RRHH'],
  [/^\/contratacion-publica(\/|$)/, 'CONTRATACION_PUBLICA'],
  [/^\/operaciones(\/|$)/, 'OPERACIONES'],
  [/^\/custodias(\/|$)/, 'CUSTODIAS'],
  [/^\/ventas(\/|$)/, 'VENTAS'],
  [/^\/contabilidad(\/|$)/, 'CONTABILIDAD'],
  [/^\/cacao(\/|$)/, 'CACAO'],
  [/^\/(sistemas|tools)(\/|$)/, 'SISTEMAS'],
  [/^\/marketing(\/|$)/, 'MARKETING'],
  [/^\/gerencia(\/|$)/, 'GERENCIA'],
  [/^\/evolucion(\/|$)/, 'GERENCIA'],
  [/^\/bitacora(\/|$)/, 'BITACORA'],
  [/^\/admin(\/|$)/, 'ADMIN'],
  [/^\/(projects|tasks)(\/|$)/, 'PROJECTS'],
  [/^\/(dashboard|kanban)(\/|$)/, 'DASHBOARD'],
];

export function seccionDeRuta(ruta: string): string | null {
  const [camino, consulta = ''] = ruta.split('#')[0].split('?');
  // Los avisos de entregas de documentos llevan a «Documentos» a quien no tiene Contratación Pública (`EnlaceDeEntrega`).
  if (/^\/contratacion-publica\/mis-documentos/.test(camino)) return null;
  if (/^\/contratacion-publica\/entidades\/\d+/.test(camino) && new URLSearchParams(consulta).has('solicitud')) return null;
  return REGLAS.find(([patron]) => patron.test(camino))?.[1] ?? null;
}
