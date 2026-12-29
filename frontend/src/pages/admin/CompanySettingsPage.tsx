import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getMyCompany,
  updateCompany,
  uploadCompanyLogo,
  type Company,
} from '../../services/company.service';
import { useCompany, resolveLogoUrl } from '../../contexts/ThemeContext';
import SoloAdminDialog from '../../components/common/SoloAdminDialog';
import { usePerm } from '../../contexts/PermissionsContext';
import CorreoEnvioPanel, { type ControlCorreoEnvio } from '../../components/personal/CorreoEnvioPanel';
import { useToast } from '../../contexts/ToastContext';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import SelectorColor from '../../components/common/SelectorColor';
import PageHeader from '../../components/common/PageHeader';

export default function CompanySettingsPage() {
  const navigate = useNavigate();
  const { applyTheme } = useCompany();
  // Quien solo tiene «Ver» en Mi Empresa (p. ej. el Gerente) la ve en SOLO LECTURA; guardar lo decide la
  // casilla «Escribir» (2026-11-26), no el rol. El administrador de empresa siempre puede.
  const { canWrite } = usePerm();
  const soloLectura = !canWrite('COMPANY_SETTINGS');
  const [avisoSoloAdmin, setAvisoSoloAdmin] = useState('');
  const [preguntaDescartar, setPreguntaDescartar] = useState(false);
  const { showToast } = useToast();
  // El correo de envío se guarda con el mismo botón «Guardar cambios» de la página (un solo guardar).
  const correoRef = useRef<ControlCorreoEnvio | null>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  // Si el aviso queda arriba y la persona ya bajó hasta el botón, que lo vea.
  // Si el Gerente intenta tocar algo, se le explica por qué no puede.
  const bloquear = (accion: string) => (e: React.SyntheticEvent) => {
    if (!soloLectura) return;
    e.preventDefault();
    setAvisoSoloAdmin(accion);
  };
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Quien no pertenece a ninguna empresa (super administrador) no tiene una identidad que configurar:
  // no es un fallo, y cerrar sesión o reintentar no lo cambia.
  const [sinEmpresa, setSinEmpresa] = useState(false);
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState({
    primaryColor: '#100F31',
    secondaryColor: '#12375F',
    accentColor: '#EE3B1B',
    bgColor: '#f8fafc',
    textColor: '#1e293b',
  });
  // Datos legales que usan los documentos de RRHH (variables «RUC» y «Representante legal»).
  const [ruc, setRuc] = useState('');
  const [representanteLegal, setRepresentanteLegal] = useState('');
  const [errorRuc, setErrorRuc] = useState('');
  const errorRucRef = useRef<HTMLParagraphElement>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadCompany();
  }, []);

  // Si el RUC es inválido el aviso sale junto al campo, que queda más abajo que el botón fijo.
  useEffect(() => {
    if (errorRuc) errorRucRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [errorRuc]);

  useEffect(() => {
    if (error) errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const loadCompany = async () => {
    try {
      // La empresa es la de la sesión. Antes se adivinaba por el dominio del correo
      // (admin@cafeteria.com → «cafeteria»), así que una empresa cuyo slug no coincide con
      // su dominio de correo no podía abrir esta pantalla: la mandaba al inicio sin avisar.
      const data = await getMyCompany();
      if (!data) {
        setSinEmpresa(true);
        return;
      }
      setError('');
      setCompany(data);
      setForm({
        primaryColor: data.primaryColor,
        secondaryColor: data.secondaryColor,
        accentColor: data.accentColor,
        bgColor: data.bgColor,
        textColor: data.textColor,
      });
      setRuc(data.ruc || '');
      setRepresentanteLegal(data.representanteLegal || '');
      setLogoPreview(data.logoUrl ? resolveLogoUrl(data.logoUrl, data.slug) : null);
    } catch {
      setError('No se pudo cargar la información de tu empresa.');
    } finally {
      setLoading(false);
    }
  };

  // ¿Hay algo escrito o cambiado sin guardar? (colores, RUC, representante, logo nuevo o el correo de envío)
  const hayCambios = () => {
    if (!company) return false;
    return (
      logoFile !== null ||
      form.primaryColor !== company.primaryColor ||
      form.secondaryColor !== company.secondaryColor ||
      form.accentColor !== company.accentColor ||
      form.bgColor !== company.bgColor ||
      form.textColor !== company.textColor ||
      ruc !== (company.ruc || '') ||
      representanteLegal !== (company.representanteLegal || '') ||
      !!correoRef.current?.sucio
    );
  };

  const alCancelar = () => {
    if (!soloLectura && hayCambios()) setPreguntaDescartar(true);
    else navigate('/dashboard');
  };

  const reintentar = () => {
    setError('');
    setLoading(true);
    void loadCompany();
  };

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setLogoFile(file);
      const reader = new FileReader();
      reader.onload = () => setLogoPreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleSave = async () => {
    if (!company) return;
    setError('');
    setSuccess('');
    setErrorRuc('');
    // Validación suave: el RUC ecuatoriano tiene 13 dígitos. Vacío es válido (es opcional).
    const rucLimpio = ruc.trim();
    if (rucLimpio && !/^\d{13}$/.test(rucLimpio)) {
      setErrorRuc('El RUC debe tener 13 dígitos, solo números (por ejemplo 0991234567001).');
      return;
    }
    setSaving(true);
    try {
      // Primero el correo de envío (es lo único que puede fallar al comprobar la conexión): si falla, no se guarda nada a medias.
      if (correoRef.current?.sucio) {
        const correoOk = await correoRef.current.guardar();
        if (!correoOk) {
          setError('No se guardó nada. Revisa el correo de envío de abajo.');
          return;
        }
      }
      await updateCompany(company.id, {
        ...form,
        ruc: rucLimpio,
        representanteLegal: representanteLegal.trim(),
      });
      let updatedLogoUrl = company.logoUrl;
      if (logoFile) {
        const uploaded = await uploadCompanyLogo(company.id, logoFile);
        updatedLogoUrl = uploaded.logoUrl;
      }
      applyTheme({
        ...company,
        ...form,
        ruc: rucLimpio,
        representanteLegal: representanteLegal.trim(),
        logoUrl: resolveLogoUrl(updatedLogoUrl, company.slug),
      });
      setSuccess('Configuración guardada correctamente');
      showToast('Cambios guardados.', 'success');
      await loadCompany();
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Error al guardar';
      setError(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="loading-state">Cargando configuración...</div>;
  if (!company) {
    return (
      <div className="page-container">
        <div className="page-card">
          <div className="page-header">
            <div>
              <p className="page-eyebrow">CONFIGURACIÓN</p>
              <h1 className="page-title">Mi Empresa</h1>
            </div>
          </div>
          {sinEmpresa ? (
            <p className="page-subtitle">
              Tu usuario no pertenece a ninguna empresa, así que no tiene una identidad (logo y colores) que configurar.
              Cada empresa la configura su administrador.
            </p>
          ) : (
            <>
              <div className="auth-error-banner">
                {error || 'No se pudo cargar la información de tu empresa.'}
              </div>
              <div style={{ marginTop: 16 }}>
                <button className="auth-btn" onClick={reintentar}>Reintentar</button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Ancho completo con la cabecera estándar (2026-12-29): antes era una tarjeta centrada de 900 px con el
          título centrado y bloques de 800 px, con espacio vacío a los lados. */}
      <PageHeader
        eyebrow="Configuración"
        title={`Identidad de ${company.name}`}
        description={soloLectura
          ? 'Así se ve la identidad de tu empresa. Solo un administrador puede cambiarla: contacta a uno de tu empresa si necesitas un cambio.'
          : 'Personaliza la apariencia de tu empresa'}
      />
      <div className="admin-section">

        {error && <div className="auth-error-banner" ref={errorBannerRef}>{error}</div>}
        {success && <div style={{ padding: '12px 16px', background: '#dcfce7', color: '#166534', borderRadius: 8, marginBottom: 16 }}>{success}</div>}

        <div className="mi-empresa-cols" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 32 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: 0 }}>Logo</h3>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleLogoChange}
              style={{ display: 'none' }}
            />
            <div
              style={{
                width: '100%',
                height: 120,
                border: '2px dashed #e2e8f0',
                borderRadius: 12,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                background: logoPreview ? 'transparent' : '#f8fafc',
                overflow: 'hidden',
              }}
              onClick={(e) => { if (soloLectura) { bloquear('cambie el logo de la empresa')(e); return; } fileInputRef.current?.click(); }}
            >
              {logoPreview ? (
                <img src={logoPreview} alt="Logo" onError={() => setLogoPreview(null)} style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain', padding: 8 }} />
              ) : (
                <>
                  <span style={{ fontSize: 32, marginBottom: 4 }}>+</span>
                  <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Subir logo</span>
                </>
              )}
            </div>

            <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: '8px 0 0' }}>Colores</h3>
            {[
              { key: 'primaryColor', label: 'Color principal' },
              { key: 'secondaryColor', label: 'Color secundario' },
              { key: 'accentColor', label: 'Color de acento' },
              { key: 'bgColor', label: 'Color de fondo' },
              { key: 'textColor', label: 'Color de texto' },
            ].map(({ key, label }) => (
              <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <SelectorColor
                  aria-label={label}
                  value={(form as any)[key]}
                  bloqueado={soloLectura}
                  onBloqueado={bloquear('cambie los colores de la empresa')}
                  onChange={(hex) => setForm({ ...form, [key]: hex })}
                />
                <label style={{ fontSize: '0.85rem', color: '#64748b', flex: 1, minWidth: 0 }}>{label}</label>
                <input
                  type="text"
                  readOnly={soloLectura}
                  onClick={bloquear('cambie los colores de la empresa')}
                  value={(form as any)[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  style={{ width: 90, padding: '6px 8px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: '0.8rem', fontFamily: 'monospace' }}
                />
              </div>
            ))}
          </div>

          <div style={{ minWidth: 0 }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 16px' }}>Vista previa</h3>
            <div style={{
              background: form.bgColor,
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              overflow: 'hidden',
            }}>
              <div style={{
                background: `linear-gradient(135deg, ${form.primaryColor}, ${form.secondaryColor})`,
                padding: '16px 20px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}>
                {logoPreview && (
                  // El logo se muestra tal cual sobre una cajita blanca: con el filtro anterior un logo con fondo salía como un rectángulo vacío.
                  <span style={{ background: 'white', borderRadius: 6, padding: '3px 6px', display: 'inline-flex' }}>
                    <img src={logoPreview} alt="Logo" style={{ height: 24, maxWidth: 120, objectFit: 'contain' }} />
                  </span>
                )}
                <span style={{ color: 'white', fontWeight: 700, fontSize: '0.9rem' }}>{company.name}</span>
              </div>
              <div style={{ padding: 16 }}>
                <p style={{ color: form.textColor, margin: '0 0 8px', fontSize: '0.85rem' }}>Texto de ejemplo</p>
                <button style={{
                  background: form.accentColor,
                  color: 'white',
                  border: 'none',
                  padding: '8px 20px',
                  borderRadius: 8,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}>
                  Botón de ejemplo
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="admin-section" style={{ marginTop: 32, border: '1px solid #e2e8f0', boxShadow: 'none' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 4px' }}>Datos legales</h3>
          <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0 0 16px' }}>
            Se usan para llenar solos los documentos de Recursos Humanos (contratos y otros) en los espacios de «RUC de la empresa» y «Representante legal».
          </p>
          <div className="mi-empresa-cols mi-empresa-cols--legal" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div className="form-group" style={{ minWidth: 0 }}>
              <label>RUC</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={13}
                readOnly={soloLectura}
                onClick={bloquear('cambie el RUC de la empresa')}
                value={ruc}
                onChange={(e) => { setRuc(e.target.value.replace(/\D/g, '')); setErrorRuc(''); }}
                placeholder="13 dígitos"
                style={errorRuc ? { borderColor: '#c53030' } : undefined}
              />
              {errorRuc && (
                <p ref={errorRucRef} style={{ fontSize: '0.75rem', color: '#c53030', margin: '4px 0 0' }}>{errorRuc}</p>
              )}
              {!errorRuc && !ruc.trim() && company?.rucFacturacion && (
                <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '4px 0 0' }}>
                  Vacío: los documentos usan el de Facturación electrónica ({company.rucFacturacion}).
                </p>
              )}
            </div>
            <div className="form-group" style={{ minWidth: 0 }}>
              <label>Representante legal</label>
              <input
                type="text"
                maxLength={150}
                readOnly={soloLectura}
                onClick={bloquear('cambie el representante legal de la empresa')}
                value={representanteLegal}
                onChange={(e) => setRepresentanteLegal(e.target.value)}
                placeholder="Apellidos y nombres"
              />
            </div>
          </div>
        </div>

        <div className="admin-section" id="correo-envio" style={{ marginTop: 32, border: '1px solid #e2e8f0', boxShadow: 'none' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 8px' }}>Correo de la empresa</h3>
          {/* Se guarda con el mismo «Guardar cambios» de la página; al guardar se comprueba la conexión. */}
          <CorreoEnvioPanel sinMarco controlRef={correoRef} />
        </div>

        <div className="mi-empresa-acciones" style={{ marginTop: 32, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn-secondary" onClick={alCancelar}>
            {soloLectura ? 'Volver' : 'Cancelar'}
          </button>
          <button
            className="auth-btn"
            onClick={soloLectura ? bloquear('guarde los cambios de la empresa') : handleSave}
            disabled={saving}
          >
            {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </div>
      {preguntaDescartar && (
        <ConfirmDialog
          title="¿Descartar los cambios?"
          message="Hay cambios sin guardar en Mi Empresa. Si sales ahora, se pierden."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { setPreguntaDescartar(false); navigate('/dashboard'); }}
          onCancel={() => setPreguntaDescartar(false)}
        />
      )}
      {avisoSoloAdmin && (
        <SoloAdminDialog accion={avisoSoloAdmin} onClose={() => setAvisoSoloAdmin('')} />
      )}
    </div>
  );
}
