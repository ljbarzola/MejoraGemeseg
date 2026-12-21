// Campos personalizados de la ficha tipo «Lista» (2026-12-18): las opciones se guardan en esta columna (JSON con un arreglo de textos).
// Aditiva y nula: un campo de texto, número, fecha o sí/no no la usa, y una revisión anterior del servidor la ignora sin problema.
export const RRHH_CAMPOS_LISTA_DDL = [
  'ALTER TABLE "PersonalFieldDefinition" ADD COLUMN IF NOT EXISTS "options" JSONB',
];
