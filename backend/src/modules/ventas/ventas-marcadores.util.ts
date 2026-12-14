/**
 * Utilidades puras (sin base de datos) para trabajar con los marcadores `[Variable]` de una plantilla .docx
 * y con los bloques de firma del cliente. Viven aparte para poder probarlas con un spec.
 */

/**
 * Nombre canónico de un marcador: sin espacios de más y sin espacios pegados al punto del espacio de nombres.
 * El detector de variables antiguo unía los trozos de un marcador partido en dos «runs» de Word con espacios
 * («Contrato.        Dirección del sitio protegido»), pero en el documento el texto real es
 * «[Contrato.Dirección del sitio protegido]». Con esta función ambos llegan a la misma clave.
 */
export function claveDeMarcador(nombre: string): string {
  return String(nombre ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\.\s*/g, '.')
    .trim();
}

const T_RE = /<w:t(\s[^>/]*)?>([^<]*)<\/w:t>/g;
const MARCADOR_RE = /\[([^[\]]{1,200})\]/g;

function unirEnParrafo(seg: string, claves: Set<string>): string {
  const tokens: Array<{ start: number; end: number; text: string }> = [];
  T_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = T_RE.exec(seg)) !== null) {
    tokens.push({ start: m.index, end: m.index + m[0].length, text: m[2] });
  }
  if (tokens.length === 0) return seg;

  const originales = tokens.map((t) => t.text);
  const texts = [...originales];
  const full = originales.join('');
  if (!full.includes('[')) return seg;
  const offsets: number[] = [];
  let acc = 0;
  for (const t of originales) {
    offsets.push(acc);
    acc += t.length;
  }
  const tokenDe = (pos: number): number => {
    let i = offsets.length - 1;
    while (i > 0 && offsets[i] > pos) i--;
    return i;
  };

  const spans: Array<{ s: number; e: number; canon: string }> = [];
  MARCADOR_RE.lastIndex = 0;
  while ((m = MARCADOR_RE.exec(full)) !== null) {
    const clave = claveDeMarcador(m[1]);
    if (!claves.has(clave)) continue;
    const canon = `[${clave}]`;
    const s0 = m.index;
    const e0 = m.index + m[0].length;
    // Ya canónico y dentro de un solo trozo: nada que hacer. Partido en dos o más trozos: se reúne aunque el texto sea igual.
    if (canon === m[0] && tokenDe(s0) === tokenDe(e0 - 1)) continue;
    spans.push({ s: s0, e: e0, canon });
  }
  if (spans.length === 0) return seg;

  // De derecha a izquierda: editar un marcador no mueve los offsets de los que quedan a su izquierda.
  for (const { s, e, canon } of spans.reverse()) {
    const a = tokenDe(s);
    const b = tokenDe(e - 1);
    if (a === b) {
      texts[a] = texts[a].slice(0, s - offsets[a]) + canon + texts[a].slice(e - offsets[a]);
      continue;
    }
    const resto = texts[b].slice(e - offsets[b]);
    texts[a] = texts[a].slice(0, s - offsets[a]) + canon;
    for (let k = a + 1; k < b; k++) texts[k] = '';
    texts[b] = resto;
  }

  let out = '';
  let cursor = 0;
  tokens.forEach((t, i) => {
    out += seg.slice(cursor, t.start);
    out += texts[i] === originales[i] ? seg.slice(t.start, t.end) : `<w:t xml:space="preserve">${texts[i]}</w:t>`;
    cursor = t.end;
  });
  return out + seg.slice(cursor);
}

/**
 * Word y Google Docs parten a veces un marcador en dos trozos de texto con formato distinto
 * (`[Contrato.` + `Dirección del sitio protegido]`), y entonces la sustitución por texto plano no lo encuentra.
 * Reúne esos trozos en el primero y deja el marcador con su nombre canónico (sin espacios sobrantes).
 * Solo toca marcadores cuyo nombre es uno de los campos conocidos de la plantilla.
 */
export function unirMarcadoresPartidos(xml: string, clavesConocidas: Iterable<string>): string {
  const claves = new Set<string>();
  for (const c of clavesConocidas) claves.add(claveDeMarcador(c));
  if (claves.size === 0) return xml;
  const partes = xml.split('</w:p>');
  for (let i = 0; i < partes.length - 1; i++) partes[i] = unirEnParrafo(partes[i], claves);
  return partes.join('</w:p>');
}

const ETIQUETAS_FIRMA_CLIENTE = new Set([
  'EL CLIENTE',
  'LA CLIENTE',
  'CLIENTE',
  'FIRMA DEL CLIENTE',
  'FIRMA EL CLIENTE',
  'EL CONTRATANTE',
]);

function textoPlano(parrafoXml: string): string {
  return parrafoXml
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[:.]$/, '')
    .trim()
    .toUpperCase();
}

/** Tamaño del campo de firma del cliente en SignWell (px, 96 por pulgada). 1 px = 15 twips. */
export const FIRMA_ANCHO_PX = 160;
export const FIRMA_ALTO_PX = 36;
const FIRMA_ANCHO_TWIPS = FIRMA_ANCHO_PX * 15;

interface BloqueFirma {
  /** Posición donde se inserta el párrafo con la etiqueta de firma. */
  insertarEn: number;
  /** Sangría izquierda (twips) para alinear el campo con la columna del bloque. */
  sangria: number;
}

/**
 * Ubica los bloques donde firma el cliente: un párrafo que dice solo «EL CLIENTE» (o similar). Si está dentro de
 * una tabla, el campo se coloca justo antes de la tabla (encima de la raya de firma) y con la sangría de su columna.
 */
export function encontrarBloquesFirmaCliente(xml: string): BloqueFirma[] {
  const bloques: BloqueFirma[] = [];
  const reP = /<w:p[ >][\s\S]*?<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = reP.exec(xml)) !== null) {
    const p = m[0];
    // Párrafo con otro párrafo dentro (cuadro de texto) o demasiado largo: no es una etiqueta de firma.
    if (p.length > 6000 || /<w:p[ >]/.test(p.slice(4))) continue;
    if (!ETIQUETAS_FIRMA_CLIENTE.has(textoPlano(p))) continue;

    const idx = m.index;
    const tcStart = xml.lastIndexOf('<w:tc>', idx);
    const trStart = xml.lastIndexOf('<w:tr>', idx);
    const tcOpen = Math.max(tcStart, xml.lastIndexOf('<w:tc ', idx));
    const trOpen = Math.max(trStart, xml.lastIndexOf('<w:tr ', idx));
    const tcClose = xml.lastIndexOf('</w:tc>', idx);
    const dentroDeCelda = tcOpen !== -1 && tcOpen > tcClose;
    if (!dentroDeCelda) {
      bloques.push({ insertarEn: idx, sangria: 0 });
      continue;
    }
    const tblOpen = Math.max(xml.lastIndexOf('<w:tbl>', tcOpen), xml.lastIndexOf('<w:tbl ', tcOpen));
    // Columnas anteriores de la misma fila → sangría.
    const filaXml = xml.slice(trOpen, tcOpen);
    const celdasAntes = (filaXml.match(/<w:tc[ >]/g) || []).length;
    const gridXml = xml.slice(tblOpen, xml.indexOf('</w:tblGrid>', tblOpen));
    const anchos = [...gridXml.split('<w:tblGridChange')[0].matchAll(/<w:gridCol w:w="([\d.]+)"/g)].map((x) =>
      Math.round(parseFloat(x[1])),
    );
    const tblInd = xml.slice(tblOpen, xml.indexOf('</w:tblPr>', tblOpen)).match(/<w:tblInd w:w="([\d.]+)"/);
    let izquierdaColumna = tblInd ? Math.round(parseFloat(tblInd[1])) : 0;
    for (let i = 0; i < celdasAntes && i < anchos.length; i++) izquierdaColumna += anchos[i];
    // El campo nace en la sangría y mide FIRMA_ANCHO_TWIPS: se centra en la columna del cliente (como su nombre y
    // la raya) para que no se corra hacia la columna de Megamont. Si la columna es más angosta que el campo, al borde.
    const anchoColumna = celdasAntes < anchos.length ? anchos[celdasAntes] : 0;
    const sangria = izquierdaColumna + Math.max(120, Math.round((anchoColumna - FIRMA_ANCHO_TWIPS) / 2));
    const yaPuesto = bloques.some((b) => b.insertarEn === tblOpen);
    if (!yaPuesto) bloques.push({ insertarEn: tblOpen, sangria });
  }
  return bloques;
}

/**
 * Inserta, antes de cada bloque de firma del cliente, un párrafo de altura fija con la etiqueta de firma
 * (texto blanco de 1 pt, para que no se vea ni se parta en dos líneas). Devuelve el XML y cuántas firmas puso.
 */
export function insertarFirmasCliente(
  xml: string,
  etiquetaPara: (numero: number) => string,
  alturaTwips = 720,
): { xml: string; firmas: number } {
  const bloques = encontrarBloquesFirmaCliente(xml).sort((a, b) => b.insertarEn - a.insertarEn);
  if (bloques.length === 0) return { xml, firmas: 0 };
  const total = bloques.length;
  let out = xml;
  bloques.forEach((b, i) => {
    const numero = total - i; // vamos de atrás hacia delante: el último de la lista es la firma 1
    const etiqueta = etiquetaPara(numero).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const sangria = b.sangria ? `<w:ind w:left="${b.sangria}"/>` : '';
    // 1) La etiqueta, en un párrafo de 1 pt (el campo nace en su esquina superior izquierda).
    // 2) Un párrafo vacío de altura fija que deja el hueco para el campo, encima de la raya de firma.
    const parrafo =
      `<w:p><w:pPr><w:keepNext/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sangria}</w:pPr>` +
      `<w:r><w:rPr><w:color w:val="FFFFFF"/><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>` +
      `<w:t xml:space="preserve">${etiqueta}</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:keepNext/><w:spacing w:before="0" w:after="0" w:line="${alturaTwips}" w:lineRule="exact"/>${sangria}</w:pPr></w:p>`;
    out = out.slice(0, b.insertarEn) + parrafo + out.slice(b.insertarEn);
  });
  return { xml: out, firmas: total };
}
