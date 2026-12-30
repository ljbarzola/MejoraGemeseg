import { conUnidad } from '../../../utils/plural';
import { Fragment, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react';
import { importarHorarioExcel } from '../../../services/contratacion-publica.service';
import type { CPImportAjustes, CPImportGuardia, CPImportHorarioResultado } from '../../../types/contratacion-publica';

interface Props {
  horarioId: number;
  onClose: () => void;
  onImportado: () => void;
}

const MOTIVO: Record<CPImportGuardia['estado'], string> = {
  OK: '',
  NO_ASIGNADO: 'No está asignado a este puesto: elígelo en la lista o asígnalo en el contrato',
  SIN_TURNOS: 'Sin turnos dentro de las fechas del horario',
  REPETIDO: 'Aparece dos veces en el puesto; se usó la primera fila',
  EXCLUIDA: 'No se importa (desmarcada)',
};
const SIN_AJUSTES: CPImportAjustes = { excluir: [], guardias: {}, puestos: {} };
const campo = { padding: '4px 8px', border: '1px solid #cbd5e0', borderRadius: 7, fontSize: '0.8rem', maxWidth: 260, background: '#fff' } as const;

function fechaCorta(iso: string) {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

export default function ImportarExcelModal({ horarioId, onClose, onImportado }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [hoja, setHoja] = useState('');
  const [ajustes, setAjustes] = useState<CPImportAjustes>(SIN_AJUSTES);
  const turno = useRef(0);
  const [previa, setPrevia] = useState<CPImportHorarioResultado | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const mensaje = (err: any) => err?.response?.data?.message || 'No se pudo leer el archivo. Revisa que sea un Excel (.xlsx).';

  const leer = async (f: File, hojaElegida?: string, cambios: CPImportAjustes = SIN_AJUSTES) => {
    const n = ++turno.current;
    setCargando(true);
    setError('');
    setAjustes(cambios);
    try {
      const r = await importarHorarioExcel(horarioId, f, { hoja: hojaElegida, ajustes: cambios });
      if (n !== turno.current) return;
      setPrevia(r);
      setHoja(r.hoja);
    } catch (err: any) {
      if (n !== turno.current) return;
      setPrevia(null);
      setError(mensaje(err));
    } finally {
      if (n === turno.current) setCargando(false);
    }
  };

  /** Cada cambio vuelve a pedir la vista previa con lo elegido: lo que se ve es lo que se importa. */
  const cambiar = (cambios: CPImportAjustes) => { if (archivo && previa) void leer(archivo, previa.hoja, cambios); };
  const incluir = (filas: number[], si: boolean) => {
    const excluir = new Set(ajustes.excluir);
    for (const f of filas) { if (si) excluir.delete(f); else excluir.add(f); }
    cambiar({ ...ajustes, excluir: [...excluir] });
  };

  const alElegirArchivo = (f: File | undefined) => {
    if (!f) return;
    setArchivo(f);
    setPrevia(null);
    void leer(f);
  };

  const aplicar = async () => {
    if (!archivo || !previa) return;
    setCargando(true);
    setError('');
    try {
      await importarHorarioExcel(horarioId, archivo, { hoja: previa.hoja, aplicar: true, ajustes });
      onImportado();
    } catch (err: any) {
      setError(mensaje(err));
      setCargando(false);
    }
  };

  const puestosOk = previa?.puestos.filter((p) => p.puestoId !== null) ?? [];
  const personas = puestosOk.flatMap((p) => p.guardias);
  const marcables = personas.filter((g) => g.estado === 'OK' || g.estado === 'EXCLUIDA');
  const listas = personas.filter((g) => g.estado === 'OK').length;
  const omitidas = previa?.puestos.flatMap((p) => p.omitidas) ?? [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileSpreadsheet size={17} /> Importar horario desde Excel
          </h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="modal-body">
          <p style={{ fontSize: '0.85rem', color: '#4a5568', marginTop: 0 }}>
            Sube el Excel con un bloque por puesto (título, «Nombres y apellidos» y los días). Primero verás qué se importaría; nada se guarda hasta que pulses «Importar».
            Solo se cargan los guardias que ya están asignados al puesto, y se reemplazan los turnos de esas personas dentro de este horario.
          </p>

          <input ref={inputRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { alElegirArchivo(e.target.files?.[0]); e.target.value = ''; }} />
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '12px' }}>
            <button className="btn-secondary" disabled={cargando} onClick={() => inputRef.current?.click()}>
              <Upload size={16} /> {archivo ? 'Cambiar archivo' : 'Elegir archivo'}
            </button>
            {archivo && <span style={{ fontSize: '0.85rem' }}>{archivo.name}</span>}
            {previa && previa.hojas.length > 1 && (
              <label style={{ fontSize: '0.85rem', display: 'flex', gap: '6px', alignItems: 'center' }}>
                Hoja
                <select className="filter-select" value={hoja} disabled={cargando} onChange={(e) => archivo && leer(archivo, e.target.value)}>
                  {previa.hojas.map((h) => (
                    <option key={h.nombre} value={h.nombre}>{h.nombre} ({conUnidad(h.puestos, 'puesto', 'puestos')})</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {error && (
            <div ref={errorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '12px', fontSize: '0.85rem' }}>{error}</div>
          )}
          {cargando && !previa && <div className="loading-state">Leyendo el archivo...</div>}

          {previa && (
            <>
              <div style={{ fontSize: '0.85rem', marginBottom: '10px' }}>
                Fechas de este horario: <strong>{fechaCorta(previa.rango.inicio)}</strong> al <strong>{fechaCorta(previa.rango.fin)}</strong>.{' '}
                Se importarían <strong>{previa.totalCeldas}</strong> turnos en <strong>{puestosOk.length}</strong> puesto(s).
              </div>

              {previa.codigosDesconocidos.length > 0 && (
                <div style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#744210', borderRadius: '8px', padding: '10px 14px', marginBottom: '12px', fontSize: '0.85rem' }}>
                  <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><AlertTriangle size={15} /> Códigos de turno que el sistema no conoce</strong>
                  <div style={{ marginTop: '4px' }}>
                    {previa.codigosDesconocidos.map((c) => `${c.codigo} (${c.veces})`).join(' · ')}
                  </div>
                  <div style={{ marginTop: '4px' }}>Créalos en «Códigos de turno» (con su nombre y si es descanso) y vuelve a subir el archivo. Mientras tanto no se importa nada.</div>
                </div>
              )}
              {previa.avisos.filter((a) => !a.startsWith('Hay códigos')).map((a, i) => (
                <div key={i} style={{ fontSize: '0.82rem', color: '#744210', marginBottom: '6px', display: 'flex', gap: '6px' }}><AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />{a}</div>
              ))}

              <p style={{ margin: '10px 0 0', padding: '8px 12px', borderRadius: 10, background: '#eff6ff', color: '#12375f', fontSize: '0.84rem' }}>
                Desmarca a quien no quieras importar. Si un puesto o un guardia no coincidió, elígelo en la lista de su fila.
              </p>
              <div className="tasks-table-wrapper" style={{ maxHeight: '360px', overflow: 'auto', marginTop: '8px' }} data-tablas-vivas="off">
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th style={{ width: 36 }}>
                        <input type="checkbox" aria-label="Marcar o desmarcar todos" title="Marcar o desmarcar todos" disabled={cargando || marcables.length === 0}
                          checked={marcables.length > 0 && listas === marcables.length}
                          ref={(el) => { if (el) el.indeterminate = listas > 0 && listas < marcables.length; }}
                          onChange={() => incluir(marcables.map((g) => g.fila), listas !== marcables.length)} />
                      </th>
                      <th>Puesto en el Excel</th><th>En el sistema</th><th>Guardia en el Excel</th><th>Guardia en el sistema</th><th>Turnos</th><th>Observación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previa.puestos.map((p) => {
                      const delContrato = previa.puestosContrato.find((x) => x.id === p.puestoId);
                      const elegirPuesto = (
                        <select style={campo} disabled={cargando} value={p.puestoId ?? 0} aria-label={`Puesto del contrato para ${p.titulo}`}
                          onChange={(e) => cambiar({ ...ajustes, puestos: { ...ajustes.puestos, [p.bloque]: Number(e.target.value) } })}>
                          <option value={0}>No importar este puesto</option>
                          {previa.puestosContrato.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                        </select>
                      );
                      if (p.puestoId === null || p.guardias.length === 0) {
                        return (
                          <tr key={p.bloque}>
                            <td />
                            <td>{p.titulo}</td>
                            <td>{elegirPuesto}</td>
                            <td colSpan={4} style={{ color: '#718096', fontSize: '0.8rem' }}>{p.puestoId === null ? 'No se importa: elige a qué puesto corresponde' : 'Sin personas'}</td>
                          </tr>
                        );
                      }
                      return (
                        <Fragment key={p.bloque}>
                          {p.guardias.map((g, j) => (
                            <tr key={g.fila} style={{ opacity: g.estado === 'EXCLUIDA' ? 0.5 : 1 }}>
                              <td>
                                <input type="checkbox" checked={g.estado === 'OK'} disabled={cargando || (g.estado !== 'OK' && g.estado !== 'EXCLUIDA')}
                                  onChange={(e) => incluir([g.fila], e.target.checked)} aria-label={`Importar a ${g.nombre}`} />
                              </td>
                              <td>{j === 0 ? p.titulo : ''}</td>
                              <td>{j === 0 ? elegirPuesto : ''}</td>
                              <td title={`Fila ${g.fila}`}>{g.nombre}</td>
                              <td>
                                {g.estado === 'NO_ASIGNADO' || ajustes.guardias[g.fila] ? (
                                  <select style={campo} disabled={cargando} value={ajustes.guardias[g.fila] ?? ''} aria-label={`Guardia del puesto para ${g.nombre}`}
                                    onChange={(e) => cambiar({ ...ajustes, guardias: { ...ajustes.guardias, [g.fila]: e.target.value } })}>
                                    <option value="">Elegir guardia…</option>
                                    {delContrato?.guardias.map((x) => <option key={x.cedula} value={x.cedula}>{x.nombre}</option>)}
                                  </select>
                                ) : (g.guardiaNombre ?? '—')}
                              </td>
                              <td>{g.estado === 'OK' ? g.celdas : '—'}</td>
                              <td style={{ color: g.estado === 'OK' ? '#276749' : g.estado === 'EXCLUIDA' ? '#718096' : '#c53030', fontSize: '0.8rem' }}>
                                {g.estado === 'OK' ? 'Listo' : `Fila ${g.fila}: ${MOTIVO[g.estado]}`}
                              </td>
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {omitidas.length > 0 && (
                <p style={{ fontSize: '0.8rem', color: '#4a5568' }}>
                  No se tomaron como personas: {omitidas.map((o) => `«${o.texto}» (fila ${o.fila})`).join(', ')}.
                </p>
              )}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={cargando}>Cancelar</button>
          <button className="auth-btn" onClick={aplicar} disabled={cargando || !previa?.puedeAplicar}>
            <CheckCircle2 size={16} /> {cargando && previa ? 'Un momento...' : previa?.puedeAplicar ? `Importar ${previa.totalCeldas} turnos de ${listas} ${listas === 1 ? 'persona' : 'personas'}` : 'Importar'}
          </button>
        </div>
      </div>
    </div>
  );
}
