import { useEffect, useMemo, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ColumnFilter, { FilaSinResultados } from '../../common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useToast } from '../../../contexts/ToastContext';
import NombreFichaEnlace from '../padron/NombreFichaEnlace';
import PersonaFichaModal from '../padron/PersonaFichaModal';
import { RANGOS_ANTIGUEDAD, RANGOS_EDAD, mesesLegibles, rangoAntiguedad, rangoEdad } from '../padron/fechas';
import { exportarListaExcel } from './exportarPerfilRrhh';
import type { FilaLista, ListaAbierta } from './perfil';
import { dia, plural } from './util';

/** Etiquetas del orden de las columnas que no son texto (no se leen como A → Z). */
const ORDEN_ETIQUETAS: Record<string, [string, string]> = {
  edad: ['Menor primero', 'Mayor primero'],
  antiguedad: ['Menos antigüedad primero', 'Más antigüedad primero'],
  fecha: ['Antigua primero', 'Reciente primero'],
  estado: ['Activo primero', 'Salió primero'],
};

/**
 * Lista de personas que se abre al pulsar una cifra de los reportes de RRHH (Fase 2, 2026-12-15). Mismo formato que las demás
 * tablas: filtros y orden dentro de la cabecera de cada columna, buscador, limpiar filtros y exportar a Excel. El nombre abre la
 * ficha de la persona (solo quien puede escribir en RRHH).
 */
export default function ListaPersonasModal({ lista, onClose, onCambio }: { lista: ListaAbierta; onClose: () => void; onCambio?: () => void }) {
  const { canWrite } = usePerm();
  const { showToast } = useToast();
  const puedeEditar = canWrite('RRHH');
  const [ficha, setFicha] = useState<number | null>(null);
  const [buscar, setBuscar] = useState('');
  const [exportando, setExportando] = useState(false);
  const esMov = lista.modo !== 'perfil';
  const esSalida = lista.modo === 'salida';

  // Escape cierra la lista (si la ficha está abierta encima, ella lo captura primero).
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && ficha === null) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, ficha]);

  const filtradas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return q ? lista.filas.filter((f) => f.nombre.toLowerCase().includes(q) || f.cedula.includes(q)) : lista.filas;
  }, [lista.filas, buscar]);

  const cf = useColumnFilters<FilaLista>(filtradas, [
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (f) => f.cedula },
    { key: 'cargo', etiqueta: 'Cargo', tipo: 'valores', vacio: 'Sin cargo', getValues: (f) => f.cargo },
    { key: 'sexo', etiqueta: 'Sexo', tipo: 'valores', vacio: 'Sin dato', getValues: (f) => f.sexo },
    ...(esMov ? [] : [
      { key: 'edad', etiqueta: 'Edad', tipo: 'valores' as const, orden: RANGOS_EDAD, vacio: 'Sin dato', getValues: (f: FilaLista) => (f.edad === null ? null : rangoEdad(f.edad)) },
      { key: 'antiguedad', etiqueta: 'Antigüedad', tipo: 'valores' as const, orden: RANGOS_ANTIGUEDAD, vacio: 'Sin dato', getValues: (f: FilaLista) => (f.antiguedadMeses === null ? null : rangoAntiguedad(f.antiguedadMeses)) },
    ]),
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', vacio: 'Sin entidad', getValues: (f) => (f.entidad ? f.entidad.split('; ') : null) },
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'valores', vacio: 'Sin dato', getValues: (f) => f.provincia },
    ...(esMov ? [
      { key: 'fecha', etiqueta: esSalida ? 'Salida' : 'Alta', tipo: 'fecha' as const, soloDia: true, getValue: (f: FilaLista) => f.fechaEvento ?? null },
      ...(esSalida ? [{ key: 'motivo', etiqueta: 'Motivo', tipo: 'valores' as const, vacio: 'Sin motivo', getValues: (f: FilaLista) => f.motivoEvento ?? null }] : [
        { key: 'reingreso', etiqueta: 'Tipo de alta', tipo: 'valores' as const, orden: ['NUEVA', 'REINGRESO'], getValues: (f: FilaLista) => (f.reingresoEvento ? { valor: 'REINGRESO', etiqueta: 'Reingreso' } : { valor: 'NUEVA', etiqueta: 'Nueva' }) },
      ]),
    ] : [
      { key: 'estado', etiqueta: 'Estado', tipo: 'valores' as const, orden: ['SERVICIO', 'SALIO'], getValues: (f: FilaLista) => (f.activo ? { valor: 'SERVICIO', etiqueta: 'Activo (en servicio)' } : { valor: 'SALIO', etiqueta: 'Salió (inactivo)' }) },
    ]),
  ]);

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    {
      nombre: (f) => f.nombre, cedula: (f) => f.cedula, cargo: (f) => f.cargo, sexo: (f) => f.sexo,
      edad: (f) => f.edad, antiguedad: (f) => f.antiguedadMeses, entidad: (f) => f.entidad, provincia: (f) => f.provincia,
      fecha: (f) => f.fechaEvento ?? '', motivo: (f) => f.motivoEvento ?? '', reingreso: (f) => (f.reingresoEvento ? 1 : 0), estado: (f) => (f.activo ? 0 : 1),
    },
    esMov ? 'fecha' : 'nombre',
  );

  const columnas: { key: string; label: string; ancho?: number }[] = [
    { key: 'nombre', label: 'Nombre' },
    { key: 'cedula', label: 'Cédula', ancho: 114 },
    { key: 'cargo', label: 'Cargo', ancho: 122 },
    { key: 'sexo', label: 'Sexo', ancho: 104 },
    // En los movimientos (altas y salidas) no se muestran edad ni antigüedad: ahí importan la fecha y el motivo.
    ...(esMov ? [] : [
      { key: 'edad', label: 'Edad', ancho: 94 },
      { key: 'antiguedad', label: 'Antigüedad', ancho: 146 },
    ]),
    { key: 'entidad', label: 'Entidad', ancho: 190 },
    { key: 'provincia', label: 'Provincia', ancho: 116 },
    ...(esMov ? [
      { key: 'fecha', label: esSalida ? 'Salida' : 'Alta', ancho: 116 },
      esSalida ? { key: 'motivo', label: 'Motivo', ancho: 210 } : { key: 'reingreso', label: 'Tipo de alta', ancho: 134 },
    ] : [{ key: 'estado', label: 'Estado', ancho: 118 }]),
  ];
  const tablaRef = useResizableColumns(`rrhh-reportes-lista-${lista.modo}`, columnas.map((c) => c.key));
  const vacio = <span style={{ color: '#a0aec0' }}>—</span>;
  const texto = (v: string) => (v ? <span className="truncate" title={v}>{v}</span> : vacio);

  const exportar = async () => {
    if (exportando) return;
    setExportando(true);
    try {
      await exportarListaExcel(`RRHH-${lista.titulo.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'lista'}.xlsx`, lista.titulo, ordenadas, lista.modo);
      showToast('Se descargó la lista en Excel.', 'success');
    } catch {
      showToast('No se pudo generar el Excel. Inténtalo de nuevo.', 'error');
    } finally {
      setExportando(false);
    }
  };

  const hayFiltros = cf.hayFiltros || !!buscar;
  return (
    <>
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-xl" role="dialog" aria-modal="true" aria-label={lista.titulo} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{lista.titulo} <span className="rd-cuenta">{lista.filas.length}</span></h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ minHeight: 0 }}>
          {lista.descripcion && <p style={{ margin: 0, fontSize: '0.84rem', color: '#4a5568' }}>{lista.descripcion}</p>}
          <div className="rd-lista-barra">
            <label className="rd-lista-buscar">
              <Search size={15} aria-hidden />
              <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por nombre o cédula" aria-label="Buscar por nombre o cédula" />
            </label>
            <span style={{ fontSize: '0.8rem', color: '#718096' }}>
              {hayFiltros ? `${plural(ordenadas.length, 'persona', 'personas')} de ${lista.filas.length}` : plural(lista.filas.length, 'persona', 'personas')}
            </span>
            <span style={{ display: 'inline-flex', gap: 8, marginLeft: 'auto' }}>
              <ClearFiltersButton onClear={() => { cf.limpiar(); setBuscar(''); }} disabled={!hayFiltros} />
              <button type="button" className="btn-secondary" onClick={() => void exportar()} disabled={exportando || ordenadas.length === 0}
                title="Descarga esta lista en un archivo de Excel" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Download size={15} /> {exportando ? 'Generando…' : 'Exportar a Excel'}
              </button>
            </span>
          </div>
          {lista.filas.length === 0 ? (
            <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>No hay personas en esta lista.</p>
          ) : (
            <div className="tasks-table-wrapper" data-tablas-vivas="off">
              <table className="tasks-table resizable-table" ref={tablaRef}>
                <thead>
                  <tr>
                    {columnas.map((c) => (
                      <th key={c.key} {...thProps(c.key)} style={c.ancho ? { width: c.ancho } : undefined}>
                        {c.label} <ColumnFilter cf={cf} col={c.key} orden={ordenDe(c.key, ORDEN_ETIQUETAS[c.key])} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ordenadas.length === 0 && <FilaSinResultados columnas={columnas.length} mensaje="No hay personas con estos filtros." onLimpiar={hayFiltros ? () => { cf.limpiar(); setBuscar(''); } : undefined} />}
                  {ordenadas.map((f, i) => (
                    <tr key={`${f.id}-${f.fechaEvento ?? i}`} style={{ opacity: !esMov && !f.activo ? 0.65 : 1 }}>
                      <td>
                        {puedeEditar
                          ? <NombreFichaEnlace onClick={() => setFicha(f.id)} title={`Abrir la ficha de ${f.nombre}`}>{f.nombre}</NombreFichaEnlace>
                          : <span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span>}
                      </td>
                      <td style={{ fontFamily: 'monospace' }}>{f.cedula || vacio}</td>
                      <td>{texto(f.cargo)}</td>
                      <td>{f.sexo === 'Sin dato' ? vacio : texto(f.sexo)}</td>
                      {!esMov && <td>{f.edad === null ? vacio : `${f.edad} años`}</td>}
                      {!esMov && <td title={f.fechaIngreso ? `Ingreso del ${dia(f.fechaIngreso)}` : 'Sin fecha de ingreso'}>{f.antiguedadMeses === null ? vacio : <span className="truncate">{mesesLegibles(f.antiguedadMeses)}</span>}</td>}
                      <td>{texto(f.entidad)}</td>
                      <td>{f.provincia === 'Sin dato' ? vacio : texto(f.provincia)}</td>
                      {esMov ? (
                        <>
                          <td>{f.fechaEvento ? dia(f.fechaEvento) : vacio}</td>
                          <td>
                            {esSalida ? (
                              <span className="truncate" title={f.cuentaEvento === false ? `${f.motivoEvento} (no cuenta para la rotación)` : f.motivoEvento}>{f.motivoEvento || vacio}</span>
                            ) : (
                              <span className="status-badge" style={f.reingresoEvento ? { background: '#e9d8fd', color: '#6b46c1' } : { background: '#c6f6d5', color: '#276749' }}>{f.reingresoEvento ? 'Reingreso' : 'Nueva'}</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <td>
                          <span className="status-badge" style={f.activo ? { background: '#c6f6d5', color: '#276749' } : { background: '#edf2f7', color: '#718096' }}>{f.activo ? 'Activo' : 'Salió'}</span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
    {/* La ficha va al lado y no dentro del fondo de la lista: un clic en ella no debe cerrar la lista. */}
    {ficha !== null && <PersonaFichaModal id={ficha} onClose={() => setFicha(null)} onGuardado={() => { setFicha(null); showToast('Los datos quedaron guardados.', 'success'); onCambio?.(); }} />}
    </>
  );
}
