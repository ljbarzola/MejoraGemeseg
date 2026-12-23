import type { CampoGuia, ValorCampo } from '../../types/custodiaGuia';
import DateInput from '../common/DateInput';
import Selector from '../common/Selector';

/**
 * Un campo configurable de la guía (Custodias › Configuración › Campos de la guía), con la entrada que le toca
 * según su tipo: texto, número, fecha, lista de opciones o Sí/No. Los sellos y los que completa el custodio en campo
 * se avisan con una nota y nunca se exigen en la oficina (que los puede adelantar si ya los conoce).
 */
export default function CampoInput({
  campo, valor, onChange, id, error,
}: {
  campo: CampoGuia;
  valor: ValorCampo | undefined;
  onChange: (v: ValorCampo) => void;
  /** Id del campo, para llevar a la persona hasta él cuando falta (`irAlCampo`). */
  id?: string;
  /** Mensaje de lo que falta: marca el campo en rojo y lo muestra debajo. */
  error?: string;
}) {
  const marca = error ? 'input-error' : undefined;
  const loLlenaElCustodio = campo.llenaQuien === 'CUSTODIO' || campo.llenaQuien === 'AMBOS' || campo.esSello;
  const obligatorioEnOficina = campo.obligatorio && !loLlenaElCustodio;
  const texto = valor === null || valor === undefined ? '' : String(valor);
  let entrada;
  switch (campo.tipo) {
    case 'NUMERO':
      entrada = <input id={id} className={marca} type="number" value={texto} placeholder="Ej: 25" onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
      break;
    case 'FECHA':
      entrada = <DateInput id={id} className={marca} value={texto} onChange={(v) => onChange(v || null)} />;
      break;
    case 'LISTA':
      entrada = (
        <Selector id={id} className={marca} value={texto} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Elegir...</option>
          {campo.opciones.map((o) => <option key={o} value={o}>{o}</option>)}
          {/* Un valor guardado que ya no está entre las opciones se sigue mostrando, para no perderlo sin querer. */}
          {texto && !campo.opciones.includes(texto) && <option value={texto}>{texto}</option>}
        </Selector>
      );
      break;
    case 'SI_NO':
      entrada = (
        <Selector id={id} className={marca} value={valor === true ? 'SI' : valor === false ? 'NO' : ''} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value === 'SI')}>
          <option value="">Sin responder</option>
          <option value="SI">Sí</option>
          <option value="NO">No</option>
        </Selector>
      );
      break;
    default:
      entrada = <input id={id} className={marca} value={texto} onChange={(e) => onChange(e.target.value)} maxLength={200} placeholder={campo.esSello ? 'Ej: 0045678' : undefined} />;
  }
  return (
    <div className="form-group" style={{ minWidth: 150 }}>
      <label htmlFor={id} title={campo.nombre}>{campo.nombre}{obligatorioEnOficina ? ' *' : ''}</label>
      {entrada}
      {error && <span className="field-error" role="alert">{error}</span>}
      {loLlenaElCustodio && (
        <span style={{ fontSize: '0.72rem', color: '#a0aec0' }}>Lo completa el custodio en campo</span>
      )}
    </div>
  );
}
