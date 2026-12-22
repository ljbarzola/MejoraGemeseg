import { useState } from 'react';
import ArchivoInput from './ArchivoInput';
import FormModal from '../common/FormModal';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { vistaPreviaXml, type VistaPreviaXml } from '../../services/contabilidad-gastos.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

/**
 * Primer paso de «Importar XML»: se elige el XML de una factura recibida (el que se baja del portal del SRI o llega por
 * correo) y se muestra lo que trae. Nada se guarda aquí: al continuar se abre el formulario del gasto ya lleno.
 */
export default function ImportarXmlModal({ onClose, onListo, onVarios }: { onClose: () => void; onListo: (v: VistaPreviaXml, archivo: File) => void; onVarios?: () => void }) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [vista, setVista] = useState<VistaPreviaXml | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState('');

  async function leer(f: File | null) {
    setArchivo(f);
    setVista(null);
    setError('');
    if (!f) return;
    if (!/\.xml$/i.test(f.name)) { setError('Elige un archivo .xml (el comprobante electrónico).'); return; }
    setLeyendo(true);
    try { setVista(await vistaPreviaXml(f)); } catch (e) { setError(mensajeDe(e, 'No se pudo leer el XML. Revisa que sea el de una factura.')); } finally { setLeyendo(false); }
  }

  const faltan = !archivo ? [{ id: 'xml-archivo', etiqueta: 'Archivo XML' }]
    : vista?.duplicado ? [{ id: 'xml-archivo', etiqueta: 'Factura ya registrada', tipo: 'revisar' as const }]
      : !vista ? [{ id: 'xml-archivo', etiqueta: 'Archivo XML', tipo: 'revisar' as const }] : [];

  return (
    <FormModal avisarAlDescartar
      title="Importar factura (XML)"
      descripcion="Sube el XML de una factura que te emitió un proveedor. Se leen sus datos y los revisas antes de guardar."
      onClose={onClose}
      onSubmit={() => { if (vista && archivo) onListo(vista, archivo); }}
      submitLabel={vista && !vista.proveedorExistente ? 'Crear proveedor y continuar' : 'Revisar y continuar'}
      saving={leyendo}
      error={error}
      tamano="md"
      faltan={faltan}
    >
      <div className="form-group">
        <label htmlFor="xml-archivo">Archivo XML *</label>
        <ArchivoInput id="xml-archivo" accept=".xml,text/xml,application/xml" onChange={(f) => void leer(f)} />
        <p className="gasto-ayuda">En el portal del SRI: «Comprobantes electrónicos recibidos» → descarga el XML. También sirve el que llega adjunto por correo.</p>
        {onVarios && <p className="gasto-ayuda">¿Tienes varios? <button type="button" className="gasto-inline-btn" onClick={onVarios}>Cárgalos todos juntos</button></p>}
      </div>
      {leyendo && <div className="loading-state">Leyendo la factura...</div>}
      {vista && (
        <>
          <div className="gasto-xml-resumen">
            <div><span>Proveedor</span>{vista.proveedor.razonSocial}</div>
            <div><span>RUC</span><span style={{ fontFamily: 'monospace', color: '#2d3748', fontSize: 13 }}>{vista.proveedor.identificacion}</span></div>
            <div><span>Número</span>{vista.numero}</div>
            <div><span>Fecha</span>{textoDia(vista.fechaEmision)}</div>
            <div><span>Subtotal + IVA</span>{dinero(vista.importeTotal - vista.iva)} + {dinero(vista.iva)}</div>
            <div><span>Total</span><strong>{dinero(vista.importeTotal)}</strong></div>
          </div>
          {vista.descripcion && <p className="gasto-ayuda" style={{ margin: 0 }}>Detalle: {vista.descripcion}</p>}
          {vista.duplicado ? (
            <div className="gasto-nota gasto-nota--error">Esta factura ya está registrada (gasto del {textoDia(vista.duplicado.fechaEmision)}). No se puede importar dos veces.</div>
          ) : vista.proveedorExistente ? (
            <div className="gasto-nota">El proveedor ya existe: {vista.proveedorExistente.razonSocial.replace(/\.+$/, '')}.</div>
          ) : (
            <div className="gasto-nota gasto-nota--aviso">El proveedor todavía no está registrado: al continuar se abre su ficha con los datos del XML para que la guardes.</div>
          )}
          {vista.avisos.length > 0 && (
            <div className="gasto-nota gasto-nota--aviso"><strong>Revisa:</strong><ul>{vista.avisos.map((a) => <li key={a}>{a}</li>)}</ul></div>
          )}
        </>
      )}
    </FormModal>
  );
}
