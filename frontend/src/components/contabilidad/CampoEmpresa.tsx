import { useEffect, useRef } from 'react';
import SelectPropio from './SelectPropio';
import { getEmisorSugerido, useEmpresasContab } from '../../services/contabilidad-empresas.service';

/**
 * Campo obligatorio «Empresa» (o «Empresa que factura») de todo formulario que CREA algo en Contabilidad.
 * Propone sola: la única marcada en el filtro de arriba, la empresa del pilar o línea de servicio del cliente o
 * contrato (`pilar`: GEMESEG, MEGAMONT o ADASMEG) y, si solo hay una activa, esa. Siempre se puede cambiar.
 * No se muestra en documentos ligados (nota de crédito, retención, cobro): esos heredan la empresa de su origen.
 *
 *   <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa que factura" pilar={pilar} />
 */
export default function CampoEmpresa({
  valor, onChange, etiqueta = 'Empresa', pilar, disabled, ayuda, soloLectura,
}: {
  valor: number | null;
  onChange: (id: number | null) => void;
  etiqueta?: string;
  pilar?: string | null;
  disabled?: boolean;
  ayuda?: string;
  /** Edición: la empresa de un documento ya creado no se cambia (se muestra y no se puede tocar). */
  soloLectura?: boolean;
}) {
  const { activos, emisores, cargado } = useEmpresasContab();
  const propuesto = useRef(false);

  useEffect(() => {
    if (!cargado || propuesto.current || valor !== null || soloLectura) return;
    propuesto.current = true;
    if (activos.length === 1) { onChange(activos[0].id); return; }
    getEmisorSugerido(pilar).then((id) => { if (id) onChange(id); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargado, activos.length]);

  const opciones = soloLectura ? emisores.filter((e) => e.id === valor) : activos;
  return (
    <div className="form-group">
      <label>{etiqueta} *</label>
      <SelectPropio value={valor ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} disabled={disabled || soloLectura} required>
        <option value="">Elige la empresa…</option>
        {opciones.map((e) => <option key={e.id} value={e.id}>{e.nombre}{e.ruc ? ` · RUC ${e.ruc}` : ''}</option>)}
      </SelectPropio>
      {ayuda && <small style={{ color: '#718096' }}>{ayuda}</small>}
    </div>
  );
}
