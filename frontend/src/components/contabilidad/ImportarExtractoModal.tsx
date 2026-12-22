import { useMemo, useState } from 'react';
import ArchivoInput from './ArchivoInput';
import SelectPropio from './SelectPropio';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import FormModal from '../common/FormModal';
import CampoEmpresa from './CampoEmpresa';
import {
  importarExtracto, importarExtractoRevisado, leerExtractoConIA, vistaPreviaExtracto,
  type ImportarExtractoResultado, type MapeoExtracto, type ModoMonto, type VistaPreviaExtracto,
} from '../../services/contabilidad.service';
import { mensajeDe, plural } from '../../utils/facturacion';

interface FilaIA { id: number; fecha: string; descripcion: string; referencia: string; tipo: 'CREDITO' | 'DEBITO'; monto: string }
const esTabla = (f: File) => /\.(xlsx|csv)$/i.test(f.name);
const esLeibleConIA = (f: File) => /\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(f.name) || f.type === 'application/pdf' || f.type.startsWith('image/');
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const dinero = (n: number) => n.toLocaleString('es-EC', { style: 'currency', currency: 'USD' });
const letra = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `${String.fromCharCode(64 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);

/**
 * Importar el estado de cuenta, en dos pasos dentro de la misma ventana. Excel o CSV: se ven las primeras filas y se indica qué
 * columna es cada dato (el sistema sugiere el mapeo; camino rápido). PDF o foto: la IA lee los movimientos y se muestran en una tabla
 * EDITABLE para corregir o quitar filas; nada se guarda hasta confirmar. Importar solo guarda los movimientos del banco; no toca ningún cobro ni pago.
 */
export default function ImportarExtractoModal({ onClose, onImportado }: { onClose: () => void; onImportado: (extractoId: number) => void }) {
  // Cada estado de cuenta es de UNA empresa (su cuenta bancaria): solo se concilia con cobros y pagos de esa empresa.
  const [emisorId, setEmisorId] = useState<number | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<VistaPreviaExtracto | null>(null);
  const [mapeo, setMapeo] = useState<MapeoExtracto | null>(null);
  const [banco, setBanco] = useState('');
  const [cuenta, setCuenta] = useState('');
  const [leyendo, setLeyendo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [filasIA, setFilasIA] = useState<FilaIA[] | null>(null);
  const [descartadas, setDescartadas] = useState(0);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState<ImportarExtractoResultado | null>(null);

  async function elegir(f: File | null) {
    setArchivo(f);
    setPrevia(null);
    setMapeo(null);
    setFilasIA(null);
    setDescartadas(0);
    setError('');
    if (!f) return;
    if (!esTabla(f) && !esLeibleConIA(f)) {
      setError('Ese tipo de archivo no se puede leer. Sube un PDF, una foto o captura (JPG, PNG), un Excel (.xlsx) o un CSV.');
      return;
    }
    setLeyendo(true);
    try {
      if (!esTabla(f)) {
        const l = await leerExtractoConIA(f);
        setFilasIA(l.movimientos.map((m, i) => ({ id: i + 1, fecha: m.fecha, descripcion: m.descripcion, referencia: m.referencia, tipo: m.monto < 0 ? 'DEBITO' : 'CREDITO', monto: String(Math.abs(m.monto)) })));
        setDescartadas(l.descartadas);
        if (l.banco) setBanco(l.banco);
        if (l.cuenta) setCuenta(l.cuenta);
        return;
      }
      const p = await vistaPreviaExtracto(f);
      setPrevia(p);
      setMapeo(p.mapeoSugerido);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo leer el archivo. Sube un PDF, una foto nítida, un Excel (.xlsx) o un CSV del banco.'));
    } finally {
      setLeyendo(false);
    }
  }

  const opcionesColumna = useMemo(() => {
    if (!previa || !mapeo) return [];
    const titulos = previa.filas[mapeo.filaEncabezado - 1] ?? [];
    return Array.from({ length: previa.columnas }, (_, i) => ({ valor: i, texto: `${letra(i)}${titulos[i] ? ` · ${titulos[i].slice(0, 28)}` : ''}` }));
  }, [previa, mapeo]);

  const set = <K extends keyof MapeoExtracto>(k: K, v: MapeoExtracto[K]) => setMapeo((m) => (m ? { ...m, [k]: v } : m));

  const setFila = (id: number, cambios: Partial<FilaIA>) => setFilasIA((fs) => (fs ? fs.map((f) => (f.id === id ? { ...f, ...cambios } : f)) : fs));
  const filaIncompleta = (f: FilaIA) => !/^\d{4}-\d{2}-\d{2}$/.test(f.fecha) || !(Number(f.monto) > 0);
  const incompletas = filasIA ? filasIA.filter(filaIncompleta).length : 0;
  const totales = useMemo(() => {
    let entro = 0;
    let salio = 0;
    for (const f of filasIA ?? []) { const m = Number(f.monto); if (!(m > 0)) continue; if (f.tipo === 'CREDITO') entro += m; else salio += m; }
    return { entro: r2(entro), salio: r2(salio) };
  }, [filasIA]);

  async function importarIA() {
    if (!archivo || !filasIA) return;
    setError('');
    setImportando(true);
    try {
      setResultado(await importarExtractoRevisado({
        emisorId,
        movimientos: filasIA.map((f) => ({ fecha: f.fecha, descripcion: f.descripcion.trim(), referencia: f.referencia.trim(), monto: f.tipo === 'DEBITO' ? -Math.abs(Number(f.monto)) : Math.abs(Number(f.monto)) })),
        nombre: archivo.name, banco: banco.trim(), cuenta: cuenta.trim(),
      }));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo importar. Revisa las filas e inténtalo de nuevo.'));
    } finally {
      setImportando(false);
    }
  }

  async function importar() {
    if (!emisorId) { setError('Elige la empresa a la que pertenece este estado de cuenta.'); return; }
    if (filasIA) { await importarIA(); return; }
    if (!archivo || !mapeo) return;
    setError('');
    if (mapeo.modo === 'DEBITO_CREDITO' && (mapeo.debito < 0 || mapeo.credito < 0)) { setError('Elige la columna de débitos y la de créditos.'); return; }
    if (mapeo.modo !== 'DEBITO_CREDITO' && mapeo.monto < 0) { setError('Elige la columna del monto.'); return; }
    if (mapeo.modo === 'MONTO_TIPO' && mapeo.tipo < 0) { setError('Elige la columna que indica si es débito o crédito.'); return; }
    setImportando(true);
    try {
      setResultado(await importarExtracto(archivo, mapeo, { emisorId, banco: banco.trim(), cuenta: cuenta.trim() }));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo importar el archivo. Revisa el mapeo de columnas e inténtalo de nuevo.'));
    } finally {
      setImportando(false);
    }
  }

  if (resultado) {
    return (
      <div className="modal-overlay" onClick={() => onImportado(resultado.extractoId)}>
        <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header"><h3>Estado de cuenta importado</h3></div>
          <div className="modal-body">
            <p style={{ margin: 0, fontWeight: 700, color: '#2f855a' }}>{resultado.importados} {plural(resultado.importados, 'movimiento')} {plural(resultado.importados, 'importado')}.</p>
            {resultado.yaExistian > 0 && <p style={{ margin: 0, fontSize: 13 }}>{resultado.yaExistian} ya estaban de una importación anterior y se omitieron.</p>}
            {resultado.ignoradas > 0 && (
              <p style={{ margin: 0, fontSize: 13, color: '#718096' }}>
                {resultado.ignoradas} {plural(resultado.ignoradas, 'fila')} no se tomaron (títulos, totales o filas sin monto), por ejemplo la fila {resultado.ejemplosIgnoradas.map((x) => x.fila).join(', ')}.
              </p>
            )}
            <p style={{ margin: 0, fontSize: 13, color: '#718096' }}>Ahora se proponen las coincidencias con tus cobros y pagos. Nada se confirma solo.</p>
          </div>
          <div className="modal-actions"><button type="button" className="auth-btn" onClick={() => onImportado(resultado.extractoId)}>Ver coincidencias</button></div>
        </div>
      </div>
    );
  }

  return (
    <FormModal avisarAlDescartar
      title="Importar estado de cuenta"
      descripcion="Sube el movimiento del banco: PDF o foto (la IA lo lee y tú lo revisas) o Excel/CSV (indicas qué columna es cada dato). Nada se guarda hasta que confirmes; no se cambia ningún cobro ni pago."
      onClose={onClose}
      onSubmit={importar}
      submitLabel={filasIA ? `Importar ${filasIA.length} ${plural(filasIA.length, 'movimiento')}` : 'Importar movimientos'}
      saving={importando}
      error={error}
      tamano="lg"
      faltan={[
        ...(emisorId ? [] : [{ id: 'ex-empresa', etiqueta: 'Empresa' }]),
        ...(filasIA
          ? (filasIA.length === 0 ? [{ id: 'ex-ia-tabla', etiqueta: 'Dejar al menos un movimiento' }] : incompletas > 0 ? [{ id: 'ex-ia-tabla', etiqueta: `${incompletas} ${plural(incompletas, 'fila')} sin fecha o sin monto`, tipo: 'revisar' as const }] : [])
          : !previa ? [{ id: 'ex-archivo', etiqueta: 'Elegir el archivo' }] : []),
      ]}
    >
      <div id="ex-empresa">
        <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa" disabled={importando}
          ayuda="El estado de cuenta se concilia solo con los cobros y pagos de esta empresa." />
      </div>
      <div className="form-group">
        <label htmlFor="ex-archivo">Archivo del banco *</label>
        <ArchivoInput id="ex-archivo" accept=".xlsx,.csv,text/csv,.pdf,application/pdf,image/*" onChange={(f) => elegir(f)} disabled={importando} />
        {leyendo && <p style={{ fontSize: 12.5, color: '#718096', margin: '4px 0 0' }}>{archivo && !esTabla(archivo) ? 'La IA está leyendo el estado de cuenta, puede tardar hasta un minuto...' : 'Leyendo el archivo...'}</p>}
      </div>

      {filasIA && (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#f5f0ff', border: '1px solid #e1d5f7', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#4a3a7a' }}>
            <Sparkles size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              La IA leyó <strong>{filasIA.length} {plural(filasIA.length, 'movimiento')}</strong>. Compara las cifras con tu estado de cuenta: corrige lo que esté mal, quita lo que sobre o agrega lo que falte. Hasta que confirmes, no se guarda nada.
              {descartadas > 0 && <> {descartadas} {plural(descartadas, 'línea')} no se pudieron usar y no aparecen.</>}
            </span>
          </div>
          <div className="tasks-table-wrapper" id="ex-ia-tabla" style={{ maxHeight: 'max(220px, calc(100vh - 430px))', overflow: 'auto' }}>
            <table className="tasks-table tabla-compacta">
              <thead>
                <tr><th style={{ width: 130 }}>Fecha</th><th>Descripción</th><th style={{ width: 120 }}>Referencia</th><th style={{ width: 110 }}>Tipo</th><th style={{ width: 110, textAlign: 'right' }}>Monto</th><th style={{ width: 36 }}><span className="visually-hidden">Quitar</span></th></tr>
              </thead>
              <tbody>
                {filasIA.map((f) => {
                  const mal = filaIncompleta(f);
                  const campo = { width: '100%', height: 32, padding: '4px 8px', fontSize: 13, boxSizing: 'border-box' as const };
                  return (
                    <tr key={f.id} style={mal ? { background: '#fff5f5' } : undefined}>
                      <td><input type="date" value={f.fecha} onChange={(e) => setFila(f.id, { fecha: e.target.value })} style={{ ...campo, ...(!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha) ? { borderColor: '#e53e3e' } : {}) }} aria-label="Fecha del movimiento" /></td>
                      <td><input value={f.descripcion} onChange={(e) => setFila(f.id, { descripcion: e.target.value })} maxLength={300} style={campo} aria-label="Descripción" /></td>
                      <td><input value={f.referencia} onChange={(e) => setFila(f.id, { referencia: e.target.value })} maxLength={80} style={{ ...campo, fontFamily: 'monospace' }} aria-label="Referencia" /></td>
                      <td>
                        <SelectPropio value={f.tipo} onChange={(e) => setFila(f.id, { tipo: e.target.value as FilaIA['tipo'] })} style={{ ...campo, color: f.tipo === 'CREDITO' ? '#2f855a' : '#c53030', fontWeight: 600 }} aria-label="Tipo de movimiento">
                          <option value="CREDITO">Entró</option>
                          <option value="DEBITO">Salió</option>
                        </SelectPropio>
                      </td>
                      <td><input type="number" min={0} step="0.01" value={f.monto} onChange={(e) => setFila(f.id, { monto: e.target.value })} style={{ ...campo, textAlign: 'right', fontFamily: 'monospace', ...(!(Number(f.monto) > 0) ? { borderColor: '#e53e3e' } : {}) }} aria-label="Monto" /></td>
                      <td><button type="button" className="icon-btn" onClick={() => setFilasIA((fs) => (fs ? fs.filter((x) => x.id !== f.id) : fs))} title="Quitar esta fila" aria-label="Quitar esta fila"><Trash2 size={15} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
            <button type="button" className="btn-secondary" onClick={() => setFilasIA((fs) => (fs ? [...fs, { id: Math.max(0, ...fs.map((x) => x.id)) + 1, fecha: '', descripcion: '', referencia: '', tipo: 'CREDITO', monto: '' }] : fs))} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Plus size={14} /> Agregar fila
            </button>
            <span>Entró <strong style={{ color: '#2f855a' }}>{dinero(totales.entro)}</strong> · Salió <strong style={{ color: '#c53030' }}>{dinero(totales.salio)}</strong></span>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="ex-banco">Banco (opcional)</label>
              <input id="ex-banco" value={banco} onChange={(e) => setBanco(e.target.value)} maxLength={100} placeholder="Ej: Banco Pichincha" />
            </div>
            <div className="form-group">
              <label htmlFor="ex-cuenta">Cuenta (opcional)</label>
              <input id="ex-cuenta" value={cuenta} onChange={(e) => setCuenta(e.target.value)} maxLength={60} placeholder="Ej: Corriente 2200…" />
            </div>
          </div>
        </>
      )}

      {previa && mapeo && (
        <>
          <p style={{ margin: 0, fontSize: 13, color: '#4a5568' }}>
            Se leyeron {previa.totalFilas} filas. Esto es lo que se ve al inicio; revisa que las columnas elegidas abajo sean las correctas.
          </p>
          <div className="tasks-table-wrapper" style={{ maxHeight: 230, overflow: 'auto' }}>
            <table className="tasks-table tabla-compacta">
              <thead>
                <tr>
                  <th style={{ width: 40 }}>Fila</th>
                  {Array.from({ length: previa.columnas }, (_, i) => <th key={i}>{letra(i)}</th>)}
                </tr>
              </thead>
              <tbody>
                {previa.filas.map((f, r) => (
                  <tr key={r} style={r + 1 === mapeo.filaEncabezado ? { background: '#ebf8ff', fontWeight: 700 } : r + 1 < mapeo.filaEncabezado ? { opacity: 0.55 } : undefined}>
                    <td>{r + 1}</td>
                    {f.map((c, i) => <td key={i}><span className="truncate" title={c}>{c}</span></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="ex-fila">Fila de los títulos</label>
              <input id="ex-fila" type="number" min={0} max={200} value={mapeo.filaEncabezado} onChange={(e) => set('filaEncabezado', Math.max(0, Number(e.target.value) || 0))} />
              <p style={{ fontSize: 12, color: '#718096', margin: '4px 0 0' }}>Los movimientos empiezan en la fila siguiente. 0 si no hay títulos.</p>
            </div>
            <div className="form-group">
              <label htmlFor="ex-fecha">Fecha *</label>
              <SelectPropio id="ex-fecha" value={mapeo.fecha} onChange={(e) => set('fecha', Number(e.target.value))}>
                {opcionesColumna.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
              </SelectPropio>
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="ex-desc">Descripción *</label>
              <SelectPropio id="ex-desc" value={mapeo.descripcion} onChange={(e) => set('descripcion', Number(e.target.value))}>
                {opcionesColumna.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
              </SelectPropio>
            </div>
            <div className="form-group">
              <label htmlFor="ex-ref">Referencia o n.º de documento</label>
              <SelectPropio id="ex-ref" value={mapeo.referencia} onChange={(e) => set('referencia', Number(e.target.value))}>
                <option value={-1}>No tiene</option>
                {opcionesColumna.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
              </SelectPropio>
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="ex-modo">El monto viene en *</label>
              <SelectPropio id="ex-modo" value={mapeo.modo} onChange={(e) => set('modo', e.target.value as ModoMonto)}>
                <option value="MONTO">Una columna con signo (los retiros en negativo)</option>
                <option value="DEBITO_CREDITO">Dos columnas: débito y crédito</option>
                <option value="MONTO_TIPO">Una columna de monto y otra que dice débito o crédito</option>
              </SelectPropio>
            </div>
            {mapeo.modo !== 'DEBITO_CREDITO' ? (
              <div className="form-group">
                <label htmlFor="ex-monto">Columna del monto *</label>
                <SelectPropio id="ex-monto" value={mapeo.monto} onChange={(e) => set('monto', Number(e.target.value))}>
                  <option value={-1}>Elegir…</option>
                  {opcionesColumna.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                </SelectPropio>
              </div>
            ) : (
              <div className="form-group" />
            )}
          </div>
          {mapeo.modo === 'DEBITO_CREDITO' && (
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="ex-deb">Columna de débitos (sale dinero) *</label>
                <SelectPropio id="ex-deb" value={mapeo.debito} onChange={(e) => set('debito', Number(e.target.value))}>
                  <option value={-1}>Elegir…</option>
                  {opcionesColumna.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                </SelectPropio>
              </div>
              <div className="form-group">
                <label htmlFor="ex-cre">Columna de créditos (entra dinero) *</label>
                <SelectPropio id="ex-cre" value={mapeo.credito} onChange={(e) => set('credito', Number(e.target.value))}>
                  <option value={-1}>Elegir…</option>
                  {opcionesColumna.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                </SelectPropio>
              </div>
            </div>
          )}
          {mapeo.modo === 'MONTO_TIPO' && (
            <div className="form-group">
              <label htmlFor="ex-tipo">Columna que dice débito o crédito *</label>
              <SelectPropio id="ex-tipo" value={mapeo.tipo} onChange={(e) => set('tipo', Number(e.target.value))}>
                <option value={-1}>Elegir…</option>
                {opcionesColumna.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
              </SelectPropio>
            </div>
          )}
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="ex-banco">Banco (opcional)</label>
              <input id="ex-banco" value={banco} onChange={(e) => setBanco(e.target.value)} maxLength={100} placeholder="Ej: Banco Pichincha" />
            </div>
            <div className="form-group">
              <label htmlFor="ex-cuenta">Cuenta (opcional)</label>
              <input id="ex-cuenta" value={cuenta} onChange={(e) => setCuenta(e.target.value)} maxLength={60} placeholder="Ej: Corriente 2200…" />
            </div>
          </div>
        </>
      )}
    </FormModal>
  );
}
