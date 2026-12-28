import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import FormModal from '../../common/FormModal';
import DateInput from '../../common/DateInput';
import BuscadorSelect, { type OpcionBuscador } from '../../common/BuscadorSelect';
import {
  actualizarDocumento, crearDocumento, getArmasDocumento, getEntidadesDocumento,
} from '../../../services/documentos.service';
import { useSinHistoricas } from '../../entidades/useSinHistoricas';
import type {
  AlcanceDocumento, ArmaOpcion, Documento, EntidadOpcion, ResponsableDocumento, TipoDocumento,
} from '../../../types/documentos';
import { ALCANCE_LABEL } from '../../../types/documentos';
import { PROVINCIAS } from '../../../utils/entidadClasificacion';
import ArchivoInput from './ArchivoInput';
import TipoDocumentoModal from './TipoDocumentoModal';
import { formatoFecha, mensajeError, restarDias, sumarMeses, textoDuracion } from './documentosUi';
import './documentos.css';

const ALCANCES: AlcanceDocumento[] = ['GENERAL', 'PROVINCIA', 'ENTIDAD', 'ARMA'];

export interface PresetDocumento {
  tipoId?: number;
  alcance?: AlcanceDocumento;
  provincia?: string;
  entidadId?: number;
  armaId?: number;
}

/**
 * Una sola ventana para «Nuevo documento» y «Actualizar». Cada alcance pide su dato: provincia, entidad (nombre y RUC) o arma
 * (serie, tipo y marca). «Vence» es una sola fecha y «Renovar desde» se calcula. Archivo, enlace y nota son opcionales salvo que
 * el tipo exija archivo o enlace. Actualizar con archivo o enlace nuevo deja lo anterior en «Versiones anteriores».
 */
export default function DocumentoFormModal({
  documento,
  modo = 'actualizar',
  preset,
  tipos,
  responsables,
  onClose,
  onSaved,
  onTipoCreado,
}: {
  /** null = documento nuevo. */
  documento: Documento | null;
  /**
   * Con documento: «editar» corrige cualquier dato (tipo y a qué aplica incluidos) y NO crea versión; «actualizar» carga el
   * archivo o enlace nuevo (lo anterior pasa a «Versiones anteriores»).
   */
  modo?: 'editar' | 'actualizar';
  preset?: PresetDocumento;
  tipos: TipoDocumento[];
  responsables: ResponsableDocumento[];
  onClose: () => void;
  onSaved: (aviso: string) => void;
  /** Se creó un tipo nuevo desde esta ventana: quien la abre recarga la lista de tipos. */
  onTipoCreado: (t: TipoDocumento) => void;
}) {
  const editando = !!documento;
  const corrigiendo = editando && modo === 'editar';
  const tipoBloqueado = editando && !corrigiendo;
  const [tipoId, setTipoId] = useState<number | ''>(documento?.tipoId ?? preset?.tipoId ?? '');
  const [alcance, setAlcance] = useState<AlcanceDocumento>(documento?.alcance ?? preset?.alcance ?? tipos.find((t) => t.id === preset?.tipoId)?.alcance ?? 'GENERAL');
  const [provincia, setProvincia] = useState(documento?.provincia ?? preset?.provincia ?? '');
  const [entidadId, setEntidadId] = useState<number | ''>(documento?.entidadId ?? preset?.entidadId ?? '');
  const [armaId, setArmaId] = useState<number | ''>(documento?.armaId ?? preset?.armaId ?? '');
  const [titulo, setTitulo] = useState(documento?.titulo ?? '');
  const [numero, setNumero] = useState(documento?.numero ?? '');
  const [emitidoEl, setEmitidoEl] = useState(documento?.emitidoEl ?? '');
  const [venceEl, setVenceEl] = useState(documento?.venceEl ?? '');
  const [responsableId, setResponsableId] = useState<number | string | ''>(documento?.responsableId ?? '');
  const [notas, setNotas] = useState(documento?.notas ?? '');
  const [enlace, setEnlace] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [entidades, setEntidades] = useState<EntidadOpcion[]>([]);
  const { visibles: entidadesVisibles, casilla: casillaInactivas } = useSinHistoricas(entidades, entidadId);
  const [armas, setArmas] = useState<ArmaOpcion[]>([]);
  const [creandoTipo, setCreandoTipo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const tipo = tipos.find((t) => t.id === tipoId) ?? null;
  const pideVence = !!tipo && tipo.vence;
  const exigeArchivo = !!tipo?.exigeArchivo;
  // Al actualizar, «lo anterior» ya cubre el requisito: solo se exige si el documento no tenía nada guardado.
  const yaTieneContenido = !!documento && (documento.tieneArchivo || !!documento.enlace);

  useEffect(() => {
    getEntidadesDocumento().then(setEntidades).catch((err) => console.error(err));
    getArmasDocumento().then(setArmas).catch((err) => console.error(err));
  }, []);

  const sugerido = tipo?.vigenciaMeses && emitidoEl ? sumarMeses(emitidoEl, tipo.vigenciaMeses) : null;
  const esSugerido = !!sugerido && venceEl === sugerido;
  const renovarDesde = pideVence && venceEl && tipo ? restarDias(venceEl, tipo.diasRenovar) : null;

  const elegirTipo = (id: number | string | '') => {
    const t = tipos.find((x) => x.id === id) ?? null;
    setTipoId(id === '' ? '' : Number(id));
    if (t && !editando) setAlcance(t.alcance);
  };
  const cambiarEmision = (v: string) => {
    setEmitidoEl(v);
    // Solo se propone si no hay vencimiento o si el que hay es el que se había propuesto antes (no pisa lo que se corrigió).
    if (tipo?.vigenciaMeses && v && (venceEl === '' || venceEl === sugerido)) setVenceEl(sumarMeses(v, tipo.vigenciaMeses));
  };

  const opcionesTipo = useMemo<OpcionBuscador[]>(() => tipos.map((t) => ({ value: t.id, label: t.nombre, detalle: ALCANCE_LABEL[t.alcance] })), [tipos]);
  const opcionesProvincia = useMemo<OpcionBuscador[]>(() => PROVINCIAS.map((p) => ({ value: p, label: p })), []);
  const opcionesEntidad = useMemo<OpcionBuscador[]>(
    () => entidadesVisibles.map((e) => ({ value: e.id, label: e.nombre, detalle: e.ruc ? `RUC ${e.ruc}` : 'Sin RUC' })),
    [entidadesVisibles],
  );
  const opcionesArma = useMemo<OpcionBuscador[]>(
    () => armas.map((a) => ({ value: a.id, label: `Serie ${a.serie}`, detalle: [a.clase, a.marca, a.modelo].filter(Boolean).join(' · ') || undefined })),
    [armas],
  );
  const opcionesPersona = useMemo<OpcionBuscador[]>(
    () => responsables.map((r) => ({ value: r.id, label: r.fullName, detalle: r.documentNumber ? `Cédula ${r.documentNumber}` : r.email })),
    [responsables],
  );

  const faltan = [
    ...(!tipoId ? [{ id: 'doc-tipo', etiqueta: 'Tipo de documento' }] : []),
    ...(alcance === 'PROVINCIA' && !provincia ? [{ id: 'doc-provincia', etiqueta: 'Provincia' }] : []),
    ...(alcance === 'ENTIDAD' && !entidadId ? [{ id: 'doc-entidad', etiqueta: 'Entidad' }] : []),
    ...(alcance === 'ARMA' && !armaId ? [{ id: 'doc-arma', etiqueta: 'Arma' }] : []),
    ...(pideVence && !venceEl && !fechaInvalida ? [{ id: 'doc-vence', etiqueta: 'Fecha de vencimiento' }] : []),
    ...(fechaInvalida ? [{ id: 'doc-vence', etiqueta: 'Revisar las fechas' }] : []),
    ...(!corrigiendo && exigeArchivo && !yaTieneContenido && !archivo && !enlace.trim() ? [{ id: 'doc-archivo', etiqueta: 'Archivo o enlace' }] : []),
  ];

  const guardar = async () => {
    setSaving(true);
    setError('');
    try {
      const datos = {
        tipoId: tipoId === '' ? undefined : tipoId,
        alcance,
        nombre: titulo.trim(),
        provincia: alcance === 'PROVINCIA' ? provincia : '',
        entidadId: alcance === 'ENTIDAD' && entidadId !== '' ? String(entidadId) : '',
        armaId: alcance === 'ARMA' && armaId !== '' ? String(armaId) : '',
        numero: numero.trim(),
        emisor: documento?.emisor ?? '',
        emitidoEl,
        venceEl: pideVence ? venceEl : '',
        responsableId: responsableId === '' ? '' : String(responsableId),
        notas: notas.trim(),
        enlace: corrigiendo ? '' : enlace.trim(),
      };
      if (documento) await actualizarDocumento(documento.id, datos, corrigiendo ? null : archivo);
      else await crearDocumento(datos, archivo);
      const nuevoContenido = !corrigiendo && (!!archivo || !!enlace.trim());
      onSaved(editando ? (nuevoContenido ? 'Documento actualizado. Lo anterior quedó en «Versiones anteriores».' : 'Documento actualizado.') : 'Documento guardado.');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo guardar el documento. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <FormModal
        title={corrigiendo ? 'Editar documento' : editando ? 'Actualizar documento' : 'Nuevo documento'}
        descripcion={corrigiendo
          ? 'Corrige cualquier dato. No se crea una versión nueva: para cargar el archivo nuevo usa «Actualizar».'
          : tipo?.descripcion ?? (editando ? 'Sube el archivo o enlace nuevo: lo anterior queda en «Versiones anteriores».' : 'Elige el tipo y completa lo que ya tengas. El archivo es opcional.')}
        tamano="md"
        alineado
        onClose={onClose}
        onSubmit={guardar}
        submitLabel={corrigiendo ? 'Guardar cambios' : editando ? 'Guardar' : 'Guardar documento'}
        saving={saving}
        error={error}
        faltan={faltan}
      >
        <div className="form-group">
          <label htmlFor="doc-tipo">Tipo de documento *</label>
          {tipoBloqueado ? (
            <input id="doc-tipo" type="text" value={documento?.tipoNombre ?? ''} disabled readOnly />
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <BuscadorSelect id="doc-tipo" value={tipoId} options={opcionesTipo} onChange={elegirTipo} placeholder="Elige un tipo…" />
              </div>
              <button type="button" className="btn-secondary" onClick={() => setCreandoTipo(true)} title="Crear un tipo que todavía no existe"><Plus size={14} /> Tipo nuevo</button>
            </div>
          )}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="doc-alcance">A qué aplica</label>
            {tipoBloqueado ? (
              <input id="doc-alcance" type="text" value={ALCANCE_LABEL[alcance]} disabled readOnly />
            ) : (
              <select className="sel-propio" id="doc-alcance" value={alcance} onChange={(e) => setAlcance(e.target.value as AlcanceDocumento)}>
                {ALCANCES.map((a) => <option key={a} value={a}>{ALCANCE_LABEL[a]}</option>)}
              </select>
            )}
          </div>
          <div className="form-group">
            {alcance === 'PROVINCIA' && (
              <>
                <label htmlFor="doc-provincia">Provincia *</label>
                <BuscadorSelect id="doc-provincia" value={provincia} options={opcionesProvincia} onChange={(v) => setProvincia(String(v))} placeholder="Elige la provincia…" />
              </>
            )}
            {alcance === 'ENTIDAD' && (
              <>
                <label htmlFor="doc-entidad">Entidad *</label>
                <BuscadorSelect id="doc-entidad" value={entidadId} options={opcionesEntidad} onChange={(v) => setEntidadId(v === '' ? '' : Number(v))} placeholder="Busca por nombre o RUC…" sinOpciones="No hay entidades" />
                {casillaInactivas}
              </>
            )}
            {alcance === 'ARMA' && (
              <>
                <label htmlFor="doc-arma">Arma *</label>
                <BuscadorSelect id="doc-arma" value={armaId} options={opcionesArma} onChange={(v) => setArmaId(v === '' ? '' : Number(v))} placeholder="Busca por serie, tipo o marca…" sinOpciones="No hay armas en el inventario" />
              </>
            )}
            {alcance === 'GENERAL' && (
              <>
                <label htmlFor="doc-general">Dato</label>
                <input id="doc-general" type="text" value="Toda la empresa" disabled readOnly />
              </>
            )}
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="doc-titulo">Título</label>
            <input id="doc-titulo" type="text" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={160} placeholder="Opcional: si no, se usa el tipo" />
          </div>
          <div className="form-group">
            <label htmlFor="doc-numero">Número</label>
            <input id="doc-numero" type="text" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={80} placeholder="Opcional" />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="doc-emision">Emitido</label>
            <DateInput id="doc-emision" value={emitidoEl} onChange={cambiarEmision} onInvalidoChange={setFechaInvalida} />
          </div>
          <div className="form-group">
            <label htmlFor="doc-vence">Vence{pideVence ? ' *' : ''}</label>
            {!tipo ? (
              <input id="doc-vence" type="text" value="" disabled readOnly placeholder="Primero elige el tipo" />
            ) : pideVence ? (
              <DateInput id="doc-vence" value={venceEl} onChange={setVenceEl} onInvalidoChange={setFechaInvalida} />
            ) : (
              <input id="doc-vence" type="text" value="No vence" disabled readOnly />
            )}
          </div>
        </div>
        {pideVence && (
          <div className="doc-renovar-desde" style={{ marginTop: -6, marginBottom: 12 }}>
            {esSugerido && tipo?.vigenciaMeses && <>Vence {textoDuracion(tipo.vigenciaMeses)} después de la emisión; corrígelo si el documento dice otra fecha. </>}
            {renovarDesde ? <>Renovar desde: <b>{formatoFecha(renovarDesde)}</b> ({tipo?.diasRenovar} días antes).</> : <>«Renovar desde» se calcula con el vencimiento.</>}
          </div>
        )}

        <div className="form-group">
          <label htmlFor="doc-responsable">Responsable</label>
          <BuscadorSelect id="doc-responsable" value={responsableId} options={opcionesPersona} onChange={setResponsableId} placeholder="Busca por nombre…" vacio="Sin asignar" sinOpciones="No hay personas disponibles" />
          <small style={{ color: '#718096' }}>Recibe los avisos de vencimiento y renovación.</small>
        </div>

        {!corrigiendo && (<>
        <div className="form-group">
          <label htmlFor="doc-archivo">Archivo (PDF){exigeArchivo && !yaTieneContenido ? ' o enlace *' : ''}</label>
          <ArchivoInput id="doc-archivo" archivo={archivo} onChange={setArchivo} onError={setError} />
          {editando && !archivo && (
            <small style={{ color: '#718096' }}>Elige otro archivo solo si renuevas: el actual queda en «Versiones anteriores», no se borra.</small>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="doc-enlace">Enlace</label>
          <input id="doc-enlace" type="url" value={enlace} onChange={(e) => setEnlace(e.target.value)} maxLength={2000} placeholder="https://… (opcional, si no hay archivo)" />
        </div>
        </>)}

        <div className="form-group">
          <label htmlFor="doc-notas">Nota</label>
          <textarea id="doc-notas" rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={2000} placeholder="Opcional" />
        </div>
      </FormModal>

      {creandoTipo && (
        <TipoDocumentoModal
          tipo={null}
          tipos={tipos}
          onClose={() => setCreandoTipo(false)}
          onGuardado={(t) => { setCreandoTipo(false); onTipoCreado(t); setTipoId(t.id); setAlcance(t.alcance); }}
          onUsarExistente={(t) => { setCreandoTipo(false); elegirTipo(t.id); }}
        />
      )}
    </>
  );
}
