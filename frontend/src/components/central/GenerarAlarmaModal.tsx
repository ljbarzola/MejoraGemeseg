import { useEffect, useState } from 'react';
import FormModal from '../common/FormModal';
import { generarEjemplo, getConfigCentral, getCuentas } from '../../services/central.service';
import { mensajeDeError } from '../custodias/ClienteSelect';
import type { CodigoCentral, CuentaCentral } from '../../types/central';

const CUENTA_DESCONOCIDA = '0000';
const CODIGO_DESCONOCIDO = 'ZZZ';

/** Solo fuera de producción: mete una señal de ejemplo por la misma entrada que usarán las señales reales. */
export default function GenerarAlarmaModal({ onClose, onGenerada }: { onClose: () => void; onGenerada: (mensaje: string) => void }) {
  const [cuentas, setCuentas] = useState<CuentaCentral[]>([]);
  const [codigos, setCodigos] = useState<CodigoCentral[]>([]);
  const [cuenta, setCuenta] = useState(CUENTA_DESCONOCIDA);
  const [codigo, setCodigo] = useState(CODIGO_DESCONOCIDO);
  const [zona, setZona] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    Promise.all([getCuentas(), getConfigCentral()])
      .then(([cs, cfg]) => {
        setCuentas(cs);
        setCodigos(cfg.codigos);
        const primera = cs.find((c) => c.estado === 'ACTIVA') ?? cs[0];
        if (primera) setCuenta(primera.numero);
        if (cfg.codigos[0]) setCodigo(cfg.codigos[0].codigo);
      })
      .catch((e) => { console.error(e); setError('No se pudieron cargar las cuentas y códigos.'); });
  }, []);

  const zonas = cuentas.find((c) => c.numero === cuenta)?.zonas ?? [];

  async function generar() {
    setGuardando(true);
    setError('');
    try {
      const r = await generarEjemplo({ cuenta, codigo, zona: zona || undefined }) as { eventoId: number | null };
      const deBaja = cuentas.find((c) => c.numero === cuenta)?.estado === 'BAJA';
      onGenerada(r.eventoId ? 'Alarma de ejemplo generada: ya está en la bandeja.'
        : deBaja ? 'Señal de ejemplo registrada. La cuenta está de baja: no suena y queda solo en «Señales».' : 'Señal de ejemplo registrada. Es informativa: queda en «Señales».');
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo generar la alarma de ejemplo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title="Generar alarma de ejemplo" descripcion="Solo para probar: no viene de ningún equipo real." onClose={onClose}
      onSubmit={generar} submitLabel="Generar" saving={guardando} error={error}>
      <div className="form-group">
        <label htmlFor="ga-cuenta">Cuenta</label>
        <select id="ga-cuenta" value={cuenta} onChange={(e) => { setCuenta(e.target.value); setZona(''); }}>
          {cuentas.map((c) => <option key={c.id} value={c.numero}>{c.numero} · {c.nombre}{c.estado !== 'ACTIVA' ? ` (${c.estado === 'PRUEBA' ? 'en prueba' : 'de baja'})` : ''}</option>)}
          <option value={CUENTA_DESCONOCIDA}>Cuenta desconocida ({CUENTA_DESCONOCIDA})</option>
        </select>
      </div>
      <div className="form-group">
        <label htmlFor="ga-codigo">Código</label>
        <select id="ga-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)}>
          {codigos.map((c) => <option key={c.id} value={c.codigo}>{c.codigo} · {c.nombre}{c.requiereAtencion ? '' : ' (informativo)'}</option>)}
          <option value={CODIGO_DESCONOCIDO}>Código desconocido ({CODIGO_DESCONOCIDO})</option>
        </select>
      </div>
      <div className="form-group">
        <label htmlFor="ga-zona">Zona</label>
        <select id="ga-zona" value={zona} onChange={(e) => setZona(e.target.value)}>
          <option value="">Sin zona</option>
          {zonas.map((z) => <option key={z.numero} value={z.numero}>{z.numero} · {z.nombre}</option>)}
        </select>
      </div>
    </FormModal>
  );
}
