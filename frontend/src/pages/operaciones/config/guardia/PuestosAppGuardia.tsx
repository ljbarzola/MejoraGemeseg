import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../../../hooks/useEstadoRecordado';
import { Link } from 'react-router-dom';
import { MapPin, ScrollText } from 'lucide-react';
import { getPuestosApp, guardarModulosPuesto } from '../../../../services/guardiaOficina.service';
import type { PuestoApp } from '../../../../types/guardia';
import ClearFiltersButton from '../../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../../hooks/useColumnFilters';
import { getDotacionDelPuesto } from '../../../../services/bitacoras.service';
import { contarListaRelevo } from '../../../../utils/listaRelevo';
import { fechaCorta } from '../../../../utils/bitacoras';
import { mensajeError } from '../../../../utils/entregasCp';
import { Buscador } from './comun';
import PuntosRondaModal from './PuntosRondaModal';

const AJUSTES_PUNTUALIDAD = '/operaciones/configuracion?pestana=guardia&sub=llegada';

/** Puestos y lo que la app del guardia ofrece en cada uno: visitas, vehículos y rondas (con sus puntos). */
export default function PuestosAppGuardia({ puedeEscribir, onVerConsignas }: { puedeEscribir: boolean; onVerConsignas: (puestoId: number) => void }) {
  const [puestos, setPuestos] = useState<PuestoApp[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [guardando, setGuardando] = useState<number | null>(null);
  // Lo escrito en «Ronda cada N min» antes de guardarlo (se guarda al salir del campo o con Enter).
  const [borradorRonda, setBorradorRonda] = useState<Record<number, string>>({});
  const [puntosDe, setPuntosDe] = useState<PuestoApp | null>(null);
  // Cuántos ítems tiene la lista de relevo de cada puesto (sale de su Dotación; aquí solo se lee).
  const [relevo, setRelevo] = useState<Record<number, number>>({});

  const cargar = () => {
    getPuestosApp()
      .then((p) => { setPuestos(p); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los puestos.')));
  };
  useEffect(cargar, []);

  // La lista de relevo es la Dotación del puesto: se lee de a pocos puestos a la vez; el que falle queda sin dato.
  useEffect(() => {
    if (!puestos) return;
    let vivo = true;
    const pendientes = puestos.map((p) => p.puestoId);
    const trabajador = async () => {
      for (let id = pendientes.shift(); id !== undefined && vivo; id = pendientes.shift()) {
        try {
          const d = await getDotacionDelPuesto(id);
          if (vivo) setRelevo((r) => ({ ...r, [id as number]: contarListaRelevo(d) }));
        } catch { /* sin dato */ }
      }
    };
    void Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
    return () => { vivo = false; };
  }, [puestos]);

  const cf = useColumnFilters<PuestoApp>(puestos ?? [], [
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (p) => p.puestoNombre },
    { key: 'app', etiqueta: 'Usa la app', tipo: 'valores', orden: ['SI', 'NO'], getValues: (p) => (p.controlActivoDesde ? { valor: 'SI', etiqueta: 'Sí' } : { valor: 'NO', etiqueta: 'No' }) },
    { key: 'visitas', etiqueta: 'Visitas', tipo: 'valores', getValues: (p) => (p.visitas ? { valor: 'SI', etiqueta: 'Sí' } : { valor: 'NO', etiqueta: 'No' }) },
    { key: 'vehiculos', etiqueta: 'Vehículos', tipo: 'valores', getValues: (p) => (p.vehiculos ? { valor: 'SI', etiqueta: 'Sí' } : { valor: 'NO', etiqueta: 'No' }) },
    { key: 'ronda', etiqueta: 'Ronda cada', tipo: 'numero', getValue: (p) => p.rondasCadaMin, formato: (n) => `${n} min` },
    { key: 'relevo', etiqueta: 'Lista de relevo', tipo: 'numero', getValue: (p) => relevo[p.puestoId] ?? null, formato: (n) => `${n} ítems` },
    { key: 'puntos', etiqueta: 'Puntos', tipo: 'numero', getValue: (p) => p.puntos },
    { key: 'consignas', etiqueta: 'Consignas', tipo: 'numero', getValue: (p) => p.consignasActivas },
  ]);
  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((p) => !q || `${p.puestoNombre} ${p.entidadNombre} ${p.contratoNumero}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const guardar = async (p: PuestoApp, cambio: Partial<Pick<PuestoApp, 'visitas' | 'vehiculos' | 'rondasCadaMin'>>) => {
    setGuardando(p.puestoId);
    setError('');
    try {
      const nuevo = await guardarModulosPuesto(p.puestoId, {
        visitas: cambio.visitas ?? p.visitas,
        vehiculos: cambio.vehiculos ?? p.vehiculos,
        rondasCadaMin: cambio.rondasCadaMin !== undefined ? cambio.rondasCadaMin : p.rondasCadaMin,
      });
      setPuestos((prev) => prev?.map((x) => (x.puestoId === p.puestoId ? { ...x, ...nuevo } : x)) ?? prev);
      setBorradorRonda((b) => { const n = { ...b }; delete n[p.puestoId]; return n; });
    } catch (err) {
      setError(mensajeError(err, `No se pudo guardar el puesto ${p.puestoNombre}.`));
    } finally {
      setGuardando(null);
    }
  };

  const guardarRonda = (p: PuestoApp) => {
    const crudo = borradorRonda[p.puestoId];
    if (crudo === undefined) return;
    const t = crudo.trim();
    const n = t ? Number(t) : null;
    if (n !== null && (!Number.isInteger(n) || n < 5 || n > 1440)) {
      setError('«Ronda cada» va en minutos, entre 5 y 1440 (o vacío si no hay frecuencia).');
      return;
    }
    if (n === p.rondasCadaMin) {
      setBorradorRonda((b) => { const c = { ...b }; delete c[p.puestoId]; return c; });
      return;
    }
    void guardar(p, { rondasCadaMin: n });
  };

  const acciones = (p: PuestoApp): RowAction[] => [
    { label: 'Puntos de ronda', icon: <MapPin size={16} />, onClick: () => setPuntosDe(p), hint: 'Agregar puntos e imprimir sus QR' },
    { label: 'Consignas del puesto', icon: <ScrollText size={16} />, onClick: () => onVerConsignas(p.puestoId) },
  ];

  const casilla = (p: PuestoApp, campo: 'visitas' | 'vehiculos', etiqueta: string) => (
    <input
      type="checkbox" checked={p[campo]} aria-label={`${etiqueta} en ${p.puestoNombre}`}
      disabled={!puedeEscribir || guardando === p.puestoId}
      onChange={(e) => void guardar(p, { [campo]: e.target.checked })}
      style={{ width: 18, height: 18, accentColor: 'var(--azul-oscuro)', cursor: puedeEscribir ? 'pointer' : 'default' }}
      data-testid={`cfg-guardia-${campo}-${p.puestoId}`}
    />
  );

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <Buscador value={search} onChange={setSearch} placeholder="Buscar puesto, entidad o contrato..." />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <p style={{ margin: '0 0 8px', fontSize: '0.82rem', color: '#718096' }}>
        Un puesto usa la app cuando tiene activo el control de llegada (<Link to={AJUSTES_PUNTUALIDAD}>pestaña Llegada</Link>). Llegada, salida, novedades, consignas y pánico van siempre; visitas, vehículos y rondas se encienden aquí. La «Lista de relevo» es lo que el guardia revisa al entregar y recibir el turno: sale de la Dotación del puesto (se carga en el contrato, Puestos › ⋯ › Dotación del puesto).
      </p>

      <div className="admin-section">
        {!puestos ? (
          !error && <div className="loading-state">Cargando puestos…</div>
        ) : puestos.length === 0 ? (
          <div className="empty-state">No hay puestos en contratos activos.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table" data-testid="cfg-guardia-puestos">
              <thead>
                <tr>
                  {/* La entidad va debajo del puesto (se busca con el buscador) para que la tabla quepa sin scroll lateral. */}
                  <th style={{ width: '24%' }}>Puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                  <th style={{ width: '15%' }}>Usa la app <ColumnFilter cf={cf} col="app" orden={cf.ordenDe('app')} /></th>
                  <th style={{ width: 92 }}>Visitas <ColumnFilter cf={cf} col="visitas" orden={cf.ordenDe('visitas')} /></th>
                  <th style={{ width: 108 }}>Vehículos <ColumnFilter cf={cf} col="vehiculos" orden={cf.ordenDe('vehiculos')} /></th>
                  <th style={{ width: 120 }}>Ronda cada <ColumnFilter cf={cf} col="ronda" orden={cf.ordenDe('ronda')} /></th>
                  <th style={{ width: 118 }}>Lista de relevo <ColumnFilter cf={cf} col="relevo" orden={cf.ordenDe('relevo')} /></th>
                  <th style={{ width: 88 }}>Puntos <ColumnFilter cf={cf} col="puntos" orden={cf.ordenDe('puntos')} /></th>
                  <th style={{ width: 108 }}>Consignas <ColumnFilter cf={cf} col="consignas" orden={cf.ordenDe('consignas')} /></th>
                  <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={9} mensaje="No hay puestos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((p) => (
                  <tr key={p.puestoId} style={guardando === p.puestoId ? { opacity: 0.6 } : undefined}>
                    <td>
                      <span className="truncate" style={{ fontWeight: 600, display: 'block' }} title={`Contrato ${p.contratoNumero}`}>{p.puestoNombre}</span>
                      <span className="truncate" style={{ display: 'block', fontSize: '0.8rem', color: '#718096' }} title={p.entidadNombre}>{p.entidadNombre}</span>
                    </td>
                    <td>
                      {p.controlActivoDesde ? (
                        <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Desde {fechaCorta(p.controlActivoDesde)}</span>
                      ) : (
                        <span style={{ fontSize: '0.8rem', color: '#718096' }}>
                          No · <Link to={AJUSTES_PUNTUALIDAD} title="Activa el control de llegada del puesto">activar</Link>
                        </span>
                      )}
                    </td>
                    <td>{casilla(p, 'visitas', 'Visitas')}</td>
                    <td>{casilla(p, 'vehiculos', 'Vehículos')}</td>
                    <td>
                      {puedeEscribir ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <input
                            value={borradorRonda[p.puestoId] ?? (p.rondasCadaMin?.toString() ?? '')}
                            onChange={(e) => setBorradorRonda((b) => ({ ...b, [p.puestoId]: e.target.value.replace(/\D/g, '') }))}
                            onBlur={() => guardarRonda(p)}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                            inputMode="numeric" placeholder="—" aria-label={`Ronda cada cuántos minutos en ${p.puestoNombre}`}
                            disabled={guardando === p.puestoId}
                            style={{ width: 56, padding: '4px 6px', border: '1px solid #cbd5e0', borderRadius: 6, fontSize: '0.85rem' }}
                            data-testid={`cfg-guardia-ronda-${p.puestoId}`}
                          />
                          <span style={{ fontSize: '0.8rem', color: '#718096' }}>min</span>
                        </span>
                      ) : p.rondasCadaMin ? `${p.rondasCadaMin} min` : <span style={{ color: '#a0aec0' }}>—</span>}
                    </td>
                    <td data-testid={`cfg-guardia-relevo-${p.puestoId}`}>
                      {relevo[p.puestoId] === undefined ? <span style={{ color: '#a0aec0' }}>…</span>
                        : relevo[p.puestoId] > 0 ? `${relevo[p.puestoId]} ${relevo[p.puestoId] === 1 ? 'ítem' : 'ítems'}`
                          : <span style={{ color: '#718096', fontSize: '0.8rem' }} title="Cárgala en el contrato: Puestos › ⋯ › Dotación del puesto">Sin dotación</span>}
                    </td>
                    <td>{p.puntos || <span style={{ color: '#a0aec0' }}>0</span>}</td>
                    <td>{p.consignasActivas || <span style={{ color: '#a0aec0' }}>0</span>}</td>
                    <td className="col-acciones"><RowActionsMenu actions={acciones(p)} label={`Acciones de ${p.puestoNombre}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {puntosDe && (
        <PuntosRondaModal
          puesto={puntosDe}
          puedeEscribir={puedeEscribir}
          onClose={() => setPuntosDe(null)}
          onCambio={cargar}
        />
      )}
    </>
  );
}
