import { useMemo, useState } from 'react';
import FormModal from '../../common/FormModal';
import { actualizarTipoDocumento, crearTipoDocumento } from '../../../services/documentos.service';
import type { AlcanceDocumento, TipoDocumento } from '../../../types/documentos';
import { ALCANCE_LABEL } from '../../../types/documentos';
import { mensajeError, tiposParecidos } from './documentosUi';
import './documentos.css';
import '../../common/columnPicker.css';

const DIAS_AVISO_OPCIONES = [180, 120, 90, 60, 30, 15, 7];
const ALCANCES: AlcanceDocumento[] = ['GENERAL', 'PROVINCIA', 'ENTIDAD', 'ARMA'];

/**
 * Crear o editar un tipo de documento (reutilizable). Cualquiera que pide un documento puede crear uno nuevo; al escribir el
 * nombre se sugieren los que ya existen y se parecen, para no duplicar. El día del vencimiento siempre se avisa.
 */
export default function TipoDocumentoModal({
  tipo,
  nombreInicial,
  tipos,
  onClose,
  onGuardado,
  onUsarExistente,
}: {
  /** null = tipo nuevo. */
  tipo: TipoDocumento | null;
  nombreInicial?: string;
  tipos: TipoDocumento[];
  onClose: () => void;
  onGuardado: (t: TipoDocumento) => void;
  /** Si se da, la ayuda de «algo parecido» ofrece un botón para elegir ese tipo y cerrar esta ventana. */
  onUsarExistente?: (t: TipoDocumento) => void;
}) {
  const [nombre, setNombre] = useState(tipo?.nombre ?? nombreInicial ?? '');
  const [alcance, setAlcance] = useState<AlcanceDocumento>(tipo?.alcance ?? 'GENERAL');
  const [vence, setVence] = useState(tipo?.vence ?? true);
  const [vigenciaTexto, setVigenciaTexto] = useState(tipo?.vigenciaMeses ? String(tipo.vigenciaMeses) : '');
  const [diasRenovarTexto, setDiasRenovarTexto] = useState(String(tipo?.diasRenovar ?? 90));
  const [diasAviso, setDiasAviso] = useState<number[]>(tipo?.diasAviso.filter((d) => d > 0) ?? [90, 60, 30]);
  const [exigeArchivo, setExigeArchivo] = useState(tipo?.exigeArchivo ?? false);
  const [obligatorio, setObligatorio] = useState(tipo?.esencial ?? true);
  const [desdeTexto, setDesdeTexto] = useState(tipo?.desdePuestos ? String(tipo.desdePuestos) : '');
  const [cubreTexto, setCubreTexto] = useState(tipo?.cubreATipoId ? String(tipo.cubreATipoId) : '');
  const otrosDeProvincia = tipos.filter((t) => t.alcance === 'PROVINCIA' && t.id !== tipo?.id);
  const [descripcion, setDescripcion] = useState(tipo?.descripcion ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parecidos = useMemo(() => (tipo ? [] : tiposParecidos(nombre, tipos)), [tipo, nombre, tipos]);
  const diasRenovar = Number(diasRenovarTexto);
  const vigencia = vigenciaTexto.trim() === '' ? null : Number(vigenciaTexto);
  const desdePuestos = alcance !== 'PROVINCIA' || desdeTexto.trim() === '' ? null : Number(desdeTexto);

  const faltan = [
    ...(!nombre.trim() ? [{ id: 'tipo-nombre', etiqueta: 'Nombre del tipo' }] : []),
    ...(vence && (!Number.isInteger(diasRenovar) || diasRenovar < 1) ? [{ id: 'tipo-renovar', etiqueta: 'Días para renovar' }] : []),
    ...(vence && diasAviso.length === 0 ? [{ id: 'tipo-avisos', etiqueta: 'Al menos un día de aviso' }] : []),
    ...(vigencia !== null && (!Number.isInteger(vigencia) || vigencia < 1) ? [{ id: 'tipo-vigencia', etiqueta: 'Duración del documento' }] : []),
    ...(desdePuestos !== null && (!Number.isInteger(desdePuestos) || desdePuestos < 1 || desdePuestos > 500) ? [{ id: 'tipo-desde', etiqueta: 'Puestos (de 1 a 500)' }] : []),
  ];

  const alternarDia = (d: number) => setDiasAviso((a) => (a.includes(d) ? a.filter((x) => x !== d) : [...a, d].sort((x, y) => y - x)));

  const guardar = async () => {
    setSaving(true);
    setError('');
    try {
      const datos = {
        nombre: nombre.trim(),
        alcance,
        vence,
        vigenciaMeses: vence ? vigencia : null,
        diasRenovar: vence ? diasRenovar : 90,
        diasAviso: vence ? diasAviso : [],
        exigeArchivo,
        // Ya no se pide en pantalla (2026-12-29), pero se conserva el que tenga (p. ej. SICOSEP en el permiso de operación).
        enlaceVerificar: tipo?.enlaceVerificar ?? null,
        desdePuestos,
        cubreATipoId: alcance === 'PROVINCIA' && otrosDeProvincia.some((t) => String(t.id) === cubreTexto) ? Number(cubreTexto) : null,
        ...(alcance === 'GENERAL' ? { esencial: obligatorio } : {}),
        descripcion: descripcion.trim() || null,
      };
      const guardado = tipo ? await actualizarTipoDocumento(tipo.id, datos) : await crearTipoDocumento(datos);
      onGuardado(guardado);
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo guardar el tipo de documento. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      title={tipo ? 'Editar tipo de documento' : 'Nuevo tipo de documento'}
      descripcion="Un tipo es una clase de documento que se repite (por ejemplo «Póliza de responsabilidad civil»). Se define una vez y se reutiliza."
      tamano="md"
      alineado
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={tipo ? 'Guardar' : 'Crear tipo'}
      saving={saving}
      error={error}
      faltan={faltan}
    >
      <div className="form-group">
        <label htmlFor="tipo-nombre">Nombre *</label>
        <input id="tipo-nombre" type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} placeholder="Por ejemplo: Licencia de radio" autoFocus />
        {parecidos.length > 0 && (
          <div className="doc-parecidos" role="status">
            Ya existe algo parecido: {parecidos.map((p) => <strong key={p.id} style={{ marginRight: 8 }}>{p.nombre}</strong>)}
            {onUsarExistente ? (
              <div className="doc-parecidos-botones">
                {parecidos.slice(0, 3).map((p) => (
                  <button key={p.id} type="button" className="btn-secondary btn-compacto" onClick={() => onUsarExistente(p)}>
                    Usar «{p.nombre}»
                  </button>
                ))}
              </div>
            ) : <div>Si es lo mismo, cierra esta ventana y elígelo de la lista.</div>}
          </div>
        )}
      </div>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="tipo-alcance">Solo aplica a</label>
          <select className="sel-propio" id="tipo-alcance" value={alcance} onChange={(e) => setAlcance(e.target.value as AlcanceDocumento)}>
            {ALCANCES.map((a) => <option key={a} value={a}>{ALCANCE_LABEL[a]}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="tipo-vence">¿Vence?</label>
          <select className="sel-propio" id="tipo-vence" value={vence ? 'si' : 'no'} onChange={(e) => setVence(e.target.value === 'si')}>
            <option value="si">Sí, tiene fecha de vencimiento</option>
            <option value="no">No vence</option>
          </select>
        </div>
      </div>

      {alcance === 'PROVINCIA' && (
        <div className="form-row">
        <div className="form-group">
          <label htmlFor="tipo-desde">Se exige desde (puestos en la provincia)</label>
          <input id="tipo-desde" type="number" min={1} max={500} value={desdeTexto} onChange={(e) => setDesdeTexto(e.target.value)} placeholder="Siempre" style={{ minWidth: 110 }} />
          <small style={{ color: '#718096' }}>Vacío: se exige en toda provincia con puestos.</small>
        </div>
        <div className="form-group">
          <label htmlFor="tipo-cubre">También cubre a</label>
          <select className="sel-propio" id="tipo-cubre" value={cubreTexto} onChange={(e) => setCubreTexto(e.target.value)}>
            <option value="">Ningún otro</option>
            {otrosDeProvincia.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
          <small style={{ color: '#718096' }}>Si este está vigente, el otro no cuenta como faltante.</small>
        </div>
        </div>
      )}
      {alcance === 'GENERAL' && (
        <div className="form-group">
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input type="checkbox" className="cpm-check" checked={obligatorio} onChange={(e) => setObligatorio(e.target.checked)} />
            Es obligatorio
          </label>
          <small style={{ color: '#718096' }}>Si no está cargado, sale en «Faltan».</small>
        </div>
      )}

      {vence && (
        <>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="tipo-vigencia">Duración del documento (meses)</label>
              <input id="tipo-vigencia" type="number" min={1} max={600} value={vigenciaTexto} onChange={(e) => setVigenciaTexto(e.target.value)} placeholder="Opcional" style={{ minWidth: 110 }} />
              <small style={{ color: '#718096' }}>Si lo sabes, el vencimiento se propone desde la emisión.</small>
            </div>
            <div className="form-group">
              <label htmlFor="tipo-renovar">Renovar desde (días antes) *</label>
              <input id="tipo-renovar" type="number" min={1} max={730} value={diasRenovarTexto} onChange={(e) => setDiasRenovarTexto(e.target.value)} style={{ minWidth: 110 }} />
              <small style={{ color: '#718096' }}>Desde ahí aparece «Por renovar».</small>
            </div>
          </div>
          <div className="form-group" id="tipo-avisos" tabIndex={-1}>
            <label>Notificar cuando falten</label>
            <div className="doc-dias-aviso">
              {DIAS_AVISO_OPCIONES.map((d) => (
                <label key={d}><input type="checkbox" className="cpm-check" checked={diasAviso.includes(d)} onChange={() => alternarDia(d)} /> {d} días</label>
              ))}
            </div>
            <small style={{ color: '#718096' }}>El día del vencimiento siempre se avisa.</small>
          </div>
        </>
      )}

      <div className="form-group">
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
          <input type="checkbox" className="cpm-check" checked={exigeArchivo} onChange={(e) => setExigeArchivo(e.target.checked)} />
          Exigir archivo o enlace al entregarlo
        </label>
        <small style={{ color: '#718096' }}>Si no se marca, también se puede entregar con una nota (por ejemplo «Carpeta lista en la oficina»).</small>
      </div>

      <div className="form-group">
        <label htmlFor="tipo-desc">Descripción</label>
        <textarea id="tipo-desc" rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={500} placeholder="Opcional" />
      </div>
    </FormModal>
  );
}
