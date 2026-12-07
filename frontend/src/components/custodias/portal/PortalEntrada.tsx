import { useEffect, type ReactNode } from 'react';
import { Truck } from 'lucide-react';
import { useMarcaPortal } from './marca';
import type { EmpresaPortal } from '../../../types/custodiaPortal';
import '../../../styles/portalCustodias.css';

/**
 * Marco de las pantallas de entrada del portal (ingresar, olvidé, crear contraseña): tarjeta centrada con el logo y los
 * colores de la empresa. Sin menú ni chat de la app. `empresa` se pasa cuando la pantalla ya la conoce (p. ej. al validar
 * el enlace del correo); si no, sale del `?empresa=` de la dirección.
 */
export default function PortalEntrada({
  empresa, titulo, subtitulo, children,
}: {
  empresa?: EmpresaPortal | null;
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
}) {
  const marca = useMarcaPortal(empresa);
  useEffect(() => { document.title = `${titulo} · Portal de clientes`; }, [titulo]);
  return (
    <div className="pc-raiz" style={marca.estilo}>
      <main className="auth-container">
        <div className="auth-card">
          <div className="auth-header">
            {marca.logo ? (
              <img src={marca.logo} alt={marca.empresa?.nombre || 'Logo'} className="auth-logo" />
            ) : (
              <div style={{ width: 64, height: 64, borderRadius: 16, background: 'var(--azul-claro)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                <Truck size={32} color="#fff" aria-hidden="true" />
              </div>
            )}
            <p className="auth-eyebrow">Portal de clientes{marca.empresa ? ` · ${marca.empresa.nombre}` : ''}</p>
            <h1>{titulo}</h1>
            {subtitulo && <p className="auth-subtitle">{subtitulo}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
