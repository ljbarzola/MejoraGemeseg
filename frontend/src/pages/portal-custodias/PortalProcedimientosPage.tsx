import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Download, ExternalLink } from 'lucide-react';
import ErrorBanner from '../../components/common/ErrorBanner';
import { abrirBlobEnPestana, descargarBlob } from '../../components/custodias/portal/comun';
import { getArchivoProcedimientoPortal, getProcedimientosPortal, mensajePortal, mensajePortalBlob } from '../../services/custodiaPortal.service';
import { fechaEC, formatBytes } from '../../utils/formatoCampo';
import type { ProcedimientoPortal } from '../../types/custodiaPortal';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** «2026-12-31» → «31/12/2026». */
const fechaDeDia = (dia: string) => fechaEC(`${dia}T12:00:00-05:00`);

/** Nombre de archivo seguro para guardar. */
const nombreSeguro = (p: ProcedimientoPortal) => (p.archivoNombre || `${p.titulo}`).replace(/[\\/:*?"<>|]+/g, '_');

function Tarjeta({ p, onError }: { p: ProcedimientoPortal; onError: (m: string) => void }) {
  const [trabajando, setTrabajando] = useState<'abrir' | 'bajar' | null>(null);

  async function abrir() {
    onError('');
    // La pestaña se abre con el clic de la persona; si se abriera después de esperar al servidor, el navegador la bloquearía.
    const ventana = window.open('', '_blank');
    setTrabajando('abrir');
    try {
      abrirBlobEnPestana(await getArchivoProcedimientoPortal(p.id), nombreSeguro(p), ventana);
    } catch (err) {
      ventana?.close();
      onError(await mensajePortalBlob(err, 'No se pudo abrir el documento. Inténtalo de nuevo en un momento.'));
    } finally {
      setTrabajando(null);
    }
  }

  async function bajar() {
    onError('');
    setTrabajando('bajar');
    try {
      descargarBlob(await getArchivoProcedimientoPortal(p.id), nombreSeguro(p));
    } catch (err) {
      onError(await mensajePortalBlob(err, 'No se pudo descargar el documento. Inténtalo de nuevo en un momento.'));
    } finally {
      setTrabajando(null);
    }
  }

  return (
    <article className="pc-proc">
      <span className="pc-proc-cat">{p.categoria}</span>
      <h3>{p.titulo}</h3>
      {p.descripcion && <p>{p.descripcion}</p>}
      {p.texto && <div className="pc-proc-texto">{p.texto}</div>}
      <div className="pc-proc-meta">
        Versión {p.version}
        {p.venceEl ? ` · Vigente hasta el ${fechaDeDia(p.venceEl)}` : ''}
        {p.tieneArchivo && p.archivoTamano ? ` · ${formatBytes(p.archivoTamano)}` : ''}
      </div>
      {p.tieneArchivo && (
        <div className="pc-proc-pie">
          <button type="button" className="btn-secondary" onClick={abrir} disabled={trabajando !== null}>
            <ExternalLink size={15} style={{ verticalAlign: '-3px', marginRight: 6 }} aria-hidden="true" />
            {trabajando === 'abrir' ? 'Abriendo…' : 'Abrir'}
          </button>
          <button type="button" className="btn-secondary" onClick={bajar} disabled={trabajando !== null}>
            <Download size={15} style={{ verticalAlign: '-3px', marginRight: 6 }} aria-hidden="true" />
            {trabajando === 'bajar' ? 'Descargando…' : 'Descargar'}
          </button>
        </div>
      )}
    </article>
  );
}

/**
 * Portal › Procedimientos: los permisos, procedimientos e instructivos de la empresa de custodia que están marcados como
 * visibles para clientes. Se pueden leer, abrir en una pestaña nueva o descargar.
 */
export default function PortalProcedimientosPage() {
  const [lista, setLista] = useState<ProcedimientoPortal[] | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState('');

  useEffect(() => {
    let vigente = true;
    getProcedimientosPortal()
      .then((l) => { if (vigente) setLista(l); })
      .catch((err) => { if (vigente) setError(mensajePortal(err, 'No se pudieron cargar los procedimientos. Inténtalo de nuevo.')); });
    return () => { vigente = false; };
  }, []);

  const categorias = useMemo(() => Array.from(new Set((lista ?? []).map((p) => p.categoria).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es')), [lista]);
  const filtrada = useMemo(() => {
    const q = sinTildes(busca.trim());
    return (lista ?? []).filter((p) => (!categoria || p.categoria === categoria)
      && (!q || sinTildes([p.titulo, p.categoria, p.descripcion, p.texto].filter(Boolean).join(' ')).includes(q)));
  }, [lista, busca, categoria]);

  return (
    <>
      <h1 className="pc-titulo-pagina">Procedimientos</h1>
      <p className="pc-ayuda">Permisos, procedimientos e instructivos que la empresa de custodia comparte contigo.</p>
      <ErrorBanner mensaje={error || aviso} />

      {lista && lista.length > 0 && (
        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <div className="filter-bar-fields">
            <input
              value={busca} onChange={(e) => setBusca(e.target.value)}
              placeholder="Ej: protocolo de emergencia"
              aria-label="Buscar un procedimiento"
              style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
            />
            {categorias.length > 1 && (
              <select value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Filtrar por categoría" style={{ padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13 }}>
                <option value="">Todas las categorías</option>
                {categorias.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
          </div>
        </div>
      )}

      {!lista && !error && <div className="pc-vacio" aria-busy="true">Cargando procedimientos…</div>}
      {lista && lista.length === 0 && (
        <div className="pc-vacio">
          <BookOpen size={36} color="#a0aec0" aria-hidden="true" />
          <strong>Todavía no hay procedimientos para ti</strong>
          <span>Cuando la empresa de custodia comparta un documento contigo, lo verás aquí.</span>
        </div>
      )}
      {lista && lista.length > 0 && filtrada.length === 0 && (
        <div className="pc-vacio"><strong>No hay documentos que coincidan con tu búsqueda</strong></div>
      )}
      {filtrada.length > 0 && (
        <div className="pc-proc-lista">{filtrada.map((p) => <Tarjeta key={p.id} p={p} onError={setAviso} />)}</div>
      )}
    </>
  );
}
