// Lo que el cliente completa de un documento (enlace público + firma) y el correo que le lleva el enlace.
// Funciones puras: sin base de datos ni red, para poder probarlas con datos de ejemplo.

import { claveContratoDe, formatearFechaLarga } from './documento-formato.util';
import { etiquetaTipoDocumento } from './ventas-documento-tipos.const';

export interface CampoPlantillaCliente {
  variableName: string;
  label: string;
  fieldType: string;
  isClientField?: boolean | null;
  clientFieldKey?: string | null;
}

export interface CampoDelCliente {
  label: string;
  /** ENLACE = tabla que llena en la página del enlace; FIRMA = campo que completa al firmar. */
  donde: 'ENLACE' | 'FIRMA';
}

/** Tipos que el cliente completa dentro del documento al firmar (etiquetas de SignWell). */
const TIPOS_AL_FIRMAR = ['CHECKBOX', 'SIGNATURE', 'INITIAL', 'TEXT', 'EMAIL', 'NUMBER', 'DATE'];

const tieneValor = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '');

/**
 * Campos que le tocan al cliente, con su etiqueta: las tablas (por el enlace) y los campos de firma (al firmar).
 * Un campo del cliente que ya trae valor (se autocompletó desde su ficha) no se le pide otra vez; es la misma regla
 * con la que se arma el documento para firma.
 */
export function camposDelCliente(
  fields: CampoPlantillaCliente[],
  fieldValues: Record<string, unknown> = {},
): CampoDelCliente[] {
  const salida: CampoDelCliente[] = [];
  for (const f of fields) {
    if (!f.isClientField) continue;
    if (f.fieldType === 'TABLE') salida.push({ label: f.label, donde: 'ENLACE' });
    else if (TIPOS_AL_FIRMAR.includes(f.fieldType) && !tieneValor(fieldValues[f.variableName])) {
      salida.push({ label: f.label, donde: 'FIRMA' });
    }
  }
  return salida;
}

/** «A», «A y B», «A, B y C». */
export function listaEnTexto(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

export interface ContextoPublicoEntrada {
  fields: CampoPlantillaCliente[];
  fieldValues: Record<string, unknown>;
  /** Respaldo si el documento no trae esos datos: los del contrato comercial al que pertenece. */
  contrato?: { servicios?: string[]; inicio?: Date | string | null; fin?: Date | string | null } | null;
}

const aDia = (v: unknown): string => {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};

/** Servicios contratados y vigencia que el cliente puede ver, ya en texto. Nada interno. */
export function datosVisiblesParaElCliente(e: ContextoPublicoEntrada): {
  servicios: string[];
  vigencia: string | null;
} {
  let servicios: string[] = [];
  let inicio = '';
  let fin = '';
  for (const f of e.fields) {
    if (f.isClientField) continue;
    const clave = claveContratoDe(f);
    const v = e.fieldValues[f.variableName];
    if (!tieneValor(v)) continue;
    if (clave === 'contrato:servicios') {
      servicios = (Array.isArray(v) ? v.map(String) : String(v).split(/\s*[,;\n]\s*/)).map((s) => s.trim()).filter(Boolean);
    } else if (clave === 'contrato:fechaInicio') inicio = aDia(v);
    else if (clave === 'contrato:fechaFin') fin = aDia(v);
  }
  if (!servicios.length && e.contrato?.servicios?.length) servicios = e.contrato.servicios;
  if (!inicio) inicio = aDia(e.contrato?.inicio);
  if (!fin) fin = aDia(e.contrato?.fin);

  let vigencia: string | null = null;
  if (inicio && fin) vigencia = `Del ${formatearFechaLarga(inicio)} al ${formatearFechaLarga(fin)}`;
  else if (inicio) vigencia = `Desde el ${formatearFechaLarga(inicio)}`;
  else if (fin) vigencia = `Hasta el ${formatearFechaLarga(fin)}`;
  return { servicios: [...new Set(servicios)], vigencia };
}

/** Nombre del documento para el cliente: el tipo («Contrato») o, si no hay, el nombre de la plantilla. */
export function nombreDocumentoParaCliente(c: {
  documentType?: string | null;
  documentTypeOther?: string | null;
  templateName?: string | null;
}): string {
  return etiquetaTipoDocumento(c.documentType, c.documentTypeOther) || c.templateName?.trim() || 'Documento';
}

/** Párrafo que explica para qué se pide la información, según lo que le toca al cliente. */
export function propositoParaCliente(campos: CampoDelCliente[], empresa: string): string {
  const enlace = campos.filter((c) => c.donde === 'ENLACE').map((c) => c.label);
  const firma = campos.filter((c) => c.donde === 'FIRMA').map((c) => c.label);
  const partes: string[] = [];
  if (enlace.length) {
    partes.push(`${empresa} necesita que completes ${listaEnTexto(enlace)} para preparar tu documento.`);
  } else {
    partes.push(`${empresa} necesita tu información para preparar tu documento.`);
  }
  if (firma.length) {
    partes.push(`Luego recibirás un correo para firmarlo y completar ${listaEnTexto(firma)}.`);
  } else {
    partes.push('Luego recibirás un correo para firmarlo electrónicamente.');
  }
  return partes.join(' ');
}

/** Correo breve, en tercera persona, que lleva el enlace para completar la información. */
export function correoEnlaceCliente(e: {
  empresa: string;
  documento: string;
  numero?: string | null;
  nombre: string;
  enlace: string;
  campos: CampoDelCliente[];
}): { asunto: string; texto: string; html: string } {
  const doc = e.numero ? `${e.documento} ${e.numero}` : e.documento;
  const pide = e.campos.filter((c) => c.donde === 'ENLACE').map((c) => c.label);
  const asunto = `${e.empresa}: complete la información de su ${e.documento.toLowerCase()}`;
  const lineaPide = pide.length ? `Se necesita que complete: ${listaEnTexto(pide)}.` : 'Se necesita que complete su información.';
  const texto = [
    `Estimado(a) ${e.nombre}:`,
    '',
    `${e.empresa} le comparte el documento «${doc}». ${lineaPide}`,
    'Al terminar, el documento se enviará a su correo para la firma electrónica.',
    '',
    `Complete la información aquí: ${e.enlace}`,
  ].join('\n');
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#1b1d2e;font-size:15px;line-height:1.55;max-width:520px">
<p>Estimado(a) ${esc(e.nombre)}:</p>
<p><strong>${esc(e.empresa)}</strong> le comparte el documento «${esc(doc)}». ${esc(lineaPide)}</p>
<p>Al terminar, el documento se enviará a su correo para la firma electrónica.</p>
<p style="margin:24px 0"><a href="${esc(e.enlace)}" style="background:#100f31;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Completar información</a></p>
<p style="font-size:12px;color:#636781">Si el botón no funciona, copie este enlace en su navegador:<br>${esc(e.enlace)}</p>
</div>`;
  return { asunto, texto, html };
}
