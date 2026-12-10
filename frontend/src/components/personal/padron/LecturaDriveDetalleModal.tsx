import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import PageTabs from '../../common/PageTabs';
import { getDetalleLecturaDrive, type DetalleLecturaDrive, type EstadoLecturaDrive } from '../../../services/padron.service';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import { fechaHoraCorta } from './fechas';
import LecturaDriveInconsistencias from './LecturaDriveInconsistencias';
import { LecturaDriveTablaConCarpeta, LecturaDriveTablaSinCarpeta } from './LecturaDriveTablas';

type Pestana = 'resumen' | 'con' | 'sin' | 'inconsistencias';

function Tarjeta({ valor, etiqueta, tono }: { valor: number; etiqueta: string; tono?: 'verde' | 'ambar' | 'rojo' }) {
  const color = tono === 'verde' ? '#276749' : tono === 'ambar' ? '#975a16' : tono === 'rojo' ? '#9b2c2c' : 'var(--azul-oscuro)';
  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px', background: '#fff' }}>
      <div style={{ fontSize: '1.4rem', fontWeight: 800, color, lineHeight: 1.1 }}>{valor}</div>
      <div style={{ fontSize: '0.76rem', color: '#718096', marginTop: 2 }}>{etiqueta}</div>
    </div>
  );
}

function PestanaResumen({ d, lectura }: { d: DetalleLecturaDrive; lectura: EstadoLecturaDrive }) {
  const r = d.resumen;
  const faltantes = Object.entries(r.faltantesPorTipo ?? {}).filter(([, n]) => n > 0);
  const subtitulo = { margin: '0 0 6px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' } as const;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
        <Tarjeta valor={r.personasActivas} etiqueta="Personal de seguridad activo" />
        <Tarjeta valor={r.conCarpeta} etiqueta="Con carpeta" tono="verde" />
        <Tarjeta valor={r.sinCarpeta} etiqueta="Sin carpeta" tono={r.sinCarpeta > 0 ? 'ambar' : undefined} />
        <Tarjeta valor={r.todoBien} etiqueta="Con carpeta y todo en orden" tono="verde" />
        <Tarjeta valor={r.conProblemas} etiqueta="Con carpeta y con problemas" tono={r.conProblemas > 0 ? 'ambar' : undefined} />
        <Tarjeta valor={r.carpetasEnDrive} etiqueta="Carpetas en Drive" />
        <Tarjeta valor={r.huerfanas} etiqueta="Carpetas sin persona" tono={r.huerfanas > 0 ? 'ambar' : undefined} />
        <Tarjeta valor={r.duplicadas} etiqueta="Personas con carpeta duplicada" tono={r.duplicadas > 0 ? 'rojo' : undefined} />
        <Tarjeta valor={r.ambiguas} etiqueta="Carpetas ambiguas" tono={r.ambiguas > 0 ? 'ambar' : undefined} />
      </div>

      <div>
        <p style={subtitulo}>Documentos clave que faltan (personas con carpeta)</p>
        {faltantes.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>No falta ninguno.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.82rem', color: '#4a5568', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {faltantes.map(([tipo, n]) => <li key={tipo}>{tipo}: {n} {n === 1 ? 'persona' : 'personas'}</li>)}
          </ul>
        )}
      </div>

      <p style={{ margin: 0, fontSize: '0.82rem', color: '#4a5568', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px' }}>
        <strong>Personal administrativo:</strong> {r.administrativos.conCarpeta} con carpeta · {r.administrativos.sinCarpeta} sin carpeta (su listado está en Personal Administrativo).
      </p>

      <p style={{ margin: 0, fontSize: '0.76rem', color: '#718096' }}>
        {lectura.completa ? 'Se leyeron todas las carpetas.' : 'Solo se leyeron las carpetas modificadas desde la lectura anterior.'}
        {' '}Consultas a Drive: {lectura.llamadasDrive}.
        {(lectura.carpetasConError ?? 0) > 0 && <> {lectura.carpetasConError} {lectura.carpetasConError === 1 ? 'carpeta no se pudo leer' : 'carpetas no se pudieron leer'}.</>}
        {(lectura.reintentos ?? 0) > 0 && <> Drive pidió esperar {lectura.reintentos} {lectura.reintentos === 1 ? 'vez' : 'veces'}; se reintentó solo.</>}
        {(lectura.tramos ?? 1) > 1 && <> La lectura se retomó tras un corte.</>}
        {' '}Todo esto es solo lectura: aquí no se cambia nada en Drive.
      </p>
    </div>
  );
}

/**
 * «Detalle de la última lectura de Drive»: quién tiene carpeta, quién no y qué está bien o mal. Pide el detalle al
 * servidor al abrirse (solo personal de seguridad activo) y es solo lectura.
 */
export function LecturaDriveDetalleModal({ lectura, onClose }: { lectura: EstadoLecturaDrive; onClose: () => void }) {
  const [detalle, setDetalle] = useState<DetalleLecturaDrive | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [pestana, setPestana] = useState<Pestana>('resumen');
  const errorRef = useRef<HTMLDivElement>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      setDetalle(await getDetalleLecturaDrive());
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo cargar el detalle de la lectura. Inténtalo de nuevo.'));
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  const r = detalle?.resumen;
  const problemasTotal = detalle
    ? detalle.conCarpeta.reduce((t, f) => t + f.problemas.length, 0) + detalle.huerfanas.length + detalle.ambiguas.length + detalle.duplicadas.length + detalle.sinAcceso.length
    : 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-xl" role="dialog" aria-modal="true" aria-label="Detalle de la última lectura de Drive" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Detalle de la última lectura de Drive</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ minHeight: 0 }}>
          <p style={{ margin: 0, fontSize: '0.84rem', color: '#4a5568' }}>
            Lectura del {fechaHoraCorta(detalle?.leidaEn ?? lectura.terminadaEn ?? lectura.iniciadaEn)} · solo personal de seguridad activo.
            {(detalle?.origen ?? lectura.origen) === 'SIMULADO' && <span className="status-badge" style={{ background: '#e9d8fd', color: '#6b46c1', marginLeft: 8, fontSize: '0.68rem' }}>Lectura simulada de prueba</span>}
          </p>

          {error && (
            <div ref={errorRef} role="alert" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#975a16', borderRadius: 8, padding: '10px 14px', fontSize: '0.84rem', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <AlertTriangle size={14} aria-hidden />
              <span>{error}</span>
              <button type="button" className="btn-secondary" onClick={cargar} disabled={cargando} style={{ padding: '2px 10px', fontSize: '0.75rem' }}>Reintentar</button>
            </div>
          )}
          {cargando && !detalle && <p role="status" style={{ margin: 0, fontSize: '0.85rem', color: '#718096' }}>Cargando…</p>}

          {detalle && r && (
            <>
              <PageTabs<Pestana>
                label="Detalle de la lectura de Drive"
                value={pestana}
                onChange={setPestana}
                tabs={[
                  { key: 'resumen', label: 'Resumen' },
                  { key: 'con', label: `Con carpeta (${detalle.conCarpeta.length})` },
                  { key: 'sin', label: `Sin carpeta (${detalle.sinCarpeta.length})` },
                  { key: 'inconsistencias', label: `Inconsistencias (${problemasTotal})` },
                ]}
              />
              <div style={{ marginTop: -8, minWidth: 0 }}>
                {pestana === 'resumen' && <PestanaResumen d={detalle} lectura={lectura} />}
                {pestana === 'con' && <LecturaDriveTablaConCarpeta filas={detalle.conCarpeta} />}
                {pestana === 'sin' && <LecturaDriveTablaSinCarpeta filas={detalle.sinCarpeta} />}
                {pestana === 'inconsistencias' && <LecturaDriveInconsistencias detalle={detalle} />}
              </div>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
