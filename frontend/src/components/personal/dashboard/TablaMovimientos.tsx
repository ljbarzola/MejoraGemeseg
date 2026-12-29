import { useEffect, useRef, useState } from 'react';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useToast } from '../../../contexts/ToastContext';
import { getPadron, type PersonaPadron } from '../../../services/padron.service';
import PersonaFichaModal from '../padron/PersonaFichaModal';
import { ChevronDown } from 'lucide-react';
import ColumnFilter, { FilaSinResultados } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import type { FilaMovimiento } from '../../../services/padron.service';
import { SinDatos, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { dia } from './util';

/**
 * Tabla pequeña de personas que ingresaron o salieron en el mes. Mismo formato que las demás tablas del proyecto:
 * filtros y orden dentro de la cabecera de cada columna (un solo botón).
 */
export default function TablaMovimientos({
  tipo, filas, titulo, hint, vacio, plegable, onCambio, abrir = 0, irAqui,
}: { tipo: 'ingresos' | 'salidas'; filas: FilaMovimiento[]; titulo: string; hint: string; vacio: string; plegable?: boolean; onCambio?: () => void; /** Cada vez que sube, la tabla plegada se abre. */ abrir?: number; /** La pantalla baja hasta esta. */ irAqui?: boolean }) {
  // Clic en el nombre (2026-12-10): abre la misma ficha única de Guardias (PersonaFichaModal)
  // para corregir a la persona sin salir del Dashboard. Solo quien puede editar RRHH.
  const { canWrite } = usePerm();
  const puedeEditar = canWrite('RRHH');
  const { showToast } = useToast();
  const [editando, setEditando] = useState<PersonaPadron | null>(null);
  const [abriendo, setAbriendo] = useState<number | null>(null);
  const abrirFicha = async (id: number) => {
    if (abriendo !== null) return;
    setAbriendo(id);
    try {
      const { personas } = await getPadron();
      const p = personas.find((x) => x.id === id);
      if (p) setEditando(p);
      else showToast('No se encontró a esta persona en el listado de Guardias.', 'error');
    } catch {
      showToast('No se pudo abrir la ficha. Inténtalo de nuevo.', 'error');
    } finally {
      setAbriendo(null);
    }
  };
  // Plegable (2026-12-10): en el Resumen del mes la tabla arranca cerrada para no recargar; se abre con un clic.
  const [abierta, setAbierta] = useState(!plegable);
  const esSalida = tipo === 'salidas';
  const seccion = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!abrir) return;
    setAbierta(true);
    if (irAqui) window.setTimeout(() => seccion.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }, [abrir, irAqui]);
  const cf = useColumnFilters<FilaMovimiento>(filas, [
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (f) => f.cedula },
    { key: 'cargo', etiqueta: 'Cargo', tipo: 'valores', vacio: 'Sin cargo', getValues: (f) => f.cargo },
    { key: 'area', etiqueta: 'Área', tipo: 'valores', vacio: 'Sin dato', getValues: (f) => f.area },
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'valores', vacio: 'Sin dato', getValues: (f) => f.provincia },
    { key: 'proyecto', etiqueta: 'Proyecto o contrato', tipo: 'valores', vacio: 'Sin dato', getValues: (f) => f.proyecto },
    { key: 'ingreso', etiqueta: 'Ingreso', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaIngreso },
    ...(esSalida ? [
      { key: 'salida', etiqueta: 'Salida', tipo: 'fecha' as const, soloDia: true, getValue: (f: FilaMovimiento) => f.fechaSalida },
      { key: 'motivo', etiqueta: 'Motivo', tipo: 'valores' as const, vacio: 'Sin motivo', getValues: (f: FilaMovimiento) => f.motivo },
      {
        key: 'cuenta', etiqueta: '¿Cuenta?', tipo: 'valores' as const, orden: ['SI', 'NO'],
        getValues: (f: FilaMovimiento) => (f.cuentaRotacion === null ? null : f.cuentaRotacion ? { valor: 'SI', etiqueta: 'Sí cuenta' } : { valor: 'NO', etiqueta: 'No cuenta' }),
      },
    ] : []),
  ]);

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    {
      nombre: (f) => f.nombre,
      cedula: (f) => f.cedula,
      cargo: (f) => f.cargo,
      area: (f) => f.area,
      provincia: (f) => f.provincia,
      proyecto: (f) => f.proyecto,
      ingreso: (f) => f.fechaIngreso ?? '',
      salida: (f) => f.fechaSalida ?? '',
      motivo: (f) => f.motivo,
      cuenta: (f) => (f.cuentaRotacion === null ? '' : f.cuentaRotacion ? 0 : 1),
    },
    esSalida ? 'salida' : 'ingreso',
  );

  const columnas: { key: string; label: string; ancho?: number }[] = [
    { key: 'nombre', label: 'Nombre' },
    { key: 'cedula', label: 'Cédula', ancho: 118 },
    { key: 'cargo', label: 'Cargo', ancho: 120 },
    { key: 'area', label: 'Área', ancho: 150 },
    { key: 'provincia', label: 'Provincia', ancho: 120 },
    { key: 'proyecto', label: 'Proyecto o contrato', ancho: 200 },
    { key: 'ingreso', label: 'Ingreso', ancho: 118 },
    ...(esSalida ? [
      { key: 'salida', label: 'Salida', ancho: 118 },
      { key: 'motivo', label: 'Motivo', ancho: 190 },
      { key: 'cuenta', label: '¿Cuenta?', ancho: 120 },
    ] : []),
  ];
  const tablaRef = useResizableColumns(`rrhh-dashboard-${tipo}`, columnas.map((c) => c.key));
  const minimo = columnas.reduce((t, c) => t + (c.ancho ?? 190), 0);

  const vacioCelda = <span style={{ color: '#a0aec0' }}>—</span>;
  const texto = (v: string) => (v ? <span className="truncate" title={v}>{v}</span> : vacioCelda);

  const cuerpo = (
    <>
      {filas.length === 0 ? (
        <SinDatos texto={vacio} />
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: minimo }}>
            <thead>
              <tr>
                {columnas.map((c) => (
                  <th key={c.key} {...thProps(c.key)} style={c.ancho ? { width: c.ancho } : undefined}>
                    {c.label} <ColumnFilter cf={cf} col={c.key} orden={ordenDe(c.key)} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordenadas.length === 0 && <FilaSinResultados columnas={columnas.length} mensaje="No hay personas con estos filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
              {ordenadas.map((f) => (
                <tr key={f.id}>
                  <td>
                    {puedeEditar ? (
                      <button type="button" className="enlace-tabla truncate" title={`Abrir la ficha de ${f.nombre} para editarla`} onClick={() => void abrirFicha(f.id)} disabled={abriendo !== null}
                        style={{ border: 'none', background: 'none', padding: 0, cursor: abriendo === f.id ? 'progress' : 'pointer', textAlign: 'left', fontWeight: 700, maxWidth: '100%' }}>
                        {f.nombre}
                      </button>
                    ) : (
                      <span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span>
                    )}
                  </td>
                  <td style={{ fontFamily: 'monospace' }}>{f.cedula || vacioCelda}</td>
                  <td>{texto(f.cargo)}</td>
                  <td>{texto(f.area)}</td>
                  <td>{texto(f.provincia)}</td>
                  <td>{texto(f.proyecto)}</td>
                  <td>{f.fechaIngreso ? dia(f.fechaIngreso) : vacioCelda}</td>
                  {esSalida && (
                    <>
                      <td>{f.fechaSalida ? dia(f.fechaSalida) : vacioCelda}</td>
                      <td>{texto(f.motivo)}</td>
                      <td>
                        {f.cuentaRotacion === null ? vacioCelda : (
                          <span className="status-badge" style={f.cuentaRotacion ? { background: '#fed7d7', color: '#9b2c2c' } : { background: '#edf2f7', color: '#718096' }}>
                            {f.cuentaRotacion ? 'Sí cuenta' : 'No cuenta'}
                          </span>
                        )}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );

  const modal = editando && (
    <PersonaFichaModal
      persona={editando}
      onClose={() => setEditando(null)}
      onGuardado={({ nombre }) => {
        setEditando(null);
        showToast(`Los datos de ${nombre} quedaron guardados.`, 'success');
        onCambio?.();
      }}
    />
  );

  if (plegable) {
    return (
      <section className="dash-card" ref={seccion}>
        <button type="button" className="rd-plegable-cab" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3>{titulo}<span className="rd-cuenta">{filas.length}</span></h3>
            <p className="dash-card-hint">{hint}</p>
          </div>
          <ChevronDown size={20} aria-hidden />
        </button>
        {abierta && (
          <div style={{ marginTop: 14 }}>
            {filas.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
              </div>
            )}
            {cuerpo}
          </div>
        )}
        {modal}
      </section>
    );
  }

  return (
    <Tarjeta
      titulo={`${titulo} (${filas.length})`}
      hint={hint}
      accion={filas.length > 0 ? <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} /> : undefined}
    >
      {cuerpo}
      {modal}
    </Tarjeta>
  );
}
