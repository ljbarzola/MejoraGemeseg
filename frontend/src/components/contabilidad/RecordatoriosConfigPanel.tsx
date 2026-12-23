import { useEffect, useState } from 'react';
import PanelConfig, { SinGuardar } from '../personal/PanelConfig';
import ErrorBanner from '../common/ErrorBanner';
import ConfirmDialog from '../common/ConfirmDialog';
import { useToast } from '../../contexts/ToastContext';
import {
  getConfigRecordatorios, guardarConfigRecordatorios, revisarRecordatoriosAhora,
  type ConfigRecordatorios, type RevisionAutomatica,
} from '../../services/contabilidad.service';
import { mensajeDe, textoDia, plural } from '../../utils/facturacion';

/**
 * Configuración de los recordatorios de cobro: encender o apagar el envío automático, cuántos días antes y después del
 * vencimiento avisar y el texto de los dos correos (por vencer y vencida). Apagado por defecto.
 */
export default function RecordatoriosConfigPanel({ puedeEscribir }: { puedeEscribir: boolean }) {
  const { showToast } = useToast();
  const [cfg, setCfg] = useState<ConfigRecordatorios | null>(null);
  const [form, setForm] = useState<Omit<ConfigRecordatorios, 'variables'> | null>(null);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [revision, setRevision] = useState<RevisionAutomatica | null>(null);
  const [revisando, setRevisando] = useState(false);
  const [confirmarEnvio, setConfirmarEnvio] = useState(false);

  const aplicar = (c: ConfigRecordatorios) => {
    const { variables: _v, ...resto } = c;
    void _v;
    setCfg(c);
    setForm(resto);
  };
  useEffect(() => {
    getConfigRecordatorios().then(aplicar).catch((e) => setError(mensajeDe(e, 'No se pudo cargar la configuración. Inténtalo de nuevo.')));
  }, []);

  if (!cfg || !form) {
    return <div style={{ marginTop: 16 }}>{error ? <ErrorBanner mensaje={error} /> : <div className="loading-state">Cargando configuración...</div>}</div>;
  }

  const { variables: _omit, ...guardado } = cfg;
  void _omit;
  const sucio = JSON.stringify(form) !== JSON.stringify(guardado);
  const cambiar = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  async function guardar() {
    if (!form) return;
    setGuardando(true);
    setError('');
    try {
      aplicar(await guardarConfigRecordatorios(form));
      showToast('Configuración guardada', 'success');
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar la configuración. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  async function revisar(simular: boolean) {
    setConfirmarEnvio(false);
    setRevisando(true);
    setError('');
    try {
      setRevision(await revisarRecordatoriosAhora(simular));
      if (!simular) showToast('Revisión terminada', 'success');
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo revisar. Inténtalo de nuevo.'));
    } finally {
      setRevisando(false);
    }
  }

  const campo = { fontSize: '0.84rem' } as const;
  return (
    <div style={{ marginTop: 16 }}>
      <PanelConfig
        descripcion={<>Los recordatorios de cobro avisan por correo al cliente cuando una factura está por vencer o ya venció. Siempre puedes enviarlos a mano desde Cobros → Por cobrar; aquí decides si además salen solos.</>}
        acciones={puedeEscribir ? (
          <>
            <SinGuardar visible={sucio} />
            <button type="button" className="auth-btn" onClick={guardar} disabled={guardando || !sucio}>{guardando ? 'Guardando...' : 'Guardar'}</button>
          </>
        ) : undefined}
        estado={<ErrorBanner mensaje={error} />}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700, color: '#100F31', marginBottom: 14 }}>
          <input type="checkbox" checked={form.activo} disabled={!puedeEscribir} onChange={(e) => cambiar('activo', e.target.checked)} />
          Enviar recordatorios automáticos (una vez al día)
          <span className="status-badge" style={{ background: form.activo ? '#2f855a1f' : '#71809622', color: form.activo ? '#2f855a' : '#4a5568' }}>{form.activo ? 'Encendido' : 'Apagado'}</span>
        </label>

        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginBottom: 18 }}>
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="rc-antes" style={campo}>Avisar antes del vencimiento (días)</label>
            <input id="rc-antes" type="number" min={0} max={60} value={form.diasAntes} disabled={!puedeEscribir} onChange={(e) => cambiar('diasAntes', Number(e.target.value))} />
            <p style={{ fontSize: '0.74rem', color: '#a0aec0', margin: '4px 0 0' }}>Con 3, el aviso sale cuando faltan 3 días o menos (una sola vez). Con 0 no se avisa antes.</p>
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="rc-despues" style={campo}>Insistir después del vencimiento (días de atraso)</label>
            <input id="rc-despues" value={form.diasDespues} disabled={!puedeEscribir} onChange={(e) => cambiar('diasDespues', e.target.value)} placeholder="3, 10, 20" />
            <p style={{ fontSize: '0.74rem', color: '#a0aec0', margin: '4px 0 0' }}>Separados por coma. Con «3, 10, 20» se avisa al llegar a 3, a 10 y a 20 días de atraso. Vacío = no insistir.</p>
          </div>
        </div>

        <h4 style={{ fontSize: '0.88rem', color: 'var(--azul-oscuro)', margin: '0 0 8px' }}>Texto del correo</h4>
        <p style={{ fontSize: '0.78rem', color: '#718096', margin: '0 0 10px' }}>Puedes usar {cfg.variables.join(' ')}: se reemplazan por los datos de cada factura. Se adjunta siempre el PDF de la factura.</p>
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
          <div>
            <div className="form-group">
              <label htmlFor="rc-asu1" style={campo}>Factura por vencer: asunto</label>
              <input id="rc-asu1" value={form.asuntoPorVencer} disabled={!puedeEscribir} maxLength={200} onChange={(e) => cambiar('asuntoPorVencer', e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="rc-cue1" style={campo}>Factura por vencer: mensaje</label>
              <textarea id="rc-cue1" className="form-textarea" rows={9} value={form.cuerpoPorVencer} disabled={!puedeEscribir} maxLength={4000} onChange={(e) => cambiar('cuerpoPorVencer', e.target.value)} />
            </div>
          </div>
          <div>
            <div className="form-group">
              <label htmlFor="rc-asu2" style={campo}>Factura vencida: asunto</label>
              <input id="rc-asu2" value={form.asuntoVencida} disabled={!puedeEscribir} maxLength={200} onChange={(e) => cambiar('asuntoVencida', e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="rc-cue2" style={campo}>Factura vencida: mensaje</label>
              <textarea id="rc-cue2" className="form-textarea" rows={9} value={form.cuerpoVencida} disabled={!puedeEscribir} maxLength={4000} onChange={(e) => cambiar('cuerpoVencida', e.target.value)} />
            </div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid #e2e8f0', marginTop: 16, paddingTop: 14 }}>
          <h4 style={{ fontSize: '0.88rem', color: 'var(--azul-oscuro)', margin: '0 0 6px' }}>Revisar ahora</h4>
          <p style={{ fontSize: '0.78rem', color: '#718096', margin: '0 0 10px' }}>
            Muestra a quién le tocaría recordatorio hoy con lo que guardaste aquí (guarda antes de revisar). El envío diario automático lo programa Sistemas al activar la función en producción; mientras no esté programado, «Revisar ahora» hace lo mismo a mano. Fuera de producción solo se envía a las cuentas de prueba.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary" onClick={() => revisar(true)} disabled={revisando || sucio}>Ver a quién le toca hoy</button>
            {puedeEscribir && (
              <button type="button" className="btn-secondary" onClick={() => setConfirmarEnvio(true)} disabled={revisando || sucio || !guardado.activo} title={guardado.activo ? undefined : 'Enciende y guarda los recordatorios automáticos primero'}>
                Enviar los de hoy
              </button>
            )}
          </div>
          {revision && (
            <div className="dash-aviso" role="status" style={{ marginTop: 12 }}>
              <span>
                {!revision.activo
                  ? <strong>Los recordatorios automáticos están apagados.</strong>
                  : revision.candidatos.length === 0
                    ? <strong>Hoy no le toca recordatorio a ninguna factura.</strong>
                    : <>
                      <strong>{revision.simulacion ? `Hoy le tocaría a ${revision.candidatos.length} ${plural(revision.candidatos.length, 'factura')}` : `Se revisaron ${revision.candidatos.length} ${plural(revision.candidatos.length, 'factura')}: ${revision.enviados} ${plural(revision.enviados, 'enviada')}, ${revision.omitidos} no ${plural(revision.omitidos, 'enviada')}, ${revision.errores} con error`}:</strong>{' '}
                      {revision.candidatos.map((c) => `${c.numero ?? 's/n'} ${c.clienteNombre} (vence ${textoDia(c.fechaVencimiento)}, saldo $${c.saldo.toFixed(2)})`).join('; ')}
                    </>}
              </span>
            </div>
          )}
        </div>
      </PanelConfig>
      {confirmarEnvio && (
        <ConfirmDialog
          title="Enviar los recordatorios de hoy"
          message="Se enviará el correo a las facturas que hoy les toca según esta configuración (cada una recibe cada aviso una sola vez). Fuera de producción solo sale a las cuentas de prueba."
          confirmLabel="Enviar ahora"
          onConfirm={() => revisar(false)}
          onCancel={() => setConfirmarEnvio(false)}
        />
      )}
    </div>
  );
}
