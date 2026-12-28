import { useState } from 'react';
import FormModal from '../../common/FormModal';
import { createEntidadPublica } from '../../../services/contratacion-publica.service';
import { mensajeDeError } from '../../custodias/ClienteSelect';

type Tipo = 'PUBLICA' | 'PRIVADA';

/** Una razón social («S.A.», «Cía. Ltda.») es de un cliente privado; lo demás se propone como entidad del Estado, igual que en Contratación Pública. */
const tipoSugerido = (nombre: string): Tipo => (/\b(s\.?\s?a\.?|c[ií]a|ltda|s\.?a\.?s)(?![a-záéíóúñ])/i.test(nombre) ? 'PRIVADA' : 'PUBLICA');

/** «Crear entidad» desde el importador: la da de alta en Contratación Pública, con las mismas validaciones que su pantalla. */
export default function CrearEntidadModal({ nombreInicial, onClose, onCreada }: {
  nombreInicial: string;
  onClose: () => void;
  /** `aviso`: algo que quedó pendiente al crearla (p. ej. su carpeta). */
  onCreada: (nombre: string, aviso: string) => void;
}) {
  const [nombre, setNombre] = useState(nombreInicial);
  const [tipo, setTipo] = useState<Tipo>(() => tipoSugerido(nombreInicial));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function crear() {
    const limpio = nombre.replace(/\s+/g, ' ').trim();
    if (!limpio) return;
    setError('');
    setGuardando(true);
    try {
      const e = await createEntidadPublica({ nombre: limpio, tipo });
      onCreada(e.nombre, e.advertenciaDrive || '');
    } catch (err) {
      const general = 'No se pudo crear la entidad. Inténtalo de nuevo.';
      const estado = (err as { response?: { status?: number } })?.response?.status ?? 0;
      setError(estado >= 500 ? general : mensajeDeError(err, general));
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title="Crear entidad"
      descripcion="Queda registrada en Contratación Pública, con su carpeta."
      tamano="sm"
      onClose={onClose}
      onSubmit={() => void crear()}
      submitLabel="Crear entidad"
      saving={guardando}
      error={error}
      faltan={nombre.trim() ? [] : [{ id: 'imp-entidad-nombre', etiqueta: 'Nombre' }]}
    >
      <div className="form-group">
        <label htmlFor="imp-entidad-nombre">Nombre</label>
        <input id="imp-entidad-nombre" type="text" maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className="form-group">
        <label htmlFor="imp-entidad-tipo">Tipo</label>
        <select id="imp-entidad-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
          <option value="PUBLICA">Pública (entidad del Estado)</option>
          <option value="PRIVADA">Privada (cliente privado)</option>
        </select>
      </div>
    </FormModal>
  );
}
