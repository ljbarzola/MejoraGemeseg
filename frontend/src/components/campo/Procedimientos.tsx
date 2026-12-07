import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Download, ExternalLink, FileText, Loader2, RefreshCw, X } from 'lucide-react';
import {
  bajarArchivoProcedimientoCampo, clasificarError, getProcedimientosCampo, guardarArchivosGuardados,
  guardarProcedimientos, leerArchivosGuardados, leerProcedimientosGuardados, urlArchivoProcedimiento,
} from '../../services/custodiaCampo.service';
import type { ProcedimientoCampo } from '../../types/procedimientos';
import { COLOR_VENCIMIENTO, estadoVencimiento, fechaDdMmAaaa } from '../../utils/procedimientos';
import { formatBytes } from '../../utils/formatoCampo';

const claveGuardado = (p: Pick<ProcedimientoCampo, 'id' | 'version'>) => `${p.id}:${p.version}`;

/** Pantalla completa «Procedimientos» del celular del custodio: lista y lectura de los documentos visibles para custodios. */
export default function Procedimientos({ onClose }: { onClose: () => void }) {
  const [lista, setLista] = useState<ProcedimientoCampo[] | null>(() => leerProcedimientosGuardados());
  const [cargando, setCargando] = useState(true);
  const [sinSenal, setSinSenal] = useState(false);
  const [error, setError] = useState('');
  const [abierto, setAbierto] = useState<ProcedimientoCampo | null>(null);
  const [guardados, setGuardados] = useState<Set<string>>(() => leerArchivosGuardados());
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  /**
   * Baja cada archivo UNA vez con señal: el service worker de /campo lo guarda y queda disponible sin ella. Solo se
   * marca como guardado si el service worker está activo (si no, la descarga no se queda en el celular).
   */
  const guardarParaSinSenal = useCallback(async (docs: ProcedimientoCampo[]) => {
    const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    const activo = !!sw?.controller;
    const conArchivo = docs.filter((d) => d.tieneArchivo);
    // Lo que ya no está vigente (archivado, ocultado, versión anterior) se borra del celular.
    if (activo) {
      sw!.controller!.postMessage({
        tipo: 'PROCEDIMIENTOS',
        mantener: conArchivo.map((d) => new URL(urlArchivoProcedimiento(d), window.location.href).href),
      });
    }
    const vigentes = new Set(conArchivo.map(claveGuardado));
    const ya = new Set(Array.from(leerArchivosGuardados()).filter((k) => vigentes.has(k)));
    if (activo) guardarArchivosGuardados(ya);
    if (vivo.current) setGuardados(new Set(ya));
    if (!activo) return;
    for (const d of conArchivo) {
      if (!vivo.current) return;
      if (ya.has(claveGuardado(d))) continue;
      try {
        await bajarArchivoProcedimientoCampo(d);
        ya.add(claveGuardado(d));
        guardarArchivosGuardados(ya);
        if (vivo.current) setGuardados(new Set(ya));
      } catch {
        // Sin señal o error del servidor: se intentará la próxima vez que se abra la lista.
      }
    }
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const docs = await getProcedimientosCampo();
      if (!vivo.current) return;
      guardarProcedimientos(docs);
      setLista(docs);
      setSinSenal(false);
      setCargando(false);
      void guardarParaSinSenal(docs);
    } catch (err) {
      if (!vivo.current) return;
      const c = clasificarError(err, 'No se pudieron cargar los documentos.');
      setCargando(false);
      if (c.clase === 'sin_red' || c.clase === 'reintentar') {
        setSinSenal(true);
        if (!leerProcedimientosGuardados()) setError('Sin señal. Abre esta pantalla una vez con señal para guardar los documentos.');
      } else {
        setError(c.mensaje);
      }
    }
  }, [guardarParaSinSenal]);
  useEffect(() => { void cargar(); }, [cargar]);

  const grupos = useMemo(() => {
    const m = new Map<string, ProcedimientoCampo[]>();
    for (const p of lista ?? []) m.set(p.categoria, [...(m.get(p.categoria) ?? []), p]);
    return Array.from(m.entries());
  }, [lista]);

  if (abierto) return <Documento p={abierto} guardado={guardados.has(claveGuardado(abierto))} onVolver={() => setAbierto(null)} onCerrar={onClose} />;

  return (
    <div className="cp-proc" role="dialog" aria-modal="true" aria-label="Procedimientos">
      <header className="cp-proc-cab">
        <h2>Procedimientos</h2>
        <button type="button" className="cp-icono-btn" onClick={() => { void cargar(); }} aria-label="Actualizar" disabled={cargando}><RefreshCw size={22} className={cargando ? 'cp-girar' : undefined} /></button>
        <button type="button" className="cp-icono-btn" onClick={onClose} aria-label="Cerrar"><X size={24} /></button>
      </header>
      <div className="cp-proc-cuerpo">
        {sinSenal && lista && <div className="cp-msg cp-msg--aviso">Sin señal: se muestra lo último que se guardó en este celular.</div>}
        {error && <div className="cp-msg cp-msg--error" role="alert">{error}</div>}
        {cargando && !lista && <div className="cp-centro"><Loader2 size={32} className="cp-girar" /></div>}
        {lista && lista.length === 0 && !cargando && (
          <div className="cp-card"><p className="cp-texto">No hay documentos para consultar por ahora.</p></div>
        )}
        {grupos.map(([categoria, docs]) => (
          <section key={categoria} className="cp-proc-grupo">
            <h3>{categoria}</h3>
            {docs.map((p) => {
              const venc = estadoVencimiento(p.venceEl);
              const color = COLOR_VENCIMIENTO[venc.nivel];
              return (
                <button key={p.id} type="button" className="cp-proc-item" onClick={() => setAbierto(p)}>
                  <FileText size={26} aria-hidden="true" />
                  <span className="cp-proc-item-texto">
                    <strong>{p.titulo}</strong>
                    {p.descripcion && <small>{p.descripcion}</small>}
                    <span className="cp-proc-item-pie">
                      {venc.nivel !== 'sin' && venc.nivel !== 'ok' && <em style={{ background: color.fondo, color: color.texto }}>{venc.texto}</em>}
                      {p.tieneArchivo && (guardados.has(claveGuardado(p))
                        ? <em className="cp-proc-ok"><CheckCircle2 size={14} aria-hidden="true" /> Sin señal: sí</em>
                        : <em className="cp-proc-no">Aún no guardado</em>)}
                    </span>
                  </span>
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}

/** Un documento a pantalla completa: el archivo (PDF o imagen) y, debajo, el texto si lo tiene. */
function Documento({ p, guardado, onVolver, onCerrar }: { p: ProcedimientoCampo; guardado: boolean; onVolver: () => void; onCerrar: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [tipo, setTipo] = useState('');
  const [cargando, setCargando] = useState(p.tieneArchivo);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!p.tieneArchivo) return;
    let url: string | null = null;
    let cancelado = false;
    setCargando(true);
    setError('');
    bajarArchivoProcedimientoCampo(p)
      .then((blob) => {
        if (cancelado) return;
        url = URL.createObjectURL(blob);
        setTipo(blob.type || p.archivoTipo || '');
        setSrc(url);
      })
      .catch((err) => {
        if (cancelado) return;
        const c = clasificarError(err, 'No se pudo abrir el documento.');
        setError(c.clase === 'sin_red'
          ? 'Sin señal y este documento aún no está guardado en el celular. Ábrelo una vez con señal.'
          : c.clase === 'reintentar' ? 'No se pudo abrir ahora. Inténtalo en un momento.' : c.mensaje);
      })
      .finally(() => { if (!cancelado) setCargando(false); });
    return () => {
      cancelado = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [p]);

  const esPdf = tipo === 'application/pdf';
  const venc = estadoVencimiento(p.venceEl);
  const color = COLOR_VENCIMIENTO[venc.nivel];
  const nombre = p.archivoNombre ?? 'documento';

  return (
    <div className="cp-proc" role="dialog" aria-modal="true" aria-label={p.titulo}>
      <header className="cp-proc-cab">
        <button type="button" className="cp-icono-btn" onClick={onVolver} aria-label="Volver a la lista"><ArrowLeft size={24} /></button>
        <h2>{p.titulo}</h2>
        <button type="button" className="cp-icono-btn" onClick={onCerrar} aria-label="Cerrar"><X size={24} /></button>
      </header>
      <div className="cp-proc-cuerpo">
        <div className="cp-card">
          <div className="cp-proc-meta">
            <span>{p.categoria}</span>
            {p.venceEl && <em style={{ background: color.fondo, color: color.texto }}>{venc.nivel === 'ok' ? `Vence el ${fechaDdMmAaaa(p.venceEl)}` : venc.texto}</em>}
            {p.tieneArchivo && guardado && <em className="cp-proc-ok"><CheckCircle2 size={14} aria-hidden="true" /> Disponible sin señal</em>}
          </div>
          {p.descripcion && <p className="cp-texto">{p.descripcion}</p>}
        </div>

        {p.tieneArchivo && (
          <div className="cp-card">
            {cargando && <div className="cp-centro" style={{ padding: 16 }}><Loader2 size={30} className="cp-girar" /></div>}
            {error && <div className="cp-msg cp-msg--error" role="alert">{error}</div>}
            {src && (
              <>
                {esPdf ? (
                  <>
                    <a className="cp-btn cp-btn--primario" href={src} target="_blank" rel="noopener noreferrer"><ExternalLink size={20} /> Abrir el PDF</a>
                    <iframe className="cp-proc-pdf" src={src} title={p.titulo} />
                    <p className="cp-texto" style={{ fontSize: '0.88rem' }}>Si no ves el documento aquí arriba, toca «Abrir el PDF».</p>
                  </>
                ) : (
                  <div className="cp-proc-img"><img src={src} alt={p.titulo} /></div>
                )}
                <a className="cp-btn cp-btn--suave" href={src} download={nombre}><Download size={20} /> Descargar{p.archivoTamano ? ` (${formatBytes(p.archivoTamano)})` : ''}</a>
              </>
            )}
          </div>
        )}

        {p.texto && <div className="cp-card cp-proc-texto">{p.texto}</div>}
      </div>
    </div>
  );
}
