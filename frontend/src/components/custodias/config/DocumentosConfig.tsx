import { RegistroFechasContext, useFechasInvalidas } from '../../common/fechasInvalidas';
import { useEffect, useState } from 'react';
import { FileCheck, Mail } from 'lucide-react';
import { updateConfigCustodias } from '../../../services/custodia.service';
import type { ConfigCustodias } from '../../../types/custodiaGuia';
import { DOCUMENTOS_CUSTODIA, type ControlDocumento, type TipoDocumentoCustodia } from '../../../types/custodiaDocumentos';
import ErrorBanner from '../../common/ErrorBanner';
import BloqueConfig from './BloqueConfig';
import FaltaLista, { type FaltaFormulario } from '../../common/FaltaLista';
import { mensajeDeError } from '../ClienteSelect';
import DateInput from '../../common/DateInput';
import '../../common/controlesPropios.css';

const MAX_CODIGO = 40;
const MAX_VERSION = 20;

/** Lo que se edita en pantalla: `vigenteDesde` es «aaaa-mm-dd» o texto vacío (el cuadro de fecha no admite null). */
interface FormDocs {
  control: Record<TipoDocumentoCustodia, { codigo: string; version: string; vigenteDesde: string; mostrar: boolean }>;
  automatico: boolean;
  documentos: TipoDocumentoCustodia[];
  incluirNoRealizadas: boolean;
}

const controlDe = (c: ControlDocumento) => ({ codigo: c.codigo ?? '', version: c.version ?? '', vigenteDesde: c.vigenteDesde ?? '', mostrar: c.mostrar !== false });

const formDe = (config: ConfigCustodias): FormDocs => ({
  control: {
    GUIA: controlDe(config.controlDocumentos?.GUIA ?? { codigo: '', version: '', vigenteDesde: null, mostrar: true }),
    TRAZABILIDAD: controlDe(config.controlDocumentos?.TRAZABILIDAD ?? { codigo: '', version: '', vigenteDesde: null, mostrar: true }),
  },
  automatico: config.envioAutomaticoLlegada !== false,
  // Sin lista guardada (null) valen los dos documentos.
  documentos: DOCUMENTOS_CUSTODIA.map((d) => d.tipo).filter((t) => (config.documentosAutomaticos ?? ['GUIA', 'TRAZABILIDAD']).includes(t)),
  incluirNoRealizadas: !!config.incluirNoRealizadasAutomatico,
});

/** «aaaa-mm-dd» → «dd/mm/aaaa», sin pasar por Date (evita el corrimiento de zona horaria). */
function diaLegible(dia: string): string {
  const [a, m, d] = dia.split('-');
  return a && m && d ? `${d}/${m}/${a}` : dia;
}

/** La línea tal como la imprime el PDF: «Código: FOR-SC-119 · Versión 02 · Vigente desde 01/03/2026». Null si no sale. */
function lineaDelDocumento(c: FormDocs['control'][TipoDocumentoCustodia]): string | null {
  if (!c.mostrar) return null;
  const partes = [
    c.codigo.trim() ? `Código: ${c.codigo.trim()}` : '',
    c.version.trim() ? `Versión ${c.version.trim()}` : '',
    c.vigenteDesde ? `Vigente desde ${diaLegible(c.vigenteDesde)}` : '',
  ].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}

const tarjeta: React.CSSProperties = { background: '#f8fafc', border: '1px solid #dfe3ea', borderRadius: 14, padding: 16, minWidth: 0 };
const encabezado: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 12px', fontSize: '0.92rem', color: '#1e3a5f' };
const etiquetaCasilla: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem' };

/**
 * Pestaña «Documentos» de la Configuración de Custodias (Fase D): el código, la versión y la vigencia que salen en la
 * cabecera de la guía y del reporte de trazabilidad (control de documentos BASC / ISO), y el envío automático al
 * cliente cuando el viaje llega.
 */
export default function DocumentosConfig({
  config, soloLectura, onConfig,
}: {
  config: ConfigCustodias;
  soloLectura: boolean;
  onConfig: (c: ConfigCustodias) => void;
}) {
  const fechasMalas = useFechasInvalidas();
  const [form, setForm] = useState<FormDocs>(() => formDe(config));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  // Si la configuración cambia desde fuera (se vuelve a leer), el formulario la sigue.
  useEffect(() => { setForm(formDe(config)); }, [config]);

  const poner = (patch: Partial<FormDocs>) => { setForm((f) => ({ ...f, ...patch })); setAviso(''); };
  const ponerControl = (tipo: TipoDocumentoCustodia, patch: Partial<FormDocs['control'][TipoDocumentoCustodia]>) =>
    poner({ control: { ...form.control, [tipo]: { ...form.control[tipo], ...patch } } });
  const alternarDocumento = (tipo: TipoDocumentoCustodia) =>
    // Siempre en el orden de la lista (guía y luego reporte), para que comparar con lo guardado sea fiel.
    poner({ documentos: DOCUMENTOS_CUSTODIA.map((d) => d.tipo).filter((t) => (t === tipo ? !form.documentos.includes(t) : form.documentos.includes(t))) });

  const cambio = JSON.stringify(form) !== JSON.stringify(formDe(config));

  // El envío automático sin ningún documento no tendría qué mandar.
  const faltan: FaltaFormulario[] = form.automatico && form.documentos.length === 0
    ? [{ id: 'docs-automatico-documentos', etiqueta: 'Un documento para el envío automático' }]
    : [];

  async function guardar() {
    setError('');
    setAviso('');
    if (faltan.length) return;
    setGuardando(true);
    try {
      const aEnviar = (c: FormDocs['control'][TipoDocumentoCustodia]) => ({
        codigo: c.codigo.trim(), version: c.version.trim(), vigenteDesde: c.vigenteDesde || null, mostrar: c.mostrar,
      });
      onConfig(await updateConfigCustodias({
        controlDocumentos: { GUIA: aEnviar(form.control.GUIA), TRAZABILIDAD: aEnviar(form.control.TRAZABILIDAD) },
        envioAutomaticoLlegada: form.automatico,
        // Con el envío apagado se conserva la última elección (el servidor exige al menos un documento).
        documentosAutomaticos: form.documentos.length ? form.documentos : ['GUIA', 'TRAZABILIDAD'],
        incluirNoRealizadasAutomatico: form.incluirNoRealizadas,
      }));
      setAviso('Cambios guardados.');
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudieron guardar los cambios. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const trazabilidadAuto = form.documentos.includes('TRAZABILIDAD');

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <BloqueConfig
      id="documentos" titulo="Documentos para el cliente" icono={FileCheck}
      descripcion="Cómo se identifican la guía y el reporte de trazabilidad en el control de documentos de la empresa, y si se envían solos al cliente cuando el viaje llega."
    >
      <ErrorBanner mensaje={error} />

      <div style={{ ...tarjeta, marginBottom: 14 }}>
        <h4 style={encabezado}><FileCheck size={17} aria-hidden="true" /> Control de documentos (BASC / ISO)</h4>
        <p style={{ margin: '-6px 0 12px', fontSize: '0.8rem', color: '#718096' }}>
          Estos datos salen en la cabecera de cada PDF. Todo es opcional: lo que dejes vacío no se imprime.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14, alignItems: 'start' }}>
          {DOCUMENTOS_CUSTODIA.map(({ tipo, etiqueta }) => {
            const c = form.control[tipo];
            const linea = lineaDelDocumento(c);
            return (
              <div key={tipo} style={{ background: '#fff', border: '1px solid #dfe3ea', borderRadius: 12, padding: 14, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1e3a5f', marginBottom: 10 }}>{etiqueta}</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 0.8fr) minmax(0, 1.2fr)', gap: 10, alignItems: 'flex-start' }}>
                  <div className="form-group" style={{ minWidth: 0 }}>
                    <label htmlFor={`docs-${tipo}-codigo`}>Código</label>
                    <input id={`docs-${tipo}-codigo`} value={c.codigo} disabled={soloLectura} maxLength={MAX_CODIGO} placeholder="Ej: FOR-SC-119" onChange={(e) => ponerControl(tipo, { codigo: e.target.value })} />
                  </div>
                  <div className="form-group" style={{ minWidth: 0 }}>
                    <label htmlFor={`docs-${tipo}-version`}>Versión</label>
                    <input id={`docs-${tipo}-version`} value={c.version} disabled={soloLectura} maxLength={MAX_VERSION} placeholder="Ej: 03" onChange={(e) => ponerControl(tipo, { version: e.target.value })} />
                  </div>
                  <div className="form-group" style={{ minWidth: 0 }}>
                    <label htmlFor={`docs-${tipo}-vigente`}>Vigente desde</label>
                    <DateInput id={`docs-${tipo}-vigente`} value={c.vigenteDesde} disabled={soloLectura} onChange={(v) => ponerControl(tipo, { vigenteDesde: v })} />
                  </div>
                </div>
                <label style={{ ...etiquetaCasilla, marginTop: 10, cursor: soloLectura ? 'default' : 'pointer' }}>
                  <input type="checkbox" className="chk-propio" checked={c.mostrar} disabled={soloLectura} onChange={(e) => ponerControl(tipo, { mostrar: e.target.checked })} />
                  Mostrar en el documento
                </label>
                <div style={{ marginTop: 10, padding: '8px 12px', borderRadius: 8, background: '#f8fafc', border: '1px dashed #cbd5e0', fontSize: '0.8rem' }}>
                  <span style={{ color: '#718096' }}>Así sale en el PDF: </span>
                  {linea
                    ? <strong style={{ color: '#2d3748', overflowWrap: 'anywhere' }}>{linea}</strong>
                    : <span style={{ color: '#a0aec0' }}>{c.mostrar ? 'no se imprime nada (faltan los datos)' : 'no se imprime'}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ ...tarjeta, marginBottom: 16 }}>
        <h4 style={encabezado}><Mail size={17} aria-hidden="true" /> Envío automático al llegar</h4>
        <label style={{ ...etiquetaCasilla, cursor: soloLectura ? 'default' : 'pointer', marginBottom: 12 }}>
          <span className="cfg-switch">
            <input id="docs-automatico" type="checkbox" className="chk-propio" checked={form.automatico} disabled={soloLectura} onChange={(e) => poner({ automatico: e.target.checked })} />
            <span />
          </span>
          <strong>Enviar al cliente cuando el viaje llega</strong>
        </label>

        <div id="docs-automatico-documentos" style={{ display: 'flex', flexDirection: 'column', gap: 8, opacity: form.automatico ? 1 : 0.55 }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1e3a5f', textTransform: 'uppercase' }}>Qué documentos se envían</div>
          {DOCUMENTOS_CUSTODIA.map(({ tipo, etiqueta }) => (
            <label key={tipo} style={{ ...etiquetaCasilla, cursor: soloLectura || !form.automatico ? 'default' : 'pointer' }}>
              <input type="checkbox" className="chk-propio" checked={form.documentos.includes(tipo)} disabled={soloLectura || !form.automatico} onChange={() => alternarDocumento(tipo)} />
              {etiqueta}
            </label>
          ))}
          <label style={{ ...etiquetaCasilla, marginLeft: 26, cursor: soloLectura || !form.automatico || !trazabilidadAuto ? 'default' : 'pointer', opacity: trazabilidadAuto ? 1 : 0.55 }}>
            <input type="checkbox" className="chk-propio" checked={form.incluirNoRealizadas} disabled={soloLectura || !form.automatico || !trazabilidadAuto} onChange={(e) => poner({ incluirNoRealizadas: e.target.checked })} />
            Incluir en el reporte las marcaciones que no se hicieron
          </label>
        </div>
        <p style={{ margin: '12px 0 0', fontSize: '0.8rem', color: '#718096', lineHeight: 1.5 }}>
          Se envía al correo del cliente que está en Clientes, con las copias de «Correo de la guía al cliente». Si el cliente no tiene correo, no se envía nada y Operaciones recibe una notificación en la app para que lo mande a mano.
        </p>
      </div>

      {!soloLectura && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="button" className="auth-btn" disabled={fechasMalas.hay || !cambio || guardando || faltan.length > 0} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          <FaltaLista faltan={faltan} />
          {aviso && !cambio && <span style={{ fontSize: '0.82rem', color: '#276749' }}>{aviso}</span>}
        </div>
      )}
    </BloqueConfig>
    </RegistroFechasContext.Provider>
  );
}
