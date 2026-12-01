import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import FormModal from '../common/FormModal';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { getSriConfig, guardarSriConfig, type SriConfig } from '../../services/contabilidad.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';

const Dato = ({ titulo, valor, mono }: { titulo: string; valor: string; mono?: boolean }) => (
  <div style={{ padding: 16, border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff' }}>
    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#718096', textTransform: 'uppercase' }}>{titulo}</div>
    <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#100F31', marginTop: 4, fontFamily: mono ? 'monospace' : undefined, overflowWrap: 'anywhere' }}>{valor || '—'}</div>
  </div>
);

/**
 * Facturación electrónica (SRI), Fase 4: los datos de la empresa tal como constan en el RUC y el estado del certificado de
 * firma. Por ahora solo el ambiente de pruebas: las facturas reales se siguen emitiendo en Isyplus.
 */
export default function SriConfigPanel() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const [config, setConfig] = useState<SriConfig | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState(false);

  const cargar = useCallback(() => {
    getSriConfig()
      .then((c) => { setConfig(c); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar la facturación electrónica. Inténtalo de nuevo.')));
  }, []);
  useEffect(cargar, [cargar]);

  const cert = config?.certificado;
  return (
    <div style={{ marginTop: 16 }}>
      <ErrorBanner mensaje={error} />
      <div className="admin-section" style={{ padding: 20, display: 'grid', gap: 16 }}>
        <p style={{ margin: 0, color: '#718096', fontSize: 14, maxWidth: 720 }}>
          Con estos datos se arma el comprobante electrónico que se envía al SRI. <strong>Por ahora solo funciona el ambiente de pruebas</strong>:
          lo que se genera aquí no tiene validez tributaria y las facturas reales se siguen emitiendo en Isyplus.
        </p>
        {!config ? (
          <div className="loading-state">Cargando...</div>
        ) : (
          <>
            {!config.completa && (
              <div className="dash-aviso" role="status"><span><strong>Faltan datos del emisor:</strong> {config.faltan.join(', ')}. Sin ellos no se puede generar el XML de una factura.</span></div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
              <Dato titulo="Razón social" valor={config.razonSocial} />
              <Dato titulo="Nombre comercial" valor={config.nombreComercial} />
              <Dato titulo="RUC" valor={config.ruc} mono />
              <Dato titulo="Dirección de la matriz" valor={config.dirMatriz} />
              <Dato titulo="Dirección del establecimiento" valor={config.dirEstablecimiento || 'La misma de la matriz'} />
              <Dato titulo="Obligado a llevar contabilidad" valor={config.obligadoContabilidad ? 'Sí' : 'No'} />
              <Dato titulo="Contribuyente especial" valor={config.contribuyenteEspecial || 'No'} />
              <Dato titulo="Régimen" valor={config.contribuyenteRimpe || 'General'} />
              <Dato titulo="Agente de retención" valor={config.agenteRetencion || 'No'} />
              <Dato titulo="Ambiente" valor="Pruebas" />
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: 14, border: '1px solid #e2e8f0', borderRadius: 12, background: cert?.configurado && !cert.info?.vencido ? '#f0fff4' : '#fffaf0' }}>
              {cert?.configurado && !cert.info?.vencido ? <CheckCircle2 size={20} color="#2f855a" /> : <ShieldAlert size={20} color="#b7791f" />}
              <div style={{ fontSize: 13, color: '#2d3748' }}>
                <strong>Certificado de firma electrónica: </strong>
                {cert?.configurado && cert.info ? (
                  <>
                    {cert.info.titular}, {cert.info.vencido ? 'vencido o aún no vigente' : `vigente hasta el ${textoDia(cert.info.venceEl)}`}.
                  </>
                ) : cert?.error ? (
                  <>no se pudo abrir ({cert.error}).</>
                ) : (
                  <>todavía no está cargado en el servidor. Sistemas lo coloca como archivo seguro (nunca se sube desde esta pantalla).</>
                )}
              </div>
            </div>

            {puedeEscribir && <div><button className="btn-secondary" onClick={() => setEditando(true)}>Editar datos del emisor</button></div>}
          </>
        )}
      </div>
      {editando && config && (
        <EditarEmisor config={config} onClose={() => setEditando(false)} onGuardado={() => { setEditando(false); showToast('Datos del emisor guardados', 'success'); cargar(); }} />
      )}
    </div>
  );
}

function EditarEmisor({ config, onClose, onGuardado }: { config: SriConfig; onClose: () => void; onGuardado: () => void }) {
  const [v, setV] = useState({
    razonSocial: config.razonSocial, nombreComercial: config.nombreComercial, ruc: config.ruc, dirMatriz: config.dirMatriz,
    dirEstablecimiento: config.dirEstablecimiento, obligadoContabilidad: config.obligadoContabilidad,
    contribuyenteEspecial: config.contribuyenteEspecial, contribuyenteRimpe: config.contribuyenteRimpe, agenteRetencion: config.agenteRetencion,
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const campo = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  async function guardar() {
    setError('');
    if (v.ruc && !/^\d{13}$/.test(v.ruc.trim())) { setError('El RUC tiene 13 dígitos.'); return; }
    setGuardando(true);
    try {
      await guardarSriConfig({ ...v, ruc: v.ruc.trim() });
      onGuardado();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudieron guardar los datos. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title="Datos del emisor" descripcion="Escríbelos exactamente como constan en el RUC de la empresa: el SRI rechaza el comprobante si no coinciden." onClose={onClose} onSubmit={guardar} saving={guardando} error={error} tamano="md">
      <div className="form-row">
        <div className="form-group" style={{ flex: 2 }}>
          <label>Razón social *</label>
          <input value={v.razonSocial} onChange={campo('razonSocial')} maxLength={300} />
        </div>
        <div className="form-group">
          <label>RUC *</label>
          <input value={v.ruc} onChange={(e) => setV((x) => ({ ...x, ruc: e.target.value.replace(/\D/g, '').slice(0, 13) }))} inputMode="numeric" placeholder="1790000000001" style={{ fontFamily: 'monospace' }} />
        </div>
      </div>
      <div className="form-group">
        <label>Nombre comercial</label>
        <input value={v.nombreComercial} onChange={campo('nombreComercial')} maxLength={300} />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Dirección de la matriz *</label>
          <input value={v.dirMatriz} onChange={campo('dirMatriz')} maxLength={300} />
        </div>
        <div className="form-group">
          <label>Dirección del establecimiento</label>
          <input value={v.dirEstablecimiento} onChange={campo('dirEstablecimiento')} maxLength={300} placeholder="Si es la misma, déjalo vacío" />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Obligado a llevar contabilidad</label>
          <select value={v.obligadoContabilidad ? 'si' : 'no'} onChange={(e) => setV((x) => ({ ...x, obligadoContabilidad: e.target.value === 'si' }))}>
            <option value="no">No</option>
            <option value="si">Sí</option>
          </select>
        </div>
        <div className="form-group">
          <label>Contribuyente especial (resolución)</label>
          <input value={v.contribuyenteEspecial} onChange={(e) => setV((x) => ({ ...x, contribuyenteEspecial: e.target.value.replace(/\D/g, '').slice(0, 13) }))} inputMode="numeric" placeholder="Vacío si no lo es" />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Régimen</label>
          <select value={v.contribuyenteRimpe} onChange={campo('contribuyenteRimpe')}>
            <option value="">General</option>
            <option value="CONTRIBUYENTE RÉGIMEN RIMPE">Contribuyente régimen RIMPE</option>
            <option value="CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE">Negocio popular - régimen RIMPE</option>
          </select>
        </div>
        <div className="form-group">
          <label>Agente de retención (resolución)</label>
          <input value={v.agenteRetencion} onChange={(e) => setV((x) => ({ ...x, agenteRetencion: e.target.value.replace(/\D/g, '').slice(0, 8) }))} inputMode="numeric" placeholder="Vacío si no lo es" />
        </div>
      </div>
    </FormModal>
  );
}
