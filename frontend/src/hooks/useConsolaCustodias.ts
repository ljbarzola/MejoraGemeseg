import { useEffect, useState } from 'react';
import { getSoyConsola } from '../services/custodia.service';

/**
 * ¿Esta persona está marcada con el perfil «Consola» de Custodias? (M-086). Solo se pregunta al servidor cuando hace
 * falta: quien ya escribe en Custodias no lo necesita. La consola da seguimiento, atiende alertas y marca la salida,
 * pero no edita viajes (el servidor lo vuelve a comprobar en cada acción).
 */
export function useConsolaCustodias(hacePregunta: boolean): boolean {
  const [consola, setConsola] = useState(false);
  useEffect(() => {
    if (!hacePregunta) { setConsola(false); return; }
    let vigente = true;
    getSoyConsola().then((r) => { if (vigente) setConsola(!!r.consola); }).catch(() => { if (vigente) setConsola(false); });
    return () => { vigente = false; };
  }, [hacePregunta]);
  return consola;
}
