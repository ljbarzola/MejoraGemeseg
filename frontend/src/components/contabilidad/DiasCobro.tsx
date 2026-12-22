import { useEffect, useState } from 'react';
import { SinDatos, Tarjeta } from '../ventas/dashboard/DashboardBits';
import { getDiasPromedio, type DiasPromedio, type PromedioDias } from '../../services/contabilidad.service';
import { plural } from '../../utils/facturacion';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';

const texto = (p: PromedioDias) => (p.dias === null ? '—' : `${String(p.dias).replace('.', ',')} días`);
const detalle = (p: PromedioDias, unidad: string) => (p.cobros ? `${p.cobros} ${unidad}${p.cobros === 1 ? '' : 's'}` : 'Sin datos en el periodo');

function Celda({ titulo, p, color, unidad = 'cobro' }: { titulo: string; p: PromedioDias; color: string; unidad?: string }) {
  return (
    <div style={{ flex: '1 1 110px', minWidth: 0 }}>
      <div style={{ fontSize: 12, color: '#718096' }}>{titulo}</div>
      <div style={{ fontSize: '1.5rem', fontWeight: 800, color: p.dias === null ? '#a0aec0' : color, whiteSpace: 'nowrap' }}>{texto(p)}</div>
      <div style={{ fontSize: 11.5, color: '#718096' }}>{detalle(p, unidad)}</div>
    </div>
  );
}

/**
 * Días promedio de cobro (M-042): desde que se emite la factura hasta que el cliente paga, separado en clientes públicos y
 * privados (dato del cliente en Ventas), y los días que se tarda en pagar a proveedores. Promedio pesado por monto.
 */
export default function DiasCobro({ desde, hasta }: { desde: string; hasta: string }) {
  const { clave: claveEmpresas } = useEmpresasContab();
  const [datos, setDatos] = useState<DiasPromedio | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vigente = true;
    setError(false);
    getDiasPromedio({ desde, hasta }).then((d) => { if (vigente) setDatos(d); }).catch(() => { if (vigente) setError(true); });
    return () => { vigente = false; };
  }, [desde, hasta, claveEmpresas]);

  return (
    <Tarjeta titulo="Días promedio de cobro y de pago" hint="Desde la emisión de la factura hasta el cobro; promedio pesado por monto, de los cobros del periodo">
      {error && <SinDatos texto="No se pudieron calcular los días. Vuelve a abrir la pestaña para reintentar." />}
      {!error && !datos && <SinDatos texto="Calculando…" />}
      {datos && (
        <>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Celda titulo="Clientes públicos" p={datos.cobro.publico} color="#2b6cb0" />
            <Celda titulo="Clientes privados" p={datos.cobro.privado} color="#2f855a" />
            <Celda titulo="Pago a proveedores" p={datos.pagoProveedores} color="#6b46c1" unidad="pago" />
          </div>
          <p style={{ margin: '10px 0 0', fontSize: 12, color: '#718096', lineHeight: 1.45 }}>
            Todos los clientes: <strong>{texto(datos.cobro.todos)}</strong> ({detalle(datos.cobro.todos, 'cobro')}).
            {datos.cobro.sinDefinir.cobros > 0 && <> {datos.cobro.sinDefinir.cobros} {plural(datos.cobro.sinDefinir.cobros, 'cobro')} son de clientes sin sector marcado en Ventas ({texto(datos.cobro.sinDefinir)}): márcalos «Público» o «Privado» en la ficha del cliente para que cuenten arriba.</>}
            {' '}Los pagos a proveedores son solo de compras a crédito; lo retenido no cuenta como cobro.
          </p>
        </>
      )}
    </Tarjeta>
  );
}
