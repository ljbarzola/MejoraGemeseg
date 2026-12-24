import {
  IsString,
  IsOptional,
  IsIn,
  IsInt,
  IsBoolean,
  IsArray,
  MaxLength,
  ValidateNested,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';

export const PERSONAL_FIELD_TYPES = [
  'TEXT',
  'NUMBER',
  'DATE',
  'BOOLEAN',
  'LIST',
] as const;
export const PERSONAL_FIELD_SCOPES = ['GUARDIA', 'PERSONAL_ADMIN'] as const;
// EMERGENCIA (2026-12-24): la subsección «Contacto de emergencia» de Datos personales. Antes se armaba por la clave de dos
// campos fijos; ahora es una sección más, así que cualquier campo propio (p. ej. «Parentesco») se puede poner ahí.
export const PERSONAL_FIELD_CATEGORIES = ['PERSONAL', 'EMERGENCIA', 'LABORAL', 'ENTRENAMIENTO'] as const;

type Scope = (typeof PERSONAL_FIELD_SCOPES)[number];

/**
 * Campos que la ficha dibuja en un lugar fijo (no se mueven ni se borran desde «Configurar campos»): el correo va junto
 * a la identidad y la fecha de ingreso junto al cargo. Sí se les puede cambiar «Requerido».
 */
export const CLAVES_FIJAS_EN_FICHA: Record<Scope, string[]> = {
  GUARDIA: ['email', 'fecha_ingreso'],
  PERSONAL_ADMIN: [],
};

/** Datos propios de la ficha (no son campos configurables) que se pueden ocultar sin perder nada: lo guardado se conserva. */
export const CAMPOS_SISTEMA_OCULTABLES: Record<Scope, string[]> = {
  GUARDIA: ['sexo', 'estado_civil', 'lugar_residencia', 'notas'],
  PERSONAL_ADMIN: [],
};

// Campos que antes eran columnas fijas de AdministrativeStaffFicha /
// GuardiaFichaPersonal (no editables desde Configuración) y ahora se
// bootstrapean como PersonalFieldDefinition normales la primera vez que se
// piden (ver PersonalFieldDefinitionService.ensureDefaults) — así quedan
// editables/renombrables/eliminables igual que cualquier campo creado a
// mano. `key` es fijo (no se genera desde el label) para poder mapear el
// valor legado de la columna DB correspondiente en el primer acceso.
export interface DefaultFieldSpec {
  key: string;
  label: string;
  type: (typeof PERSONAL_FIELD_TYPES)[number];
  category: (typeof PERSONAL_FIELD_CATEGORIES)[number];
}

export const DEFAULT_FIELDS_BY_SCOPE: Record<
  (typeof PERSONAL_FIELD_SCOPES)[number],
  DefaultFieldSpec[]
> = {
  PERSONAL_ADMIN: [
    { key: 'departamento', label: 'Departamento / área', type: 'TEXT', category: 'LABORAL' },
    { key: 'fecha_ingreso', label: 'Fecha de ingreso', type: 'DATE', category: 'LABORAL' },
    { key: 'activo', label: 'Activo', type: 'BOOLEAN', category: 'LABORAL' },
    { key: 'telefono', label: 'Teléfono', type: 'TEXT', category: 'PERSONAL' },
    { key: 'direccion', label: 'Dirección', type: 'TEXT', category: 'PERSONAL' },
    { key: 'contacto_emergencia_nombre', label: 'Contacto de emergencia — nombre', type: 'TEXT', category: 'EMERGENCIA' },
    { key: 'contacto_emergencia_telefono', label: 'Contacto de emergencia — teléfono', type: 'TEXT', category: 'EMERGENCIA' },
    { key: 'puesto', label: 'Puesto', type: 'TEXT', category: 'LABORAL' },
    { key: 'tipo_contrato', label: 'Tipo de contrato', type: 'TEXT', category: 'LABORAL' },
    { key: 'salario_acordado', label: 'Salario acordado', type: 'NUMBER', category: 'LABORAL' },
  ],
  GUARDIA: [
    { key: 'telefono', label: 'Teléfono', type: 'TEXT', category: 'PERSONAL' },
    { key: 'email', label: 'Correo de contacto', type: 'TEXT', category: 'PERSONAL' },
    { key: 'direccion', label: 'Dirección', type: 'TEXT', category: 'PERSONAL' },
    { key: 'fecha_nacimiento', label: 'Fecha de nacimiento', type: 'DATE', category: 'PERSONAL' },
    { key: 'contacto_emergencia_nombre', label: 'Contacto de emergencia — nombre', type: 'TEXT', category: 'EMERGENCIA' },
    { key: 'contacto_emergencia_telefono', label: 'Contacto de emergencia — teléfono', type: 'TEXT', category: 'EMERGENCIA' },
    // «Horario» y «Puesto formal» salieron de la ficha (2026-12-14): en el contrato de trabajo, PUESTO sale del cargo y HORARIO del
    // turno del puesto asignado (services/contrato-puesto-horario.util.ts). Quien ya los tenía conserva el texto como respaldo.
    // Lo puede corregir Operaciones desde su lista de Guardias (PATCH /personal/guardias/:cedula/fecha-ingreso).
    { key: 'fecha_ingreso', label: 'Fecha de ingreso', type: 'DATE', category: 'LABORAL' },
    { key: 'salario_acordado', label: 'Salario acordado', type: 'NUMBER', category: 'LABORAL' },
  ],
};

export class CreatePersonalFieldDefinitionDto {
  @IsString()
  @MaxLength(60)
  label: string;

  @IsIn([...PERSONAL_FIELD_TYPES])
  type: string;

  @IsIn([...PERSONAL_FIELD_SCOPES])
  @IsOptional()
  scope?: string;

  @IsIn([...PERSONAL_FIELD_CATEGORIES])
  @IsOptional()
  category?: string;

  // Puramente informativo (ver PersonalFieldDefinitionService/PersonalFieldsConfigModal):
  // nunca bloquea guardar la ficha, ni se mezcla con compliancePercent.
  @IsBoolean()
  @IsOptional()
  required?: boolean;

  // Opciones de un campo tipo 'LIST' (2026-12-18).
  @IsArray()
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  @IsOptional()
  options?: string[];
}

export class UpdatePersonalFieldDefinitionDto {
  @IsString()
  @MaxLength(60)
  @IsOptional()
  label?: string;

  // El tipo se puede corregir después de crear el campo (2026-09-22, pedido
  // del usuario: antes solo se podía renombrar, así que un campo creado como
  // Texto que debía ser Número obligaba a borrarlo y volverlo a crear,
  // perdiendo los valores ya cargados). Los valores ya guardados NO se
  // convierten ni se borran: se siguen mostrando y se reinterpretan con el
  // tipo nuevo, por eso el frontend pide confirmación antes de cambiarlo.
  @IsIn([...PERSONAL_FIELD_TYPES])
  @IsOptional()
  type?: string;

  @IsInt()
  @IsOptional()
  order?: number;

  // Mover el campo a otra sección de la ficha (2026-12-24).
  @IsIn([...PERSONAL_FIELD_CATEGORIES])
  @IsOptional()
  category?: string;

  @IsBoolean()
  @IsOptional()
  required?: boolean;

  @IsArray()
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  @IsOptional()
  options?: string[];
}

/** Una fila del nuevo orden: el campo y la sección donde queda. El orden es la posición en la lista. */
export class OrdenCampoDto {
  @IsInt()
  id: number;

  @IsIn([...PERSONAL_FIELD_CATEGORIES])
  category: string;
}

/** «Configurar campos» manda el orden completo de un grupo (Guardias o Administrativo) después de arrastrar o mover. */
export class ReordenarCamposDto {
  @IsIn([...PERSONAL_FIELD_SCOPES])
  scope: string;

  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => OrdenCampoDto)
  campos: OrdenCampoDto[];
}

/** Ocultar o volver a mostrar un dato propio de la ficha (ver CAMPOS_SISTEMA_OCULTABLES). */
export class OcultarCampoSistemaDto {
  @IsIn([...PERSONAL_FIELD_SCOPES])
  scope: string;

  @IsString()
  @MaxLength(60)
  clave: string;

  @IsBoolean()
  oculto: boolean;
}
