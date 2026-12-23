import { useRef, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import FormModal from '../common/FormModal';
import { importarPlan, vistaPreviaImportarPlan, type VistaPreviaPlan } from '../../services/contabilidad-plan.service';
import { mensajeDe } from '../../utils/facturacion';

type Lista = 'nuevas' | 'cambios' | 'errores';

/**
 * Importar el plan desde una hoja de cálculo (.xlsx o .csv). Se elige el archivo y, ANTES de guardar nada, se muestra qué
 * cuentas son nuevas, cuáles cambian y cuáles traen error. Importar no borra ninguna cuenta; las filas con error se dejan fuera.
 */
export default function PlanCuentasImportarModal({
  empresaId, empresaNombre, onClose, onImportado,
}: {
  empresaId: number;
  empresaNombre: string;
  onClose: () => void;
  onImportado: (r: { nuevas: number; cambios: number; errores: number }) => void;
}) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<VistaPreviaPlan | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [error, setError] = useState('');
  const [lista, setLista] = useState<Lista>('nuevas');
  const entrada = useRef<HTMLInputElement>(null);

  async function elegir(f: File | null) {
    setArchivo(f);
    setPrevia(null);
    setError('');
    if (!f) return;
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      setError('Ese tipo de archivo no se puede leer. Sube una hoja de cálculo (.xlsx) o un archivo .csv.');
      return;
    }
    setLeyendo(true);
    try {
      const p = await vistaPreviaImportarPlan(empresaId, f);
      setPrevia(p);
      setLista(p.resumen.nuevas ? 'nuevas' : p.resumen.cambios ? 'cambios' : 'errores');
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo leer la hoja. Revisa que tenga las columnas «Código» y «Nombre».'));
    } finally {
      setLeyendo(false);
    }
  }

  async function importar() {
    if (!archivo || !previa?.puedeAplicar) return;
    setImportando(true);
    setError('');
    try {
      const r = await importarPlan(empresaId, archivo);
      onImportado(r);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo importar el plan. No se guardó nada. Inténtalo de nuevo.'));
    } finally {
      setImportando(false);
    }
  }

  const r = previa?.resumen;
  const aplicar = (r?.nuevas ?? 0) + (r?.cambios ?? 0);
  const hayMas = (n: number) => (n > 300 ? <p className="gasto-ayuda">Se muestran las primeras 300 de {n}.</p> : null);

  return (
    <FormModal avisarAlDescartar
      title="Importar plan de cuentas"
      descripcion={`Sube la hoja con las cuentas de ${empresaNombre}. Antes de guardar verás qué se agrega y qué cambia; no se borra ninguna cuenta.`}
      onClose={onClose}
      onSubmit={importar}
      submitLabel={aplicar ? `Importar ${aplicar} ${aplicar === 1 ? 'cuenta' : 'cuentas'}` : 'Importar'}
      saving={importando}
      error={error}
      faltan={!previa && !leyendo ? [{ id: 'plan-archivo', etiqueta: 'Archivo' }] : previa && !previa.puedeAplicar ? [{ id: 'plan-archivo', etiqueta: 'Una hoja con cuentas nuevas o cambios', tipo: 'revisar' }] : []}
      tamano="lg"
    >
      <div className="form-group">
        <label htmlFor="plan-archivo">Hoja de cálculo</label>
        <div className="gasto-archivo">
          <input ref={entrada} id="plan-archivo" type="file" accept=".xlsx,.csv" style={{ display: 'none' }} onChange={(e) => elegir(e.target.files?.[0] ?? null)} />
          <button type="button" className="btn-secondary" onClick={() => entrada.current?.click()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FileSpreadsheet size={15} /> {archivo ? 'Elegir otra hoja' : 'Elegir hoja (.xlsx o .csv)'}
          </button>
          {archivo && <span>{archivo.name}</span>}
          {leyendo && <span className="gasto-ayuda">Leyendo…</span>}
        </div>
        <p className="gasto-ayuda">Columnas: Código y Nombre (obligatorias), Tipo, Cuenta padre, Es grupo y Activa. La descarga del plan sirve de modelo.</p>
      </div>

      {previa && r && (
        <>
          <div className="plan-previa-resumen">
            <div className="plan-previa-dato"><b>{r.nuevas}</b><span>Cuentas nuevas</span></div>
            <div className="plan-previa-dato"><b>{r.cambios}</b><span>Con cambios</span></div>
            <div className="plan-previa-dato"><b>{r.sinCambios}</b><span>Sin cambios</span></div>
            <div className={`plan-previa-dato${r.errores ? ' plan-previa-dato--error' : ''}`}><b>{r.errores}</b><span>Con error (quedan fuera)</span></div>
          </div>
          <div className="admin-tabs page-tabs page-tabs--pastilla" role="tablist" aria-label="Detalle de la hoja" style={{ marginTop: 4 }}>
            {([['nuevas', `Nuevas (${r.nuevas})`], ['cambios', `Cambios (${r.cambios})`], ['errores', `Errores (${r.errores})`]] as [Lista, string][]).map(([k, t]) => (
              <button key={k} type="button" role="tab" aria-selected={lista === k} className={`admin-tab ${lista === k ? 'active' : ''}`} onClick={() => setLista(k)}>{t}</button>
            ))}
          </div>
          <div className="plan-previa-lista" data-tablas-vivas="off">
            {lista === 'nuevas' && (previa.nuevas.length === 0 ? <p className="gasto-ayuda" style={{ padding: 10 }}>No hay cuentas nuevas.</p> : (
              <table><thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Cuenta padre</th><th>Función</th></tr></thead>
                <tbody>{previa.nuevas.map((c) => (
                  <tr key={c.codigo}><td className="num">{c.codigo}</td><td>{c.nombre}</td><td>{c.tipo}</td><td className="num">{c.padre ?? '—'}</td><td>{c.esGrupo ? 'Grupo' : 'Movimiento'}</td></tr>
                ))}</tbody></table>
            ))}
            {lista === 'cambios' && (previa.cambios.length === 0 ? <p className="gasto-ayuda" style={{ padding: 10 }}>Ninguna cuenta existente cambia.</p> : (
              <table><thead><tr><th>Código</th><th>Cuenta</th><th>Qué cambia</th></tr></thead>
                <tbody>{previa.cambios.map((c) => (
                  <tr key={c.codigo}><td className="num">{c.codigo}</td><td>{c.nombre}</td>
                    <td>{c.diferencias.map((d) => <div key={d.campo}><strong>{d.campo}:</strong> {d.antes} → {d.despues}</div>)}</td></tr>
                ))}</tbody></table>
            ))}
            {lista === 'errores' && (previa.errores.length === 0 ? <p className="gasto-ayuda" style={{ padding: 10 }}>La hoja no trae errores.</p> : (
              <table><thead><tr><th>Fila</th><th>Código</th><th>Problema</th></tr></thead>
                <tbody>{previa.errores.map((c, i) => (
                  <tr key={`${c.fila}-${i}`}><td className="num">{c.fila}</td><td className="num">{c.codigo || '—'}</td><td style={{ color: '#c53030' }}>{c.mensaje}</td></tr>
                ))}</tbody></table>
            ))}
          </div>
          {hayMas(lista === 'nuevas' ? r.nuevas : lista === 'cambios' ? r.cambios : r.errores)}
          {r.errores > 0 && <div className="gasto-nota gasto-nota--aviso">Las filas con error no se importan; el resto sí. Puedes corregir la hoja y volver a subirla: lo ya cargado quedará «sin cambios».</div>}
        </>
      )}
    </FormModal>
  );
}
