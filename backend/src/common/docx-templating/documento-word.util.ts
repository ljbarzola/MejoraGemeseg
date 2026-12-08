import JSZip from 'jszip';

// Reconoce QUÉ es un archivo de documento por su contenido (no por la
// extensión, que el usuario puede haber cambiado o que Drive no entrega).
// Sirve para aceptar como plantilla más formatos que solo .docx: lo que no es
// .docx se convierte con LibreOffice antes de guardarse (ver ContractService).
export type FormatoDocumento =
  | 'docx' // Word moderno normal: se usa tal cual
  | 'dotx' // plantilla de Word (.dotx)
  | 'docm' // Word con macros (.docm)
  | 'doc' // Word antiguo (.doc / .dot)
  | 'odt' // LibreOffice / OpenOffice (.odt)
  | 'rtf' // texto enriquecido (.rtf)
  | 'pdf' // no editable: no sirve como plantilla
  | null; // no se reconoce

/** Extensiones que se ofrecen en el selector de archivos. */
export const EXTENSIONES_PLANTILLA = [
  '.docx',
  '.docm',
  '.dotx',
  '.doc',
  '.dot',
  '.odt',
  '.rtf',
];

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export async function detectarFormatoDocumento(
  buffer: Buffer,
): Promise<FormatoDocumento> {
  if (!buffer || buffer.length < 8) return null;

  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buffer.subarray(0, 5).toString('latin1') === '{\\rtf') return 'rtf';
  if (OLE.every((b, i) => buffer[i] === b)) return 'doc';

  // Todo lo demás válido es un ZIP: docx/dotx/docm u odt.
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) return null;
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return null;
  }

  if (zip.file('word/document.xml')) {
    const tipos =
      (await zip.file('[Content_Types].xml')?.async('string')) ?? '';
    if (tipos.includes('wordprocessingml.template.main+xml')) return 'dotx';
    if (tipos.includes('macroEnabled.main+xml')) return 'docm';
    return 'docx';
  }

  const mimetype = await zip.file('mimetype')?.async('string');
  if (mimetype?.startsWith('application/vnd.oasis.opendocument.text')) {
    return 'odt';
  }
  return null;
}
