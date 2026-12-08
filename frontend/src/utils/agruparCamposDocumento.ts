import type { ContractAutofillField } from '../services/personal.service';

// Agrupa los campos del formulario "Generar Documento" por tema para que no
// salgan todos mezclados en una sola rejilla. El tema sale del `systemField`
// (lo que la plantilla enlazó con la ficha del guardia); los campos propios de
// la plantilla, que no lo traen, se clasifican por las palabras de su etiqueta.

// Mismas secciones que la ficha del guardia (Guardias → ficha: «Datos personales» y «Datos laborales»;
// el contacto de emergencia está dentro de los personales) más los datos del contrato.
export type ClaveGrupoCampos = 'PERSONA' | 'LABORAL' | 'CONTRATO' | 'OTROS';

export interface GrupoCampos {
  clave: ClaveGrupoCampos;
  titulo: string;
  campos: ContractAutofillField[];
}

const TITULOS: Record<ClaveGrupoCampos, string> = {
  PERSONA: 'Datos personales',
  LABORAL: 'Datos laborales',
  CONTRATO: 'Datos del contrato',
  OTROS: 'Otros datos',
};

const ORDEN: ClaveGrupoCampos[] = ['PERSONA', 'LABORAL', 'CONTRATO', 'OTROS'];

const POR_SYSTEM_FIELD: Record<string, ClaveGrupoCampos> = {
  NOMBRE: 'PERSONA',
  CEDULA: 'PERSONA',
  FECHA_NACIMIENTO: 'PERSONA',
  TELEFONO: 'PERSONA',
  EMAIL: 'PERSONA',
  DIRECCION: 'PERSONA',
  CONTACTO_EMERGENCIA_NOMBRE: 'PERSONA',
  CONTACTO_EMERGENCIA_TELEFONO: 'PERSONA',
  PUESTO: 'LABORAL',
  ENTIDAD: 'LABORAL',
  HORARIO: 'LABORAL',
  SALARIO: 'LABORAL',
  // Datos del propio contrato y de la empresa (fecha, ciudad de firma, RUC…).
  FECHA_INICIO: 'CONTRATO',
  FECHA_LETRAS: 'CONTRATO',
  DIA: 'CONTRATO',
  MES: 'CONTRATO',
  MES_LETRAS: 'CONTRATO',
  ANIO: 'CONTRATO',
  CIUDAD_FIRMA: 'CONTRATO',
  EMPRESA: 'CONTRATO',
  EMPRESA_RUC: 'CONTRATO',
  EMPRESA_REPRESENTANTE: 'CONTRATO',
};

const PALABRAS_PERSONA = /nombre|apellido|cedula|nacimiento|telefono|celular|correo|email|direccion|domicilio|emergencia/;
const PALABRAS_LABORAL = /puesto|cargo|entidad|cliente|horario|salario|sueldo|fecha de inicio|empresa|proyecto|area|departamento/;
// «Nombre del proyecto», «Nombre de la entidad»…: el nombre es de otra cosa, no de la persona.
const NOMBRE_DE_OTRA_COSA = /proyecto|entidad|cliente|empresa|area|departamento|puesto|cargo/;

// Orden dentro de cada grupo: lo que se lee junto va junto (día, mes y año seguidos; la ciudad después de
// la fecha; la empresa al final). Lo que no está aquí conserva el orden de la plantilla, después.
const ORDEN_DENTRO: string[] = [
  'NOMBRE', 'CEDULA', 'FECHA_NACIMIENTO', 'TELEFONO', 'EMAIL', 'DIRECCION',
  'CONTACTO_EMERGENCIA_NOMBRE', 'CONTACTO_EMERGENCIA_TELEFONO',
  'PUESTO', 'ENTIDAD', 'HORARIO', 'SALARIO',
  'FECHA_INICIO', 'FECHA_LETRAS', 'DIA', 'MES', 'MES_LETRAS', 'ANIO', 'CIUDAD_FIRMA',
  'EMPRESA', 'EMPRESA_RUC', 'EMPRESA_REPRESENTANTE',
];
const posicion = (c: ContractAutofillField) => {
  const i = c.systemField ? ORDEN_DENTRO.indexOf(c.systemField) : -1;
  return i === -1 ? ORDEN_DENTRO.length : i;
};

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function claveDe(campo: ContractAutofillField): ClaveGrupoCampos {
  if (campo.systemField && POR_SYSTEM_FIELD[campo.systemField]) return POR_SYSTEM_FIELD[campo.systemField];
  const etiqueta = sinTildes(campo.label || campo.variableName);
  // Campos agregados a la ficha (CAMPO:…) y datos propios del contrato (CONTRATO:…): el servidor dice su sección.
  if (campo.systemField?.startsWith('CONTRATO:') || campo.grupo === 'CONTRATO') return 'CONTRATO';
  if (campo.grupo === 'PERSONAL') return 'PERSONA';
  if (campo.grupo === 'LABORAL') return 'LABORAL';
  if (NOMBRE_DE_OTRA_COSA.test(etiqueta)) return 'LABORAL';
  if (PALABRAS_PERSONA.test(etiqueta)) return 'PERSONA';
  if (PALABRAS_LABORAL.test(etiqueta)) return 'LABORAL';
  return 'OTROS';
}

export function agruparCamposDocumento(campos: ContractAutofillField[]): GrupoCampos[] {
  const porClave = new Map<ClaveGrupoCampos, ContractAutofillField[]>();
  for (const c of campos) {
    const clave = claveDe(c);
    porClave.set(clave, [...(porClave.get(clave) ?? []), c]);
  }
  return ORDEN.filter((k) => porClave.has(k)).map((k) => ({
    clave: k,
    titulo: TITULOS[k],
    // sort estable: a igual posición queda el orden de la plantilla.
    campos: [...porClave.get(k)!].sort((a, b) => posicion(a) - posicion(b)),
  }));
}
