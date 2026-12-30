import { RegistroFechasContext, useFechasInvalidas } from '../../../components/common/fechasInvalidas';
import { useMemo, useState } from 'react';
import { ClipboardCheck, X } from 'lucide-react';
import { inspeccionarArmasLote } from '../../../services/inventario.service';
import { CLASE_ARMA_LABEL, type ClaseArma, type EstadoMantenimiento } from '../../../types/inventario';
import ColumnFilter, { FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import InspeccionArmaForm, { aDatosInspeccion, faltaEnInspeccion, inspeccionInicial, type EstadoInspeccion } from './InspeccionArmaForm';
import { useScrollAlError } from './ArmaModales';
import { ETIQUETA_INSPECCION, haceCuanto, hoyEcuador, mensajeError } from './inventarioUi';

export interface ArmaParaInspeccion {
  id: number;
  serie: string;
  clase: ClaseArma;
  /** Dónde está: «Rastrillo» o el guardia y el puesto que la tienen. */
  tiene: string;
  /** Días desde la última inspección o mantenimiento; null = nunca. */
  dias: number | null;
  estado: EstadoMantenimiento;
}

/**
 * Registrar la misma inspección (seis puntos) en varias armas a la vez: se revisaron todas en el rastrillo o en una visita.
 * Las armas que ya vienen marcadas son las pendientes. Si alguna tiene novedad, se inspecciona aparte, una por una.
 */
export default function InspeccionLoteModal({
  armas,
  marcadas,
  titulo = 'Registrar inspección en varias armas',
  onClose,
  onSaved,
}: {
  armas: ArmaParaInspeccion[];
  /** Ids marcados al abrir (por defecto, las pendientes). */
  marcadas?: number[];
  titulo?: string;
  onClose: () => void;
  onSaved: (aviso: string) => void;
}) {
  const fechasMalas = useFechasInvalidas();
  const [sel, setSel] = useState<Set<number>>(() => new Set(marcadas ?? armas.filter((a) => a.estado === 'VENCIDO' || a.estado === 'SIN_REGISTRO').map((a) => a.id)));
  const [estado, setEstado] = useState<EstadoInspeccion>(inspeccionInicial());
  const [fecha, setFecha] = useState(hoyEcuador());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);

  // Las pendientes primero (nunca, vencida, por vencer), para no tener que buscarlas.
  const ordenadas = useMemo(() => {
    const peso: Record<EstadoMantenimiento, number> = { SIN_REGISTRO: 0, VENCIDO: 1, POR_VENCER: 2, AL_DIA: 3 };
    return [...armas].sort((x, y) => peso[x.estado] - peso[y.estado]);
  }, [armas]);
  const cf = useColumnFilters<ArmaParaInspeccion>(ordenadas, [
    { key: 'serie', etiqueta: 'Serie', tipo: 'texto', getValue: (a) => a.serie },
    { key: 'tiene', etiqueta: 'Dónde está', tipo: 'texto', getValue: (a) => a.tiene },
    {
      key: 'ultima', etiqueta: 'Última inspección', tipo: 'valores', orden: ['SIN_REGISTRO', 'VENCIDO', 'POR_VENCER', 'AL_DIA'],
      getValues: (a) => ({ valor: a.estado, etiqueta: ETIQUETA_INSPECCION[a.estado] }),
    },
  ]);
  const visibles = cf.filas;
  const marcadasVisibles = useMemo(() => visibles.filter((a) => sel.has(a.id)).length, [visibles, sel]);
  const alternar = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const todas = visibles.length > 0 && marcadasVisibles === visibles.length;
  const alternarTodas = () => setSel((s) => { const n = new Set(s); visibles.forEach((a) => (todas ? n.delete(a.id) : n.add(a.id))); return n; });

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (sel.size === 0) return setError('Marca al menos un arma.');
    if (!fecha) return setError('Elige la fecha de la inspección.');
    if (fecha > hoyEcuador()) return setError('La fecha de la inspección no puede ser futura.');
    const falta = faltaEnInspeccion(estado);
    if (falta) return setError(falta);
    setSaving(true);
    setError('');
    try {
      const r = await inspeccionarArmasLote([...sel], aDatosInspeccion(estado, 'REVISION', fecha));
      onSaved(`Inspección registrada en ${r.inspeccionadas} ${r.inspeccionadas === 1 ? 'arma' : 'armas'}.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar la inspección.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{titulo}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar} noValidate>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#4a5568' }}>
              Marca las armas que revisaste juntas (en el rastrillo o en una visita) y anota una sola vez el resultado: se guarda en cada una.
              Si alguna tuvo una novedad distinta, desmárcala e inspecciónala aparte.
            </p>
            <div className="tasks-table-wrapper" style={{ flexShrink: 0, maxHeight: 260, overflowY: 'auto' }}>
              <table className="tasks-table">
                <thead>
                  <tr>
                    <th style={{ width: 40 }}><input type="checkbox" checked={todas} onChange={alternarTodas} aria-label="Marcar todas las armas de la lista" /></th>
                    <th>Serie <ColumnFilter cf={cf} col="serie" orden={cf.ordenDe('serie')} /></th>
                    <th>Dónde está <ColumnFilter cf={cf} col="tiene" orden={cf.ordenDe('tiene')} /></th>
                    <th>Última inspección <ColumnFilter cf={cf} col="ultima" orden={cf.ordenDe('ultima')} /></th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.length === 0 && <FilaSinResultados columnas={4} mensaje="No hay armas que coincidan." />}
                  {visibles.map((a) => (
                    <tr key={a.id}>
                      <td><input type="checkbox" checked={sel.has(a.id)} onChange={() => alternar(a.id)} aria-label={`Marcar ${a.serie}`} /></td>
                      <td><span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{a.serie}</span><div style={{ fontSize: '0.75rem', color: '#718096' }}>{CLASE_ARMA_LABEL[a.clase]}</div></td>
                      <td style={{ fontSize: '0.85rem' }}>{a.tiene || '—'}</td>
                      <td style={{ fontSize: '0.85rem', color: a.estado === 'VENCIDO' || a.estado === 'SIN_REGISTRO' ? '#c53030' : undefined }}>{a.dias == null ? 'Nunca' : haceCuanto(a.dias)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{sel.size} {sel.size === 1 ? 'arma marcada' : 'armas marcadas'}</div>
            <InspeccionArmaForm value={estado} onChange={setEstado} fecha={fecha} onFecha={setFecha} />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || saving || sel.size === 0} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ClipboardCheck size={16} /> {saving ? 'Guardando...' : `Registrar inspección en ${sel.size} ${sel.size === 1 ? 'arma' : 'armas'}`}
            </button>
          </div>
        </form>
      </div>
    </div>
    </RegistroFechasContext.Provider>
  );
}
