import { useEffect, useState } from 'react';
import { Pencil, Power, Trash2 } from 'lucide-react';
import PanelConfig from '../PanelConfig';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ConfirmDialog from '../../common/ConfirmDialog';
import ErrorBanner from '../../common/ErrorBanner';
import FormModal from '../../common/FormModal';
import RowActionsMenu, { type RowAction } from '../../common/RowActionsMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useToast } from '../../../contexts/ToastContext';
import { mensajeError } from '../../../utils/entregasCp';
import {
  crearMotivoSalida,
  editarMotivoSalida,
  getMotivosSalida,
  quitarMotivoSalida,
  type MotivoSalida,
} from '../../../services/padron.service';

const INSIGNIA_ACTIVO = { background: '#c6f6d5', color: '#276749' };
const INSIGNIA_APAGADO = { background: '#edf2f7', color: '#718096' };

/**
 * Configuración de RRHH → «Motivos de salida» (2026-12-09). Lista editable de los motivos con los que se registra la
 * salida de una persona del padrón. Cada motivo dice si CUENTA como rotación neta (el fin de un proyecto con el cliente
 * no). Un motivo ya usado no se borra: «Quitar» solo lo desactiva para no perder el motivo de las salidas ya registradas.
 */
export default function ConfigMotivosSalidaPanel() {
  const puedeEditar = usePerm().canWrite('RRHH');
  const { showToast } = useToast();
  const [motivos, setMotivos] = useState<MotivoSalida[] | null>(null);
  const [error, setError] = useState('');
  const [formulario, setFormulario] = useState<{ editando: MotivoSalida | null } | null>(null);
  const [quitando, setQuitando] = useState<MotivoSalida | null>(null);

  const cargar = () =>
    getMotivosSalida()
      .then((m) => { setMotivos(m); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los motivos de salida.')));
  useEffect(() => { void cargar(); }, []);

  const cf = useColumnFilters<MotivoSalida>(motivos ?? [], [
    { key: 'nombre', etiqueta: 'Motivo', tipo: 'texto', getValue: (m) => m.nombre },
    {
      key: 'rotacion', etiqueta: '¿Cuenta para la rotación?', tipo: 'valores', orden: ['SI', 'NO'],
      getValues: (m) => (m.cuentaRotacion ? { valor: 'SI', etiqueta: 'Sí' } : { valor: 'NO', etiqueta: 'No' }),
    },
    { key: 'personas', etiqueta: 'Personas', tipo: 'numero', getValue: (m) => m.enUso },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVO', 'DESACTIVADO'],
      getValues: (m) => (m.activo ? { valor: 'ACTIVO', etiqueta: 'Activo' } : { valor: 'DESACTIVADO', etiqueta: 'Desactivado' }),
    },
  ]);
  const tablaRef = useResizableColumns('rrhh-config-motivos-salida', ['nombre', 'rotacion', 'personas', 'estado', 'acciones']);

  const alternarActivo = async (m: MotivoSalida) => {
    try {
      await editarMotivoSalida(m.id, { activo: !m.activo });
      showToast(m.activo ? `«${m.nombre}» quedó desactivado: ya no se ofrece al registrar salidas.` : `«${m.nombre}» volvió a estar activo.`, 'success');
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cambiar el estado del motivo.'));
    }
  };

  const confirmarQuitar = async () => {
    const m = quitando;
    if (!m) return;
    setQuitando(null);
    try {
      const r = await quitarMotivoSalida(m.id);
      showToast(r.desactivado ? `«${m.nombre}» ya está en uso, por eso solo se desactivó.` : `«${m.nombre}» se quitó.`, 'success');
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo quitar el motivo.'));
    }
  };

  const accionesFila = (m: MotivoSalida): RowAction[] => [
    { label: 'Editar', icon: <Pencil size={16} />, onClick: () => setFormulario({ editando: m }) },
    m.activo
      ? { label: 'Desactivar', icon: <Power size={16} />, onClick: () => void alternarActivo(m), hint: 'Deja de ofrecerse al dar de baja a alguien' }
      : { label: 'Activar', icon: <Power size={16} />, onClick: () => void alternarActivo(m) },
    { label: 'Quitar', icon: <Trash2 size={16} />, danger: true, onClick: () => setQuitando(m) },
  ];

  return (
    <PanelConfig
      descripcion={<>
        Son los motivos que se pueden elegir al dar de baja a una persona. «Cuenta para la rotación» indica si esa salida pesa en la
        rotación neta: el fin de un proyecto o contrato con el cliente no es decisión de la persona ni de la empresa, así que no cuenta.
        Todas las salidas, cuenten o no, entran en la rotación bruta.
      </>}
      acciones={
        <>
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
          {puedeEditar && <button type="button" className="auth-btn" onClick={() => setFormulario({ editando: null })}>Nuevo motivo</button>}
        </>
      }
      estado={<ErrorBanner mensaje={error} />}
    >
      <ChipsFiltros cf={cf} />

      {!motivos ? (
        !error && <div className="loading-state">Cargando motivos...</div>
      ) : motivos.length === 0 ? (
        <div className="empty-state"><p style={{ margin: 0 }}>Todavía no hay motivos de salida.</p></div>
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={1} style={{ minWidth: 220 + 210 + 120 + 140 + 64 }}>
            <thead>
              <tr>
                <th>Motivo <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                <th style={{ width: 210 }}>¿Cuenta para la rotación? <ColumnFilter cf={cf} col="rotacion" orden={cf.ordenDe('rotacion', ['Sí primero', 'No primero'])} /></th>
                <th style={{ width: 120 }}>Personas <ColumnFilter cf={cf} col="personas" orden={cf.ordenDe('personas', ['Menos primero', 'Más primero'])} /></th>
                <th style={{ width: 140 }}>Estado <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {cf.filas.length === 0 && (
                <FilaSinResultados columnas={5} mensaje="No hay motivos con estos filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
              )}
              {cf.filas.map((m) => (
                <tr key={m.id} style={{ opacity: m.activo ? 1 : 0.6 }}>
                  <td><span className="truncate" title={m.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{m.nombre}</span></td>
                  <td>{m.cuentaRotacion ? 'Sí' : 'No'}</td>
                  <td>{m.enUso}</td>
                  <td><span className="status-badge" style={m.activo ? INSIGNIA_ACTIVO : INSIGNIA_APAGADO}>{m.activo ? 'Activo' : 'Desactivado'}</span></td>
                  <td className="col-acciones">{puedeEditar && <RowActionsMenu actions={accionesFila(m)} label={`Acciones de ${m.nombre}`} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {formulario && (
        <MotivoFormModal
          editando={formulario.editando}
          onClose={() => setFormulario(null)}
          onGuardado={(mensaje) => { setFormulario(null); showToast(mensaje, 'success'); void cargar(); }}
        />
      )}

      {quitando && (
        <ConfirmDialog
          title="Quitar motivo"
          danger
          confirmLabel="Quitar"
          message={quitando.enUso > 0
            ? `«${quitando.nombre}» lo tienen ${quitando.enUso} ${quitando.enUso === 1 ? 'persona' : 'personas'} como motivo de salida, así que no se borra: solo se desactiva. Dejará de ofrecerse al dar de baja, y las salidas ya registradas lo conservan.`
            : `¿Quitar el motivo «${quitando.nombre}»? Nadie lo usa todavía, así que se borra del todo.`}
          onConfirm={() => void confirmarQuitar()}
          onCancel={() => setQuitando(null)}
        />
      )}
    </PanelConfig>
  );
}

function MotivoFormModal({ editando, onClose, onGuardado }: { editando: MotivoSalida | null; onClose: () => void; onGuardado: (mensaje: string) => void }) {
  const [nombre, setNombre] = useState(editando?.nombre ?? '');
  const [cuenta, setCuenta] = useState(editando?.cuentaRotacion ?? true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const guardar = async () => {
    setGuardando(true);
    setError('');
    try {
      const datos = { nombre: nombre.trim(), cuentaRotacion: cuenta };
      if (editando) await editarMotivoSalida(editando.id, datos);
      else await crearMotivoSalida(datos);
      onGuardado(editando ? 'Cambios guardados.' : `«${datos.nombre}» se agregó a los motivos.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el motivo. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  return (
    <FormModal
      title={editando ? 'Editar motivo de salida' : 'Nuevo motivo de salida'}
      onClose={onClose}
      onSubmit={() => void guardar()}
      submitLabel={editando ? 'Guardar cambios' : 'Agregar motivo'}
      saving={guardando}
      error={error}
      ancho={480}
      faltan={nombre.trim().length < 2 ? [{ id: 'motivo-nombre', etiqueta: 'Nombre del motivo' }] : []}
    >
      <div className="form-group">
        <label htmlFor="motivo-nombre">Nombre del motivo *</label>
        <input id="motivo-nombre" value={nombre} maxLength={100} placeholder="Ej: Renuncia" onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className="form-group">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600 }}>
          <input type="checkbox" checked={cuenta} onChange={(e) => setCuenta(e.target.checked)} style={{ width: 16, height: 16 }} />
          Cuenta como rotación
        </label>
        <small style={{ color: '#718096' }}>
          Desmárcala si la salida no es decisión de la persona ni de la empresa (por ejemplo, el fin de un proyecto con el cliente): no contará en la rotación neta.
        </small>
      </div>
    </FormModal>
  );
}
