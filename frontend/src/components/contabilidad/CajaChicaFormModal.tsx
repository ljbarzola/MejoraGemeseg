import { useEffect, useMemo, useState } from 'react';
import SelectPropio from './SelectPropio';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import CampoEmpresa from './CampoEmpresa';
import {
  actualizarCajaChica, crearCajaChica, getResponsablesCaja, type CajaChica, type Responsable,
} from '../../services/contabilidad-caja-chica.service';
import { numeroDe } from '../../utils/gastos';
import { hoyIso, mensajeDe } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';
import '../../pages/contabilidad/cajachica.css';

/** Crear una caja chica (nombre, responsable, fondo y fecha de apertura) o editar su nombre, responsable y fondo. */
export default function CajaChicaFormModal({
  caja, onClose, onGuardado,
}: { caja?: CajaChica | null; onClose: () => void; onGuardado: (c: CajaChica) => void }) {
  const hoy = hoyIso();
  const [emisorId, setEmisorId] = useState<number | null>(caja?.emisorId ?? null);
  const [nombre, setNombre] = useState(caja?.nombre ?? '');
  const [responsable, setResponsable] = useState(caja ? String(caja.responsableUserId) : '');
  const [fondo, setFondo] = useState(caja ? String(caja.montoFondo) : '');
  const [apertura, setApertura] = useState(hoy);
  const [aperturaInvalida, setAperturaInvalida] = useState(false);
  const [responsables, setResponsables] = useState<Responsable[] | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  useEffect(() => {
    getResponsablesCaja().then(setResponsables).catch((e) => { setResponsables([]); setError(mensajeDe(e, 'No se pudo cargar la lista de responsables.')); });
  }, []);

  const monto = numeroDe(fondo);
  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (!emisorId) f.push({ id: 'caja-empresa', etiqueta: 'Empresa' });
    if (!nombre.trim()) f.push({ id: 'caja-nombre', etiqueta: 'Nombre' });
    if (!responsable) f.push({ id: 'caja-responsable', etiqueta: 'Responsable' });
    if (monto === null) f.push({ id: 'caja-fondo', etiqueta: 'Fondo', tipo: 'revisar' });
    else if (monto <= 0) f.push({ id: 'caja-fondo', etiqueta: 'Fondo' });
    if (!caja) {
      if (aperturaInvalida || apertura > hoy) f.push({ id: 'caja-apertura', etiqueta: 'Fecha de apertura', tipo: 'revisar' });
      else if (!apertura) f.push({ id: 'caja-apertura', etiqueta: 'Fecha de apertura' });
    }
    return f;
  }, [emisorId, nombre, responsable, monto, caja, aperturaInvalida, apertura, hoy]);
  const marca = (id: string) => (intentado && faltan.some((x) => x.id === id) ? 'gasto-campo-error' : undefined);

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      const dto = { emisorId, nombre: nombre.trim(), responsableUserId: Number(responsable), montoFondo: monto ?? 0 };
      const c = caja ? await actualizarCajaChica(caja.id, dto) : await crearCajaChica({ ...dto, fechaApertura: apertura });
      onGuardado(c);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar la caja chica. Inténtalo de nuevo.'));
    } finally { setGuardando(false); }
  }

  return (
    <FormModal avisarAlDescartar
      title={caja ? `Editar ${caja.nombre}` : 'Nueva caja chica'}
      descripcion="Un fondo fijo de efectivo para gastos menores. Cada gasto se descuenta del saldo; al reponerlo, los gastos pasan a Gastos."
      onClose={onClose} onSubmit={guardar} submitLabel={caja ? 'Guardar cambios' : 'Crear caja'} saving={guardando} error={error}
      tamano="sm" alineado faltan={faltan} onIrACampo={() => setIntentado(true)}
    >
      <div id="caja-empresa" className={marca('caja-empresa')}>
        <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa" soloLectura={!!caja}
          ayuda={caja ? 'La empresa de una caja no se cambia.' : 'Los gastos y reposiciones de esta caja serán de esta empresa.'} />
      </div>
      <div className="form-group">
        <label htmlFor="caja-nombre">Nombre *</label>
        <input id="caja-nombre" className={marca('caja-nombre')} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} placeholder="Ej: Caja chica Guayaquil" autoComplete="off" />
      </div>
      <div className="form-group">
        <label htmlFor="caja-responsable">Responsable *</label>
        <SelectPropio id="caja-responsable" className={marca('caja-responsable')} value={responsable} onChange={(e) => setResponsable(e.target.value)} disabled={responsables === null}>
          <option value="">{responsables === null ? 'Cargando...' : 'Elegir persona...'}</option>
          {(responsables ?? []).map((r) => <option key={r.id} value={r.id}>{r.cedula ? `${r.nombre} · C.I. ${r.cedula}` : r.nombre}</option>)}
        </SelectPropio>
        <p className="gasto-ayuda">Quien guarda el efectivo y paga los gastos menores.</p>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="caja-fondo">Fondo (USD) *</label>
          <input id="caja-fondo" className={marca('caja-fondo') ?? (monto === null ? 'gasto-campo-error' : undefined)} value={fondo} onChange={(e) => setFondo(e.target.value)} inputMode="decimal" placeholder="Ej: 200.00" autoComplete="off" />
          <p className="gasto-ayuda">{caja && caja.gastado > 0 ? `No puede quedar por debajo de lo ya gastado ($${caja.gastado.toFixed(2)}).` : 'El efectivo con el que arranca y al que vuelve al reponer.'}</p>
        </div>
        {!caja && (
          <div className="form-group">
            <label htmlFor="caja-apertura">Fecha de apertura *</label>
            <div id="caja-apertura-campo" className={marca('caja-apertura')}>
              <DateInput id="caja-apertura" value={apertura} onChange={setApertura} onInvalidoChange={setAperturaInvalida} max={hoy} required placeholder="Ej: 05/12/2026" />
            </div>
          </div>
        )}
      </div>
    </FormModal>
  );
}
