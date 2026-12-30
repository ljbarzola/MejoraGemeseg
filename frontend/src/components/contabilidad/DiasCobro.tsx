import { useEffect, useState } from 'react';
import EnlaceModulo from '../common/EnlaceModulo';
import { SinDatos, Tarjeta } from '../ventas/dashboard/DashboardBits';
import { getDiasPromedio, type DiasPromedio, type PromedioDias } from '../../services/contabilidad.service';
import { plural } from '../../utils/facturacion';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import AyudaTermino from '../common/AyudaTermino';

const texto = (p: PromedioDias) => (p.dias === null ? '—' : `${String(p.dias).replace('.', ',')} ${p.dias === 1 ? 'día' : 'días'}`);
const detalle = (p: PromedioDias, unidad: string) => (p.cobros ? `${p.cobros} ${unidad}${p.cobros === 1 ? '' : 's'}` : 'Sin datos');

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
 * privados (dato de la ficha del cliente), y los días que se tarda en pagar a proveedores. Promedio pesado por monto.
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

  // Corta (2026-12-29, Leidy: «acórtala, que no quede tan desalineada»): un subtítulo de una línea y lo largo en el «?».
  // Si las tres cifras salen sin datos, van en una sola línea baja en lugar de tres bloques con rayas.
  const ayuda = 'Promedio de días entre la emisión de la factura y el cobro, pesado por monto, con los cobros del periodo. '
    + 'Los clientes se separan en públicos y privados según el sector marcado en su ficha (Contabilidad → Clientes): los que no lo tienen solo cuentan en «Todos los clientes». '
    + 'El pago a proveedores cuenta solo compras a crédito; lo retenido no cuenta como cobro.';
  const sinSector = datos?.cobro.sinDefinir.cobros ?? 0;
  const vacias = datos ? [datos.cobro.publico, datos.cobro.privado, datos.pagoProveedores].every((p) => p.dias === null) : false;

  return (
    <Tarjeta titulo="Días promedio de cobro y de pago" hint={<>De la factura al cobro, en el periodo <AyudaTermino termino="Días promedio" texto={ayuda} /></>}>
      {error && <SinDatos texto="No se pudieron calcular los días. Vuelve a abrir la pestaña para reintentar." />}
      {!error && !datos && <SinDatos texto="Calculando…" />}
      {datos && (
        <>
          {/* La cifra de todos los clientes va grande, como la de «Cobrado menos pagado»: es la que siempre tiene datos. */}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            <span style={{ fontSize: '2.2rem', fontWeight: 800, lineHeight: 1.1, color: datos.cobro.todos.dias === null ? '#a0aec0' : '#1a365d' }}>{texto(datos.cobro.todos)}</span>
            <span style={{ fontSize: 13, color: '#4a5568' }}>todos los clientes · {detalle(datos.cobro.todos, 'cobro')}</span>
          </div>
          {vacias ? (
            <p style={{ margin: 0, fontSize: 13, color: '#718096' }}>Clientes públicos, privados y pago a proveedores: sin datos.</p>
          ) : (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <Celda titulo="Clientes públicos" p={datos.cobro.publico} color="#2b6cb0" />
              <Celda titulo="Clientes privados" p={datos.cobro.privado} color="#2f855a" />
              <Celda titulo="Pago a proveedores" p={datos.pagoProveedores} color="#6b46c1" unidad="pago" />
            </div>
          )}
          {sinSector > 0 && (
            <p style={{ margin: '8px 0 0', fontSize: 12, color: '#718096' }}>
              {sinSector} {plural(sinSector, 'cobro')} de clientes sin sector marcado: <EnlaceModulo to="/contabilidad/clientes" sinPermiso="se corrige en Contabilidad → Clientes">corregir en Clientes</EnlaceModulo>
            </p>
          )}
        </>
      )}
    </Tarjeta>
  );
}
