import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { buscarClientesCustodia } from '../../services/custodia.service';
import type { ClienteDirectorio } from '../../types/custodiaGuia';

const soloDigitos = (v: string) => v.replace(/[\s.-]/g, '');

/**
 * Antes de crear un cliente (2026-12-22): si el RUC o la cédula que se escribe ya es de otro cliente, se averigua mientras
 * se escribe para avisarlo ANTES de guardar (el servidor, si no, usa el cliente que ya existe sin decir nada).
 * Devuelve ese cliente, o null si no hay (o el RUC todavía no está completo / es inválido).
 */
export function useClienteConRuc(ruc: string, valido: boolean): ClienteDirectorio | null {
  const [existente, setExistente] = useState<ClienteDirectorio | null>(null);
  useEffect(() => {
    const limpio = soloDigitos(ruc);
    if (!valido || !/^\d{10}(\d{3})?$/.test(limpio)) { setExistente(null); return undefined; }
    let vigente = true;
    const t = window.setTimeout(() => {
      buscarClientesCustodia(limpio)
        .then((r) => { if (vigente) setExistente(r.find((c) => soloDigitos(c.ruc ?? '') === limpio) ?? null); })
        .catch((err) => { console.error(err); if (vigente) setExistente(null); });
    }, 400);
    return () => { vigente = false; window.clearTimeout(t); };
  }, [ruc, valido]);
  return existente;
}

/** Aviso bajo el RUC: «Ya existe X con ese RUC. ¿Usar ese cliente?» con un botón para elegirlo. */
export function AvisoRucRepetido({ cliente, onUsar, usando = false }: { cliente: ClienteDirectorio; onUsar: () => void; usando?: boolean }) {
  return (
    <div className="campo-aviso" role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <AlertTriangle size={14} aria-hidden="true" />
      <span style={{ flex: '1 1 200px', minWidth: 0 }}>Ese RUC ya está registrado a nombre de <strong>{cliente.name}</strong>. Para no duplicarlo, usa el cliente que ya existe.</span>
      <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onUsar} disabled={usando}>
        {usando ? 'Usando...' : 'Usar el existente'}
      </button>
    </div>
  );
}
