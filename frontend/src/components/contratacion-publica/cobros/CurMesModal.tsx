import { useState } from 'react';
import FormModal from '../../common/FormModal';
import DateInput from '../../common/DateInput';
import { guardarCurMes, quitarCurMes, type CobrosDeOrden, type MesCobro } from '../../../services/contratacion-publica.service';

/**
 * Registra o corrige el CUR de un mes de una orden (solo quien puede escribir en Contratación Pública). El número y la fecha son
 * obligatorios; un CUR que venía del conteo antiguo («por confirmar») queda confirmado al guardarlo. «Quitar CUR» pide confirmación
 * dentro de esta misma ventana.
 */
export default function CurMesModal({ contratoId, mes, onClose, onGuardado }: { contratoId: number; mes: MesCobro; onClose: () => void; onGuardado: (c: CobrosDeOrden) => void }) {
  const [numero, setNumero] = useState(mes.cur?.numero ?? '');
  const [fecha, setFecha] = useState(mes.cur?.fecha?.slice(0, 10) ?? '');
  const [trabajando, setTrabajando] = useState(false);
  const [confirmaQuitar, setConfirmaQuitar] = useState(false);
  const [error, setError] = useState('');
  const existe = !!mes.cur;
  const hoy = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  const guardar = async () => {
    setError('');
    if (!numero.trim()) return setError('Escribe el número del CUR.');
    setTrabajando(true);
    try {
      onGuardado(await guardarCurMes(contratoId, mes.mes, fecha ? { numero: numero.trim(), fecha } : { numero: numero.trim() }));
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudo guardar el CUR. Inténtalo de nuevo.');
      setTrabajando(false);
    }
  };

  const quitar = async () => {
    setError('');
    setTrabajando(true);
    try {
      onGuardado(await quitarCurMes(contratoId, mes.mes));
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudo quitar el CUR. Inténtalo de nuevo.');
      setTrabajando(false);
    }
  };

  if (confirmaQuitar) {
    return (
      <FormModal title={`Quitar el CUR de ${mes.etiqueta}`} onClose={() => setConfirmaQuitar(false)} onSubmit={quitar} submitLabel="Sí, quitar" saving={trabajando} error={error} ancho={460}>
        <p style={{ margin: 0, lineHeight: 1.5 }}>El mes vuelve a esperar su CUR. Si te equivocaste, lo puedes registrar de nuevo.</p>
      </FormModal>
    );
  }
  return (
    <FormModal title={`CUR de ${mes.etiqueta}`} onClose={onClose} onSubmit={guardar} submitLabel="Guardar CUR" saving={trabajando} error={error} ancho={460}>
      {mes.cur?.porConfirmar && (
        <p style={{ margin: 0, fontSize: '0.85rem', color: '#975a16' }}>
          {mes.cur.numero ? 'A este CUR le falta la fecha.' : 'Se sabe que este CUR existe, pero falta su número y su fecha.'} Al guardar ambos datos queda confirmado.
        </p>
      )}
      <div className="form-group">
        <label htmlFor="cur-numero">Número del CUR *</label>
        <input id="cur-numero" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={60} />
      </div>
      <div className="form-group">
        <label htmlFor="cur-fecha">Fecha del CUR</label>
        <DateInput id="cur-fecha" value={fecha} onChange={setFecha} max={hoy} />
        {!fecha && <small style={{ color: '#718096' }}>Si aún no la tienes, déjala vacía: el CUR queda «por confirmar» y Contratación Pública recibe un aviso para completarla.</small>}
      </div>
      {existe && (
        <button type="button" className="btn-secondary" style={{ alignSelf: 'flex-start', color: '#c53030' }} onClick={() => setConfirmaQuitar(true)} disabled={trabajando}>Quitar CUR</button>
      )}
    </FormModal>
  );
}
