import { useEffect, useState } from 'react';
import { getCompanies, type Company } from '../../services/company.service';
import { getEmpresaEvolucion, setEmpresaEvolucion } from '../../services/evolucion.service';
import { getUser } from '../../services/auth.service';

/**
 * El super administrador no pertenece a ninguna empresa, así que Gerencia le pide elegir de cuál ver las cifras
 * (se recuerda en la sesión). Para cualquier otra persona no hace nada: `listo` es true y el selector no se pinta.
 */
export function useEmpresaGerencia() {
  const superAdmin = !!getUser() && !getUser()?.companyId;
  const [empresas, setEmpresas] = useState<Company[]>([]);
  const [empresaId, setEmpresaId] = useState<number | null>(superAdmin ? getEmpresaEvolucion() : null);
  const [listo, setListo] = useState(!superAdmin);

  useEffect(() => {
    if (!superAdmin) return;
    let vigente = true;
    getCompanies()
      .then((lista) => {
        if (!vigente) return;
        setEmpresas(lista);
        const guardada = getEmpresaEvolucion();
        const id = lista.some((c) => c.id === guardada) ? guardada : lista[0]?.id ?? null;
        setEmpresaEvolucion(id);
        setEmpresaId(id);
      })
      .catch(() => { /* sin lista: la pantalla mostrará el mensaje del servidor */ })
      .finally(() => { if (vigente) setListo(true); });
    return () => { vigente = false; };
  }, [superAdmin]);

  const elegir = (id: number) => { setEmpresaEvolucion(id); setEmpresaId(id); };

  const selector = superAdmin && empresas.length > 0 ? (
    <label className="evo-empresa">
      <span>Empresa</span>
      <select value={empresaId ?? ''} onChange={(e) => elegir(Number(e.target.value))} aria-label="Empresa de la que ver las cifras">
        {empresas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
  ) : null;

  return { listo, empresaId, selector };
}
