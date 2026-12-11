import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import { useToast } from '../../contexts/ToastContext';
import {
  getConfiguracionVentas,
  getTemplates,
  guardarSucursalesNumeracion,
  type SalesTemplate,
  type SucursalNumeracion,
} from '../../services/ventas.service';

const mensajeDe = (err: any, porDefecto: string) => {
  const m = err?.response?.data?.message;
  return (Array.isArray(m) ? m[0] : m) || porDefecto;
};

interface Fila { clave: string; nombre: string; prefijo: string; siguiente: string; ciudades: string }

const aFila = (s: SucursalNumeracion): Fila => ({
  clave: s.clave, nombre: s.nombre, prefijo: s.prefijo, siguiente: String(s.siguiente), ciudades: s.ciudades.join(', '),
});

// Sucursales cuyo prefijo encabeza el número de los documentos (Megamont Loja = ML, Megamont Guayaquil = MG).
// Cada una lleva su propia secuencia. Cambiar esto no toca los números ya emitidos.
export default function SucursalesNumeracionSection({ puedeEditar }: { puedeEditar: boolean }) {
  const { showToast } = useToast();
  const [filas, setFilas] = useState<Fila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [plantillas, setPlantillas] = useState<SalesTemplate[]>([]);
  const [usan, setUsan] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  // Se lee de nuevo cada vez que se abre la pestaña: el «próximo número» avanza solo al crear documentos.
  const cargar = () =>
    Promise.all([getConfiguracionVentas(), getTemplates()])
      .then(([config, lista]: [any, SalesTemplate[]]) => {
        setFilas((config.sucursales as SucursalNumeracion[]).map(aFila));
        setPlantillas(lista);
        // Sin nada guardado, el servidor aplica la numeración por sucursal a las plantillas «Megamont».
        setUsan(
          config.plantillasConSucursal
            ?? lista.filter((t) => t.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('megamont')).map((t) => t.id),
        );
      })
      .catch(() => setError('No se pudo cargar la numeración por sucursal. Intenta de nuevo.'))
      .finally(() => setCargando(false));
  useEffect(() => { cargar(); }, []);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const cambiar = (i: number, campo: keyof Fila, valor: string) =>
    setFilas((prev) => prev.map((f, k) => (k === i ? { ...f, [campo]: valor } : f)));

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      await guardarSucursalesNumeracion({
        sucursales: filas.map((f) => ({
          clave: f.clave || undefined,
          nombre: f.nombre,
          prefijo: f.prefijo,
          siguiente: Number(f.siguiente),
          ciudades: f.ciudades.split(',').map((c) => c.trim()).filter(Boolean),
        })),
        plantillas: usan,
      });
      showToast('Sucursales guardadas. Los números ya emitidos no cambian.', 'success');
      await cargar();
    } catch (err: any) {
      setError(mensajeDe(err, 'No se pudieron guardar las sucursales. Revisa los datos e intenta de nuevo.'));
    } finally {
      setGuardando(false);
    }
  };

  if (cargando) return <p style={{ color: '#888', fontSize: 13 }}>Cargando...</p>;

  return (
    <div>
      <div ref={errorRef}><ErrorBanner mensaje={error} /></div>

      <h3 style={{ fontSize: 14, margin: '0 0 8px' }}>Sucursales</h3>
      <p style={{ color: '#64748b', fontSize: 13, margin: '0 0 8px' }}>La sucursal solo cambia el prefijo del número. El número sigue el contador de la plantilla (Plantillas → Numeración).</p>
      {filas.length === 0 && <p style={{ color: '#888', fontSize: 13 }}>No hay sucursales: los documentos usan la numeración de su plantilla.</p>}
      {filas.map((f, i) => (
        <div className="cfg-herramientas" key={f.clave || `nueva-${i}`} style={{ alignItems: 'flex-end', marginBottom: 8 }}>
          <div className="form-group" style={{ flex: '1 1 160px', minWidth: 0 }}>
            <label htmlFor={`suc-nombre-${i}`}>Sucursal</label>
            <input id={`suc-nombre-${i}`} value={f.nombre} maxLength={60} disabled={!puedeEditar} placeholder="Loja" onChange={(e) => cambiar(i, 'nombre', e.target.value)} />
          </div>
          <div className="form-group" style={{ flex: '0 1 100px', minWidth: 0 }}>
            <label htmlFor={`suc-prefijo-${i}`}>Prefijo</label>
            <input id={`suc-prefijo-${i}`} value={f.prefijo} maxLength={10} disabled={!puedeEditar} placeholder="ML" onChange={(e) => cambiar(i, 'prefijo', e.target.value.toUpperCase())} />
          </div>
          <div className="form-group" style={{ flex: '1 1 200px', minWidth: 0 }}>
            <label htmlFor={`suc-ciu-${i}`}>Ciudades que la proponen</label>
            <input id={`suc-ciu-${i}`} value={f.ciudades} disabled={!puedeEditar} placeholder="Loja, Catamayo" onChange={(e) => cambiar(i, 'ciudades', e.target.value)} />
          </div>
          {puedeEditar && (
            <button type="button" className="btn-secondary" aria-label={`Quitar la sucursal ${f.nombre || i + 1}`} onClick={() => setFilas((prev) => prev.filter((_, k) => k !== i))}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ))}
      {puedeEditar && (
        <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          onClick={() => setFilas((prev) => [...prev, { clave: '', nombre: '', prefijo: '', siguiente: '1', ciudades: '' }])}>
          <Plus size={14} /> Agregar sucursal
        </button>
      )}

      <h3 style={{ fontSize: 14, margin: '20px 0 8px' }}>Plantillas que piden elegir sucursal</h3>
      <p style={{ fontSize: 12, color: '#4a5568', margin: '0 0 8px' }}>
        Solo aplica a plantillas que tienen un campo de número de contrato. El número queda como PREFIJO-00001.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {plantillas.map((t) => (
          <label key={t.id} style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={usan.includes(t.id)} disabled={!puedeEditar}
              onChange={(e) => setUsan((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id)))} />
            {t.name}
          </label>
        ))}
        {plantillas.length === 0 && <span style={{ color: '#888', fontSize: 13 }}>No hay plantillas todavía.</span>}
      </div>

      {puedeEditar && (
        <button className="auth-btn" style={{ marginTop: 16 }} disabled={guardando} onClick={guardar}>
          {guardando ? 'Guardando...' : 'Guardar sucursales'}
        </button>
      )}
    </div>
  );
}
