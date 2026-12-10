import type { TipoProblemaCarpeta } from '../../../services/padron.service';

/** Títulos y explicaciones (para alguien no técnica) de cada cosa que la lectura de Drive puede marcar. Todo es solo lectura. */
export const PROBLEMAS: Record<TipoProblemaCarpeta, { titulo: string; corto: string; explicacion: string }> = {
  ENTIDAD_DISTINTA: {
    titulo: 'Carpeta en otra entidad',
    corto: 'En otra entidad',
    explicacion: 'La carpeta está en Drive dentro de una entidad distinta a la del listado. Revisa dónde trabaja hoy la persona: corrige la entidad en el listado (Guardias) o mueve la carpeta en Drive.',
  },
  SIN_ASIGNACION: {
    titulo: 'Carpeta en una entidad, pero el listado no la tiene asignada',
    corto: 'Sin entidad en el listado',
    explicacion: 'La carpeta ya está dentro de una entidad, pero en el listado la persona no tiene entidad asignada. Se corrige en el listado (Guardias).',
  },
  NOMBRE_DISTINTO: {
    titulo: 'Nombre distinto',
    corto: 'Nombre distinto',
    explicacion: 'El nombre de la carpeta no coincide con el del listado. Corrige el nombre en Drive o en el listado, según cuál esté mal.',
  },
  CEDULA_DISTINTA: {
    titulo: 'Cédula distinta',
    corto: 'Cédula distinta',
    explicacion: 'La cédula que aparece en el nombre de la carpeta no es la del listado. Puede ser la carpeta de otra persona: revisa en Drive y en el listado cuál es la correcta.',
  },
  CEDULA_MAL_ESCRITA: {
    titulo: 'Cédula mal escrita',
    corto: 'Cédula mal escrita',
    explicacion: 'La cédula de la carpeta o del listado tiene dígitos de más o de menos. Corrígela en el nombre de la carpeta en Drive o en el listado.',
  },
  VACIA: {
    titulo: 'Carpetas vacías',
    corto: 'Carpeta vacía',
    explicacion: 'La carpeta existe pero no tiene ningún archivo. Hay que subir los documentos de la persona en Drive.',
  },
  FALTAN_DOCUMENTOS: {
    titulo: 'Faltan documentos clave',
    corto: 'Faltan documentos',
    explicacion: 'La carpeta tiene archivos, pero falta algún documento clave (por ejemplo la cédula). Hay que subirlo en Drive.',
  },
  SIN_ACCESO: {
    titulo: 'Sin acceso',
    corto: 'Sin acceso',
    explicacion: 'La app no pudo abrir esta carpeta, así que no se sabe qué contiene. Hay que compartirla con la cuenta que lee Drive (pídelo a Sistemas).',
  },
  DUPLICADA: {
    titulo: 'Carpetas duplicadas',
    corto: 'Carpeta duplicada',
    explicacion: 'Hay dos o más carpetas para la misma persona. En Drive deja una sola y junta o retira las demás.',
  },
  INCOMPLETA: {
    titulo: 'Lectura incompleta',
    corto: 'Lectura incompleta',
    explicacion: 'No se pudo leer toda la carpeta. Vuelve a leer Drive para confirmar.',
  },
};

export const TEXTO_HUERFANAS = {
  titulo: 'Carpetas sin persona (huérfanas)',
  explicacion: 'Carpetas de Drive que no corresponden a nadie del listado de personal de seguridad activo. Pueden ser de alguien que ya salió, de personal administrativo o tener el nombre mal escrito; revisa en Drive.',
};
export const TEXTO_AMBIGUAS = {
  titulo: 'Carpetas que podrían ser de alguien (ambiguas)',
  explicacion: 'La carpeta se parece a más de una persona del listado y no se pudo decidir de quién es. Ponle a la carpeta el nombre completo y la cédula en Drive.',
};

/** Orden en que se muestran los problemas por persona. */
export const ORDEN_PROBLEMAS: TipoProblemaCarpeta[] = [
  'ENTIDAD_DISTINTA', 'SIN_ASIGNACION', 'NOMBRE_DISTINTO', 'CEDULA_DISTINTA', 'CEDULA_MAL_ESCRITA', 'VACIA', 'FALTAN_DOCUMENTOS', 'SIN_ACCESO',
];
