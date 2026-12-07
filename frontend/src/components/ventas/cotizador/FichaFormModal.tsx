import { useMemo, useState, type ReactNode } from 'react';
import { Check, Pencil, Sparkles } from 'lucide-react';
import ErrorBanner from '../../common/ErrorBanner';
import { createCotFicha, generarCotFicha, setCotFichaEstado, updateCotFicha } from '../../../services/cotizador.service';
import { apiError } from '../../../utils/cotizador/format';
import type { CotFicha, CotFichaAlcance, CotFichaTextos, CotProduct } from '../../../utils/cotizador/types';

export const FICHA_ESTADO_LABEL = { BORRADOR: 'Borrador', REVISION: 'En revisión', APROBADA: 'Aprobada' } as const;

const TONOS = {
  verde: { fondo: '#c6f6d5', texto: '#22543d' },
  azul: { fondo: '#bee3f8', texto: '#2a4365' },
  celeste: { fondo: '#e6fffa', texto: '#234e52' },
  ambar: { fondo: '#feebc8', texto: '#7b341e' },
  violeta: { fondo: '#e9d8fd', texto: '#44337a' },
  gris: { fondo: '#e2e8f0', texto: '#2d3748' },
} as const;
export type TonoEtiqueta = keyof typeof TONOS;
export const tonoEstado = (e: CotFicha['estado']): TonoEtiqueta => (e === 'APROBADA' ? 'verde' : e === 'REVISION' ? 'azul' : 'ambar');

/** Etiqueta de color (estado, tipo, origen…): se lee de un vistazo sin tener que leer una frase. */
export function Etiqueta({ tono, mono, children }: { tono: TonoEtiqueta; mono?: boolean; children: ReactNode }) {
  const c = TONOS[tono];
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
        background: c.fondo, color: c.texto, whiteSpace: 'nowrap', fontFamily: mono ? 'ui-monospace, Consolas, monospace' : undefined,
      }}
    >
      {children}
    </span>
  );
}

/** Los seis textos de una ficha, con su ayuda: lo que se escribe aquí es orientación, nunca precios. */
const CAMPOS: { key: keyof CotFichaTextos; label: string; ayuda: string; placeholder: string }[] = [
  { key: 'queEs', label: 'Qué es', ayuda: 'Qué es y para qué sirve, en una o dos frases.', placeholder: 'Ej.: Cámara que graba imagen de día y de noche para vigilar un acceso.' },
  { key: 'paraQuien', label: 'Para quién', ayuda: 'Qué clientes o lugares lo necesitan.', placeholder: 'Ej.: Locales, bodegas y viviendas con varios accesos.' },
  { key: 'cuandoConviene', label: 'Cuándo conviene (y cuándo no)', ayuda: 'Cuándo recomendarlo y cuándo es mejor otra opción.', placeholder: 'Ej.: Conviene en exteriores; en interiores pequeños basta una más sencilla.' },
  { key: 'ofrecerJunto', label: 'Qué ofrecer junto', ayuda: 'Lo que casi siempre se cotiza con esto.', placeholder: 'Ej.: Grabador, disco duro, cableado e instalación.' },
  { key: 'preguntarAlCliente', label: 'Qué preguntarle al cliente', ayuda: 'Preguntas cortas, una por línea.', placeholder: '- ¿Cuántos accesos quiere vigilar?\n- ¿Es interior o exterior?' },
  { key: 'noPrometer', label: 'Qué NO prometer', ayuda: 'Lo que el asesor y el bot no deben afirmar sin confirmarlo.', placeholder: 'Ej.: Instalación incluida, garantía, tiempos de entrega.' },
];

const dosColumnas: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 };

const VACIOS: CotFichaTextos = { queEs: '', paraQuien: '', cuandoConviene: '', ofrecerJunto: '', preguntarAlCliente: '', noPrometer: '' };

const textoDe = (f: CotFichaTextos | null): CotFichaTextos =>
  f ? { queEs: f.queEs, paraQuien: f.paraQuien, cuandoConviene: f.cuandoConviene, ofrecerJunto: f.ofrecerJunto, preguntarAlCliente: f.preguntarAlCliente, noPrometer: f.noPrometer } : { ...VACIOS };

/** Grupo del formulario con título y marco neutro (RECOMENDACIONES_UX_UI §27: sin fondo de color). */
function Bloque({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: ReactNode }) {
  return (
    <div style={{ padding: 14, borderRadius: 12, border: '1px solid #e2e8f0' }}>
      <h4 style={{ margin: ayuda ? '0 0 2px' : '0 0 10px', fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>{titulo}</h4>
      {ayuda && <p style={{ fontSize: '0.75rem', color: '#718096', margin: '0 0 10px' }}>{ayuda}</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>
    </div>
  );
}

interface Props {
  /** Ficha que se edita; null = ficha nueva. */
  ficha: CotFicha | null;
  /** Para una ficha nueva: lo que ya se sabe (la familia que se eligió en «Por completar»). */
  nueva?: { alcance: CotFichaAlcance; familia?: string; productCode?: string };
  products: CotProduct[];
  onClose: () => void;
  /** Después de guardar o cambiar el estado; `cerrar` = cierra la ventana. */
  onSaved: (f: CotFicha, aviso: string, cerrar: boolean) => void;
}

export default function FichaFormModal({ ficha: fichaInicial, nueva, products, onClose, onSaved }: Props) {
  // Si se pide un borrador a la IA en una ficha nueva, queda creada: desde ahí la ventana la edita (no la vuelve a crear).
  const [ficha, setFicha] = useState<CotFicha | null>(fichaInicial);
  const edit = !!ficha;
  const [alcance, setAlcance] = useState<CotFichaAlcance>(ficha?.alcance ?? nueva?.alcance ?? 'FAMILIA');
  const [familia, setFamilia] = useState(ficha?.familia ?? nueva?.familia ?? '');
  const [productCode, setProductCode] = useState(ficha?.productCode ?? nueva?.productCode ?? '');
  const [busca, setBusca] = useState('');
  const [t, setT] = useState<CotFichaTextos>(textoDe(ficha));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'guardar' | 'ia' | 'estado' | null>(null);

  const familias = useMemo(
    () => [...new Set(products.map((p) => p.subcategory).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [products],
  );
  const elegido = products.find((p) => p.code === productCode) ?? null;
  const resultados = useMemo(() => {
    const q = busca.toLowerCase().trim();
    if (!q) return [];
    return products
      .filter((p) => p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.model.toLowerCase().includes(q))
      .slice(0, 8);
  }, [products, busca]);

  const destino = () => ({
    alcance,
    ...(alcance === 'FAMILIA' ? { familia } : { productCode }),
  });
  const falta = (): string | null => {
    if (edit) return null;
    if (alcance === 'FAMILIA' && !familia) return 'Elige la familia de la ficha.';
    if (alcance === 'PRODUCTO' && !productCode) return 'Busca y elige el producto de la ficha.';
    return null;
  };
  const cambio = <K extends keyof CotFichaTextos>(k: K, v: string) => setT((a) => ({ ...a, [k]: v }));
  const titulo = ficha?.titulo ?? (alcance === 'FAMILIA' ? familia : elegido?.name) ?? '';

  const guardar = async () => {
    const f = falta();
    if (f) return setError(f);
    setBusy('guardar');
    setError('');
    try {
      const saved = ficha ? await updateCotFicha(ficha.id, t) : await createCotFicha({ ...destino(), ...t });
      const volvioARevision = ficha?.estado === 'APROBADA';
      onSaved(
        saved,
        volvioARevision ? 'Ficha guardada: volvió a «En revisión» hasta que se apruebe otra vez.' : 'Ficha guardada.',
        true,
      );
    } catch (e) {
      setError(apiError(e, 'No se pudo guardar la ficha. Revisa los datos e intenta de nuevo.'));
      setBusy(null);
    }
  };

  // Pide a la IA un borrador y lo deja en los campos (en una ficha nueva se crea ya como borrador).
  const borradorIA = async () => {
    const f = falta();
    if (f) return setError(f);
    if (ficha && ficha.estado !== 'BORRADOR') return setError('Solo se puede pedir un borrador de una ficha en estado «Borrador».');
    setBusy('ia');
    setError('');
    try {
      const saved = await generarCotFicha(ficha ? { alcance: ficha.alcance, productCode: ficha.productCode ?? undefined, familia: ficha.familia ?? undefined } : destino());
      onSaved(saved, 'Borrador generado con IA. Revísalo antes de aprobarlo.', false);
      setFicha(saved);
      setT(textoDe(saved));
      setBusy(null);
    } catch (e) {
      setError(apiError(e, 'No se pudo generar el borrador. Intenta de nuevo o escríbela a mano.'));
      setBusy(null);
    }
  };

  const cambiarEstado = async (estado: 'REVISION' | 'APROBADA' | 'BORRADOR') => {
    if (!ficha) return;
    setBusy('estado');
    setError('');
    try {
      // Si hay cambios sin guardar, primero se guardan: lo que se aprueba es lo que se ve en pantalla.
      await updateCotFicha(ficha.id, t);
      const saved = await setCotFichaEstado(ficha.id, estado);
      onSaved(saved, estado === 'APROBADA' ? 'Ficha aprobada: el bot ya la puede usar.' : estado === 'REVISION' ? 'Ficha enviada a revisión.' : 'Ficha devuelta a borrador.', true);
    } catch (e) {
      setError(apiError(e, 'No se pudo cambiar el estado de la ficha. Intenta de nuevo.'));
      setBusy(null);
    }
  };

  const campo = (c: (typeof CAMPOS)[number]) => (
    <div className="form-group" key={c.key} style={{ minWidth: 0 }}>
      <label htmlFor={`cot-ficha-${c.key}`}>{c.label}</label>
      <textarea id={`cot-ficha-${c.key}`} rows={4} maxLength={1200} value={t[c.key]} placeholder={c.placeholder} onChange={(e) => cambio(c.key, e.target.value)} />
      <small className="cot-muted">{c.ayuda}</small>
    </div>
  );
  const ocupado = busy !== null;
  return (
    <div className="modal-overlay" style={{ zIndex: 1050 }} onClick={onClose}>
      <div className="modal modal-ventas-lg" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="cot-ficha-title">
        <div className="modal-header">
          <h3 id="cot-ficha-title">{edit ? titulo : 'Nueva ficha comercial'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <ErrorBanner mensaje={error} />
          <p className="cot-muted" style={{ margin: 0 }}>
            La ficha ayuda a explicar y a preguntar bien. <strong>No lleva precios</strong>: esos salen siempre del catálogo. El bot de WhatsApp solo usa las fichas aprobadas.
          </p>

          {edit ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Etiqueta tono={tonoEstado(ficha!.estado)}>{FICHA_ESTADO_LABEL[ficha!.estado]}</Etiqueta>
              <Etiqueta tono="violeta">{ficha!.alcance === 'FAMILIA' ? 'Familia' : 'Producto'}</Etiqueta>
              {ficha!.productCode && <Etiqueta tono="gris" mono>{ficha!.productCode}</Etiqueta>}
              <Etiqueta tono={ficha!.origen === 'AGENTE' ? 'celeste' : 'gris'}>
                {ficha!.origen === 'AGENTE' ? <Sparkles size={11} /> : <Pencil size={11} />} {ficha!.origen === 'AGENTE' ? 'Borrador del agente' : 'Escrita a mano'}
              </Etiqueta>
              {ficha!.aprobadaPorNombre && ficha!.aprobadaEn && (
                <Etiqueta tono="verde">
                  <Check size={11} /> Aprobada por {ficha!.aprobadaPorNombre} · {new Date(ficha!.aprobadaEn).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' })}
                </Etiqueta>
              )}
            </div>
          ) : (
            <Bloque titulo="¿De qué es la ficha?" ayuda="Una ficha de familia sirve para todos los productos de esa subcategoría. Haz una de producto solo para los más importantes.">
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="cot-ficha-alcance">Es de *</label>
                  <select id="cot-ficha-alcance" value={alcance} onChange={(e) => setAlcance(e.target.value as CotFichaAlcance)}>
                    <option value="FAMILIA">Una familia (subcategoría)</option>
                    <option value="PRODUCTO">Un producto</option>
                  </select>
                </div>
                {alcance === 'FAMILIA' ? (
                  <div className="form-group">
                    <label htmlFor="cot-ficha-familia">Familia *</label>
                    <select id="cot-ficha-familia" value={familia} onChange={(e) => setFamilia(e.target.value)}>
                      <option value="">Elige una familia…</option>
                      {familias.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="form-group" style={{ position: 'relative' }}>
                    <label htmlFor="cot-ficha-producto">Producto *</label>
                    {elegido ? (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                          <span className="cot-mono" style={{ fontSize: 12 }}>{elegido.code}</span> · {elegido.name}
                        </span>
                        <button type="button" className="btn-secondary" onClick={() => setProductCode('')}>
                          Cambiar
                        </button>
                      </div>
                    ) : (
                      <>
                        <input id="cot-ficha-producto" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Busca por código, modelo o nombre…" autoComplete="off" />
                        {resultados.length > 0 && (
                          <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, marginTop: 4, background: '#fff', maxHeight: 200, overflowY: 'auto' }}>
                            {resultados.map((p) => (
                              <button
                                type="button"
                                key={p.code}
                                className="cot-link"
                                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '7px 10px', borderBottom: '1px solid #edf2f7' }}
                                onClick={() => {
                                  setProductCode(p.code);
                                  setBusca('');
                                }}
                              >
                                <span className="cot-mono" style={{ fontSize: 11 }}>{p.code}</span> {p.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </Bloque>
          )}

          {(!edit || ficha!.estado === 'BORRADOR') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn-secondary" onClick={borradorIA} disabled={ocupado}>
                <Sparkles size={15} /> {busy === 'ia' ? 'Generando borrador…' : 'Escribir un borrador con IA'}
              </button>
              <span className="cot-muted">Se llenan los campos con una propuesta; tú la corriges. Nada se publica sin aprobarla.</span>
            </div>
          )}

          <Bloque titulo="Para entender el producto">
            <div style={dosColumnas}>
              {campo(CAMPOS[0])}
              {campo(CAMPOS[1])}
            </div>
            {campo(CAMPOS[2])}
          </Bloque>
          <Bloque titulo="Para cotizar y vender">
            <div style={dosColumnas}>
              {campo(CAMPOS[3])}
              {campo(CAMPOS[4])}
            </div>
          </Bloque>
          <Bloque titulo="Cuidado">{campo(CAMPOS[5])}</Bloque>
          {ficha?.estado === 'APROBADA' && (
            <p className="cot-muted" style={{ margin: 0 }}>Si cambias una ficha aprobada, vuelve a «En revisión» y el bot deja de usarla hasta que la apruebes otra vez.</p>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={ocupado}>
            Cancelar
          </button>
          {edit && ficha!.estado === 'APROBADA' && (
            <button className="btn-secondary" onClick={() => cambiarEstado('BORRADOR')} disabled={ocupado}>
              Quitar aprobación
            </button>
          )}
          {edit && ficha!.estado === 'BORRADOR' && (
            <button className="btn-secondary" onClick={() => cambiarEstado('REVISION')} disabled={ocupado}>
              Enviar a revisión
            </button>
          )}
          <button className="btn-secondary" onClick={guardar} disabled={ocupado}>
            {busy === 'guardar' ? 'Guardando…' : 'Guardar'}
          </button>
          {edit && ficha!.estado !== 'APROBADA' && (
            <button className="auth-btn" onClick={() => cambiarEstado('APROBADA')} disabled={ocupado}>
              <Check size={15} /> Guardar y aprobar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
