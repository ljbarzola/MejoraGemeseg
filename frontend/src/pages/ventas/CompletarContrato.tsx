import { RegistroFechasContext, useFechasInvalidas } from '../../components/common/fechasInvalidas';
import { AlertTriangle, CheckCircle2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { getPublicContractFill, submitPublicContractFill, procesarPublicContractFill, PublicContractFill } from '../../services/ventas.service';
import { api } from '../../services/auth.service';
import DateInput from '../../components/common/DateInput';
import './completarContrato.css';

// Página pública (sin sesión): el cliente llega por un enlace con un token y completa aquí las tablas que el
// vendedor marcó como «las llena el cliente». Arriba se le dice quién envía, qué documento es, los servicios,
// la vigencia y para qué se le pide la información. Al enviar, el servidor guarda y responde de inmediato; el
// documento se prepara y se manda a firma en un segundo paso (la página espera: «Preparando tu contrato…») y le
// llega por correo de SignWell. Si ese paso falla o cierra la página, el equipo lo termina desde la app.

const LOGO_GEMESEG_SOBRE_BLANCO = '/resources/logo-gemeseg-bgwhite.png';

function logoDe(e: PublicContractFill['empresa']): { src: string | null; enCaja: boolean } {
  if (/gemeseg/i.test(e.nombre)) return { src: LOGO_GEMESEG_SOBRE_BLANCO, enCaja: false };
  if (!e.logoUrl) return { src: null, enCaja: false };
  const src = e.logoUrl.startsWith('/uploads/') ? `${api.defaults.baseURL}${e.logoUrl}` : e.logoUrl;
  return { src, enCaja: true };
}

export default function CompletarContrato() {
  const fechasMalas = useFechasInvalidas();
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicContractFill | null>(null);
  const [values, setValues] = useState<Record<string, Record<string, string>[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 'listo' = ya salió a firma; 'pendiente' = recibimos todo pero el equipo termina el envío; 'ya' = ya lo había enviado.
  const [done, setDone] = useState<null | 'listo' | 'pendiente' | 'ya'>(null);
  const [preparando, setPreparando] = useState(false);
  const [error, setError] = useState('');
  const [linkMalo, setLinkMalo] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  useEffect(() => {
    if (!token) return;
    getPublicContractFill(token)
      .then((res) => {
        setData(res);
        const initial: Record<string, Record<string, string>[]> = {};
        res.fields.forEach((f) => { initial[f.variableName] = f.value?.length ? f.value : []; });
        setValues(initial);
        if (res.alreadySubmitted) setDone('ya');
      })
      .catch(() => setLinkMalo(true))
      .finally(() => setLoading(false));
  }, [token]);

  const addRow = (variableName: string, columns: { key: string }[], maxRows: number) => {
    setValues((prev) => {
      const rows = prev[variableName] || [];
      if (rows.length >= maxRows) return prev;
      const emptyRow = Object.fromEntries(columns.map((c) => [c.key, '']));
      return { ...prev, [variableName]: [...rows, emptyRow] };
    });
  };
  const removeRow = (variableName: string, idx: number) => {
    setValues((prev) => ({ ...prev, [variableName]: (prev[variableName] || []).filter((_, i) => i !== idx) }));
  };
  const updateCell = (variableName: string, idx: number, key: string, value: string) => {
    setValues((prev) => ({
      ...prev,
      [variableName]: (prev[variableName] || []).map((row, i) => (i === idx ? { ...row, [key]: value } : row)),
    }));
  };

  const handleSubmit = async () => {
    if (!token) return;
    setSaving(true);
    setError('');
    try {
      const result = await submitPublicContractFill(token, values);
      if (result.alreadySubmitted) { setDone('ya'); return; }
      // Paso 2: la información ya está guardada; ahora se prepara el documento y se manda a firma.
      setPreparando(true);
      try {
        const r = await procesarPublicContractFill(token);
        setDone(r.enviado ? 'listo' : 'pendiente');
      } catch {
        setDone('pendiente');
      } finally {
        setPreparando(false);
      }
    } catch {
      // Nada técnico al cliente: un mensaje corto y qué hacer.
      setError('No pudimos enviar tu información. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="cc-page cc-centro">
        <div className="cc-cargando" role="status">
          <RefreshCw size={20} className="cc-girando" aria-hidden="true" /> Abriendo tu documento…
        </div>
      </div>
    );
  }
  if (linkMalo || !data) {
    return (
      <div className="cc-page cc-centro">
        <div className="cc-aviso" role="alert">
          <AlertTriangle size={36} className="cc-mal" aria-hidden="true" />
          <h1>Este enlace no es válido</h1>
          <p>Puede que esté incompleto o que ya no esté disponible. Pide a quien te lo envió que te comparta uno nuevo.</p>
        </div>
      </div>
    );
  }

  if (preparando) {
    return (
      <div className="cc-page cc-centro">
        <div className="cc-aviso" role="status" aria-live="polite">
          <RefreshCw size={36} className="cc-girando" aria-hidden="true" />
          <h1>Preparando tu contrato…</h1>
          <p>Recibimos tu información y estamos armando el documento para tu firma. Puede tardar unos segundos; no cierres esta página.</p>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="cc-page cc-centro">
        <div className="cc-aviso" role="status">
          <CheckCircle2 size={40} className="cc-ok" aria-hidden="true" />
          {done === 'ya' ? (
            <>
              <h1>Ya recibimos tu información, gracias</h1>
              <p>No necesitas hacer nada más aquí. Tu documento de {data.empresa.nombre || 'la empresa'} sigue su proceso y te llegará por correo para firmarlo.</p>
            </>
          ) : done === 'listo' ? (
            <>
              <h1>Listo, {data.clientName}</h1>
              <p>Te llegará un correo de SignWell para firmar tu documento. Revisa tu bandeja de entrada (y el correo no deseado).</p>
            </>
          ) : (
            <>
              <h1>¡Gracias, {data.clientName}!</h1>
              <p>Recibimos tu información completa. {data.empresa.nombre || 'La empresa'} terminará de preparar tu documento y te llegará por correo para firmarlo electrónicamente. No necesitas hacer nada más.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const logo = logoDe(data.empresa);
  const nombreEmpresa = data.empresa.nombre || 'La empresa';
  const tituloDoc = data.documento.numero ? `${data.documento.nombre} ${data.documento.numero}` : data.documento.nombre;
  const plantillaDistinta = data.documento.plantilla && data.documento.plantilla.trim().toLowerCase() !== data.documento.nombre.trim().toLowerCase();

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="cc-page">
      <header className="cc-barra">
        <div className="cc-barra-in">
          <div className={`cc-logo${logo.enCaja ? ' en-caja' : ''}`}>
            {logo.src ? <img src={logo.src} alt={nombreEmpresa} /> : <strong>{nombreEmpresa}</strong>}
          </div>
        </div>
      </header>

      <main className="cc-contenido">
        <section className="cc-ficha" aria-label="Documento">
          <p className="cc-ficha-de">{nombreEmpresa} te envía</p>
          <h1>{tituloDoc}</h1>
          {plantillaDistinta && <p className="cc-ficha-sub">{data.documento.plantilla}</p>}
          <dl className="cc-datos">
            <div>
              <dt>Para</dt>
              <dd>{data.clientName}</dd>
            </div>
            {data.vigencia && (
              <div>
                <dt>Vigencia</dt>
                <dd>{data.vigencia}</dd>
              </div>
            )}
            {data.servicios.length > 0 && (
              <div style={{ gridColumn: '1 / -1' }}>
                <dt>Servicios contratados</dt>
                <dd>
                  <ul className="cc-servicios">
                    {data.servicios.map((s) => <li key={s}>{s}</li>)}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section className="cc-tarjeta" aria-label="Qué necesitamos de ti">
          <h2>Qué necesitamos de ti</h2>
          <p className="cc-proposito">{data.proposito}</p>
          {data.porCompletar.length > 0 && (
            <ul className="cc-lista-pide">
              {data.porCompletar.map((l) => <li key={l}>{l}</li>)}
              {data.alFirmar.map((l) => <li key={l}>{l} <small>(al firmar)</small></li>)}
            </ul>
          )}
        </section>

        <section className="cc-tarjeta" aria-label="Completa tu información">
          {data.fields.map((field) => {
            const columns = (field.tableConfig?.columns || []) as { key: string; label: string; type: string }[];
            const maxRows = field.tableConfig?.maxRows || 10;
            const rows = values[field.variableName] || [];
            return (
              <div key={field.variableName} className="cc-tabla">
                <h3>{field.label}</h3>
                {rows.length === 0 && <p className="cc-vacio">Aún no agregas ninguna fila.</p>}
                {rows.map((row, i) => (
                  <div key={i} className="cc-fila">
                    <div className="cc-fila-cab">
                      <span>Fila {i + 1}</span>
                      <button type="button" className="cc-btn cc-btn-sec cc-btn-quitar" onClick={() => removeRow(field.variableName, i)}
                        aria-label={`Quitar la fila ${i + 1} de ${field.label}`}>
                        <Trash2 size={14} aria-hidden="true" /> Quitar
                      </button>
                    </div>
                    <div className="cc-fila-campos">
                      {columns.map((col) => {
                        const id = `cc-${field.variableName}-${i}-${col.key}`.replace(/[^a-zA-Z0-9_-]/g, '_');
                        return (
                          <div key={col.key} className="cc-campo">
                            <label htmlFor={id}>{col.label}</label>
                            {col.type === 'DATE' ? (
                              <DateInput value={row[col.key] || ''} onChange={(v) => updateCell(field.variableName, i, col.key, v)} />
                            ) : (
                              <input
                                id={id}
                                type={col.type === 'NUMBER' ? 'number' : 'text'}
                                {...(col.type === 'NUMBER' ? { step: 'any', inputMode: 'decimal' as const } : {})}
                                value={row[col.key] || ''}
                                onChange={(e) => updateCell(field.variableName, i, col.key, e.target.value)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <button type="button" className="cc-btn cc-btn-sec" onClick={() => addRow(field.variableName, columns, maxRows)} disabled={rows.length >= maxRows}>
                  <Plus size={16} aria-hidden="true" /> Agregar fila
                </button>
                {rows.length >= maxRows && <span style={{ marginLeft: 10, fontSize: 13, color: '#636781' }}>Máximo {maxRows} filas</span>}
              </div>
            );
          })}

          {error && (
            <div ref={errorRef} className="cc-error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} className="cc-btn cc-btn-pri cc-enviar" onClick={handleSubmit} disabled={fechasMalas.hay || saving}>
            {saving ? 'Enviando…' : 'Enviar información'}
          </button>
        </section>
      </main>
    </div>
    </RegistroFechasContext.Provider>
  );
}
