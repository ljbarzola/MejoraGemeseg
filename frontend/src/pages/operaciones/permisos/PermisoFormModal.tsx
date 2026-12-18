import { useMemo, useState } from 'react';
import FormModal from '../../../components/common/FormModal';
import DateInput from '../../../components/common/DateInput';
import { actualizarPermiso, crearPermiso, subirArchivoPermiso } from '../../../services/permisos.service';
import type { PermisoFila, ResponsablePermiso, TipoPermiso } from '../../../types/permisos';
import { PROVINCIAS } from '../../../utils/entidadClasificacion';
import ArchivoPermisoInput from './ArchivoPermisoInput';
import { mensajeError } from './permisosUi';

/**
 * Una sola ventana para agregar o actualizar un permiso: tipo, provincia (solo agencias y sucursales), número, fecha de
 * vencimiento, quién lo tramita, el PDF y una nota. Renovar es poner la fecha nueva y subir el PDF nuevo.
 */
export default function PermisoFormModal({
  permiso,
  tipos,
  responsables,
  preset,
  onClose,
  onSaved,
}: {
  /** null = agregar uno nuevo. */
  permiso: PermisoFila | null;
  tipos: TipoPermiso[];
  responsables: ResponsablePermiso[];
  /** Al agregar desde una fila «Falta» o desde «Por provincia»: ya viene el tipo (y la provincia). */
  preset?: { tipoId?: number; provincia?: string };
  onClose: () => void;
  onSaved: (aviso: string) => void;
}) {
  const tiposActivos = useMemo(() => tipos.filter((t) => t.activo || t.id === permiso?.tipoId), [tipos, permiso]);
  const [tipoId, setTipoId] = useState<string>(permiso ? String(permiso.tipoId) : preset?.tipoId ? String(preset.tipoId) : '');
  const [provincia, setProvincia] = useState(permiso?.provincia ?? preset?.provincia ?? '');
  const [numero, setNumero] = useState(permiso?.numero ?? '');
  const [venceEl, setVenceEl] = useState(permiso?.venceEl ?? '');
  const [responsableId, setResponsableId] = useState<string>(permiso?.responsableId ? String(permiso.responsableId) : '');
  const [notas, setNotas] = useState(permiso?.notas ?? '');
  const [archivo, setArchivo] = useState<File | null>(null);
  // Si el permiso se guardó pero el PDF falló, el reintento solo sube el PDF (no duplica el permiso).
  const [idGuardado, setIdGuardado] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const tipo = tiposActivos.find((t) => String(t.id) === tipoId) ?? null;
  const pideProvincia = tipo?.ambito === 'PROVINCIA' || tipo?.ambito === 'SUCURSAL';
  const editando = !!permiso;

  const faltan = [
    ...(!tipoId ? [{ id: 'permiso-tipo', etiqueta: 'Tipo de permiso' }] : []),
    ...(pideProvincia && !provincia ? [{ id: 'permiso-provincia', etiqueta: 'Provincia' }] : []),
  ];

  const guardar = async () => {
    setSaving(true);
    setError('');
    let id = idGuardado ?? permiso?.id ?? null;
    try {
      if (idGuardado === null) {
        const datos = {
          provincia: pideProvincia ? provincia || null : null,
          numero: numero.trim() || null,
          venceEl: venceEl || null,
          responsableId: responsableId ? Number(responsableId) : null,
          notas: notas.trim() || null,
        };
        const guardado = permiso ? await actualizarPermiso(permiso.id, datos) : await crearPermiso({ ...datos, tipoId: Number(tipoId) });
        id = guardado.id;
        setIdGuardado(guardado.id);
      }
      if (archivo && id !== null) {
        try {
          await subirArchivoPermiso(id, archivo);
        } catch (err) {
          console.error(err);
          setError(`El permiso se guardó, pero el PDF no se pudo subir: ${mensajeError(err, 'inténtalo de nuevo.')}`);
          return;
        }
      }
      onSaved(editando ? 'Permiso actualizado.' : 'Permiso agregado.');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo guardar el permiso.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      title={editando ? 'Actualizar permiso' : 'Agregar permiso'}
      descripcion={tipo?.descripcion ?? (editando ? 'Para renovarlo, pon la fecha nueva y sube el PDF nuevo.' : 'Elige el tipo y completa lo que ya tengas.')}
      tamano="md"
      alineado
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={idGuardado !== null ? 'Reintentar el PDF' : editando ? 'Guardar' : 'Agregar'}
      saving={saving}
      error={error}
      faltan={faltan}
    >
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="permiso-tipo">Tipo de permiso *</label>
          <select id="permiso-tipo" value={tipoId} onChange={(e) => setTipoId(e.target.value)} disabled={editando || idGuardado !== null}>
            <option value="">Elige un tipo…</option>
            {tiposActivos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="permiso-provincia">Provincia{pideProvincia ? ' *' : ''}</label>
          <select id="permiso-provincia" value={provincia} onChange={(e) => setProvincia(e.target.value)} disabled={!pideProvincia || idGuardado !== null}>
            <option value="">{pideProvincia ? 'Elige la provincia…' : 'No aplica'}</option>
            {PROVINCIAS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="permiso-numero">Número</label>
          <input id="permiso-numero" type="text" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={80} placeholder="Opcional" disabled={idGuardado !== null} />
        </div>
        <div className="form-group">
          <label htmlFor="permiso-vence">Fecha de vencimiento</label>
          <DateInput id="permiso-vence" value={venceEl} onChange={setVenceEl} disabled={idGuardado !== null} />
          {tipo && !tipo.vence && <small style={{ color: '#718096' }}>Este tipo no vence: déjala vacía.</small>}
        </div>
      </div>

      <div className="form-group">
        <label htmlFor="permiso-responsable">Quién lo tramita</label>
        <select id="permiso-responsable" value={responsableId} onChange={(e) => setResponsableId(e.target.value)} disabled={idGuardado !== null}>
          <option value="">Sin asignar</option>
          {responsables.map((r) => <option key={r.id} value={r.id}>{r.fullName} · {r.email}</option>)}
        </select>
        <small style={{ color: '#718096' }}>Recibe los avisos de vencimiento.</small>
      </div>

      <div className="form-group">
        <label htmlFor="permiso-pdf">PDF del permiso</label>
        <ArchivoPermisoInput id="permiso-pdf" archivo={archivo} onChange={setArchivo} onError={setError} />
        {permiso?.tieneArchivo && !archivo && <p className="perm-pdf-actual">Ya tiene un PDF cargado. Elige otro solo si quieres reemplazarlo.</p>}
      </div>

      <div className="form-group">
        <label htmlFor="permiso-notas">Nota</label>
        <textarea id="permiso-notas" rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={2000} placeholder="Opcional" disabled={idGuardado !== null} />
      </div>
    </FormModal>
  );
}
