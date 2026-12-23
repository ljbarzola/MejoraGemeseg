import { useEffect, useRef, useState } from 'react';
import { enviarGuiaCliente, getDatosEnvio, getDestinatariosCustodia } from '../../services/custodia.service';
import type { DatosEnvio } from '../../types/custodiaGuia';
import { DOCUMENTOS_CUSTODIA, type DestinatariosCustodia, type EnvioCustodia, type OrigenDestinatario, type TipoDocumentoCustodia } from '../../types/custodiaDocumentos';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import ListaCorreos, { correoValido } from './ListaCorreos';
import AvisoCampo from './AvisoCampo';
import EnviosHistorial from './EnviosHistorial';
import { avisoCorreo } from '../../utils/validacionDatos';
import { mensajeDeError } from './ClienteSelect';
import '../common/controlesPropios.css';

const seccion: React.CSSProperties = {
  fontSize: '0.78rem', fontWeight: 700, color: '#1e3a5f', textTransform: 'uppercase', margin: '14px 0 8px',
};

/** Nombres de los documentos, como los pone el servidor: «Guía de custodia», «Guía de custodia y reporte de trazabilidad». */
function listaDocumentos(docs: TipoDocumentoCustodia[]): string {
  const nombres = DOCUMENTOS_CUSTODIA.filter((d) => docs.includes(d.tipo)).map((d) => d.etiqueta);
  if (nombres.length <= 1) return nombres[0] ?? '';
  return `${nombres[0]} y ${nombres[1].charAt(0).toLowerCase()}${nombres[1].slice(1)}`;
}

/** Asunto según lo que se adjunta: solo la guía deja el asunto configurado; si no, cambia el nombre del documento. */
function asuntoSegunDocumentos(base: string, docs: TipoDocumentoCustodia[], numeroGuia: string): string {
  if (docs.length === 1 && docs[0] === 'GUIA') return base;
  if (docs.length === 0) return base;
  const i = base.toLowerCase().indexOf('guía de custodia');
  if (i < 0) return `${listaDocumentos(docs)} ${numeroGuia}`;
  return base.slice(0, i) + listaDocumentos(docs) + base.slice('guía de custodia'.length + i);
}

/** Texto según lo que se adjunta: nombra los documentos reales en lugar de solo «la guía de custodia». */
function textoSegunDocumentos(base: string, docs: TipoDocumentoCustodia[], numeroGuia: string): string {
  if (docs.length === 1 && docs[0] === 'GUIA') return base;
  if (docs.length === 0) return base;
  const frase = 'la guía de custodia';
  const i = base.toLowerCase().indexOf(frase);
  if (i < 0) return `${base}\n\nDocumentos adjuntos: ${listaDocumentos(docs)}.`;
  let fin = i + frase.length;
  // El número de guía que sigue a la frase se conserva junto a ella.
  if (numeroGuia && base.startsWith(` ${numeroGuia}`, fin)) fin += numeroGuia.length + 1;
  const sustituto = docs.length === 2
    ? `${base.slice(i, fin)} y el reporte de trazabilidad`
    : `el reporte de trazabilidad${base.slice(i + frase.length, fin)}`;
  return base.slice(0, i) + sustituto + base.slice(fin);
}

const etiquetaCasilla: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', cursor: 'pointer' };

/** Una casilla de la lista «Para»: los sugeridos del servidor y los que la persona agrega a mano. */
interface FilaDestinatario {
  correo: string;
  nombre: string;
  origen: OrigenDestinatario | 'AGREGADO';
  marcado: boolean;
}

const GRUPOS: { origen: FilaDestinatario['origen']; titulo: string }[] = [
  { origen: 'CLIENTE', titulo: 'Cliente' },
  { origen: 'CONTACTO', titulo: 'Contactos del cliente' },
  { origen: 'HISTORIAL', titulo: 'Usados antes' },
  { origen: 'AGREGADO', titulo: 'Agregados ahora' },
];

/**
 * «Enviar al cliente»: manda por correo la guía de la custodia y/o el reporte de trazabilidad en PDF. Ofrece con casillas
 * los correos del cliente, de sus contactos y los usados antes en otros viajes, deja agregar otros, y trae
 * precargados las copias, el asunto y el texto de la configuración (Custodias › Configuración › Correo). Debajo muestra
 * los envíos anteriores.
 * Se abre sobre el detalle del viaje: sus eventos no deben llegar a esa ventana.
 */
export default function EnviarGuiaModal({ custodia, observaciones = 0, onClose }: {
  custodia: any;
  /** Cuántas observaciones dejó el custodio sobre los datos del viaje (se avisa antes de enviar). */
  observaciones?: number;
  onClose: () => void;
}) {
  const [datos, setDatos] = useState<DatosEnvio | null>(null);
  const [destinos, setDestinos] = useState<DestinatariosCustodia | null>(null);
  const [filas, setFilas] = useState<FilaDestinatario[]>([]);
  const [cargando, setCargando] = useState(true);
  const [documentos, setDocumentos] = useState<TipoDocumentoCustodia[]>(['GUIA']);
  const [incluirNoRealizadas, setIncluirNoRealizadas] = useState(false);
  const [nuevoCorreo, setNuevoCorreo] = useState('');
  const [avisoAgregar, setAvisoAgregar] = useState('');
  const [copia, setCopia] = useState<string[]>([]);
  const [asunto, setAsunto] = useState('');
  const [texto, setTexto] = useState('');
  const [envios, setEnvios] = useState<EnvioCustodia[]>([]);
  const [error, setError] = useState('');
  const [exito, setExito] = useState<{ tipo: 'ok' | 'aviso'; texto: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const exitoRef = useRef<HTMLDivElement>(null);
  // Asunto y texto siguen a los documentos marcados mientras la persona no los haya escrito a mano.
  const asuntoEditado = useRef(false);
  const textoEditado = useRef(false);

  useEffect(() => {
    let vigente = true;
    Promise.all([getDatosEnvio(custodia.id), getDestinatariosCustodia(custodia.id)])
      .then(([d, dest]) => {
        if (!vigente) return;
        setDatos(d);
        setDestinos(dest);
        // Por defecto solo va marcado el correo del propio cliente; los demás los elige la persona.
        setFilas(dest.destinatarios.map((x) => ({ correo: x.correo, nombre: x.nombre, origen: x.origen, marcado: x.marcadoPorDefecto })));
        setCopia(d.copia);
        setAsunto(d.asunto);
        setTexto(d.texto);
        setEnvios(d.envios);
      })
      .catch((err) => { if (vigente) setError(mensajeDeError(err, 'No se pudieron cargar los datos del envío. Cierra la ventana e inténtalo de nuevo.')); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [custodia.id]);

  useEffect(() => {
    if (!datos) return;
    if (!asuntoEditado.current) setAsunto(asuntoSegunDocumentos(datos.asunto, documentos, custodia.numeroGuia));
    if (!textoEditado.current) setTexto(textoSegunDocumentos(datos.texto, documentos, custodia.numeroGuia));
  }, [datos, documentos, custodia.numeroGuia]);

  // Esta ventana se abre sobre el detalle: Escape debe cerrar solo ésta.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      if (!saving) onClose();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [onClose, saving]);

  // El resultado del envío se trae a la vista: si la persona había bajado hasta «Enviar», no vería el aviso arriba.
  useEffect(() => {
    if (exito) exitoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [exito]);

  const alternarFila = (correo: string) =>
    setFilas((f) => f.map((x) => (x.correo === correo ? { ...x, marcado: !x.marcado } : x)));
  // Siempre en el orden de la lista (guía y luego reporte).
  const alternarDocumento = (tipo: TipoDocumentoCustodia) =>
    setDocumentos((d) => DOCUMENTOS_CUSTODIA.map((x) => x.tipo).filter((t) => (t === tipo ? !d.includes(t) : d.includes(t))));

  // Aviso en vivo del correo que se está escribiendo (ámbar, UX §33); un correo que no sirve se rechaza al agregarlo.
  const correoEscrito = nuevoCorreo.trim().toLowerCase();
  const avisoVivo = avisoCorreo(nuevoCorreo);

  function agregarCorreo() {
    if (!correoEscrito) return;
    if (!correoValido(correoEscrito)) { setAvisoAgregar('Ese correo no sirve: revisa que tenga @ y un dominio.'); return; }
    const existente = filas.find((f) => f.correo.toLowerCase() === correoEscrito);
    if (existente) {
      // Si ya estaba en la lista solo se marca.
      setFilas((f) => f.map((x) => (x === existente ? { ...x, marcado: true } : x)));
    } else {
      setFilas((f) => [...f, { correo: correoEscrito, nombre: correoEscrito, origen: 'AGREGADO', marcado: true }]);
    }
    setNuevoCorreo('');
    setAvisoAgregar('');
  }

  const para = filas.filter((f) => f.marcado).map((f) => f.correo);
  const conTrazabilidad = documentos.includes('TRAZABILIDAD');
  // El botón «Enviar» queda desactivado mientras algo falte; lo que falta se lista al lado.
  const faltan: FaltaFormulario[] = !datos ? [] : [
    ...(documentos.length === 0 ? [{ id: 'envio-documentos', etiqueta: 'Documento' }] : []),
    ...(para.length === 0 ? [{ id: 'envio-para', etiqueta: 'Destinatario' }] : []),
    ...(!asunto.trim() ? [{ id: 'envio-asunto', etiqueta: 'Asunto' }] : []),
    ...(!texto.trim() ? [{ id: 'envio-texto', etiqueta: 'Texto' }] : []),
  ];

  async function enviar() {
    setError('');
    setExito(null);
    if (faltan.length) return;
    setSaving(true);
    try {
      const registro = await enviarGuiaCliente(custodia.id, {
        destinatarios: para, copia, asunto: asunto.trim(), texto, documentos, incluirNoRealizadas: conTrazabilidad && incluirNoRealizadas,
      });
      setEnvios((lista) => [registro, ...lista]);
      if (registro.ok === false) {
        setError(registro.error || 'No se pudo enviar el correo. Inténtalo de nuevo en unos minutos.');
      } else {
        const que = documentos.length === 2 ? 'La guía y el reporte de trazabilidad se enviaron' : documentos[0] === 'GUIA' ? 'La guía se envió' : 'El reporte de trazabilidad se envió';
        setExito(registro.nota
          ? { tipo: 'aviso', texto: `${que} a ${registro.para.join(', ')}. ${registro.nota}` }
          : { tipo: 'ok', texto: `${que} a ${registro.para.join(', ')}.` });
        // Los ya enviados se desmarcan: así no se manda dos veces por descuido.
        setFilas((f) => f.map((x) => ({ ...x, marcado: false })));
      }
    } catch (err: any) {
      setError(mensajeDeError(err, 'No se pudo enviar el correo. Revisa las direcciones e intenta de nuevo.'));
      // Un envío fallido también queda en el historial del servidor: se vuelve a leer para mostrarlo.
      getDatosEnvio(custodia.id).then((d) => setEnvios(d.envios)).catch(() => { /* el historial se verá al reabrir */ });
    } finally {
      setSaving(false);
    }
  }

  const sinCliente = !!datos && !custodia.clienteId && filas.length === 0;
  const permitidos = destinos?.permitidosEnPruebas ?? [];

  return (
    // Los eventos de React suben por el árbol aunque la ventana vaya sobre otra: se corta aquí para no cerrar el detalle.
    <div onClick={(e) => e.stopPropagation()} onSubmit={(e) => e.stopPropagation()}>
      <FormModal
        title="Enviar al cliente"
        descripcion={`Se envían por correo, en PDF, los documentos de la orden de custodia ${custodia.numeroGuia}, en un solo mensaje.`}
        onClose={onClose}
        onSubmit={enviar}
        submitLabel="Enviar"
        saving={saving}
        error={error}
        ancho={740}
        faltan={faltan}
        alineado
      >
        {observaciones > 0 && (
          <div role="alert" style={{ fontSize: '0.85rem', color: '#975a16', background: '#fffbeb', border: '1px solid #f6ad55', borderRadius: 8, padding: '8px 12px', fontWeight: 600 }}>
            {observaciones === 1
              ? 'El custodio dejó 1 observación. Revísala y corrige el viaje antes de enviar.'
              : `El custodio dejó ${observaciones} observaciones. Revísalas y corrige el viaje antes de enviar.`}
          </div>
        )}

        {cargando && <div className="loading-state">Cargando...</div>}

        {exito && (
          <div ref={exitoRef} role="status" style={exito.tipo === 'ok'
            ? { fontSize: '0.85rem', color: '#276749', background: '#f0fff4', border: '1px solid #c6f6d5', borderRadius: 8, padding: '8px 12px' }
            : { fontSize: '0.85rem', color: '#975a16', background: '#fffbeb', border: '1px solid #f6ad55', borderRadius: 8, padding: '8px 12px' }}>
            {exito.texto}
          </div>
        )}

        {datos && (
          <>
            {destinos?.entornoDePruebas && (
              <div role="status" style={{ fontSize: '0.85rem', color: '#975a16', background: '#fffbeb', border: '1px solid #f6ad55', borderRadius: 8, padding: '8px 12px', fontWeight: 600 }}>
                {permitidos.length > 0
                  ? `Estás en un entorno de pruebas: solo se entregará a ${permitidos.join(', ')}. Los demás se omiten.`
                  : 'Estás en un entorno de pruebas: no hay ninguna dirección permitida, así que no se entregará a nadie.'}
              </div>
            )}

            <h4 style={{ ...seccion, marginTop: 4 }}>Documentos *</h4>
            <div id="envio-documentos" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {DOCUMENTOS_CUSTODIA.map(({ tipo, etiqueta }) => (
                <label key={tipo} style={etiquetaCasilla}>
                  <input type="checkbox" className="chk-propio" checked={documentos.includes(tipo)} onChange={() => alternarDocumento(tipo)} />
                  <span><strong>{etiqueta}</strong> <span style={{ color: '#a0aec0' }}>{tipo === 'GUIA' ? '(orden de custodia con firmas y datos del viaje)' : '(bitácora de trayecto, fotos y mapa de marcaciones)'}</span></span>
                </label>
              ))}
              {conTrazabilidad && (
                <label style={{ ...etiquetaCasilla, marginLeft: 26 }}>
                  <input type="checkbox" className="chk-propio" checked={incluirNoRealizadas} onChange={(e) => setIncluirNoRealizadas(e.target.checked)} />
                  Incluir marcaciones que no se hicieron
                </label>
              )}
            </div>

            <h4 style={seccion}>Para *</h4>
            {sinCliente && (
              <div style={{ fontSize: '0.82rem', color: '#b7791f', background: '#fffbeb', borderRadius: 8, padding: '8px 12px', marginBottom: 8 }}>
                Este viaje no tiene un cliente de Custodias › Clientes asignado; escribe los correos a mano.
              </div>
            )}
            <div id="envio-para">
              {GRUPOS.map(({ origen, titulo }) => {
                const lista = filas.filter((f) => f.origen === origen);
                if (lista.length === 0) return null;
                return (
                  <div key={origen} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#718096', marginBottom: 4 }}>{titulo}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {lista.map((f) => (
                        <label key={f.correo} style={etiquetaCasilla}>
                          <input type="checkbox" className="chk-propio" checked={f.marcado} onChange={() => alternarFila(f.correo)} />
                          <span style={{ overflowWrap: 'anywhere' }}>
                            {f.nombre !== f.correo && <><strong>{f.nombre}</strong> · </>}{f.correo}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div className="form-group" style={{ marginTop: 6 }}>
                <label htmlFor="envio-otro-correo">Agregar otro correo</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="envio-otro-correo" type="text" inputMode="email" autoComplete="off" value={nuevoCorreo} placeholder="Ej: contacto@empresa.com"
                    onChange={(e) => { setNuevoCorreo(e.target.value); setAvisoAgregar(''); }}
                    // Enter agrega el correo; no debe enviar el formulario de la ventana.
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); agregarCorreo(); } }}
                    style={{ flex: 1 }}
                  />
                  <button type="button" className="btn-secondary" onClick={agregarCorreo} disabled={!correoEscrito}>Agregar</button>
                </div>
                {avisoAgregar
                  ? <span className="field-error" role="alert">{avisoAgregar}</span>
                  : <AvisoCampo aviso={avisoVivo} />}
              </div>
            </div>

            <h4 style={seccion}>Con copia</h4>
            <ListaCorreos valor={copia} onChange={setCopia} />
            <div style={{ fontSize: '0.75rem', color: '#a0aec0', marginTop: 4 }}>Vienen de Configuración › Envío al cliente › Correo; aquí puedes quitarlas o agregar otras solo para este envío.</div>

            <h4 style={seccion}>Mensaje</h4>
            <div className="form-group">
              <label htmlFor="envio-asunto">Asunto *</label>
              <input id="envio-asunto" value={asunto} onChange={(e) => { asuntoEditado.current = true; setAsunto(e.target.value); }} maxLength={200} placeholder="Ej: Guía GEM-0007 – Exportadora Andina" />
            </div>
            <div className="form-group" style={{ marginTop: 10 }}>
              <label htmlFor="envio-texto">Texto *</label>
              <textarea id="envio-texto" value={texto} onChange={(e) => { textoEditado.current = true; setTexto(e.target.value); }} rows={6} placeholder="Ej: Estimados, adjuntamos la guía del servicio de custodia. Saludos cordiales." />
            </div>

            <h4 style={seccion}>Envíos anteriores</h4>
            <EnviosHistorial envios={envios} />
          </>
        )}
      </FormModal>
    </div>
  );
}
