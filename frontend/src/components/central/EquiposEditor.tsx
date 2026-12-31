import { Plus, Trash2 } from 'lucide-react';
import { enlaceCamaraValido, ETIQUETA_EQUIPO, TIPOS_EQUIPO } from '../../utils/central';
import type { Equipo, TipoEquipo, Zona } from '../../types/central';

const NUEVO: Equipo = { tipo: 'PANEL', marca: '', ubicacion: '', zona: '', enlace: '', estado: 'INSTALADO' };

/** Paneles, cámaras y demás aparatos de la cuenta. «Retirado» conserva el dato; el basurero es para lo agregado por error. */
export default function EquiposEditor({ equipos, zonas, onCambio, soloLectura }: {
  equipos: Equipo[];
  zonas: Zona[];
  onCambio: (e: Equipo[]) => void;
  soloLectura: boolean;
}) {
  const cambiar = (i: number, parte: Partial<Equipo>) => onCambio(equipos.map((e, j) => (j === i ? { ...e, ...parte } : e)));
  return (
    <fieldset className="central-bloque central-fieldset" disabled={soloLectura} id="cc-equipos">
      <h4>Equipos y cámaras</h4>
      {equipos.length > 0 && (
        <div className="central-filas central-filas--equipo central-filas-cab">
          <span>Tipo</span><span>Marca y modelo</span><span>Ubicación</span><span>Zona</span><span>Enlace de la cámara</span><span>Estado</span><span />
        </div>
      )}
      {equipos.map((e, i) => (
        <div key={i} className="central-filas central-filas--equipo form-group">
          <div className="central-celda"><span>Tipo</span>
            <select value={e.tipo} aria-label={`Tipo del equipo ${i + 1}`}
              onChange={(ev) => { const tipo = ev.target.value as TipoEquipo; cambiar(i, { tipo, ...(tipo === 'CAMARA' ? {} : { enlace: '' }) }); }}>
              {TIPOS_EQUIPO.map((t) => <option key={t} value={t}>{ETIQUETA_EQUIPO[t]}</option>)}
            </select>
          </div>
          <div className="central-celda"><span>Marca y modelo</span>
            <input value={e.marca ?? ''} onChange={(ev) => cambiar(i, { marca: ev.target.value })} aria-label={`Marca y modelo del equipo ${i + 1}`} placeholder="Ej: Hikvision" maxLength={80} />
          </div>
          <div className="central-celda"><span>Ubicación</span>
            <input value={e.ubicacion ?? ''} onChange={(ev) => cambiar(i, { ubicacion: ev.target.value })} aria-label={`Ubicación del equipo ${i + 1}`} placeholder="Ej: Entrada" maxLength={120} />
          </div>
          <div className="central-celda"><span>Zona</span>
            <select value={e.zona ?? ''} onChange={(ev) => cambiar(i, { zona: ev.target.value })} aria-label={`Zona del equipo ${i + 1}`}
              title={zonas.find((z) => z.numero === e.zona)?.nombre}>
              <option value="">—</option>
              {zonas.filter((z) => z.numero.trim()).map((z, k) => <option key={k} value={z.numero}>{z.numero} {z.nombre}</option>)}
              {e.zona && !zonas.some((z) => z.numero === e.zona) && <option value={e.zona}>{e.zona} (ya no existe)</option>}
            </select>
          </div>
          <div className="central-celda"><span>Enlace de la cámara</span>
            {e.tipo === 'CAMARA'
              ? <input value={e.enlace ?? ''} onChange={(ev) => cambiar(i, { enlace: ev.target.value })} aria-label={`Enlace de la cámara ${i + 1}`} aria-invalid={!enlaceCamaraValido(e.enlace)} placeholder="Ej: https://…" maxLength={500} />
              : <span className="central-vacio">No aplica</span>}
          </div>
          <div className="central-celda"><span>Estado</span>
            <select value={e.estado} onChange={(ev) => cambiar(i, { estado: ev.target.value as Equipo['estado'] })} aria-label={`Estado del equipo ${i + 1}`}>
              <option value="INSTALADO">Instalado</option>
              <option value="RETIRADO">Retirado</option>
            </select>
          </div>
          {soloLectura ? <span /> : (
            <button type="button" className="btn-secondary icon-btn" onClick={() => onCambio(equipos.filter((_, j) => j !== i))} title="Quitar (solo si se agregó por error)" aria-label={`Quitar el equipo ${i + 1}`}>
              <Trash2 size={14} color="#c53030" />
            </button>
          )}
        </div>
      ))}
      {equipos.length === 0 && <p className="central-vacio">Sin equipos registrados.</p>}
      {equipos.some((e) => e.tipo === 'CAMARA') && <p className="central-nota">No pongas usuarios ni contraseñas en el enlace: lo ven todos los operadores.</p>}
      {!soloLectura && (
        <button type="button" className="btn-secondary central-agregar" onClick={() => onCambio([...equipos, { ...NUEVO }])}>
          <Plus size={14} /> Agregar equipo
        </button>
      )}
    </fieldset>
  );
}
