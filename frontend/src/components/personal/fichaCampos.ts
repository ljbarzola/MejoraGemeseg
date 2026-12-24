import type { PersonalFieldCategory, PersonalFieldDefinition, PersonalFieldScope, PersonalFieldType } from '../../services/entidades.service';

/**
 * Cómo está armada la ficha de cada grupo (2026-12-24). UNA sola descripción que usan la ficha y «Configurar campos»:
 * las mismas pestañas, las mismas secciones y, dentro de cada sección, los datos propios de la ficha (con candado) y
 * después los campos configurables, en el orden guardado. Si cambia la ficha, se cambia aquí y las dos pantallas siguen
 * iguales.
 *
 * - `categoria`: la sección de los campos configurables (`PersonalFieldDefinition.category`). Sin categoría = la sección
 *   no admite campos propios (p. ej. Documentos).
 * - `antes` / `despues`: datos propios de la ficha que van antes o después de los campos configurables.
 */
export interface CampoSistema {
  clave: string;
  etiqueta: string;
  /** Lo que se ve en la etiqueta de tipo (Texto, Fecha, Sí/No, Lista, Bloque…). */
  tipo: string;
  /** Por qué no se mueve ni se borra, en una frase corta. */
  nota?: string;
  /** Se puede ocultar de la ficha (lo guardado se conserva). Debe coincidir con CAMPOS_SISTEMA_OCULTABLES del servidor. */
  ocultable?: boolean;
  /** Obligatorio en la ficha (asterisco). */
  obligatorio?: boolean;
  /** Está guardado como campo configurable con esta clave (solo se le cambia «Requerido»). */
  claveCampo?: string;
  /** En «Configurar campos» los seguidos con la misma `fila` se muestran juntos en una sola fila (p. ej. la identidad). */
  fila?: string;
}

export interface GrupoFicha {
  id: string;
  titulo: string;
  /** Texto corto bajo el título. */
  ayuda?: string;
  categoria?: PersonalFieldCategory;
  /** Se dibuja como subsección de la anterior (p. ej. Contacto de emergencia). */
  subseccion?: boolean;
  antes?: CampoSistema[];
  despues?: CampoSistema[];
}

export interface PestanaFicha {
  id: string;
  titulo: string;
  grupos: GrupoFicha[];
  /** Pestaña sin campos: solo explica qué se ve en la ficha. */
  soloInfo?: string;
}

const T: Record<PersonalFieldType, string> = { TEXT: 'Texto', NUMBER: 'Número', DATE: 'Fecha', BOOLEAN: 'Sí/No', LIST: 'Lista' };
export const TIPO_ETIQUETA = T;

const NOTA_IDENTIDAD = 'Identifican a la persona y nombran su carpeta de Drive.';
const IDENTIDAD: CampoSistema[] = [
  { clave: 'apellidos', etiqueta: 'Apellidos', tipo: 'Texto', obligatorio: true, nota: NOTA_IDENTIDAD, fila: 'identidad' },
  { clave: 'nombres', etiqueta: 'Nombres', tipo: 'Texto', obligatorio: true, nota: NOTA_IDENTIDAD, fila: 'identidad' },
  { clave: 'cedula', etiqueta: 'Cédula o documento', tipo: 'Texto', nota: NOTA_IDENTIDAD, fila: 'identidad' },
];

export const FICHA_POR_GRUPO: Record<PersonalFieldScope, PestanaFicha[]> = {
  GUARDIA: [
    {
      id: 'personales',
      titulo: 'Datos personales',
      grupos: [
        {
          id: 'personales',
          titulo: 'Datos personales',
          categoria: 'PERSONAL',
          antes: [
            ...IDENTIDAD,
            { clave: 'email', etiqueta: 'Correo de contacto', tipo: 'Texto', claveCampo: 'email', nota: 'Lo usa Cumplimiento para los recordatorios.' },
            { clave: 'sexo', etiqueta: 'Sexo', tipo: 'Lista', ocultable: true, nota: 'Se usa en los reportes de RRHH.' },
            { clave: 'estado_civil', etiqueta: 'Estado civil', tipo: 'Lista', ocultable: true, nota: 'Se usa en los reportes de RRHH.' },
            { clave: 'lugar_residencia', etiqueta: 'Lugar de residencia', tipo: 'Texto', ocultable: true, nota: 'Se usa en los reportes de RRHH.' },
          ],
        },
        { id: 'emergencia', titulo: 'Contacto de emergencia', categoria: 'EMERGENCIA', subseccion: true, ayuda: 'A quién llamar si le pasa algo en el puesto.' },
      ],
    },
    {
      id: 'laborales',
      titulo: 'Laborales',
      grupos: [
        {
          id: 'laborales',
          titulo: 'Laborales',
          categoria: 'LABORAL',
          ayuda: 'Los campos de aquí sirven también para llenar los contratos.',
          antes: [
            { clave: 'cargo', etiqueta: 'Cargo', tipo: 'Lista', obligatorio: true, nota: 'Sale de Configuración → Cargos y áreas.' },
            { clave: 'fecha_ingreso', etiqueta: 'Fecha de ingreso', tipo: 'Fecha', obligatorio: true, claveCampo: 'fecha_ingreso', nota: 'Cuenta la antigüedad.' },
            { clave: 'es_custodio', etiqueta: 'Es custodio', tipo: 'Sí/No', nota: 'Lo usa Custodias al armar un viaje.' },
            { clave: 'puestos', etiqueta: 'Entidad y puesto asignado', tipo: 'Bloque', nota: 'Lo manejan RRHH y Operaciones.' },
            { clave: 'periodos', etiqueta: 'Periodos en la empresa', tipo: 'Bloque', nota: 'Se arma solo con cada ingreso y salida.' },
            { clave: 'historial', etiqueta: 'Historial de puestos', tipo: 'Bloque', nota: 'Se arma solo con cada cambio de puesto.' },
          ],
          despues: [{ clave: 'notas', etiqueta: 'Notas', tipo: 'Texto largo', ocultable: true }],
        },
      ],
    },
    {
      id: 'formacion',
      titulo: 'Formación y entrenamientos',
      grupos: [
        {
          id: 'formacion',
          titulo: 'Formación y entrenamientos',
          categoria: 'ENTRENAMIENTO',
          ayuda: 'Los campos que agregues aquí salen en la ficha bajo «Otros entrenamientos».',
          antes: [
            { clave: 'bachiller', etiqueta: 'Bachiller', tipo: 'Sí/No', nota: 'Lo usa el reporte de Entrenamiento.' },
            { clave: 'nivel_i', etiqueta: 'Nivel I', tipo: 'Sí/No y fecha', nota: 'Lo usa el reporte de Entrenamiento.' },
            { clave: 'nivel_ii', etiqueta: 'Nivel II', tipo: 'Sí/No y fecha', nota: 'Lo usa el reporte de Entrenamiento.' },
            { clave: 'reentrenamiento', etiqueta: 'Reentrenamiento', tipo: 'Fechas', nota: 'Vence a los 24 meses y genera los avisos.' },
          ],
        },
      ],
    },
    {
      id: 'documentos',
      titulo: 'Documentos',
      grupos: [],
      soloInfo: 'Esta pestaña de la ficha muestra los archivos de la carpeta de Drive de la persona. No tiene campos para llenar: los documentos se suben en Drive y se leen con «Sincronizar Drive».',
    },
  ],
  PERSONAL_ADMIN: [
    {
      id: 'generales',
      titulo: 'Datos generales',
      grupos: [
        {
          id: 'generales',
          titulo: 'Datos generales',
          categoria: 'PERSONAL',
          antes: [...IDENTIDAD, { clave: 'email', etiqueta: 'Correo de contacto', tipo: 'Texto', nota: 'Lo usa Cumplimiento para los recordatorios.' }],
        },
        { id: 'emergencia', titulo: 'Contacto de emergencia', categoria: 'EMERGENCIA', subseccion: true, ayuda: 'A quién llamar si le pasa algo.' },
      ],
    },
    {
      id: 'laborales',
      titulo: 'Datos laborales',
      grupos: [{ id: 'laborales', titulo: 'Datos laborales', categoria: 'LABORAL' }],
    },
    {
      id: 'documentos',
      titulo: 'Documentos requeridos',
      grupos: [],
      soloInfo: 'documentos-requeridos',
    },
  ],
};

/** Secciones a las que se puede mover un campo configurable (para el selector «Sección»). */
export function seccionesDeGrupo(scope: PersonalFieldScope): { categoria: PersonalFieldCategory; titulo: string; pestana: string }[] {
  return FICHA_POR_GRUPO[scope].flatMap((p) => p.grupos.filter((g) => g.categoria).map((g) => ({ categoria: g.categoria!, titulo: g.subseccion ? `${p.titulo} › ${g.titulo}` : g.titulo, pestana: p.id })));
}

/** Claves de campos configurables que la ficha dibuja en un lugar fijo (no se listan como campos sueltos). */
export function clavesFijas(scope: PersonalFieldScope): string[] {
  return FICHA_POR_GRUPO[scope].flatMap((p) => p.grupos.flatMap((g) => [...(g.antes ?? []), ...(g.despues ?? [])].map((c) => c.claveCampo).filter((c): c is string => !!c)));
}

/** Campos configurables de una sección, en el orden guardado, sin los que tienen lugar fijo. */
export function camposDeSeccion(defs: PersonalFieldDefinition[], scope: PersonalFieldScope, categoria: PersonalFieldCategory): PersonalFieldDefinition[] {
  const fijas = clavesFijas(scope);
  return defs
    .filter((d) => d.category === categoria && !fijas.includes(d.key))
    .sort((a, b) => a.order - b.order || a.id - b.id);
}

/**
 * Etiqueta con la que se ve el campo en la ficha. Dentro de «Contacto de emergencia» sobra repetir el prefijo:
 * «Contacto de emergencia — teléfono» se ve «Teléfono».
 */
export function etiquetaEnFicha(d: Pick<PersonalFieldDefinition, 'label' | 'category'>): string {
  if (d.category !== 'EMERGENCIA') return d.label;
  const corta = d.label.replace(/^\s*contacto de emergencia\s*[—–:-]+\s*/i, '').trim();
  return corta ? corta.charAt(0).toUpperCase() + corta.slice(1) : d.label;
}
