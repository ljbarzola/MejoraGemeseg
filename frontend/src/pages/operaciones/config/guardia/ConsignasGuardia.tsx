import { useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../../../hooks/useEstadoRecordado';
import { Archive, Pencil, Plus, RotateCcw } from 'lucide-react';
import { crearConsigna, editarConsigna, getConsignas, getPuestosApp, type ConsignaForm } from '../../../../services/guardiaOficina.service';
import type { ConsignaOficina, PuestoApp } from '../../../../types/guardia';
import ClearFiltersButton from '../../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../../components/common/ColumnFilter';
import ConfirmDialog from '../../../../components/common/ConfirmDialog';
import DateInput from '../../../../components/common/DateInput';
import FormModal, { type FaltaFormulario } from '../../../../components/common/FormModal';
import RowActionsMenu, { type RowAction } from '../../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../../hooks/useColumnFilters';
import { filtroDeValores } from '../../../../utils/columnFilters';
import { diaEcuador, hoyEcuador } from '../../../../utils/bitacoraFechas';
import { fechaCorta } from '../../../../utils/bitacoras';
import { mensajeError } from '../../../../utils/entregasCp';
import { Buscador, cuando } from './comun';

const vigencia = (c: ConsignaOficina) =>
  c.tipo === 'FIJA' ? 'Fija' : `Eventual · ${c.desde ? fechaCorta(diaEcuador(c.desde)) : '…'} – ${c.hasta ? fechaCorta(diaEcuador(c.hasta)) : '…'}`;

/** Consignas (instrucciones) que el guardia ve y marca como leídas en la app: fijas o eventuales con vigencia. */
export default function ConsignasGuardia({ puedeEscribir, puestoInicial }: { puedeEscribir: boolean; puestoInicial?: number | null }) {
  const [consignas, setConsignas] = useState<ConsignaOficina[] | null>(null);
  const [puestos, setPuestos] = useState<PuestoApp[]>([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [editando, setEditando] = useState<ConsignaOficina | 'nueva' | null>(null);
  const [archivando, setArchivando] = useState<ConsignaOficina | null>(null);
  const [lecturasDe, setLecturasDe] = useState<ConsignaOficina | null>(null);

  const cargar = () => {
    getConsignas()
      .then((c) => { setConsignas(c); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar las consignas.')));
  };
  useEffect(() => {
    cargar();
    getPuestosApp().then(setPuestos).catch(() => setPuestos([]));
  }, []);

  const nombrePuesto = useMemo(() => new Map(puestos.map((p) => [p.puestoId, `${p.puestoNombre} · ${p.entidadNombre}`])), [puestos]);
  const puestoDe = (c: ConsignaOficina) => nombrePuesto.get(c.puestoId) ?? `Puesto ${c.puestoId}`;

  const cf = useColumnFilters<ConsignaOficina>(
    consignas ?? [],
    [
      { key: 'titulo', etiqueta: 'Título', tipo: 'texto', getValue: (c) => c.titulo },
      { key: 'puesto', etiqueta: 'Puesto', tipo: 'valores', getValues: (c) => ({ valor: String(c.puestoId), etiqueta: puestoDe(c) }), etiquetasConocidas: Object.fromEntries([...nombrePuesto].map(([k, v]) => [String(k), v])) },
      { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (c) => ({ valor: c.tipo, etiqueta: c.tipo === 'FIJA' ? 'Fija' : 'Eventual' }) },
      { key: 'activa', etiqueta: 'Estado', tipo: 'valores', orden: ['SI', 'NO'], etiquetasConocidas: { SI: 'Activa', NO: 'Archivada' }, getValues: (c) => (c.activa ? { valor: 'SI', etiqueta: 'Activa' } : { valor: 'NO', etiqueta: 'Archivada' }) },
      { key: 'leida', etiqueta: 'Leída por', tipo: 'numero', getValue: (c) => c.lecturas.length },
    ],
    { inicial: { activa: filtroDeValores(['SI']), ...(puestoInicial ? { puesto: filtroDeValores([String(puestoInicial)]) } : {}) } },
  );
  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((c) => !q || `${c.titulo} ${c.texto} ${puestoDe(c)}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const cambiarActiva = async (c: ConsignaOficina, activa: boolean) => {
    try {
      await editarConsigna(c.id, { activa });
      cargar();
    } catch (err) {
      setError(mensajeError(err, activa ? 'No se pudo volver a activar la consigna.' : 'No se pudo archivar la consigna.'));
    }
  };

  const acciones = (c: ConsignaOficina): RowAction[] => {
    if (!puedeEscribir) return [];
    return c.activa
      ? [
          { label: 'Editar', icon: <Pencil size={16} />, onClick: () => setEditando(c) },
          { label: 'Archivar', icon: <Archive size={16} />, danger: true, onClick: () => setArchivando(c), hint: 'El guardia deja de verla' },
        ]
      : [{ label: 'Volver a activar', icon: <RotateCcw size={16} />, onClick: () => void cambiarActiva(c, true) }];
  };

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <Buscador value={search} onChange={setSearch} placeholder="Buscar título, texto o puesto..." />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
          {puedeEscribir && (
            <button type="button" className="auth-btn" onClick={() => setEditando('nueva')} data-testid="cfg-guardia-consigna-nueva">
              <Plus size={16} /> Nueva consigna
            </button>
          )}
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {!consignas ? (
          !error && <div className="loading-state">Cargando consignas…</div>
        ) : consignas.length === 0 ? (
          <div className="empty-state">Todavía no hay consignas. Una consigna es una instrucción para el guardia del puesto (p. ej. «No dejar pasar camiones después de las 18:00»): la ve en la app y la marca como leída.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table" data-testid="cfg-guardia-consignas" style={{ tableLayout: 'fixed' }}>
              <thead>
                <tr>
                  <th style={{ width: '26%' }}>Título <ColumnFilter cf={cf} col="titulo" orden={cf.ordenDe('titulo')} /></th>
                  <th style={{ width: '22%' }}>Puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                  <th style={{ width: '16%' }}>Tipo <ColumnFilter cf={cf} col="tipo" orden={cf.ordenDe('tipo')} /></th>
                  <th style={{ width: 120 }}>Estado <ColumnFilter cf={cf} col="activa" orden={cf.ordenDe('activa')} /></th>
                  <th style={{ width: 130 }}>Leída por <ColumnFilter cf={cf} col="leida" orden={cf.ordenDe('leida')} /></th>
                  <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={6} mensaje="No hay consignas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((c) => {
                  const acc = acciones(c);
                  return (
                    <tr key={c.id} style={c.activa ? undefined : { opacity: 0.65 }}>
                      <td><span className="truncate" style={{ display: 'block', fontWeight: 600 }} title={c.texto}>{c.titulo}</span></td>
                      <td><span className="truncate" style={{ display: 'block' }} title={puestoDe(c)}>{puestoDe(c)}</span></td>
                      <td><span className="truncate" style={{ display: 'block' }}>{vigencia(c)}</span></td>
                      <td>
                        {c.activa
                          ? <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Activa</span>
                          : <span className="status-badge" style={{ background: '#e2e8f0', color: '#4a5568' }}>Archivada</span>}
                      </td>
                      <td>
                        {c.lecturas.length === 0 ? <span style={{ color: '#a0aec0' }}>Nadie</span> : (
                          <button type="button" className="enlace-tabla" onClick={() => setLecturasDe(c)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }} title="Ver quién la leyó y a qué hora">
                            {c.lecturas.length} {c.lecturas.length === 1 ? 'guardia' : 'guardias'}
                          </button>
                        )}
                      </td>
                      <td className="col-acciones">{acc.length > 0 && <RowActionsMenu actions={acc} label={`Acciones de ${c.titulo}`} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editando && (
        <ConsignaModal
          consigna={editando === 'nueva' ? null : editando}
          puestos={puestos.filter((p) => p.controlActivoDesde || (editando !== 'nueva' && p.puestoId === editando.puestoId))}
          puestoInicial={puestoInicial ?? null}
          onClose={() => setEditando(null)}
          onGuardada={() => { setEditando(null); cargar(); }}
        />
      )}
      {archivando && (
        <ConfirmDialog
          title="Archivar consigna"
          message={`¿Archivar «${archivando.titulo}»? El guardia dejará de verla en la app. Se puede volver a activar.`}
          confirmLabel="Archivar"
          danger
          onConfirm={() => { const c = archivando; setArchivando(null); void cambiarActiva(c, false); }}
          onCancel={() => setArchivando(null)}
        />
      )}
      {lecturasDe && (
        <ConfirmDialog
          title={`Quién leyó «${lecturasDe.titulo}»`}
          message={
            <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {[...lecturasDe.lecturas].sort((a, b) => Date.parse(a.leidaEn) - Date.parse(b.leidaEn)).map((l) => (
                <span key={l.cedula}><strong>{l.nombre}</strong> · {cuando(l.leidaEn)}</span>
              ))}
            </span>
          }
          confirmLabel="Cerrar"
          hideCancel
          onConfirm={() => setLecturasDe(null)}
          onCancel={() => setLecturasDe(null)}
        />
      )}
    </>
  );
}

function ConsignaModal({ consigna, puestos, puestoInicial, onClose, onGuardada }: {
  consigna: ConsignaOficina | null;
  puestos: PuestoApp[];
  puestoInicial: number | null;
  onClose: () => void;
  onGuardada: () => void;
}) {
  const [puestoId, setPuestoId] = useState(consigna ? String(consigna.puestoId) : puestoInicial ? String(puestoInicial) : '');
  const [titulo, setTitulo] = useState(consigna?.titulo ?? '');
  const [texto, setTexto] = useState(consigna?.texto ?? '');
  const [tipo, setTipo] = useState<'FIJA' | 'EVENTUAL'>(consigna?.tipo ?? 'FIJA');
  const [desde, setDesde] = useState(consigna?.desde ? diaEcuador(consigna.desde) : hoyEcuador());
  const [hasta, setHasta] = useState(consigna?.hasta ? diaEcuador(consigna.hasta) : '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const ordenados = useMemo(() => [...puestos].sort((a, b) => `${a.entidadNombre} ${a.puestoNombre}`.localeCompare(`${b.entidadNombre} ${b.puestoNombre}`, 'es')), [puestos]);

  const faltan: FaltaFormulario[] = [];
  if (!puestoId) faltan.push({ id: 'consigna-puesto', etiqueta: 'Puesto' });
  if (!titulo.trim()) faltan.push({ id: 'consigna-titulo', etiqueta: 'Título' });
  if (!texto.trim()) faltan.push({ id: 'consigna-texto', etiqueta: 'Texto' });
  if (tipo === 'EVENTUAL') {
    if (!desde) faltan.push({ id: 'consigna-desde', etiqueta: 'Desde' });
    if (!hasta) faltan.push({ id: 'consigna-hasta', etiqueta: 'Hasta' });
    else if (desde && hasta < desde) faltan.push({ id: 'consigna-hasta', etiqueta: 'Hasta antes de Desde', tipo: 'revisar' });
  }

  const guardar = async () => {
    setGuardando(true);
    setError('');
    // Días de Ecuador: desde el inicio del primer día hasta el final del último.
    const datos: ConsignaForm = {
      puestoId: Number(puestoId),
      titulo: titulo.trim(),
      texto: texto.trim(),
      tipo,
      desde: tipo === 'EVENTUAL' ? `${desde}T00:00:00-05:00` : null,
      hasta: tipo === 'EVENTUAL' ? `${hasta}T23:59:59-05:00` : null,
    };
    try {
      if (consigna) await editarConsigna(consigna.id, datos);
      else await crearConsigna(datos);
      onGuardada();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la consigna.'));
      setGuardando(false);
    }
  };

  return (
    <FormModal
      title={consigna ? 'Editar consigna' : 'Nueva consigna'}
      descripcion="El guardia la ve en la app al empezar su turno y la marca como leída."
      onClose={onClose}
      onSubmit={() => void guardar()}
      saving={guardando}
      error={error}
      faltan={faltan}
      tamano="md"
    >
      <div className="form-group">
        <label htmlFor="consigna-puesto">Puesto</label>
        <select id="consigna-puesto" value={puestoId} onChange={(e) => setPuestoId(e.target.value)} data-testid="cfg-guardia-consigna-puesto">
          <option value="">Elige el puesto…</option>
          {ordenados.map((p) => <option key={p.puestoId} value={p.puestoId}>{p.entidadNombre} — {p.puestoNombre}</option>)}
        </select>
      </div>
      <div className="form-group">
        <label htmlFor="consigna-titulo">Título</label>
        <input id="consigna-titulo" value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} placeholder="Ej.: Ingreso de proveedores" data-testid="cfg-guardia-consigna-titulo" />
      </div>
      <div className="form-group">
        <label htmlFor="consigna-texto">Texto</label>
        <textarea id="consigna-texto" rows={5} value={texto} maxLength={2000} onChange={(e) => setTexto(e.target.value)} placeholder="Qué debe hacer el guardia, con palabras simples." data-testid="cfg-guardia-consigna-texto" />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="consigna-tipo">Tipo</label>
          <select id="consigna-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as 'FIJA' | 'EVENTUAL')} data-testid="cfg-guardia-consigna-tipo">
            <option value="FIJA">Fija (siempre)</option>
            <option value="EVENTUAL">Eventual (unos días)</option>
          </select>
        </div>
        {tipo === 'EVENTUAL' && (
          <>
            <div className="form-group">
              <label htmlFor="consigna-desde">Desde</label>
              <DateInput id="consigna-desde" value={desde} onChange={setDesde} max={hasta || undefined} />
            </div>
            <div className="form-group">
              <label htmlFor="consigna-hasta">Hasta</label>
              <DateInput id="consigna-hasta" value={hasta} onChange={setHasta} min={desde || undefined} />
            </div>
          </>
        )}
      </div>
    </FormModal>
  );
}
