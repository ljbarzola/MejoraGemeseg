import { Ban, PenOff } from 'lucide-react';

interface ViajeConMarcas {
  estado?: string;
  anuladoMotivo?: string | null;
  cierreSinFirmaMotivo?: string | null;
}

/**
 * Lo que la oficina debe ver de un vistazo en un viaje (2026-12-22): «Sin firma del cliente» (el custodio cerró la llegada
 * con un motivo porque el cliente no firmó) y el motivo de una anulación. Va bajo el estado en Viajes y Monitoreo.
 */
export default function MarcasViaje({ viaje, compacto = true }: { viaje: ViajeConMarcas; compacto?: boolean }) {
  const anulado = viaje.estado === 'ANULADO';
  const sinFirma = !anulado && !!viaje.cierreSinFirmaMotivo;
  if (!anulado && !sinFirma) return null;
  const base = { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: compacto ? 11.5 : 12.5, lineHeight: 1.25, maxWidth: '100%' } as const;
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 4, minWidth: 0 }}>
      {sinFirma && (
        <span style={{ ...base, color: '#975a16', fontWeight: 600 }} title={`Cerrado sin la firma del cliente. Motivo: ${viaje.cierreSinFirmaMotivo}`}>
          <PenOff size={12} aria-hidden style={{ flex: '0 0 auto' }} />
          <span style={{ whiteSpace: 'nowrap' }}>Sin firma del cliente</span>
        </span>
      )}
      {anulado && viaje.anuladoMotivo && (
        <span style={{ ...base, color: '#718096' }} title={`Motivo de la anulación: ${viaje.anuladoMotivo}`}>
          <Ban size={12} aria-hidden style={{ flex: '0 0 auto' }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{viaje.anuladoMotivo}</span>
        </span>
      )}
    </span>
  );
}
