// Un tono suave por tipo y por clase de arma, el mismo en todo el Dashboard de Contratación Pública (2026-12-18).
// `fuerte` pinta la parte «entregadas» de la barra y los números; `suave` es el fondo de la ficha y la parte «libres».
export interface TonoArma { etiqueta: string; plural: string; fuerte: string; suave: string; borde: string }

/** Tipo de arma = forma: revólver, pistola, escopeta (InvArma.clase). */
export const TONO_TIPO: Record<string, TonoArma> = {
  REVOLVER: { etiqueta: 'Revólver', plural: 'Revólveres', fuerte: '#3b5bdb', suave: '#eef1fd', borde: '#d3dbf8' },
  PISTOLA: { etiqueta: 'Pistola', plural: 'Pistolas', fuerte: '#0b7285', suave: '#e8f5f7', borde: '#c9e6ea' },
  ESCOPETA: { etiqueta: 'Escopeta', plural: 'Escopetas', fuerte: '#8a6d3b', suave: '#f8f2e7', borde: '#e9dcc4' },
  OTRA: { etiqueta: 'Otra arma', plural: 'Otras armas', fuerte: '#64748b', suave: '#f1f4f7', borde: '#dde3ea' },
  SIN_TIPO: { etiqueta: 'Sin tipo', plural: 'Sin tipo', fuerte: '#64748b', suave: '#f1f4f7', borde: '#dde3ea' },
};

/** Clase de arma = poder: letal, letal móvil, fogueo, traumática (InvArma.categoria). */
export const TONO_CLASE: Record<string, TonoArma> = {
  LETAL: { etiqueta: 'Letal', plural: 'Letales', fuerte: '#c0392b', suave: '#fdeeec', borde: '#f5cfca' },
  LETAL_MOVIL: { etiqueta: 'Letal móvil', plural: 'Letales móviles', fuerte: '#b7791f', suave: '#fcf4e2', borde: '#f1e0b8' },
  FOGUEO: { etiqueta: 'Fogueo', plural: 'De fogueo', fuerte: '#6b46c1', suave: '#f2edfb', borde: '#dfd3f4' },
  TRAUMATICA: { etiqueta: 'Traumática', plural: 'Traumáticas', fuerte: '#2f855a', suave: '#e9f6ef', borde: '#c9e8d8' },
  NO_LETAL: { etiqueta: 'No letal', plural: 'No letales', fuerte: '#2f855a', suave: '#e9f6ef', borde: '#c9e8d8' },
  SIN_CLASE: { etiqueta: 'Sin clasificar', plural: 'Sin clasificar', fuerte: '#64748b', suave: '#f1f4f7', borde: '#dde3ea' },
};
export const ORDEN_TIPOS = ['REVOLVER', 'PISTOLA', 'ESCOPETA', 'OTRA', 'SIN_TIPO'];
export const ORDEN_CLASES = ['LETAL', 'LETAL_MOVIL', 'FOGUEO', 'TRAUMATICA', 'NO_LETAL', 'SIN_CLASE'];
