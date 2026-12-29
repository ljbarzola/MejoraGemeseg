import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ListChecks, Send, Upload } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';
import { getMisDocumentos, getPedidosAtrasados, getPedidosCP, getPedidosMios } from '../../services/contratacion-publica.service';
import { getTiposDocumento } from '../../services/documentos.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import PageHeader from '../../components/common/PageHeader';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import PageTabs from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import FiltroTipoEntidad from '../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../hooks/useTipoEntidad';
import AvisoExito from '../operaciones/inventario/AvisoExito';
import PorEntregarTabla from '../../components/documentos/PorEntregarTabla';
import PedidosTabla from '../../components/documentos/PedidosTabla';
import DocumentosTab from '../../components/documentos/biblioteca/DocumentosTab';
import PorProvinciaTab from '../../components/documentos/biblioteca/PorProvinciaTab';
import NuevoDocumentoModal from '../../components/documentos/NuevoDocumentoModal';
import BorradoresPorEnviar from '../../components/documentos/BorradoresPorEnviar';
import AvisoBorrador from '../../components/documentos/AvisoBorrador';
import type { Documento, TipoDocumento } from '../../types/documentos';
import { mensajeError } from '../../utils/entregasCp';
import { avisarCambioDocumentos } from '../../utils/documentosEvento';
import '../../components/documentos/biblioteca/documentos.css';

type Pestana = 'entregar' | 'por-aprobar' | 'documentos';

const nombreDeMes = (mes: string) => new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Lo que se pidió con un botón de la cabecera; lo atiende la pestaña abierta. */
export type AccionCabecera = 'nuevo' | 'tipos' | null;

/**
 * «Documentos» (ruta /documentos, maqueta v4 aprobada el 2026-12-18): todo es documento. Tres pestañas:
 * - «Para mí»: lo que le pidieron a la persona (de cualquier área), para entregarlo.
 * - «Por aprobar»: lo que pidió (y, en Contratación Pública, todo lo pedido desde CP): revisar, aprobar, recordar.
 * - «Documentos» (quien ve Operaciones o CP): la biblioteca con su vigencia, en «Lista» o «Por provincia».
 * Botón de la cabecera (2026-12-21, Leidy): «Pedir documento» en «Para mí» y «Por aprobar»; «Subir documento» en «Documentos»
 * (quien no puede guardar ahí solo ve «Pedir»). Cada uno abre su formulario directo, sin la pregunta «¿Ya lo tienes?».
 * Enlaces viejos que siguen funcionando: `?pestana=pedidos|cp` → Por aprobar, `?pestana=empresa` → Documentos,
 * `?pestana=provincia` → Documentos en «Por provincia», `?filtro=por-aprobar` → Por aprobar.
 */
export default function DocumentosPage({ enCP = false }: {
  /** Abierta dentro de Contratación Pública (/contratacion-publica/documentos): cabecera de CP; misma página. */
  enCP?: boolean;
} = {}) {
  const navigate = useNavigate();
  const { canView, canWrite } = usePerm();
  const esCP = canWrite('CONTRATACION_PUBLICA');
  const verDocumentos = canView('OPERACIONES') || canView('CONTRATACION_PUBLICA');
  // Guardar en la biblioteca: Operaciones, y Contratación Pública si puede escribir en su módulo (la misma regla del servidor).
  const puedeEscribirDocumentos = canWrite('OPERACIONES') || canWrite('CONTRATACION_PUBLICA');
  const [searchParams, setSearchParams] = useSearchParams();
  const pedida = searchParams.get('pestana');
  const pestana: Pestana =
    pedida === 'por-aprobar' || pedida === 'pedidos' || pedida === 'cp' ? 'por-aprobar'
    : (pedida === 'documentos' || pedida === 'empresa' || pedida === 'provincia') && verDocumentos ? 'documentos'
    : 'entregar';
  const vista: 'lista' | 'provincia' = pedida === 'provincia' || searchParams.get('vista') === 'provincia' ? 'provincia' : 'lista';
  const resaltarId = Number(searchParams.get('documento')) || null;
  const entidadFiltro = Number(searchParams.get('entidad')) || null;

  const [porEntregar, setPorEntregar] = useState<CPDocumentoBandeja[]>([]);
  const [pedidos, setPedidos] = useState<CPDocumentoBandeja[]>([]);
  const [pedidosCP, setPedidosCP] = useState<CPDocumentoBandeja[]>([]);
  const [cargandoE, setCargandoE] = useState(true);
  const [cargandoP, setCargandoP] = useState(true);
  const [cargandoCP, setCargandoCP] = useState(esCP);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [borradorRecien, setBorradorRecien] = useState<number | null>(null);
  const [nuevo, setNuevo] = useState<'guardo' | 'pido' | null>(null);
  const [tipos, setTipos] = useState<TipoDocumento[]>([]);
  const [renovando, setRenovando] = useState<Documento | null>(null);
  const [accion, setAccion] = useState<AccionCabecera>(null);
  const [recargarLista, setRecargarLista] = useState(0);

  const cargarEntregar = useCallback((silencioso = false) => {
    if (!silencioso) setCargandoE(true);
    getMisDocumentos()
      .then((r) => { setPorEntregar(r); setError(''); avisarCambioDocumentos(); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar tus documentos.')); })
      .finally(() => setCargandoE(false));
  }, []);
  const cargarPedidos = useCallback((silencioso = false) => {
    if (!silencioso) setCargandoP(true);
    getPedidosMios()
      .then((r) => { setPedidos(r); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar tus pedidos.')); })
      .finally(() => setCargandoP(false));
  }, []);
  const cargarCP = useCallback((silencioso = false) => {
    if (!esCP) return;
    if (!silencioso) setCargandoCP(true);
    getPedidosCP()
      .then((r) => { setPedidosCP(r); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar los pedidos de Contratación Pública.')); })
      .finally(() => setCargandoCP(false));
  }, [esCP]);
  useEffect(() => { cargarEntregar(); cargarPedidos(); cargarCP(); }, [cargarEntregar, cargarPedidos, cargarCP]);
  useEffect(() => { getTiposDocumento().then(setTipos).catch((err) => console.error(err)); }, []);

  const porTipo = useFiltroEntidad();

  // Desde el Dashboard («Ver atrasados») «Por aprobar» llega filtrada a lo que no se entregó a tiempo en ese mes (y de esa
  // entidad). La lista la da el servidor con la misma regla de la cifra, para que cuadren; el chip se puede quitar.
  const mesPedido = searchParams.get('atrasados') ?? '';
  const mesAtraso = esCP && pestana === 'por-aprobar' && /^\d{4}-\d{2}$/.test(mesPedido) ? mesPedido : null;
  const entidadAtraso = mesAtraso ? searchParams.get('de') : null;
  const [atrasados, setAtrasados] = useState<CPDocumentoBandeja[]>([]);
  const [cargandoA, setCargandoA] = useState(true);
  const cargarAtrasados = useCallback((silencioso = false) => {
    if (!mesAtraso) return;
    if (!silencioso) setCargandoA(true);
    const [a, m] = mesAtraso.split('-').map(Number);
    getPedidosAtrasados({
      desde: `${mesAtraso}-01`,
      hasta: `${mesAtraso}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`,
      ...(porTipo.tipo ? { tipo: porTipo.tipo } : {}),
    })
      .then((r) => { setAtrasados(r); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar los atrasados.')); })
      .finally(() => setCargandoA(false));
  }, [mesAtraso, porTipo.tipo]);
  useEffect(() => { cargarAtrasados(); }, [cargarAtrasados]);
  const atrasadosVistos = entidadAtraso === null ? atrasados : atrasados.filter((p) => (p.entidadId ?? 0) === Number(entidadAtraso));
  const deQuien = entidadAtraso === null ? '' : entidadAtraso === '0' ? 'generales y procesos' : atrasadosVistos[0]?.entidadNombre ?? 'una entidad';

  const irA = (p: Pestana, extra?: Record<string, string>) =>
    setSearchParams(p === 'entregar' ? {} : { pestana: p, ...extra }, { replace: true });
  // «Por aprobar»: lo que pedí yo y, si trabajo en Contratación Pública, todo lo pedido desde CP (sin repetir los míos).
  const todosPedidos = useMemo(() => {
    const vistos = new Set<number>();
    return [...pedidos, ...pedidosCP].filter((p) => (vistos.has(p.id) ? false : (vistos.add(p.id), true)));
  }, [pedidos, pedidosCP]);

  // Pedidos guardados sin enviar: se anuncian en las otras pestañas, para que no parezca que «no aparecen» (2026-12-24).
  const borradores = new Set(todosPedidos.filter((p) => p.borrador).map((p) => p.solicitudId)).size;
  const textoBorradores = borradores === 1 ? '1 borrador' : `${borradores} borradores`;

  // «Tipo» (públicos / privados): solo para quien ve CP u Operaciones. Lo general de la empresa no es ni uno ni otro.
  const delTipo = (lista: CPDocumentoBandeja[]) =>
    verDocumentos && porTipo.tipo ? lista.filter((p) => porTipo.coincide({ id: p.entidadId, nombre: p.entidadId ? p.entidadNombre : null })) : lista;
  // Las cifras de las pestañas cuentan lo mismo que muestran sus tablas.
  const paraMi = delTipo(porEntregar);
  const porAprobar = delTipo(todosPedidos).filter((p) => p.estado === 'ENTREGADO' && !p.borrador && p.puedeRevisar);
  const sinDeTipo = verDocumentos && porTipo.tipo
    ? `Nada de entidades ${porTipo.tipo === 'PUBLICA' ? 'públicas' : 'privadas'}. Cambia «Tipo» a «Públicos y privados» para ver todo.`
    : null;

  const tabs: { key: Pestana; label: string }[] = [
    { key: 'entregar', label: `Para mí${paraMi.length ? ` (${paraMi.length})` : ''}` },
    { key: 'por-aprobar', label: `Por aprobar${porAprobar.length ? ` (${porAprobar.length})` : ''}${borradores ? ` · ${textoBorradores}` : ''}` },
    ...(verDocumentos ? [{ key: 'documentos' as const, label: 'Documentos' }] : []),
  ];

  const cambiarVista = (v: 'lista' | 'provincia') => {
    const p = new URLSearchParams(searchParams);
    p.set('pestana', 'documentos');
    if (v === 'provincia') p.set('vista', 'provincia'); else p.delete('vista');
    setSearchParams(p, { replace: true });
  };
  const vistaControl = (
    <div className="doc-vista" role="group" aria-label="Ver los documentos">
      <button type="button" aria-pressed={vista === 'lista'} onClick={() => cambiarVista('lista')}>Lista</button>
      <button type="button" aria-pressed={vista === 'provincia'} onClick={() => cambiarVista('provincia')}>Por provincia</button>
    </div>
  );
  const quitarEntidad = () => {
    const p = new URLSearchParams(searchParams);
    p.delete('entidad');
    setSearchParams(p, { replace: true });
  };

  // «Tipo» va junto al buscador de cada tabla, como en Entidades y Contratos (2026-12-29).
  const filtroTipo = verDocumentos ? <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} /> : undefined;

  const Cabecera = enCP ? CPPageHeader : PageHeader;
  return (
    <div className="page-container">
      <Cabecera
        title="Documentos"
        description="Lo que te piden, lo que pides y los documentos de la empresa con su vigencia."
        actions={
          <>
            {pestana === 'documentos' && (
              <button type="button" className="btn-secondary" onClick={() => setAccion('tipos')} title="Ver o crear los tipos de documento"><ListChecks size={16} /> Tipos</button>
            )}
            {pestana === 'documentos' && puedeEscribirDocumentos
              ? <button type="button" className="auth-btn" onClick={() => setNuevo('guardo')}><Upload size={16} /> Subir documento</button>
              : <button type="button" className="auth-btn" onClick={() => setNuevo('pido')}><Send size={16} /> Pedir documento</button>}
          </>
        }
      />

      <div className="doc-pestanas">
        <PageTabs label="Documentos" value={pestana} onChange={(p) => irA(p)} tabs={tabs} />
      </div>
      {verDocumentos && porTipo.tipo && !(pestana === 'documentos' && vista === 'provincia') && (
        <p className="doc-nota-tipo">Solo lo de entidades {porTipo.tipo === 'PUBLICA' ? 'públicas' : 'privadas'}. Lo general de la empresa (provincias, armas, permisos propios) se ve con «Públicos y privados».</p>
      )}

      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      {borradorRecien !== null && (
        <AvisoBorrador
          solicitudId={borradorRecien}
          onCerrar={() => setBorradorRecien(null)}
          onEnviado={(t) => { setBorradorRecien(null); setAviso(t); cargarPedidos(true); cargarCP(true); cargarEntregar(true); }}
        />
      )}
      {(pestana === 'entregar' || pestana === 'por-aprobar') && <ErrorBanner mensaje={error} />}
      {pestana !== 'por-aprobar' && borradores > 0 && (
        <div className="doc-aviso-borrador">
          <span>{borradores === 1 ? 'Hay 1 pedido en borrador' : `Hay ${borradores} pedidos en borrador`} sin enviar: todavía no le {borradores === 1 ? 'ha' : 'han'} llegado a nadie.</span>
          <button type="button" className="btn-secondary btn-compacto" onClick={() => irA('por-aprobar')}>Ver y enviar</button>
        </div>
      )}

      {pestana === 'entregar' && (
        <PorEntregarTabla filtroTipo={filtroTipo} filas={paraMi} vacio={porEntregar.length ? sinDeTipo : null} loading={cargandoE} onRecargar={() => cargarEntregar(true)} />
      )}

      {pestana === 'por-aprobar' && !mesAtraso && (
        <BorradoresPorEnviar
          filas={todosPedidos}
          onAbrir={esCP ? (f) => navigate(f.entidadId === null ? `/contratacion-publica/mis-documentos?solicitud=${f.solicitudId}` : `/contratacion-publica/entidades/${f.entidadId}?solicitud=${f.solicitudId}`) : undefined}
          onEnviado={(t) => { setBorradorRecien(null); setAviso(t); cargarPedidos(true); cargarCP(true); cargarEntregar(true); }}
        />
      )}
      {pestana === 'por-aprobar' && (
        <PedidosTabla
          filtroTipo={filtroTipo}
          filas={mesAtraso ? atrasadosVistos : delTipo(todosPedidos)}
          loading={mesAtraso ? cargandoA : cargandoP || cargandoCP}
          onRecargar={() => { cargarPedidos(true); cargarCP(true); cargarAtrasados(true); }}
          chip={mesAtraso ? {
            etiqueta: 'Atrasados',
            texto: `${nombreDeMes(mesAtraso)}${deQuien ? ` · ${deQuien}` : ''}`,
            onQuitar: () => irA('por-aprobar'),
          } : undefined}
          conPidio={esCP}
          conIA={esCP}
          claveTabla="doc-por-aprobar"
          sinAvisoRevisar
          vacio={mesAtraso ? 'Nada atrasado en ese mes.' : (todosPedidos.length && sinDeTipo) || 'Todavía no has pedido documentos. Pulsa «Pedir documento».'}
          onAbrirPedido={esCP ? (f) => navigate(f.entidadId === null ? `/contratacion-publica/mis-documentos?solicitud=${f.solicitudId}` : `/contratacion-publica/entidades/${f.entidadId}?solicitud=${f.solicitudId}`, { state: { volverA: `${window.location.pathname}${window.location.search}` } }) : undefined}
        />
      )}

      {pestana === 'documentos' && vista === 'lista' && (
        <DocumentosTab
          puedeEscribir={puedeEscribirDocumentos}
          onRenovar={setRenovando}
          resaltarId={resaltarId}
          buscarInicial={searchParams.get('q') ?? undefined}
          accion={accion}
          onAccionAtendida={() => setAccion(null)}
          vistaControl={vistaControl}
          filtroTipo={filtroTipo}
          recargar={recargarLista}
          entidadId={entidadFiltro}
          onQuitarEntidad={quitarEntidad}
        />
      )}
      {pestana === 'documentos' && vista === 'provincia' && (
        <PorProvinciaTab puedeEscribir={puedeEscribirDocumentos} accion={accion} onAccionAtendida={() => setAccion(null)} vistaControl={vistaControl} />
      )}

      {nuevo && (
        <NuevoDocumentoModal
          tipos={tipos}
          puedeGuardar={puedeEscribirDocumentos}
          puedeEntidad={esCP}
          preset={{ modo: nuevo, ...(entidadFiltro ? { entidadId: entidadFiltro, alcance: 'ENTIDAD' as const } : {}) }}
          onClose={() => setNuevo(null)}
          onTipoCreado={(t) => setTipos((l) => [...l.filter((x) => x.id !== t.id), t])}
          onCreado={(r) => {
            setNuevo(null);
            setBorradorRecien(r.borradorSolicitudId ?? null);
            setAviso(r.borradorSolicitudId ? '' : r.aviso);
            setRecargarLista((n) => n + 1);
            cargarPedidos(true);
            cargarCP(true);
            cargarEntregar(true);
            if (r.modo === 'pido') irA('por-aprobar');
          }}
        />
      )}
      {/* «Renovar» abre el mismo «Pedir documento», ya lleno (2026-12-21). */}
      {renovando && (
        <NuevoDocumentoModal
          tipos={tipos}
          puedeGuardar={puedeEscribirDocumentos}
          puedeEntidad={esCP}
          preset={{
            modo: 'pido',
            renovarDocumentoId: renovando.id,
            tipoId: renovando.tipoId,
            titulo: renovando.nombre,
            alcance: renovando.alcance,
            ...(renovando.provincia ? { provincia: renovando.provincia } : {}),
            ...(renovando.entidadId ? { entidadId: renovando.entidadId } : {}),
            ...(renovando.armaId ? { armaId: renovando.armaId } : {}),
            ...(renovando.responsableId ? { personas: [renovando.responsableId] } : {}),
          }}
          onClose={() => setRenovando(null)}
          onTipoCreado={(t) => setTipos((l) => [...l.filter((x) => x.id !== t.id), t])}
          onCreado={(r) => { setRenovando(null); setBorradorRecien(r.borradorSolicitudId ?? null); setAviso(r.borradorSolicitudId ? '' : r.aviso); setRecargarLista((n) => n + 1); cargarPedidos(true); cargarCP(true); irA('por-aprobar'); }}
        />
      )}
    </div>
  );
}
