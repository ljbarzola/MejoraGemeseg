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
  AREA_ORG_ETIQUETA,
  crearCargo,
  editarCargo,
  getCargos,
  quitarCargo,
  type AreaOrg,
  type CargoPersonal,
} from '../../../services/padron.service';

const AREAS: AreaOrg[] = ['SEGURIDAD', 'ADMINISTRATIVO'];
const INSIGNIA_ACTIVO = { background: '#c6f6d5', color: '#276749' };
const INSIGNIA_APAGADO = { background: '#edf2f7', color: '#718096' };
const personas = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;

/**
 * Configuración de RRHH → «Cargos y áreas» (2026-12-09). Cada cargo pertenece a un área: «Personal de seguridad» o
 * «Administrativo». De ahí sale el área de cada persona del padrón, así que cambiar el área de un cargo la cambia para
 * todos los que lo tienen. Un cargo ya usado no se borra: «Quitar» solo lo desactiva.
 */
export default function ConfigCargosPanel() {
  const puedeEditar = usePerm().canWrite('RRHH');
  const { showToast } = useToast();
  const [cargos, setCargos] = useState<CargoPersonal[] | null>(null);
  const [error, setError] = useState('');
  const [formulario, setFormulario] = useState<{ editando: CargoPersonal | null } | null>(null);
  const [quitando, setQuitando] = useState<CargoPersonal | null>(null);

  const cargar = () =>
    getCargos()
      .then((c) => { setCargos(c); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los cargos.')));
  useEffect(() => { void cargar(); }, []);

  const cf = useColumnFilters<CargoPersonal>(cargos ?? [], [
    { key: 'nombre', etiqueta: 'Cargo', tipo: 'texto', getValue: (c) => c.nombre },
    { key: 'area', etiqueta: 'Área', tipo: 'valores', orden: AREAS, getValues: (c) => ({ valor: c.area, etiqueta: AREA_ORG_ETIQUETA[c.area] }) },
    { key: 'personas', etiqueta: 'Personas', tipo: 'numero', getValue: (c) => c.enUso },
    {
      key: 'entrenamiento', etiqueta: 'Cuenta para entrenamiento', tipo: 'valores', orden: ['SI', 'NO'],
      getValues: (c) => (c.cuentaEntrenamiento ? { valor: 'SI', etiqueta: 'Sí' } : { valor: 'NO', etiqueta: 'No' }),
    },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVO', 'DESACTIVADO'],
      getValues: (c) => (c.activo ? { valor: 'ACTIVO', etiqueta: 'Activo' } : { valor: 'DESACTIVADO', etiqueta: 'Desactivado' }),
    },
  ]);
  const tablaRef = useResizableColumns('rrhh-config-cargos', ['nombre', 'area', 'personas', 'entrenamiento', 'estado', 'acciones']);

  const alternarActivo = async (c: CargoPersonal) => {
    try {
      await editarCargo(c.id, { activo: !c.activo });
      showToast(c.activo ? `«${c.nombre}» quedó desactivado: ya no se ofrece al crear o editar personas.` : `«${c.nombre}» volvió a estar activo.`, 'success');
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cambiar el estado del cargo.'));
    }
  };

  const alternarEntrenamiento = async (c: CargoPersonal) => {
    try {
      await editarCargo(c.id, { cuentaEntrenamiento: !c.cuentaEntrenamiento });
      showToast(c.cuentaEntrenamiento ? `«${c.nombre}» ya no cuenta para las cifras de entrenamiento.` : `«${c.nombre}» ahora cuenta para las cifras de entrenamiento.`, 'success');
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cambiar si el cargo cuenta para entrenamiento.'));
    }
  };

  const confirmarQuitar = async () => {
    const c = quitando;
    if (!c) return;
    setQuitando(null);
    try {
      const r = await quitarCargo(c.id);
      showToast(r.desactivado ? `«${c.nombre}» ya está en uso, por eso solo se desactivó.` : `«${c.nombre}» se quitó.`, 'success');
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo quitar el cargo.'));
    }
  };

  const accionesFila = (c: CargoPersonal): RowAction[] => [
    { label: 'Editar', icon: <Pencil size={16} />, onClick: () => setFormulario({ editando: c }) },
    c.activo
      ? { label: 'Desactivar', icon: <Power size={16} />, onClick: () => void alternarActivo(c), hint: 'Deja de ofrecerse al crear o editar personas' }
      : { label: 'Activar', icon: <Power size={16} />, onClick: () => void alternarActivo(c) },
    { label: 'Quitar', icon: <Trash2 size={16} />, danger: true, onClick: () => setQuitando(c) },
  ];

  return (
    <PanelConfig
      descripcion={<>
        Cada cargo pertenece a un área. Los guardias y supervisores son personal de seguridad (son los que ve Operaciones); el resto de
        cargos son administrativos. El área de cada persona sale de su cargo, así que si cambias el área de un cargo cambia para todos los que lo tienen.
        Marca «Cuenta para entrenamiento» en los cargos que deben salir en inducción, Nivel I y II y reentrenamiento.
      </>}
      acciones={
        <>
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
          {puedeEditar && <button type="button" className="auth-btn" onClick={() => setFormulario({ editando: null })}>Nuevo cargo</button>}
        </>
      }
      estado={<ErrorBanner mensaje={error} />}
    >
      <ChipsFiltros cf={cf} />

      {!cargos ? (
        !error && <div className="loading-state">Cargando cargos...</div>
      ) : cargos.length === 0 ? (
        <div className="empty-state"><p style={{ margin: 0 }}>Todavía no hay cargos.</p></div>
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={1} style={{ minWidth: 220 + 210 + 120 + 200 + 140 + 64 }}>
            <thead>
              <tr>
                <th>Cargo <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                <th style={{ width: 210 }}>Área <ColumnFilter cf={cf} col="area" orden={cf.ordenDe('area', ['Seguridad primero', 'Administrativo primero'])} /></th>
                <th style={{ width: 120 }}>Personas <ColumnFilter cf={cf} col="personas" orden={cf.ordenDe('personas', ['Menos primero', 'Más primero'])} /></th>
                <th style={{ width: 200 }} title="Cuenta para entrenamiento">Entrenamiento <ColumnFilter cf={cf} col="entrenamiento" orden={cf.ordenDe('entrenamiento')} /></th>
                <th style={{ width: 140 }}>Estado <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {cf.filas.length === 0 && (
                <FilaSinResultados columnas={6} mensaje="No hay cargos con estos filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
              )}
              {cf.filas.map((c) => (
                <tr key={c.id} style={{ opacity: c.activo ? 1 : 0.6 }}>
                  <td><span className="truncate" title={c.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{c.nombre}</span></td>
                  <td>{AREA_ORG_ETIQUETA[c.area]}</td>
                  <td>{c.enUso}</td>
                  <td>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap', cursor: puedeEditar ? 'pointer' : 'default' }}>
                      <input type="checkbox" checked={c.cuentaEntrenamiento} disabled={!puedeEditar} aria-label={`${c.nombre}: cuenta para entrenamiento`} onChange={() => void alternarEntrenamiento(c)} />
                      {c.cuentaEntrenamiento ? 'Cuenta' : 'No cuenta'}
                    </label>
                  </td>
                  <td><span className="status-badge" style={c.activo ? INSIGNIA_ACTIVO : INSIGNIA_APAGADO}>{c.activo ? 'Activo' : 'Desactivado'}</span></td>
                  <td className="col-acciones">{puedeEditar && <RowActionsMenu actions={accionesFila(c)} label={`Acciones de ${c.nombre}`} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {formulario && (
        <CargoFormModal
          editando={formulario.editando}
          onClose={() => setFormulario(null)}
          onGuardado={(mensaje) => { setFormulario(null); showToast(mensaje, 'success'); void cargar(); }}
        />
      )}

      {quitando && (
        <ConfirmDialog
          title="Quitar cargo"
          danger
          confirmLabel="Quitar"
          message={quitando.enUso > 0
            ? `«${quitando.nombre}» lo tienen ${personas(quitando.enUso)}, así que no se borra: solo se desactiva. Dejará de ofrecerse al crear o editar personas y quienes ya lo tienen lo conservan.`
            : `¿Quitar el cargo «${quitando.nombre}»? Nadie lo tiene todavía, así que se borra del todo.`}
          onConfirm={() => void confirmarQuitar()}
          onCancel={() => setQuitando(null)}
        />
      )}
    </PanelConfig>
  );
}

function CargoFormModal({ editando, onClose, onGuardado }: { editando: CargoPersonal | null; onClose: () => void; onGuardado: (mensaje: string) => void }) {
  const [nombre, setNombre] = useState(editando?.nombre ?? '');
  const [area, setArea] = useState<AreaOrg>(editando?.area ?? 'SEGURIDAD');
  // En un cargo nuevo la marca sigue al área hasta que se toque a mano.
  const [marcaElegida, setMarcaElegida] = useState<boolean | null>(editando ? editando.cuentaEntrenamiento : null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [confirmandoArea, setConfirmandoArea] = useState(false);

  // Cambiar el área de un cargo en uso mueve de área a todas las personas que lo tienen.
  const cambiaAreaDeGente = !!editando && editando.enUso > 0 && area !== editando.area;

  const guardar = async () => {
    setConfirmandoArea(false);
    setGuardando(true);
    setError('');
    try {
      const datos = { nombre: nombre.trim(), area, ...(marcaElegida === null ? {} : { cuentaEntrenamiento: marcaElegida }) };
      if (editando) await editarCargo(editando.id, datos);
      else await crearCargo(datos);
      onGuardado(editando ? 'Cambios guardados.' : `«${datos.nombre}» se agregó a los cargos.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el cargo. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  return (
    <>
      <FormModal
        title={editando ? 'Editar cargo' : 'Nuevo cargo'}
        onClose={onClose}
        onSubmit={() => { if (cambiaAreaDeGente) setConfirmandoArea(true); else void guardar(); }}
        submitLabel={editando ? 'Guardar cambios' : 'Agregar cargo'}
        saving={guardando}
        error={error}
        ancho={480}
        faltan={nombre.trim().length < 2 ? [{ id: 'cargo-nombre', etiqueta: 'Nombre del cargo' }] : []}
      >
        <div className="form-group">
          <label htmlFor="cargo-nombre">Nombre del cargo *</label>
          <input id="cargo-nombre" value={nombre} maxLength={100} placeholder="Ej: Supervisor" onChange={(e) => setNombre(e.target.value)} />
        </div>
        <div className="form-group">
          <label htmlFor="cargo-area">Área</label>
          <select id="cargo-area" value={area} onChange={(e) => setArea(e.target.value as AreaOrg)}>
            {AREAS.map((a) => <option key={a} value={a}>{AREA_ORG_ETIQUETA[a]}</option>)}
          </select>
          {cambiaAreaDeGente && editando && (
            <small style={{ color: '#b7791f', fontWeight: 600 }}>
              Cambiar el área cambia el área de las {editando.enUso} {editando.enUso === 1 ? 'persona' : 'personas'} con este cargo.
            </small>
          )}
        </div>
        <div className="form-group">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={marcaElegida ?? area === 'SEGURIDAD'} onChange={(e) => setMarcaElegida(e.target.checked)} style={{ width: 'auto' }} />
            Cuenta para entrenamiento
          </label>
          <small style={{ color: '#718096' }}>Si no se marca, las personas con este cargo no salen en las cifras ni alertas de entrenamiento.</small>
        </div>
      </FormModal>

      {confirmandoArea && editando && (
        <ConfirmDialog
          title="Cambiar el área del cargo"
          confirmLabel="Cambiar área"
          message={`Cambiar el área cambia el área de ${editando.enUso === 1 ? 'la persona' : `las ${editando.enUso} personas`} con el cargo «${editando.nombre}»: pasarán a ${AREA_ORG_ETIQUETA[area]}. ¿Continuar?`}
          onConfirm={() => void guardar()}
          onCancel={() => setConfirmandoArea(false)}
        />
      )}
    </>
  );
}
