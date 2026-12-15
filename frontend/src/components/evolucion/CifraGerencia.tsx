import { useEffect, useState } from 'react';
import { getSerieEvolucion, type ResumenEvolucion } from '../../services/evolucion.service';
import { usePerm } from '../../contexts/PermissionsContext';
import MiniEvolucion from './MiniEvolucion';
import '../../styles/evolucion.css';

/**
 * «Cifra para Gerencia» con su línea, para insertar en el dashboard de cada módulo (la misma tarjeta que el
 * Dashboard de Gerencia: cifra del último mes, cuánto cambió y mini-línea de 12 meses; al tocarla abre el detalle
 * del módulo en Gerencia). Uso: `<CifraGerencia modulo="contabilidad" clave="facturado-cobrado" serie="facturado" />`.
 * `serie` = clave de la serie cuya cifra se muestra (por omisión la primera; `*` suma todas).
 * No pinta nada (ni pide datos) si la persona no tiene el módulo Gerencia, y tampoco si el gráfico no carga:
 * es un añadido, nunca debe estorbar al dashboard donde se monta.
 */
export default function CifraGerencia({ modulo, clave, serie }: { modulo: string; clave: string; serie?: string }) {
  const { canView, loading } = usePerm();
  const puede = !loading && canView('GERENCIA');
  const [datos, setDatos] = useState<ResumenEvolucion | null>(null);

  useEffect(() => {
    if (!puede) return;
    let vigente = true;
    getSerieEvolucion(modulo, clave, 12)
      .then((d) => { if (vigente) setDatos({ ...d, serieResumen: serie ?? d.series[0]?.clave ?? '*' }); })
      .catch(() => { if (vigente) setDatos(null); });
    return () => { vigente = false; };
  }, [puede, modulo, clave, serie]);

  if (!puede || !datos) return null;
  return <MiniEvolucion datos={datos} />;
}
