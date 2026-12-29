import { Fragment, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import type { AccionExiste, CampoImportacion, EstadoFilaImportacion, FilaImportacionRevisada } from '../../../services/padron.service';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import ColumnFilter, { ChipsFiltros } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ColumnPickerMenu from '../../common/ColumnPickerMenu';
import { diaLegible } from './fechas';

const ESTADO: Record<EstadoFilaImportacion, { texto: string; plural: string; bg: string; fg: string }> = {
  NUEVO: { texto: 'Nuevo', plural: 'Nuevas', bg: '#c6f6d5', fg: '#276749' },
  EXISTE: { texto: 'Ya existe', plural: 'Ya existen', bg: '#bfdbfe', fg: '#1d4ed8' },
  DUPLICADO_ARCHIVO: { texto: 'Repetida en el archivo', plural: 'Repetidas', bg: '#fefcbf', fg: '#975a16' },
  ERROR: { texto: 'Con errores', plural: 'Con errores', bg: '#fed7d7', fg: '#c53030' },
  EXCLUIDA: { texto: 'Excluida', plural: 'Excluidas', bg: '#edf2f7', fg: '#718096' },
};
const ESTADOS = Object.keys(ESTADO) as EstadoFilaImportacion[];

const ACCIONES: { valor: AccionExiste; texto: string }[] = [
  { valor: 'ACTUALIZAR_VACIOS', texto: 'Solo completar lo que falta' },
  { valor: 'ACTUALIZAR_TODO', texto: 'Reemplazar con lo del archivo' },
  { valor: 'SALTAR', texto: 'No cambiar' },
];

/** Las tres de identidad siempre se ven; el resto se elige en «Columnas». */
const FIJAS = ['cedula', 'apellidos', 'nombres'];
const ANCHO: Record<string, number> = { cedula: 124, apellidos: 180, nombres: 160, grupo: 240, cargo: 152, bachiller: 92, nivelI: 92, nivelII: 92, nivelIFecha: 120, nivelIIFecha: 120, ultimoEntrenamiento: 132, fechaIngreso: 120, sexo: 112, estadoCivil: 132, telefono: 124, correo: 190, lugarResidencia: 140 };
const DE_LISTA = ['sino', 'sexo', 'estadoCivil', 'lista', 'cargo'];

const esIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const mostrar = (v: string, tipo: string) => (tipo === 'fecha' && esIso(v) ? diaLegible(v) : v);
/** Una fila con errores o repetida no se puede cargar mientras siga así. */
/** La entidad se muestra con el nombre del sistema cuando se encontró; si no, como viene. */
const valorDe = (f: FilaImportacionRevisada, k: string) => (k === 'grupo' ? f.entidad ?? f.valores.grupo ?? '' : f.valores[k] ?? '');
const noEncontrada = (f: FilaImportacionRevisada) => !!f.valores.grupo && !f.entidad;
/** Mismo nombre sin importar mayúsculas, tildes ni espacios. */
export const claveEntidad = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const bloqueaCasilla = (f: FilaImportacionRevisada) => f.estado === 'ERROR' || f.estado === 'DUPLICADO_ARCHIVO';
const marcada = (f: FilaImportacionRevisada) => f.incluir && !bloqueaCasilla(f);

/** Casilla de «todas / ninguna», con el estado intermedio cuando solo hay algunas marcadas. */
function CasillaGrupo({ filas, onCambiar, etiqueta }: { filas: FilaImportacionRevisada[]; onCambiar: (ns: number[], incluir: boolean) => void; etiqueta: string }) {
  const elegibles = filas.filter((f) => !bloqueaCasilla(f));
  const n = elegibles.filter((f) => f.incluir).length;
  const todas = elegibles.length > 0 && n === elegibles.length;
  return (
    <input
      type="checkbox"
      checked={todas}
      ref={(el) => { if (el) el.indeterminate = n > 0 && !todas; }}
      disabled={filas.length === 0}
      onChange={() => onCambiar(filas.map((f) => f.n), !todas)}
      aria-label={etiqueta}
      title={etiqueta}
    />
  );
}

interface Props {
  filas: FilaImportacionRevisada[];
  columnas: string[];
  campos: Map<string, CampoImportacion>;
  cargos: string[];
  variasHojas: boolean;
  /** Entidades del sistema, para elegir o corregir la de cada persona. */
  entidades: string[];
  /** Sin permiso para crear entidades no llega, y el botón no se muestra. */
  onCrearEntidad?: (texto: string) => void;
  onEditar: (n: number, clave: string, valor: string) => void;
  onConfirmar: () => void;
  onElegir: (n: number, clave: string, valor: string) => void;
  onIncluir: (ns: number[], incluir: boolean) => void;
  onAccion: (n: number, accion: AccionExiste) => void;
  onAccionTodas: (accion: AccionExiste) => void;
}

/** En qué listado va a quedar la persona: cambia con el cargo del archivo y con lo que se elija para las que ya existen. */
function listaDe(f: FilaImportacionRevisada): string {
  if (f.errores.some((e) => e.campo === 'cargo')) return '—';
  const cambiaCargo = !!f.valores.cargo && f.accion !== 'SALTAR' && (f.accion === 'ACTUALIZAR_TODO' || !f.existe?.cargo || f.existe.cargo === f.valores.cargo);
  const area = f.estado === 'EXISTE' && f.existe && !cambiaCargo ? f.existe.area : f.lista;
  return area === 'ADMINISTRATIVO' ? 'Administrativo' : 'Guardias';
}

export default function BorradorImportacion({
  filas, columnas, campos, cargos, variasHojas, entidades, onCrearEntidad, onEditar, onConfirmar, onElegir, onIncluir, onAccion, onAccionTodas,
}: Props) {
  const [busca, setBusca] = useState('');
  const [orden, setOrden] = useState<string[] | null>(null);
  // Se recuerda en la cuenta qué columnas se ocultaron (cada archivo trae las suyas).
  const ocultas = useColumnPreferences('rrhh-importar-guardias-ocultas', []);

  const etiqueta = (k: string) =>
    k === 'grupo' ? 'Entidad' : campos.get(k)?.etiqueta.replace(' (Sí/No)', '').replace('Reentrenamiento: última fecha', 'Reentrenamiento') ?? k;

  const opcionales = columnas.filter((k) => !FIJAS.includes(k));
  const enOrden = orden ? [...orden.filter((k) => opcionales.includes(k)), ...opcionales.filter((k) => !orden.includes(k))] : opcionales;
  // Una columna oculta vuelve a verse si tiene un error: hay que poder corregirlo.
  const visibles = [...FIJAS, ...enOrden.filter((k) => !ocultas.visible.includes(k) || filas.some((f) => f.errores.some((e) => e.campo === k)))];

  const buscadas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q ? filas.filter((f) => [...Object.values(f.valores), f.entidad ?? ''].some((v) => v.toLowerCase().includes(q))) : filas;
  }, [filas, busca]);

  const cf = useColumnFilters<FilaImportacionRevisada>(buscadas, [
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', etiquetasConocidas: Object.fromEntries(Object.entries(ESTADO).map(([k, v]) => [k, v.texto])), getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO[f.estado].texto }) },
    { key: 'lista', etiqueta: 'Quedará en', tipo: 'valores', getValues: (f) => listaDe(f) },
    ...columnas.map((k) =>
      k === 'grupo' || DE_LISTA.includes(campos.get(k)?.tipo ?? '')
        ? { key: k, etiqueta: etiqueta(k), tipo: 'valores' as const, vacio: 'Vacío', getValues: (f: FilaImportacionRevisada) => valorDe(f, k) }
        : { key: k, etiqueta: etiqueta(k), tipo: 'texto' as const, getValue: (f: FilaImportacionRevisada) => mostrar(f.valores[k] ?? '', campos.get(k)?.tipo ?? '') },
    ),
  ]);

  const conteo = useMemo(() => {
    const c = Object.fromEntries(ESTADOS.map((e) => [e, 0])) as Record<EstadoFilaImportacion, number>;
    for (const f of filas) c[f.estado]++;
    return c;
  }, [filas]);
  const filtroEstado = cf.filtros.estado?.tipo === 'valores' ? cf.filtros.estado.incluir : null;
  const limpiar = () => { cf.limpiar(); setBusca(''); };

  // Con grupos en el archivo y sin un orden elegido, las filas se muestran bajo el nombre de su grupo.
  const ordenado = ['estado', 'lista', ...columnas].some((k) => !!cf.ordenDe(k).activo);
  const porGrupo = !ordenado && filas.some((f) => f.valores.grupo);
  const tituloDe = (f: FilaImportacionRevisada) => (noEncontrada(f) ? `${f.valores.grupo} (no encontrada)` : valorDe(f, 'grupo'));
  const tramos: { grupo: string | null; filas: FilaImportacionRevisada[] }[] = [];
  for (const f of cf.filas) {
    const g = porGrupo ? tituloDe(f) : null;
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && ultimo.grupo === g) ultimo.filas.push(f);
    else tramos.push({ grupo: g, filas: [f] });
  }

  // «Crear entidad» sale una sola vez por nombre no encontrado: en la cabecera de su bloque o, sin bloques, en su primera fila.
  const conBoton = new Set<string>();
  const filaConBoton = new Set<number>();
  const tramoConBoton = new Map<number, string>();
  if (onCrearEntidad) {
    tramos.forEach((t, i) => {
      for (const f of t.filas) {
        const k = noEncontrada(f) ? claveEntidad(f.valores.grupo) : '';
        if (!k || conBoton.has(k)) continue;
        conBoton.add(k);
        if (porGrupo) tramoConBoton.set(i, f.valores.grupo);
        else filaConBoton.add(f.n);
      }
    });
  }
  const botonCrear = (texto: string) => (
    <button type="button" className="btn-secondary imp-crear-entidad" onClick={() => onCrearEntidad?.(texto)} aria-label={`Crear entidad ${texto}`}>
      <Plus size={13} aria-hidden /> Crear entidad
    </button>
  );

  // Si el archivo no trae fecha de ingreso, el aviso sería el mismo en cada fila: se dice una sola vez arriba.
  const sinIngreso = !columnas.includes('fechaIngreso');
  const avisosDe = (f: FilaImportacionRevisada) => (sinIngreso ? f.avisos.filter((a) => a.campo !== 'fechaIngreso') : f.avisos);

  const celda = (f: FilaImportacionRevisada, clave: string) => {
    const def = campos.get(clave);
    const tipo = def?.tipo ?? 'texto';
    const valor = f.valores[clave] ?? '';
    const err = f.errores.find((e) => e.campo === clave);
    const aviso = f.avisos.find((a) => a.campo === clave);
    const comun = {
      className: `imp-celda${err ? ' imp-celda--error' : aviso ? ' imp-celda--aviso' : ''}`,
      title: err?.mensaje ?? aviso?.mensaje ?? (f.incluir ? 'Haz clic para corregir' : 'Marca la fila para poder corregirla'),
      disabled: !f.incluir,
      'aria-label': `${etiqueta(clave)}, fila ${f.fila}`,
      'aria-invalid': !!err,
    } as const;
    if (clave === 'grupo') {
      const actual = valorDe(f, clave);
      const sin = noEncontrada(f);
      return (
        <>
          <select {...comun} className={`imp-celda${sin ? ' imp-celda--aviso' : ''}`} value={actual}
            title={f.valores.grupo ? `En el archivo: ${f.valores.grupo}` : comun.title} onChange={(e) => onElegir(f.n, clave, e.target.value)}>
            <option value="">—</option>
            {sin && <option value={actual}>{actual}</option>}
            {entidades.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          {sin && <small className="imp-repetido">No encontrada</small>}
          {filaConBoton.has(f.n) && botonCrear(f.valores.grupo)}
        </>
      );
    }
    if (DE_LISTA.includes(tipo)) {
      const opciones = tipo === 'sino' ? ['Sí', 'No'] : tipo === 'sexo' ? ['Masculino', 'Femenino'] : tipo === 'estadoCivil' ? ['Soltero/a', 'Casado/a', 'Unión de hecho', 'Divorciado/a', 'Viudo/a']
        : tipo === 'cargo' ? cargos : (def?.opciones ?? []);
      const extra = valor && !opciones.includes(valor) ? [valor] : [];
      return (
        <select {...comun} value={valor} onChange={(e) => onElegir(f.n, clave, e.target.value)}>
          <option value="">{tipo === 'cargo' ? 'Guardia (por defecto)' : '—'}</option>
          {[...opciones, ...extra].map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    return (
      <input
        {...comun}
        type="text"
        value={mostrar(valor, tipo)}
        placeholder={tipo === 'fecha' ? 'dd/mm/aaaa' : err ? 'Escribe aquí' : undefined}
        autoComplete="off"
        onChange={(e) => onEditar(f.n, clave, e.target.value)}
        onBlur={onConfirmar}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
    );
  };

  const nAncho = 4 + visibles.length;

  return (
    <>
      <p className="imp-guia">
        Marca o desmarca las personas que quieres cargar. Puedes corregir cualquier dato haciendo clic en la celda.
        {filas.some((f) => f.valores.grupo) && <> La entidad queda anotada en la ficha; el puesto se asigna después desde la ficha.</>}
        {conteo.ERROR > 0 && <> Las filas con errores no se cargan: corrige la celda en rojo y la fila queda marcada sola.</>}
        {sinIngreso && conteo.NUEVO > 0 && <> El archivo no trae fecha de ingreso: las fichas se crean sin ella y la completas después.</>}
      </p>
      <div className="imp-resumen" role="group" aria-label="Filtrar por estado">
        <button type="button" className={`imp-chip${!filtroEstado ? ' activo' : ''}`} onClick={() => cf.quitar('estado')} aria-pressed={!filtroEstado}>
          <b>{filas.length}</b> Todas
        </button>
        {ESTADOS.map((e) => {
          const activo = filtroEstado?.length === 1 && filtroEstado[0] === e;
          return (
            <button key={e} type="button" className={`imp-chip${activo ? ' activo' : ''}`} aria-pressed={activo} disabled={conteo[e] === 0 && !activo}
              onClick={() => (activo ? cf.quitar('estado') : cf.fijar('estado', { tipo: 'valores', incluir: [e] }))}>
              <i style={{ background: ESTADO[e].fg }} aria-hidden /><b>{conteo[e]}</b> {ESTADO[e].plural}
            </button>
          );
        })}
      </div>
      <div className="imp-barra">
        <label className="imp-buscar">
          <Search size={14} aria-hidden />
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nombre, cédula o entidad…" aria-label="Buscar en el borrador" />
        </label>
        {conteo.EXISTE > 0 && (
          <label className="imp-masiva">
            Para las ya registradas:
            <select value="" onChange={(e) => { if (e.target.value) onAccionTodas(e.target.value as AccionExiste); }} aria-label="Qué hacer con todas las que ya están registradas">
              <option value="">Elegir para todas…</option>
              {ACCIONES.map((a) => <option key={a.valor} value={a.valor}>{a.texto}</option>)}
            </select>
          </label>
        )}
        <span className="imp-barra-fin">
          <ColumnPickerMenu
            columns={opcionales.map((k) => ({ key: k, label: etiqueta(k) }))}
            visible={enOrden.filter((k) => !ocultas.visible.includes(k))}
            fixedLabel="Cédula, apellidos y nombres"
            disabled={opcionales.length === 0}
            disabledTitle="El archivo no trae más columnas"
            onApply={(keys) => { setOrden(keys); void ocultas.set(opcionales.filter((k) => !keys.includes(k))); }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!cf.hayFiltros && !busca} />
        </span>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="imp-tabla-envoltura imp-tabla-envoltura--borrador" data-tablas-vivas="off">
        <table className="imp-borrador">
          <thead>
            <tr>
              <th className="imp-c-inc"><CasillaGrupo filas={cf.filas} onCambiar={onIncluir} etiqueta="Marcar o desmarcar todas las que se ven" /></th>
              <th className="imp-c-fila">Fila</th>
              <th className="imp-c-estado">Estado <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
              <th className="imp-c-lista">Quedará en <ColumnFilter cf={cf} col="lista" orden={cf.ordenDe('lista')} /></th>
              {visibles.map((k) => <th key={k} style={{ minWidth: ANCHO[k] ?? 110 }}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>)}
            </tr>
          </thead>
          <tbody>
            {cf.filas.length === 0 && (
              <tr><td colSpan={nAncho} className="imp-vacio">No hay filas que coincidan. <button type="button" className="btn-secondary" onClick={limpiar}>Ver todas</button></td></tr>
            )}
            {tramos.map((t, i) => (
              <Fragment key={`${t.grupo}-${i}`}>
                {t.grupo !== null && (
                  <tr className={`imp-grupo${noEncontrada(t.filas[0]) ? ' imp-grupo--sin' : ''}`}>
                    <td className="imp-c-inc"><CasillaGrupo filas={t.filas} onCambiar={onIncluir} etiqueta={`Marcar o desmarcar la entidad ${t.grupo || 'sin entidad'}`} /></td>
                    <td colSpan={nAncho - 1}>
                      <span className="imp-grupo-nombre">{(noEncontrada(t.filas[0]) ? t.filas[0].valores.grupo : t.grupo) || 'Sin entidad'} <small>{t.filas.filter(marcada).length} de {t.filas.length} marcadas</small>
                        {noEncontrada(t.filas[0]) && <span className="imp-grupo-aviso"><AlertTriangle size={13} aria-hidden /> No existe en el sistema</span>}
                        {tramoConBoton.has(i) && botonCrear(tramoConBoton.get(i)!)}
                      </span>
                    </td>
                  </tr>
                )}
                {t.filas.map((f) => {
                  const est = ESTADO[f.estado];
                  const conNota = f.errores.length > 0 || avisosDe(f).length > 0 || !!f.duplicadaDe || (f.estado === 'EXISTE' && !!f.existe);
                  return (
                    <Fragment key={f.n}>
                      <tr data-fila={f.fila} className={`imp-fila${f.incluir ? '' : ' imp-excluida'}${conNota ? ' imp-fila--con-nota' : ''}`}>
                        <td className="imp-c-inc">
                          <input type="checkbox" checked={marcada(f)} disabled={bloqueaCasilla(f)} onChange={() => onIncluir([f.n], !f.incluir)}
                            aria-label={`Cargar la fila ${f.fila}`} title={f.estado === 'ERROR' ? 'Corrige la celda en rojo para poder cargarla' : f.estado === 'DUPLICADO_ARCHIVO' ? 'La misma cédula ya está más arriba' : 'Cargar esta persona'} />
                        </td>
                        <td className="imp-c-fila" title={variasHojas ? f.hoja : undefined}>{f.fila}{variasHojas && <small>{f.hoja}</small>}</td>
                        <td className="imp-c-estado"><span className="status-badge" style={{ background: est.bg, color: est.fg }}>{est.texto}</span></td>
                        <td className="imp-c-lista">{listaDe(f)}</td>
                        {visibles.map((k) => <td key={k}>{celda(f, k)}</td>)}
                      </tr>
                      {conNota && (
                        <tr className={`imp-nota-fila${f.incluir ? '' : ' imp-excluida'}`}>
                          <td colSpan={4} />
                          <td colSpan={visibles.length}>
                            <div className="imp-nota-caja">
                              {f.errores.map((e, j) => <span key={`e${j}`} className="imp-err">{e.mensaje}</span>)}
                              {f.duplicadaDe && <span className="imp-av">Misma cédula que la fila {filas.find((x) => x.n === f.duplicadaDe)?.fila ?? f.duplicadaDe}: se salta.</span>}
                              {avisosDe(f).map((a, j) => <span key={`a${j}`} className="imp-av">{a.mensaje}</span>)}
                              {f.estado === 'EXISTE' && f.existe && (
                                <span className="imp-existe">
                                  Ya está registrado como <b title={f.existe.nombre}>{f.existe.nombre}</b>:
                                  <select value={f.accion ?? 'ACTUALIZAR_VACIOS'} onChange={(e) => onAccion(f.n, e.target.value as AccionExiste)} disabled={!f.incluir} aria-label={`Qué hacer con ${f.existe.nombre}`}>
                                    {ACCIONES.map((a) => <option key={a.valor} value={a.valor}>{a.texto}</option>)}
                                  </select>
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
