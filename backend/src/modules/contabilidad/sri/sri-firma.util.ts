import { createHash, randomInt } from 'crypto';
import * as forge from 'node-forge';

/**
 * Firma XAdES-BES de un comprobante del SRI (RSA-SHA1, canonicalización C14N 1.0), con el certificado .p12 de la empresa.
 *
 * El texto que se firma se arma ya en forma canónica (sin espacios entre etiquetas, etiquetas vacías no abreviadas, atributos y
 * declaraciones de namespace en orden), así lo que se digiere es exactamente lo que viaja. Cada pieza firmada (propiedades
 * firmadas, información de la clave, información de la firma) se digiere con las declaraciones `ds` y `etsi` del elemento
 * `Signature` en su ámbito, como lo hace el verificador del SRI.
 */

const NS_DS = 'http://www.w3.org/2000/09/xmldsig#';
const NS_ETSI = 'http://uri.etsi.org/01903/v1.3.2#';
const DECLARACIONES = `xmlns:ds="${NS_DS}" xmlns:etsi="${NS_ETSI}"`;
const ALG_C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ALG_SHA1 = 'http://www.w3.org/2000/09/xmldsig#sha1';
const ALG_RSA_SHA1 = 'http://www.w3.org/2000/09/xmldsig#rsa-sha1';

export interface InfoCertificado {
  titular: string;
  emisor: string;
  vigenteDesde: string;
  venceEl: string;
  vencido: boolean;
}

interface Credencial {
  clave: forge.pki.rsa.PrivateKey;
  certificado: forge.pki.Certificate;
}

const sha1B64 = (texto: string | Buffer) => createHash('sha1').update(texto).digest('base64');
const bigIntB64 = (n: forge.jsbn.BigInteger) => {
  let hex = n.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  return Buffer.from(hex, 'hex').toString('base64');
};
/** Nombre distinguido en el orden que usa el estándar (del más específico al más general). */
const nombreDistinguido = (attrs: forge.pki.CertificateField[]) =>
  [...attrs].reverse().map((a) => `${a.shortName ?? a.name}=${String(a.value).replace(/,/g, '\\,')}`).join(',');
const nombreLegible = (attrs: forge.pki.CertificateField[]) =>
  String(attrs.find((a) => a.shortName === 'CN')?.value ?? attrs.map((a) => a.value).join(' '));

/** Abre el .p12 y devuelve la clave privada con el certificado que le corresponde (el .p12 puede traer la cadena completa). */
export function abrirP12(p12: Buffer, clave: string): Credencial {
  let almacen: forge.pkcs12.Pkcs12Pfx;
  try {
    almacen = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(p12.toString('binary')), clave);
  } catch {
    throw new Error('No se pudo abrir el certificado: revisa el archivo .p12 y su clave.');
  }
  const bolsasClave = [
    ...(almacen.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(almacen.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const privada = bolsasClave[0]?.key as forge.pki.rsa.PrivateKey | undefined;
  const certificados = (almacen.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [])
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => !!c);
  if (!privada || !certificados.length) throw new Error('El archivo .p12 no trae una clave privada y su certificado.');
  const modulo = privada.n.toString(16);
  const propio = certificados.find((c) => (c.publicKey as forge.pki.rsa.PublicKey).n.toString(16) === modulo);
  if (!propio) throw new Error('El certificado del .p12 no corresponde a su clave privada.');
  return { clave: privada, certificado: propio };
}

export function infoCertificado(p12: Buffer, clave: string): InfoCertificado {
  const { certificado } = abrirP12(p12, clave);
  const hasta = certificado.validity.notAfter;
  return {
    titular: nombreLegible(certificado.subject.attributes),
    emisor: nombreLegible(certificado.issuer.attributes),
    vigenteDesde: certificado.validity.notBefore.toISOString(),
    venceEl: hasta.toISOString(),
    vencido: hasta.getTime() < Date.now() || certificado.validity.notBefore.getTime() > Date.now(),
  };
}

const ident = (): number => randomInt(100000, 999999);

/** Firma el XML (el que devuelve `construirXmlFactura`) y lo devuelve con `<ds:Signature>` dentro de la raíz. */
export function firmarXml(xml: string, p12: Buffer, clave: string): string {
  const { clave: privada, certificado } = abrirP12(p12, clave);
  if (certificado.validity.notAfter.getTime() < Date.now()) throw new Error('El certificado de firma está vencido.');
  if (!xml.endsWith('</factura>')) throw new Error('El XML no es una factura.');

  const n = ident();
  const idFirma = `Signature${n}`;
  const idInfoFirma = `Signature-SignedInfo${n}`;
  const idValorFirma = `SignatureValue${n}`;
  const idCertificado = `Certificate${n}`;
  const idPropiedades = `${idFirma}-SignedProperties${n}`;
  const idObjeto = `${idFirma}-Object${n}`;
  const idReferenciaDoc = `Reference-ID-${n}`;
  const idReferenciaProp = `SignedPropertiesID${n}`;

  const derCert = forge.asn1.toDer(forge.pki.certificateToAsn1(certificado)).getBytes();
  const certB64 = Buffer.from(derCert, 'binary').toString('base64');
  const rsa = certificado.publicKey as forge.pki.rsa.PublicKey;

  // Propiedades firmadas (XAdES). Con `Declaraciones` es la forma que se digiere; sin ellas, la que viaja dentro de Signature.
  const propiedades = (declaraciones: string) =>
    `<etsi:SignedProperties${declaraciones ? ` ${declaraciones}` : ''} Id="${idPropiedades}">` +
    '<etsi:SignedSignatureProperties>' +
    `<etsi:SigningTime>${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</etsi:SigningTime>` +
    '<etsi:SigningCertificate><etsi:Cert>' +
    `<etsi:CertDigest><ds:DigestMethod Algorithm="${ALG_SHA1}"></ds:DigestMethod><ds:DigestValue>${sha1B64(Buffer.from(derCert, 'binary'))}</ds:DigestValue></etsi:CertDigest>` +
    `<etsi:IssuerSerial><ds:X509IssuerName>${nombreDistinguido(certificado.issuer.attributes).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</ds:X509IssuerName><ds:X509SerialNumber>${BigInt(`0x${certificado.serialNumber}`).toString()}</ds:X509SerialNumber></etsi:IssuerSerial>` +
    '</etsi:Cert></etsi:SigningCertificate>' +
    '</etsi:SignedSignatureProperties>' +
    `<etsi:SignedDataObjectProperties><etsi:DataObjectFormat ObjectReference="#${idReferenciaDoc}"><etsi:Description>contenido comprobante</etsi:Description><etsi:MimeType>text/xml</etsi:MimeType></etsi:DataObjectFormat></etsi:SignedDataObjectProperties>` +
    '</etsi:SignedProperties>';

  // Con las declaraciones en el elemento los atributos canónicos van: xmlns:ds, xmlns:etsi y luego Id.
  const propiedadesViaja = propiedades('');
  const propiedadesDigest = propiedades(DECLARACIONES);

  const claveInfo = (declaraciones: string) =>
    `<ds:KeyInfo${declaraciones ? ` ${declaraciones}` : ''} Id="${idCertificado}">` +
    `<ds:X509Data><ds:X509Certificate>${certB64}</ds:X509Certificate></ds:X509Data>` +
    `<ds:KeyValue><ds:RSAKeyValue><ds:Modulus>${bigIntB64(rsa.n)}</ds:Modulus><ds:Exponent>${bigIntB64(rsa.e)}</ds:Exponent></ds:RSAKeyValue></ds:KeyValue>` +
    '</ds:KeyInfo>';
  const claveViaja = claveInfo('');
  const claveDigest = claveInfo(DECLARACIONES);

  // El documento se digiere sin la firma (transformada «enveloped»): es el XML tal cual.
  const digestDoc = sha1B64(xml);
  const digestProp = sha1B64(propiedadesDigest);
  const digestClave = sha1B64(claveDigest);

  const infoFirma = (declaraciones: string) =>
    `<ds:SignedInfo${declaraciones ? ` ${declaraciones}` : ''} Id="${idInfoFirma}">` +
    `<ds:CanonicalizationMethod Algorithm="${ALG_C14N}"></ds:CanonicalizationMethod>` +
    `<ds:SignatureMethod Algorithm="${ALG_RSA_SHA1}"></ds:SignatureMethod>` +
    `<ds:Reference Id="${idReferenciaProp}" Type="http://uri.etsi.org/01903#SignedProperties" URI="#${idPropiedades}"><ds:DigestMethod Algorithm="${ALG_SHA1}"></ds:DigestMethod><ds:DigestValue>${digestProp}</ds:DigestValue></ds:Reference>` +
    `<ds:Reference URI="#${idCertificado}"><ds:DigestMethod Algorithm="${ALG_SHA1}"></ds:DigestMethod><ds:DigestValue>${digestClave}</ds:DigestValue></ds:Reference>` +
    `<ds:Reference Id="${idReferenciaDoc}" URI="#comprobante"><ds:Transforms><ds:Transform Algorithm="${NS_DS}enveloped-signature"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="${ALG_SHA1}"></ds:DigestMethod><ds:DigestValue>${digestDoc}</ds:DigestValue></ds:Reference>` +
    '</ds:SignedInfo>';
  const infoViaja = infoFirma('');
  const infoDigest = infoFirma(DECLARACIONES);

  const md = forge.md.sha1.create();
  md.update(infoDigest, 'utf8');
  const valorFirma = forge.util.encode64(privada.sign(md));
  const valorFirmaPartido = valorFirma.match(/.{1,76}/g)?.join('\n') ?? valorFirma;

  const firma =
    `<ds:Signature ${DECLARACIONES} Id="${idFirma}">` +
    infoViaja +
    `<ds:SignatureValue Id="${idValorFirma}">${valorFirmaPartido}</ds:SignatureValue>` +
    claveViaja +
    `<ds:Object Id="${idObjeto}"><etsi:QualifyingProperties Target="#${idFirma}">${propiedadesViaja}</etsi:QualifyingProperties></ds:Object>` +
    '</ds:Signature>';

  return `${xml.slice(0, -'</factura>'.length)}${firma}</factura>`;
}
