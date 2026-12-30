import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import SelectPropio from './SelectPropio';
import FormModal from '../common/FormModal';
import DateInput from '../common/DateInput';
import { getNominaArchivo, type Pago } from '../../services/contabilidad.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { descargarBlob, nombreSeguro } from '../../utils/archivos';
import './rol-pago.css';

const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const primeroDeMes = () => `${hoyIso().slice(0, 8)}01`;
// Los pagos traen la fecha como instante; el día que cuenta es el de Ecuador (UTC-5), igual que en el servidor.
const diaEcuador = (iso: string) => new Date(new Date(iso).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);

/** El servidor responde los errores del archivo como JSON, pero con `responseType: 'blob'` llegan como Blob. */
async function mensajeDeError(err: any): Promise<string> {
  try {
    const texto = await err?.response?.data?.text?.();
    const j = texto ? JSON.parse(texto) : null;
    if (typeof j?.message === 'string') return j.message;
  } catch { /* se usa el mensaje general */ }
  return 'No se pudo generar el archivo. Inténtalo de nuevo.';
}

type Documento = 'resumen' | 'persona' | 'detalle' | 'cronologica';

/** Los cuatro contenidos; el PDF y el Excel de cada uno traen las mismas columnas, en el mismo orden. */
const CONTENIDOS: { clave: Documento; titulo: string; descripcion: string }[] = [
  { clave: 'resumen', titulo: 'Matriz de todo el personal', descripcion: 'Una fila por persona: viajes, subtotal, ajustes y neto.' },
  { clave: 'persona', titulo: 'Rol de pago de una persona', descripcion: 'Sus viajes, extras y descuentos, con firma de «Recibí conforme».' },
  { clave: 'detalle', titulo: 'Detalle de viajes', descripcion: 'Una fila por viaje y persona, de todo el personal.' },
  { clave: 'cronologica', titulo: 'Matriz cronológica', descripcion: 'Viaje por viaje, con una columna por persona.' },
];

/**
 * ¿El navegador puede mostrar un PDF dentro de la página? En Android no hay visor embebido y en iPhone/iPad solo se ve
 * la primera página: ahí no hay vista previa y los botones descargan directo.
 */
function puedeMostrarPdf(): boolean {
  const ua = navigator.userAgent || '';
  const movil = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const visor = (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled;
  return !movil && visor !== false && !window.matchMedia('(max-width: 700px)').matches;
}

const cancelada = (e: any) => e?.code === 'ERR_CANCELED' || e?.name === 'CanceledError' || e?.name === 'AbortError';

/**
 * Documentos de nómina (2026-12-30, Leidy: «la vista previa debería salir a la derecha, la hace el navegador»): a la
 * izquierda se elige qué, de qué fechas y de quién; a la derecha se ve el PDF real, que se vuelve a armar solo al
 * cambiar una opción. «Descargar PDF» guarda lo que se ve; «Descargar Excel» baja el mismo contenido en Excel.
 * En celular (sin visor de PDF) no hay vista previa: los botones descargan directo.
 */
export default function RolDePagoModal({ pagos, onClose }: { pagos: Pago[]; onClose: () => void }) {
  const [desde, setDesde] = useState(primeroDeMes());
  const [hasta, setHasta] = useState(hoyIso());
  const [documento, setDocumento] = useState<Documento>('resumen');
  const [cedula, setCedula] = useState('');
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState('');
  const conVista = useMemo(puedeMostrarPdf, []);
  // Los archivos respetan el filtro «Empresas» de la pantalla (lo añade el interceptor) y lo dicen en su cabecera.
  const { todas, ids, emisores } = useEmpresasContab();
  const empresasTexto = todas ? 'Todas las empresas' : `Empresas: ${ids.map((id) => emisores.find((e) => e.id === id)?.nombre).filter(Boolean).join(', ')}`;

  // Personas con pagos en el período. Se reconocen por la cédula y, quien no la tiene, por su nombre (clave «n:nombre»):
  // la misma regla de toda la contabilidad, así nadie queda sin rol de pago ni sale duplicado.
  const personas = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of pagos) {
      const clave = p.cedula || `n:${p.persona.trim().toLowerCase()}`;
      if (clave === 'n:') continue;
      const dia = diaEcuador(p.fecha);
      if ((desde && dia < desde) || (hasta && dia > hasta)) continue;
      if (!m.has(clave)) m.set(clave, p.persona);
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [pagos, desde, hasta]);

  /** Lo que falta para poder armar el documento, o '' si está todo. */
  const falta = !desde || !hasta
    ? 'Indica desde y hasta qué día.'
    : desde > hasta
      ? 'La fecha de inicio no puede ser posterior a la de fin.'
      : documento === 'persona' && !cedula
        ? 'Elige la persona del rol de pago para ver su documento.'
        : '';
  const deUna = documento === 'persona';
  const params = {
    fechaInicio: desde, fechaFin: hasta, documento,
    cedula: deUna && !cedula.startsWith('n:') ? cedula : undefined,
    persona: deUna && cedula.startsWith('n:') ? cedula.slice(2) : undefined,
  };
  // Identifica lo que se pide (incluido el filtro de empresas): si cambia, la vista previa ya no sirve.
  const clave = JSON.stringify({ ...params, empresas: todas ? 'todas' : ids.join(',') });
  const nombreBase = () => {
    const base = deUna
      ? `rol_pago_${nombreSeguro(personas.find(([c]) => c === cedula)?.[1] ?? cedula)}`
      : documento === 'resumen' ? 'matriz_personal' : documento === 'detalle' ? 'detalle_viajes' : 'matriz_cronologica';
    return `${base}_${desde}_${hasta}`;
  };

  // ── Vista previa: se vuelve a pedir 600 ms después del último cambio, cancelando la anterior. Mientras carga se
  // sigue viendo el PDF de antes; las URL de los PDF viejos se liberan.
  const [vista, setVista] = useState<{ url: string; blob: Blob; clave: string } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [aviso, setAviso] = useState('');
  const urlActual = useRef<string | null>(null);
  const ponerVista = (v: { url: string; blob: Blob; clave: string } | null) => {
    if (urlActual.current) URL.revokeObjectURL(urlActual.current);
    urlActual.current = v?.url ?? null;
    setVista(v);
  };
  useEffect(() => () => { if (urlActual.current) URL.revokeObjectURL(urlActual.current); }, []);
  useEffect(() => {
    if (!conVista) return;
    if (falta) {
      setAviso(falta);
      setCargando(false);
      return;
    }
    const ctrl = new AbortController();
    setCargando(true);
    const espera = window.setTimeout(() => {
      getNominaArchivo('pdf', params, ctrl.signal)
        .then((blob) => {
          ponerVista({ url: URL.createObjectURL(blob), blob, clave });
          setAviso('');
        })
        .catch(async (e) => {
          if (cancelada(e)) return;
          ponerVista(null);
          setAviso(await mensajeDeError(e));
        })
        .finally(() => { if (!ctrl.signal.aborted) setCargando(false); });
    }, 600);
    return () => { window.clearTimeout(espera); ctrl.abort(); };
    // `params` sale de las mismas opciones que `clave`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conVista, clave, falta]);

  async function descargar(formato: 'pdf' | 'excel') {
    setError('');
    if (falta) { setError(falta); return; }
    const nombre = `${nombreBase()}.${formato === 'excel' ? 'xlsx' : 'pdf'}`;
    // El PDF que ya se ve se guarda tal cual, sin pedirlo otra vez.
    if (formato === 'pdf' && vista?.clave === clave) { descargarBlob(vista.blob, nombre); return; }
    setBajando(true);
    try {
      descargarBlob(await getNominaArchivo(formato, params), nombre);
    } catch (e) {
      setError(await mensajeDeError(e));
    } finally {
      setBajando(false);
    }
  }

  const opciones = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
      <div className="form-row" style={{ margin: 0 }}>
        <div className="form-group" style={{ margin: 0 }}>
          <label>Desde *</label>
          <DateInput value={desde} onChange={setDesde} required />
        </div>
        <div className="form-group" style={{ margin: 0 }}>
          <label>Hasta *</label>
          <DateInput value={hasta} onChange={setHasta} required />
        </div>
      </div>
      <div className="form-group" style={{ margin: 0 }}>
        <label>¿Qué necesitas? *</label>
        <div style={{ display: 'grid', gap: 6 }}>
          {CONTENIDOS.map((c) => (
            <label
              key={c.clave}
              style={{
                display: 'flex', gap: 10, alignItems: 'flex-start', padding: '7px 10px', cursor: 'pointer', margin: 0,
                border: `1px solid ${documento === c.clave ? '#100F31' : '#e2e8f0'}`, borderRadius: 10,
                background: documento === c.clave ? '#f8fafc' : '#fff',
              }}
            >
              <input type="radio" name="documento-nomina" checked={documento === c.clave} onChange={() => setDocumento(c.clave)} style={{ marginTop: 2 }} />
              <span>
                <span style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem' }}>{c.titulo}</span>
                <span style={{ display: 'block', fontSize: '0.75rem', color: '#718096', fontWeight: 400 }}>{c.descripcion}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      {documento === 'persona' && (
        <div className="form-group" style={{ margin: 0 }}>
          <label>Persona *</label>
          <SelectPropio value={cedula} onChange={(e) => setCedula(e.target.value)}>
            <option value="">— Elegir persona —</option>
            {personas.map(([c, nombre]) => <option key={c} value={c}>{c.startsWith('n:') ? `${nombre} (sin cédula)` : `${nombre} (${c})`}</option>)}
          </SelectPropio>
          {personas.length === 0 && (
            <p style={{ fontSize: '0.78rem', color: '#718096', margin: '4px 0 0' }}>No hay pagos en ese período.</p>
          )}
        </div>
      )}

      <p style={{ margin: 0, fontSize: '0.75rem', color: '#718096' }}>
        <strong>{empresasTexto}.</strong> Para cambiarlo, usa el filtro «Empresas» de la pantalla. Solo cuentan los viajes que llegaron.
      </p>
    </div>
  );

  // Alto del área de trabajo: lo que deja la ventana (90 % de la pantalla) sin el título ni la barra de botones.
  const alto = 'max(360px, calc(90vh - 190px))';

  return (
    <FormModal avisarAlDescartar cancelarALaIzquierda className="rol-pago-modal"
      title="Rol de pago y matriz"
      onClose={onClose}
      onSubmit={() => descargar('pdf')}
      submitLabel="Descargar PDF"
      saving={bajando}
      error={error}
      ancho={conVista ? 1380 : 560}
      resumen={(
        <button type="button" className="btn-secondary" onClick={() => descargar('excel')} disabled={bajando}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Download size={15} /> Descargar Excel
        </button>
      )}
    >
      {!conVista ? opciones : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 340px) minmax(0, 1fr)', gap: 18, height: alto }}>
          <div style={{ overflowY: 'auto', paddingRight: 4 }}>{opciones}</div>
          <div aria-live="polite" aria-busy={cargando}
            style={{ position: 'relative', border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden', background: '#f1f5f9', display: 'flex', minWidth: 0 }}>
            {aviso ? (
              <div style={{ margin: 'auto', maxWidth: 380, padding: 24, textAlign: 'center', color: '#4a5568', fontSize: '0.9rem' }}>{aviso}</div>
            ) : vista ? (
              <iframe key={vista.url} className="file-preview-frame" src={`${vista.url}#view=FitH`} title={`Vista previa: ${CONTENIDOS.find((c) => c.clave === documento)?.titulo}`} />
            ) : (
              <div style={{ margin: 'auto', color: '#718096', fontSize: '0.9rem' }}>Preparando la vista previa…</div>
            )}
            {cargando && (vista || aviso) && (
              <span style={{ position: 'absolute', top: 10, right: 10, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: 'rgba(16, 15, 49, 0.85)', color: '#fff', fontSize: '0.75rem' }}>
                <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Actualizando…
              </span>
            )}
          </div>
        </div>
      )}
    </FormModal>
  );
}
