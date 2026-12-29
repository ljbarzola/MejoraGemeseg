import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { AgenteOficina } from '../../../types/agent';
import Personita, { ESTADOS } from './Personita';
import { decoradoSala, estiloArea } from './dibujo/puesto.js';
import { crearCaminatas } from './dibujo/caminata.js';
import './dibujo/oficina-dibujo.css';
import './oficina.css';

/**
 * La planta de la oficina: una sala por área (en el orden que manda el servidor) con un puesto por agente.
 * Mismo dibujo que el monitor local de desarrollo (dibujo/puesto.js y dibujo/oficina-dibujo.css).
 */
export default function OficinaAgentes({
  agentes,
  areas,
  seleccionada,
  ocultarLibres,
  onElegir,
}: {
  agentes: AgenteOficina[];
  areas: string[];
  seleccionada: string | null;
  ocultarLibres: boolean;
  onElegir: (clave: string) => void;
}) {
  const salas = useMemo(() => {
    const porArea = new Map<string, AgenteOficina[]>(areas.map((a) => [a, []]));
    // Defensa: un área que el servidor no listó va a una sala «Otras» al final, para que nadie desaparezca.
    for (const ag of agentes) {
      const destino = porArea.has(ag.area) ? ag.area : 'Otras';
      if (!porArea.has(destino)) porArea.set(destino, []);
      porArea.get(destino)!.push(ag);
    }
    return [...porArea.entries()].filter(([area, lista]) => area !== 'Otras' || lista.length > 0);
  }, [agentes, areas]);

  // Quien cambia de sala camina hasta su puesto nuevo (se compara tras cada pintado).
  const planta = useRef<HTMLDivElement>(null);
  const [caminatas] = useState(crearCaminatas);
  useLayoutEffect(() => {
    if (planta.current) caminatas.sincronizar(planta.current);
  });
  useEffect(() => () => caminatas.detener(), [caminatas]);

  return (
    <div className="pz-planta" ref={planta}>
      {salas.map(([area, lista]) => {
        const visibles = ocultarLibres ? lista.filter((a) => a.estado !== 'libre') : lista;
        const trabajando = lista.filter((a) => a.estado === 'trabajando').length;
        const vacia = visibles.length === 0;
        const estilo = estiloArea(area);
        return (
          <section
            key={area}
            className={`pz-sala${lista.length === 0 ? ' pz-sala--vacia' : ''}`}
            data-piso={estilo.piso}
            data-forma={estilo.forma}
            data-area={area}
            style={{ '--area': estilo.color } as CSSProperties}
            aria-label={`Sala de ${area}`}
          >
            <h2 className="pz-placa">
              <span>{area}</span>
            </h2>
            <span className="pz-ocupacion">
              {lista.length === 0 ? 'Sin agentes' : `${trabajando} de ${lista.length} trabajando`}
            </span>
            <span dangerouslySetInnerHTML={{ __html: decoradoSala(area) }} />
            {vacia ? (
              <p className="pz-vacia-texto">{lista.length === 0 ? 'Nadie trabaja en esta área' : 'Todos libres'}</p>
            ) : (
              <div className="pz-puestos">
                {visibles.map((ag) => {
                  const est = ESTADOS[ag.estado];
                  return (
                    <button
                      key={ag.clave}
                      type="button"
                      data-agente={ag.clave}
                      className={`pz-puesto${ag.clave === seleccionada ? ' pz-puesto--sel' : ''}`}
                      aria-label={`${ag.nombre}: ${est.texto}`}
                      aria-pressed={ag.clave === seleccionada}
                      title={`${ag.nombre}: ${est.texto}`}
                      onClick={() => onElegir(ag.clave)}
                    >
                      <Personita estado={ag.estado} clave={ag.clave} color={estilo.color} />
                      <span className="pz-gafete">
                        <i style={{ background: est.color }} />
                        <span>{ag.nombre}</span>
                      </span>
                      <span className="pz-haciendo">{ag.haciendo ?? ''}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
