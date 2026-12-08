import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import ErrorAviso from './ErrorAviso';
import MarketingProgreso from './MarketingProgreso';
import { getIcp, guardarIcp, sugerirIcp } from '../../services/marketing.service';
import type { MarketingIcp, MarketingOpcion } from '../../types/marketing';
import '../../styles/marketing.css';
import '../../styles/marketing-recursos.css';

const VACIO: MarketingIcp = { industrias: [], sectores: [], tamanios: [], zonas: [], cargos: [], dolores: '', senales: '', excluir: '' };

/** «Quito, Guayaquil» → ['Quito', 'Guayaquil']. */
const aLista = (texto: string) => texto.split(/[,\n;]/).map((x) => x.trim()).filter(Boolean);

/**
 * Perfil de cliente ideal (ICP) de la empresa: a quién le conviene ofrecerle sus servicios. Se configura
 * una vez, por eso vive en Marketing → Configuración (pestaña «Cliente ideal», 2026-12-08). Lo usa el
 * agente de campañas en cada plan y propuesta.
 */
export default function ClienteIdealConfig() {
  const [icp, setIcp] = useState<MarketingIcp>(VACIO);
  const [zonas, setZonas] = useState('');
  const [cargos, setCargos] = useState('');
  const [otraIndustria, setOtraIndustria] = useState('');
  const [opciones, setOpciones] = useState<{ tiposNegocio: MarketingOpcion[]; sectores: MarketingOpcion[]; tamanios: MarketingOpcion[] }>({ tiposNegocio: [], sectores: [], tamanios: [] });
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [sugiriendo, setSugiriendo] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const aplicar = (nuevo: MarketingIcp) => {
    setIcp(nuevo);
    setZonas(nuevo.zonas.join(', '));
    setCargos(nuevo.cargos.join(', '));
  };

  useEffect(() => {
    getIcp()
      .then((r) => {
        aplicar(r.icp);
        setOpciones(r.opciones);
      })
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudo cargar el perfil de cliente ideal.'))
      .finally(() => setCargando(false));
  }, []);

  const cambiar = (parcial: Partial<MarketingIcp>) => {
    setIcp((v) => ({ ...v, ...parcial }));
    setAviso('');
  };

  const alternar = (campo: 'industrias' | 'sectores' | 'tamanios', clave: string) => {
    const actual = icp[campo];
    cambiar({ [campo]: actual.includes(clave) ? actual.filter((x) => x !== clave) : [...actual, clave] } as Partial<MarketingIcp>);
  };

  const industriasLibres = icp.industrias.filter((i) => !opciones.tiposNegocio.some((o) => o.key === i));

  const agregarOtra = () => {
    const t = otraIndustria.trim();
    if (!t || icp.industrias.some((i) => i.toLowerCase() === t.toLowerCase())) return;
    cambiar({ industrias: [...icp.industrias, t] });
    setOtraIndustria('');
  };

  const guardar = async () => {
    setGuardando(true);
    setError('');
    setAviso('');
    try {
      const r = await guardarIcp({ ...icp, zonas: aLista(zonas), cargos: aLista(cargos) });
      aplicar(r.icp);
      setAviso('Perfil guardado. El agente lo usará en las próximas campañas.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo guardar el perfil. Inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  const proponer = async () => {
    setSugiriendo(true);
    setError('');
    setAviso('');
    try {
      const r = await sugerirIcp();
      // Solo se llenan los campos vacíos: lo que la persona ya escribió no se pisa.
      const actual = { ...icp, zonas: aLista(zonas), cargos: aLista(cargos) };
      aplicar({
        industrias: actual.industrias.length ? actual.industrias : r.icp.industrias,
        sectores: actual.sectores.length ? actual.sectores : r.icp.sectores,
        tamanios: actual.tamanios.length ? actual.tamanios : r.icp.tamanios,
        zonas: actual.zonas.length ? actual.zonas : r.icp.zonas,
        cargos: actual.cargos.length ? actual.cargos : r.icp.cargos,
        dolores: actual.dolores || r.icp.dolores,
        senales: actual.senales || r.icp.senales,
        excluir: actual.excluir || r.icp.excluir,
      });
      setAviso(`Borrador listo, basado en ${r.basadoEn.charAt(0).toLowerCase()}${r.basadoEn.slice(1)}${r.conIa ? '' : ' (sin IA: completa a mano quién decide la compra, problemas y señales de compra)'} Revísalo y pulsa «Guardar».`);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo proponer el perfil. Inténtalo de nuevo.');
    } finally {
      setSugiriendo(false);
    }
  };

  const textarea = (id: string, valor: string, alCambiar: (v: string) => void, placeholder: string, filas = 4) => (
    <textarea id={id} className="form-textarea" rows={filas} value={valor} placeholder={placeholder} onChange={(e) => alCambiar(e.target.value)} />
  );

  return (
    <div>
      <div className="admin-section mkt-rec-bloque" style={{ marginTop: 0 }}>
        <h3>Perfil del cliente ideal</h3>
        <p className="mkt-rec-intro" style={{ marginBottom: 12 }}>
          A quién le conviene ofrecer los servicios de tu empresa. El agente lo usa al proponer campañas. Se guarda por empresa.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="btn-secondary" onClick={proponer} disabled={sugiriendo || cargando}>
            <Sparkles size={16} /> {sugiriendo ? 'Proponiendo...' : 'Proponer según mis clientes'}
          </button>
          <button type="button" className="auth-btn" onClick={guardar} disabled={guardando || cargando}>
            {guardando ? 'Guardando...' : 'Guardar perfil'}
          </button>
        </div>
      </div>
      <ErrorAviso mensaje={error} />
      {aviso && (
        <div className="marketing-exito" role="status">
          <span>✅</span>
          <span>{aviso}</span>
        </div>
      )}
      {sugiriendo && <MarketingProgreso texto="Revisando tus clientes actuales para armar el borrador..." />}

      {cargando ? (
        <div className="loading-state">Cargando perfil...</div>
      ) : (
        <>
          <div className="admin-section mkt-rec-bloque">
            <h3>Características del cliente</h3>
            <p className="mkt-rec-intro">Marca todo lo que aplique. Los tipos de negocio y el sector son los mismos del Directorio de Ventas, así el perfil coincide con tus fichas.</p>

            <section className="mkt-rec-seccion">
              <h4>Industria o tipo de negocio</h4>
              <div className="marketing-chips" role="group" aria-label="Tipos de negocio">
                {opciones.tiposNegocio.map((o) => (
                  <button key={o.key} type="button" className="marketing-chip" aria-pressed={icp.industrias.includes(o.key)} onClick={() => alternar('industrias', o.key)}>
                    {o.label}
                  </button>
                ))}
                {industriasLibres.map((i) => (
                  <button key={i} type="button" className="marketing-chip" aria-pressed onClick={() => alternar('industrias', i)} title="Quitar">
                    {i} ✕
                  </button>
                ))}
              </div>
              <div className="mkt-rec-web" style={{ marginTop: 10 }}>
                <div className="form-group" style={{ flex: '1 1 260px', margin: 0, minWidth: 0 }}>
                  <input
                    type="text"
                    aria-label="Otro tipo de negocio"
                    value={otraIndustria}
                    onChange={(e) => setOtraIndustria(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarOtra(); } }}
                    placeholder="Otro tipo de negocio (ej. Condominios)"
                    maxLength={80}
                  />
                </div>
                <button type="button" className="btn-secondary" onClick={agregarOtra} disabled={!otraIndustria.trim()}>Agregar</button>
              </div>
            </section>

            <div className="mkt-rec-columnas">
              <section className="mkt-rec-seccion">
                <h4>Sector</h4>
                <div className="marketing-chips" role="group" aria-label="Sector">
                  {opciones.sectores.map((o) => (
                    <button key={o.key} type="button" className="marketing-chip" aria-pressed={icp.sectores.includes(o.key)} onClick={() => alternar('sectores', o.key)}>
                      {o.label}
                    </button>
                  ))}
                  {!opciones.sectores.length && <span className="marketing-nota">Tu Directorio no tiene el campo «Público / Privado».</span>}
                </div>
              </section>
              <section className="mkt-rec-seccion">
                <h4>Tamaño</h4>
                <div className="marketing-chips" role="group" aria-label="Tamaño">
                  {opciones.tamanios.map((o) => (
                    <button key={o.key} type="button" className="marketing-chip" aria-pressed={icp.tamanios.includes(o.key)} onClick={() => alternar('tamanios', o.key)}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </section>
            </div>

            <div className="mkt-rec-columnas">
              <div className="form-group">
                <label htmlFor="icp-zonas">Zona (ciudades o provincias, separadas por coma)</label>
                <input id="icp-zonas" type="text" value={zonas} onChange={(e) => { setZonas(e.target.value); setAviso(''); }} placeholder="Ej. Guayaquil, Samborondón, Durán" />
              </div>
              <div className="form-group">
                <label htmlFor="icp-cargos">Quién decide la compra (cargos, separados por coma)</label>
                <input id="icp-cargos" type="text" value={cargos} onChange={(e) => { setCargos(e.target.value); setAviso(''); }} placeholder="Ej. Gerente general, Jefe de seguridad, Administrador" />
              </div>
            </div>
          </div>

          <div className="admin-section mkt-rec-bloque">
            <h3>Problemas que tiene</h3>
            <p className="mkt-rec-intro">Esto le da al agente el ángulo de los mensajes: qué problema resuelve tu empresa y cuándo es buen momento para contactarlo.</p>
            <div className="mkt-rec-columnas">
              <div className="form-group">
                <label htmlFor="icp-dolores">Problemas (uno por línea)</label>
                {textarea('icp-dolores', icp.dolores, (v) => cambiar({ dolores: v }), 'Ej. Robos en bodega\nGuardias que faltan sin aviso')}
              </div>
              <div className="form-group">
                <label htmlFor="icp-senales">Señales de compra (una por línea)</label>
                {textarea('icp-senales', icp.senales, (v) => cambiar({ senales: v }), 'Ej. Abre una sede nueva\nSu contrato con otro proveedor está por vencer')}
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="icp-excluir">A quién no conviene ofrecerle el servicio</label>
              {textarea('icp-excluir', icp.excluir, (v) => cambiar({ excluir: v }), 'Ej. Empresas que solo buscan el precio más bajo', 2)}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
