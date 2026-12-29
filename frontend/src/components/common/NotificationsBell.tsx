import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import {
  getNotifications,
  getUnreadNotificationsCount,
  markNotificationRead,
  markNotificationsRead,
  markAllNotificationsRead,
  type AppNotification,
} from '../../services/notifications.service';
import { usePuedeIr } from '../../hooks/usePuedeIr';

const POLL_MS = 60000;

function tiempoRelativo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  return `hace ${Math.floor(horas / 24)} d`;
}

/** Hoy / Ayer / Antes, por día calendario del navegador (Ecuador para quien lo usa). */
function grupoDeDia(iso: string): 'Hoy' | 'Ayer' | 'Antes' {
  const d = new Date(iso);
  const hoy = new Date();
  const inicio = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dif = Math.round((inicio(hoy) - inicio(d)) / 86_400_000);
  if (dif <= 0) return 'Hoy';
  if (dif === 1) return 'Ayer';
  return 'Antes';
}

const POR_PAGINA = 12;

// No hay WebSockets en el repo: el conteo de no leídas se refresca con un
// poll simple cada minuto, y la lista completa se pide solo al abrir el
// desplegable (evita pedirla de más).
export default function NotificationsBell() {
  const puedeIr = usePuedeIr();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [visibles, setVisibles] = useState(POR_PAGINA);
  const containerRef = useRef<HTMLDivElement>(null);
  const botonRef = useRef<HTMLButtonElement>(null);

  const refreshUnread = useCallback(() => {
    getUnreadNotificationsCount().then((r) => setUnread(r.count)).catch(() => {});
  }, []);

  useEffect(() => {
    refreshUnread();
    const id = setInterval(refreshUnread, POLL_MS);
    return () => clearInterval(id);
  }, [refreshUnread]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // Esc cierra el panel y devuelve el foco a la campana.
  useEffect(() => {
    if (!open) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      botonRef.current?.focus();
    };
    document.addEventListener('keydown', alTeclear);
    return () => document.removeEventListener('keydown', alTeclear);
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      setVisibles(POR_PAGINA);
      setLoading(true);
      getNotifications().then(setItems).finally(() => setLoading(false));
    }
  };

  const handleItemClick = async (n: AppNotification) => {
    if (!n.leida) {
      try {
        // Un aviso repetido junta varias filas: se marcan todas juntas.
        if (n.ids && n.ids.length > 1) await markNotificationsRead(n.ids);
        else await markNotificationRead(n.id);
        setItems((prev) => prev.map((i) => (i.id === n.id ? { ...i, leida: true } : i)));
        setUnread((c) => Math.max(0, c - 1));
      } catch { /* no bloquea la navegación si falla */ }
    }
    // Un aviso de un módulo que la persona no puede ver se lee aquí y no lleva a ningún lado.
    if (n.link && !puedeIr(n.link)) return;
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead();
      setItems((prev) => prev.map((i) => ({ ...i, leida: true })));
      setUnread(0);
    } catch { /* se reintenta en el proximo poll */ }
  };

  return (
    <div ref={containerRef} className="campana-contenedor" style={{ position: 'fixed', top: '10px', right: '14px', zIndex: 'var(--z-notif-btn)' }}>
      <button
        ref={botonRef}
        onClick={handleToggle}
        title="Notificaciones"
        aria-expanded={open}
        style={{
          position: 'relative', width: '44px', height: '44px', borderRadius: '50%', border: 'none',
          background: 'var(--azul-oscuro)', color: 'white', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
        }}
      >
        <Bell size={19} />
        {unread > 0 && (
          <span style={{
            position: 'absolute', top: '-2px', right: '-2px', minWidth: '18px', height: '18px',
            borderRadius: '9px', background: '#c53030', color: 'white', fontSize: '0.68rem',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px',
          }}>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="campana-panel" role="dialog" aria-label="Notificaciones">
          <div className="campana-cabecera">
            <strong>Notificaciones</strong>
            {unread > 0 && (
              <button type="button" onClick={handleMarkAll} className="campana-marcar">
                Marcar todas como leídas
              </button>
            )}
          </div>

          {loading ? (
            <div className="campana-vacio">Cargando...</div>
          ) : items.length === 0 ? (
            <div className="campana-vacio">Sin notificaciones.</div>
          ) : (
            <>
              {(['Hoy', 'Ayer', 'Antes'] as const).map((grupo) => {
                const delGrupo = items.slice(0, visibles).filter((n) => grupoDeDia(n.createdAt) === grupo);
                if (delGrupo.length === 0) return null;
                return (
                  <div key={grupo}>
                    <div className="campana-grupo">{grupo}</div>
                    {delGrupo.map((n) => (
                      <div
                        key={n.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleItemClick(n)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleItemClick(n); } }}
                        className={`campana-item${n.leida ? '' : ' sin-leer'}`}
                      >
                        {!n.leida && <span className="campana-punto" />}
                        <div className="campana-item-texto">
                          <div className="campana-item-titulo">
                            {n.title}
                            {(n.cantidad ?? 1) > 1 && <span className="campana-contador" title="Veces que se avisó lo mismo">×{n.cantidad}</span>}
                          </div>
                          <div className="campana-item-mensaje">{n.message}</div>
                          <div className="campana-item-hora">{tiempoRelativo(n.createdAt)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
              {items.length > visibles && (
                <button type="button" className="campana-ver-mas" onClick={() => setVisibles((v) => v + POR_PAGINA)}>
                  Ver más ({items.length - visibles})
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
