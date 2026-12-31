import { useEffect, useState } from 'react';
import { getBitacoraCuenta } from '../../services/central.service';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { EntradaBitacora } from '../../types/central';
import '../../styles/central-cuentas.css';

/** Quién cambió qué en la cuenta (las 100 anotaciones más recientes). Solo consulta: no se edita ni se borra. */
export default function BitacoraCuenta({ cuentaId }: { cuentaId: number }) {
  const [entradas, setEntradas] = useState<EntradaBitacora[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vigente = true;
    getBitacoraCuenta(cuentaId)
      .then((d) => { if (vigente) { setEntradas(d); setError(false); } })
      .catch((e) => { console.error(e); if (vigente) setError(true); });
    return () => { vigente = false; };
  }, [cuentaId]);

  return (
    <section className="central-bloque central-fieldset">
      <h4>Bitácora de la cuenta</h4>
      {!entradas ? <p className="central-vacio">{error ? 'No se pudo cargar la bitácora.' : 'Cargando...'}</p>
        : entradas.length === 0 ? <p className="central-vacio">Sin cambios anotados.</p> : (
          <ul className="central-bitacora" tabIndex={0} aria-label="Cambios de la cuenta">
            {entradas.map((e) => (
              <li key={e.id}>
                <span className="central-bitacora-cuando">{fechaHoraEC(e.creadoEn)}</span>
                <strong>{e.usuarioNombre}</strong>
                <span className="central-bitacora-detalle">{e.detalle}</span>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
