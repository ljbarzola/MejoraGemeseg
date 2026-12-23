import { AlertCircle } from 'lucide-react';
import { SinDatos, Tarjeta, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import { type ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import TablaFiltrableColumnas from '../../../components/contratacion-publica/TablaFiltrableColumnas';
import type { InformeEconomista } from '../../../services/contratacion-publica.service';
import { BotonIr, diaMes, plural, queFiltros, type NavCP } from './informeComun';

const RAYA = <span style={{ color: '#a0aec0' }}>—</span>;
const pct1 = (n: number) => `${n.toFixed(1)}%`;

// Provincias y ciudades (2026-12-17): órdenes, puestos y valor mensual de lo VIGENTE al día de corte, por provincia y dentro de cada una
// por ciudad, y el aviso azul de asesor comercial cuando una provincia llega al número de contratos que dice la Configuración.

type FilaProv = InformeEconomista['servicio']['porProvinciaCiudad'][number];

/** Aviso informativo (azul): una línea por provincia que llegó al número de contratos de la Configuración. */
export function AvisosAsesorComercial({ inf, nav }: { inf: InformeEconomista; nav: NavCP }) {
  const lista = inf.alertas?.provincias ?? [];
  if (lista.length === 0) return null;
  const corte = diaMes(inf.corte);
  return (
    <ul className="cp3-avisos" aria-label="Asesor comercial" style={{ marginBottom: 14 }}>
      {lista.map((p) => (
        <li key={p.provincia} className="cp3-aviso--azul">
          <AlertCircle size={16} aria-hidden />
          <span>Hay <strong>{p.contratos} contratos</strong> en <strong>{p.provincia}</strong>: se sugiere asignar un asesor comercial</span>
          <button type="button" onClick={() => nav.contratos(p.ids, `${p.provincia} · vigentes al ${corte}`)}>Ver órdenes</button>
        </li>
      ))}
    </ul>
  );
}

export function TabProvincias({ inf, nav }: { inf: InformeEconomista; nav: NavCP }) {
  const s = inf.servicio;
  const corte = diaMes(s.corte);
  const filas = s.porProvinciaCiudad;
  const enAlerta = new Set((inf.alertas?.provincias ?? []).map((p) => p.provincia));
  const hayFiltros = !!(nav.region || nav.horas || nav.arma || nav.tipo);
  const sinCiudad = filas.reduce((n, p) => n + (p.ciudades.find((c) => c.ciudad === 'Sin ciudad')?.ordenes ?? 0), 0);
  const ver = (ids: number[], que: string) => nav.contratos(ids, queFiltros(nav, `${que} · vigentes al ${corte}`));

  const pctDe = (v: number) => (s.mensual ? Math.round((v / s.mensual) * 1000) / 10 : 0);
  const columnas: ColumnaTabla<FilaProv>[] = [
    {
      key: 'provincia', etiqueta: 'Provincia',
      filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.provincia, etiqueta: f.provincia }) },
      celda: (f) => (
        <>
          <button type="button" className="cp3-link" title={`Ver las órdenes de ${f.provincia}`} onClick={() => ver(f.ids, f.provincia)}>{f.provincia}</button>
          {enAlerta.has(f.provincia) && <span className="status-badge cp3-etiqueta-azul" title="Regla: cuando una provincia llega al número de contratos que fija la Configuración, se sugiere asignar un asesor comercial ahí.">Sugerido: asignar asesor</span>}
        </>
      ),
      ancho: 170,
    },
    { key: 'ciudades', etiqueta: 'Ciudades', filtro: { tipo: 'numero', getValue: (f) => f.ciudades.filter((c) => c.ciudad !== 'Sin ciudad').length }, celda: (f) => f.ciudades.filter((c) => c.ciudad !== 'Sin ciudad').length || RAYA, derecha: true },
    { key: 'ordenes', etiqueta: 'Órdenes', filtro: { tipo: 'numero', getValue: (f) => f.ordenes }, celda: (f) => f.ordenes, derecha: true },
    { key: 'puestos', etiqueta: 'Puestos', filtro: { tipo: 'numero', getValue: (f) => f.puestos }, celda: (f) => f.puestos, derecha: true },
    { key: 'mensual', etiqueta: 'Valor mensual', filtro: { tipo: 'numero', getValue: (f) => f.mensual }, celda: (f) => dinero(f.mensual), derecha: true },
    {
      key: 'pct', etiqueta: '% del valor',
      filtro: { tipo: 'numero', getValue: (f) => pctDe(f.mensual), formato: pct1 },
      celda: (f) => pct1(pctDe(f.mensual)), derecha: true,
    },
  ];

  return (
    <div className="dash-pila">
      <AvisosAsesorComercial inf={inf} nav={nav} />
      <Tarjeta
        titulo="Por provincia y ciudad"
        hint={`Órdenes vigentes al ${corte}, con sus puestos y su valor mensual. Abre una provincia para ver sus ciudades; clic en un nombre para ver sus órdenes.`}
        accion={filas.length > 0 ? <BotonIr onClick={() => ver(filas.flatMap((p) => p.ids), 'Todas las provincias')}>Ver en Contratos</BotonIr> : undefined}
      >
        {filas.length === 0 ? (
          <SinDatos texto={hayFiltros ? 'No hay órdenes vigentes con estos filtros.' : 'Todavía no hay órdenes vigentes.'} />
        ) : (
          <TablaFiltrableColumnas
            claveColumnas="cp-informe-provincias"
            filas={filas}
            columnas={columnas}
            clave={(f) => f.provincia}
            titulo="Órdenes por provincia"
            vacio="No hay órdenes vigentes."
            nombreDetalle="ciudades"
            cerradoAlInicio
            ocultarDetalleSiUno
            margenFlotante
            nombreFila={(f) => f.provincia}
            detalle={(f) =>
              f.ciudades.map((c) => ({
                clave: `${f.provincia}|${c.ciudad}`,
                celdas: {
                  provincia: c.ciudad === 'Sin ciudad' ? <em style={{ color: '#718096' }}>Sin ciudad</em> : c.ciudad,
                  ciudades: '', ordenes: c.ordenes, puestos: c.puestos, mensual: dinero(c.mensual),
                  pct: pct1(pctDe(c.mensual)),
                },
                onClick: () => ver(c.ids, `${c.ciudad}, ${f.provincia}`),
                title: `Ver las órdenes de ${c.ciudad}`,
              }))}
            pie={
              <p className="cp3-pie">
                Total: {plural(s.ordenes, 'orden', 'órdenes')} · {plural(s.puestos, 'puesto', 'puestos')} · {dinero(s.mensual)} al mes.
                {sinCiudad > 0 && <> {plural(sinCiudad, 'orden no indica', 'órdenes no indican')} la ciudad del servicio: salen como «Sin ciudad».</>}
              </p>
            }
          />
        )}
      </Tarjeta>
    </div>
  );
}
