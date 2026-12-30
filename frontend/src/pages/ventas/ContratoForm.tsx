import { RegistroFechasContext, useFechasInvalidas } from '../../components/common/fechasInvalidas';
import { useState, useEffect, useRef, Fragment } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Trash2, Plus, FileText, Upload, Check } from 'lucide-react';
import VentasPageHeader from '../../components/ventas/VentasPageHeader';
import { getTemplates, getTemplate, getContract, createContract, updateContract, getSalesClients, getSucursalesDePlantilla, type SucursalDePlantilla, getContratosComerciales, getContratoComercial, ContratoComercialDocumento, getServicios, SalesServicio, salesClientValue, ContratoComercial, SalesTemplate, SalesTemplateField, TableColumn, SalesClient } from '../../services/ventas.service';
import { useToast } from '../../contexts/ToastContext';
import DateInput from '../../components/common/DateInput';
import BuscadorSelect from '../../components/common/BuscadorSelect';
import { camposDelCliente, claveContratoDe, esCampoContrato, listaEnTexto, valorDeContrato } from '../../utils/contratoPlantilla';
import SelectorEtiquetas from '../../components/common/SelectorEtiquetas';
import { TIPOS_DOCUMENTO, etiquetaTipoDocumento } from '../../utils/documentoTipos';
import { dineroEnLetras, numeroDeDinero } from '../../utils/numeroEnLetras';
import { diaCorto } from '../../utils/contratoComercial';

export default function ContratoForm() {
  const fechasMalas = useFechasInvalidas();
  const navigate = useNavigate();
  const { templateId, contractId } = useParams<{ templateId?: string; contractId?: string }>();
  const { showToast } = useToast();
  const isEditMode = !!contractId;

  const [templates, setTemplates] = useState<SalesTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<SalesTemplate | null>(null);
  const [loading, setLoading] = useState(false);

  // Datos para el envío (lo mínimo necesario para mandar el contrato a
  // firmar — no "datos del cliente" en general, esos se configuran como
  // campos normales de la plantilla si hacen falta).
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clients, setClients] = useState<SalesClient[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<number | ''>('');
  // Catálogo de servicios de la empresa: es la lista que se ofrece cuando un campo de la plantilla es «Servicios contratados».
  const [servicios, setServicios] = useState<SalesServicio[]>([]);
  // Contrato comercial (pantalla "Contratos") del que colgará este documento.
  // Opcional; solo al crear. Llega preseleccionado desde el detalle del contrato.
  const [searchParams] = useSearchParams();
  const [contratosCliente, setContratosCliente] = useState<ContratoComercial[]>([]);
  const [agreementId, setAgreementId] = useState<number | ''>(Number(searchParams.get('contratoId')) || '');
  // Papeles que ya tiene el contrato elegido (contrato, garantía, adenda…), para ver qué falta.
  const [docsContrato, setDocsContrato] = useState<ContratoComercialDocumento[]>([]);
  useEffect(() => {
    if (!agreementId) { setDocsContrato([]); return; }
    getContratoComercial(Number(agreementId)).then((c) => setDocsContrato(c.documents ?? [])).catch(() => setDocsContrato([]));
  }, [agreementId]);

  // Field values (from template fields where isClientField = false). Un
  // DROPDOWN de selección múltiple guarda un arreglo de opciones marcadas
  // en vez de un string — de ahí el tipo `any`.
  const [fieldValues, setFieldValues] = useState<Record<string, any>>({});
  // Plantillas con numeración por sucursal (Megamont: ML = Loja, MG = Guayaquil): se elige al crear el documento.
  const [sucursales, setSucursales] = useState<SucursalDePlantilla[]>([]);
  const [sucursalClave, setSucursalClave] = useState('');
  const [sucursalManual, setSucursalManual] = useState(false);

  // Tabla dinámica por cada campo tipo TABLE que llena el vendedor aquí
  // (isClientField = false) — { [variableName]: filas }
  const [tableValues, setTableValues] = useState<Record<string, Record<string, string>[]>>({});

  useEffect(() => { if (!isEditMode) loadTemplates(); }, [isEditMode]);
  useEffect(() => {
    getSalesClients().then(setClients).catch((err: any) => {
      setClients([]);
      showToast(err?.response?.data?.message || 'No se pudieron cargar los clientes', 'error');
    });
  }, []);

  useEffect(() => {
    getServicios().then(setServicios).catch(() => setServicios([]));
  }, []);

  // Llegar con ?clienteId= (desde un contrato o la ficha del cliente) deja el
  // cliente elegido; los datos de envío se autocompletan igual que al elegirlo.
  const clienteIdUrl = Number(searchParams.get('clienteId')) || 0;
  useEffect(() => {
    if (isEditMode || !clienteIdUrl || selectedClientId || clients.length === 0) return;
    const c = clients.find((x) => x.id === clienteIdUrl);
    if (!c) return;
    setSelectedClientId(c.id);
    setClientName(c.name);
    setClientEmail(c.email || '');
  }, [clients, clienteIdUrl, isEditMode, selectedClientId]);

  // Contratos para colgar el documento de uno: elegirlo deja puesto el cliente, el envío y los campos de la plantilla que
  // vienen del contrato. Se cargan todos los vigentes (no solo los de un cliente) para poder empezar por el contrato.
  useEffect(() => {
    if (isEditMode) return;
    getContratosComerciales()
      .then((cs) => setContratosCliente(cs.filter((c) => c.estado !== 'CANCELADO' && c.estado !== 'RENOVADO')))
      .catch(() => setContratosCliente([]));
  }, [isEditMode]);

  useEffect(() => {
    if (isEditMode && contractId) {
      loadContractForEdit(+contractId);
    } else if (templateId) {
      loadTemplate(+templateId);
    }
    // `templates` no entra en las dependencias: recargar la plantilla cuando llega la lista vaciaba los campos
    // que el contrato elegido (?contratoId=) ya había llenado, y el documento quedaba sin servicios ni valores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId, contractId, isEditMode]);

  const loadTemplates = async () => {
    try {
      const data = await getTemplates();
      setTemplates(data);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'No se pudieron cargar las plantillas', 'error');
    }
  };

  const initFieldValues = (fields: SalesTemplateField[] | undefined, existingValues: Record<string, any>) => {
    const defaults: Record<string, any> = {};
    const tables: Record<string, Record<string, string>[]> = {};
    fields?.forEach((f) => {
      if (f.isClientField && f.fieldType === 'TABLE') return; // esas van en clientTableFields, las llena el cliente por link
      if (f.fieldType === 'TABLE') {
        tables[f.variableName] = Array.isArray(existingValues[f.variableName]) ? existingValues[f.variableName] : [];
      } else if (f.fieldType === 'DROPDOWN' && f.allowMultiple) {
        defaults[f.variableName] = Array.isArray(existingValues[f.variableName]) ? existingValues[f.variableName] : [];
      } else if (f.isClientField) {
        // Sin fallback a defaultValue: un campo del cliente solo trae el
        // valor que ya tenía guardado (contrato en edición) o el que ponga
        // el autocompletar de cliente — nunca uno tecleado por el asesor.
        defaults[f.variableName] = existingValues[f.variableName] ?? '';
      } else {
        defaults[f.variableName] = existingValues[f.variableName] ?? (f.defaultValue || '');
      }
    });
    return { defaults, tables };
  };

  const loadTemplate = async (id: number) => {
    try {
      const t = await getTemplate(id);
      setSelectedTemplate(t);
      const { defaults, tables } = initFieldValues(t.fields, {});
      setFieldValues(defaults);
      setTableValues(tables);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'No se pudo cargar la plantilla', 'error');
    }
  };

  const loadContractForEdit = async (cid: number) => {
    try {
      const c = await getContract(cid);
      setSelectedTemplate(c.template || null);
      setClientName(c.clientName);
      setClientEmail(c.clientEmail);
      setSelectedClientId(c.salesClientId || '');
      const { defaults, tables } = initFieldValues(c.template?.fields, c.fieldValues || {});
      setFieldValues(defaults);
      setTableValues(tables);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'No se pudo cargar el contrato', 'error');
      navigate('/ventas/documentacion');
    }
  };

  // Al elegir cliente solo se autocompletan los datos de envío (a quién le
  // llega el link de firma) — los campos del documento mapeados al cliente
  // se autocompletan aparte, con el botón de la sección "Cliente" (ver
  // handleAutocompleteClientFields), para que sea una acción explícita y no
  // algo que pasa solo sin que se note.
  const applyClientContactInfo = (client: SalesClient | undefined) => {
    if (!client) return;
    setClientName(client.name);
    setClientEmail(client.email || '');
  };

  const handleSelectClient = (id: number | '') => {
    setSelectedClientId(id);
    // Un contrato de otro cliente ya no aplica.
    if (agreementId && contratosCliente.find((c) => c.id === agreementId)?.salesClientId !== id) setAgreementId('');
    if (!id) return;
    const client = clients.find((c) => c.id === id);
    applyClientContactInfo(client);
  };

  // Contrato elegido: cliente, datos de envío y campos de la plantilla que vienen del contrato.
  const contratoElegido = contratosCliente.find((c) => c.id === agreementId) ?? null;
  const aplicarContrato = (c: ContratoComercial) => {
    // Campos con «Datos del contrato» configurado o que se reconocen por su nombre (plantillas sin esa configuración).
    const camposDeContrato = (selectedTemplate?.fields || []).filter((f) => !f.isClientField && f.fieldType !== 'TABLE' && claveContratoDe(f));
    setFieldValues((prev) => {
      const next: Record<string, any> = { ...prev };
      camposDeContrato.forEach((f) => {
        const v = valorDeContrato(claveContratoDe(f)!, c);
        if (Array.isArray(v)) next[f.variableName] = f.fieldType === 'DROPDOWN' && f.allowMultiple ? v : v.join(', ');
        else if (v !== '') next[f.variableName] = v;
      });
      return next;
    });
  };
  const handleSelectContrato = (v: number | string | '') => {
    const id = v === '' ? '' : Number(v);
    setAgreementId(id);
    const c = contratosCliente.find((x) => x.id === id);
    if (!c) return;
    setSelectedClientId(c.salesClientId);
    const client = clients.find((x) => x.id === c.salesClientId);
    if (client) applyClientContactInfo(client);
    else setClientName(c.salesClient.name);
    aplicarContrato(c);
  };
  // Llegar con ?contratoId= (desde el detalle del contrato): se llena todo apenas estén cargados contratos y plantilla.
  // Se compara el objeto de la plantilla (no solo su id): cada carga de la plantilla reinicia los campos, y hay que volver a llenarlos.
  const ultimoAplicado = useRef<{ agreementId: number | ''; template: SalesTemplate | null }>({ agreementId: '', template: null });
  useEffect(() => {
    if (isEditMode || !agreementId || !contratoElegido || !selectedTemplate) return;
    if (ultimoAplicado.current.agreementId === agreementId && ultimoAplicado.current.template === selectedTemplate) return;
    ultimoAplicado.current = { agreementId, template: selectedTemplate };
    setSelectedClientId(contratoElegido.salesClientId);
    aplicarContrato(contratoElegido);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se aplica una vez por contrato y plantilla.
  }, [agreementId, contratoElegido, selectedTemplate]);

  // Datos de envío (nombre y correo) del cliente del contrato elegido: aparte de lo anterior porque la lista de clientes
  // puede llegar después que el contrato y la plantilla.
  useEffect(() => {
    if (isEditMode || !contratoElegido || clientName || clientEmail) return;
    const client = clients.find((x) => x.id === contratoElegido.salesClientId);
    if (client) applyClientContactInfo(client);
    else if (clients.length) setClientName(contratoElegido.salesClient.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando llegan los clientes o cambia el contrato.
  }, [clients, contratoElegido]);

  const opcionesContrato = [...contratosCliente]
    .sort((a, b) => a.salesClient.name.localeCompare(b.salesClient.name, 'es') || b.startDate.localeCompare(a.startDate))
    .map((c) => ({
      value: c.id,
      label: `${c.salesClient.name} · ${c.title || c.services.map((s) => s.name).join(', ') || `Contrato #${c.id}`}`,
      detalle: `${c.kind === 'PRODUCTO' ? 'Venta única' : 'Servicio'} · desde el ${diaCorto(c.startDate.slice(0, 10))}${c.endDate ? ` hasta el ${diaCorto(c.endDate.slice(0, 10))}` : ' · sin fecha de fin'}`,
    }));

  // Los campos de la plantilla que vienen de un dato del cliente (nombre, RUC, dirección…), no del contrato.
  const camposDeCliente = (fields: SalesTemplateField[]) => fields.filter((f) => !!f.clientFieldKey && !esCampoContrato(f.clientFieldKey) && f.fieldType !== 'TABLE');

  const handleAutocompleteClientFields = (fields: SalesTemplateField[]) => {
    if (!selectedClientId) {
      showToast('No se ha escogido un cliente aún', 'error');
      return;
    }
    const client = clients.find((c) => c.id === selectedClientId);
    if (!client) return;
    // Lo que de verdad cambia: solo se cuentan los campos que quedan con un valor distinto al que tenían.
    const cambios: Record<string, string> = {};
    camposDeCliente(fields).forEach((f) => {
      const v = salesClientValue(client, f.clientFieldKey!);
      if (v && String(fieldValues[f.variableName] ?? '') !== v) cambios[f.variableName] = v;
    });
    const n = Object.keys(cambios).length;
    if (n === 0) {
      showToast(`No hay nada nuevo que llenar: los campos de ${client.name} ya tienen sus datos o el cliente no los tiene registrados.`, 'info');
      return;
    }
    setFieldValues((prev) => ({ ...prev, ...cambios }));
    showToast(n === 1 ? `Se llenó 1 campo con los datos de ${client.name}.` : `Se llenaron ${n} campos con los datos de ${client.name}.`, 'success');
  };

  // Al llegar el cliente (del contrato o elegido) y la plantilla, los campos de cliente que estén vacíos se llenan solos,
  // sin pulsar nada. Una vez por cliente y plantilla cargada (si el vendedor luego borra un valor, no se le vuelve a poner).
  const clienteAplicado = useRef<{ clientId: number | ''; template: SalesTemplate | null }>({ clientId: '', template: null });
  useEffect(() => {
    if (isEditMode || !selectedClientId || !selectedTemplate || clients.length === 0) return;
    if (clienteAplicado.current.clientId === selectedClientId && clienteAplicado.current.template === selectedTemplate) return;
    const client = clients.find((c) => c.id === selectedClientId);
    if (!client) return;
    clienteAplicado.current = { clientId: selectedClientId, template: selectedTemplate };
    setFieldValues((prev) => {
      const next: Record<string, any> = { ...prev };
      camposDeCliente(selectedTemplate.fields || []).forEach((f) => {
        const v = salesClientValue(client, f.clientFieldKey!);
        if (v && !String(next[f.variableName] ?? '').trim()) next[f.variableName] = v;
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia el cliente, la lista de clientes o la plantilla.
  }, [selectedClientId, clients, selectedTemplate]);

  const handleFieldChange = (varName: string, value: string) => {
    setFieldValues((prev) => {
      const next = { ...prev, [varName]: value };
      // Si este campo es el valor mensual (o el total de la venta), los campos «... en letras» se reescriben solos.
      const campo = allFields.find((f) => f.variableName === varName);
      const clave = campo ? claveContratoDe(campo) : null;
      if (clave === 'contrato:valorMensual' || clave === 'contrato:valorTotal') {
        const claveLetras = `${clave}Letras`;
        allFields.filter((f) => claveContratoDe(f) === claveLetras).forEach((f) => { next[f.variableName] = dineroEnLetras(value); });
      }
      return next;
    });
  };
  // Al salir del campo del valor se vuelve a escribir el valor en letras (por si el cambio no lo alcanzó a poner).
  const alSalirDelValor = (f: SalesTemplateField) => {
    const clave = claveContratoDe(f);
    if (clave !== 'contrato:valorMensual' && clave !== 'contrato:valorTotal') return;
    handleFieldChange(f.variableName, String(fieldValues[f.variableName] ?? ''));
  };

  // «Servicios contratados»: lista del catálogo de la empresa, marcada con los del contrato (se puede cambiar).
  const valorServicios = (f: SalesTemplateField): string[] => {
    const v = fieldValues[f.variableName];
    return Array.isArray(v) ? v : String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  };
  const opcionesServicios = (f: SalesTemplateField): string[] => [...new Set([...servicios.map((x) => x.name), ...valorServicios(f)])];
  const alternarServicio = (f: SalesTemplateField, opcion: string, marcado: boolean) => {
    const actual = valorServicios(f);
    const next = marcado ? [...actual, opcion] : actual.filter((o) => o !== opcion);
    setFieldValues((prev) => ({ ...prev, [f.variableName]: f.fieldType === 'DROPDOWN' && f.allowMultiple ? next : next.join(', ') }));
  };

  const handleMultiFieldToggle = (varName: string, option: string, checked: boolean) => {
    setFieldValues(prev => {
      const current: string[] = Array.isArray(prev[varName]) ? prev[varName] : [];
      const next = checked ? [...current, option] : current.filter(o => o !== option);
      return { ...prev, [varName]: next };
    });
  };

  // El texto libre de "Otro" se guarda como un elemento más del arreglo —
  // se reemplaza el que no sea una de las opciones predefinidas (a lo sumo
  // uno) en vez de acumular varios.
  const handleMultiOtherChange = (varName: string, predefinedOptions: string[], text: string) => {
    setFieldValues(prev => {
      const current: string[] = Array.isArray(prev[varName]) ? prev[varName] : [];
      const withoutCustom = current.filter(o => predefinedOptions.includes(o));
      const next = text.trim() ? [...withoutCustom, text] : withoutCustom;
      return { ...prev, [varName]: next };
    });
  };

  const addTableRow = (variableName: string, columns: TableColumn[], maxRows: number) => {
    setTableValues(prev => {
      const rows = prev[variableName] || [];
      if (rows.length >= maxRows) {
        showToast(`Ya alcanzaste el máximo de ${maxRows} filas`, 'error');
        return prev;
      }
      const emptyRow = Object.fromEntries(columns.map(c => [c.key, '']));
      return { ...prev, [variableName]: [...rows, emptyRow] };
    });
  };
  const removeTableRow = (variableName: string, idx: number) => {
    setTableValues(prev => ({ ...prev, [variableName]: (prev[variableName] || []).filter((_, i) => i !== idx) }));
  };
  const updateTableCell = (variableName: string, idx: number, key: string, value: string) => {
    setTableValues(prev => ({
      ...prev,
      [variableName]: (prev[variableName] || []).map((row, i) => i === idx ? { ...row, [key]: value } : row),
    }));
  };

  // Scrolls to and briefly highlights the wrapper for a field, so the user
  // can see exactly which one is missing instead of just reading a toast.
  const focusField = (variableName: string) => {
    const el = document.getElementById(`field-${variableName}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.style.outline = '2px solid #c33';
    el.style.borderRadius = '4px';
    setTimeout(() => { el.style.outline = ''; }, 2000);
  };

  const isFieldEmpty = (f: SalesTemplateField) => {
    const v = fieldValues[f.variableName];
    if (f.fieldType === 'CHECKBOX') return false; // un checkbox no marcado no cuenta como "vacío"
    if (Array.isArray(v)) return v.length === 0;
    return v === undefined || v === null || String(v).trim() === '';
  };

  useEffect(() => {
    setSucursales([]); setSucursalClave(''); setSucursalManual(false);
    if (isEditMode || !selectedTemplate?.id) return;
    let vigente = true;
    getSucursalesDePlantilla(selectedTemplate.id)
      .then((r) => { if (vigente && r.aplica) setSucursales(r.sucursales); })
      .catch(() => { /* sin sucursales: el documento usa la numeración de su plantilla */ });
    return () => { vigente = false; };
  }, [selectedTemplate?.id, isEditMode]);

  // Propuesta según la ciudad del documento (editable): mientras nadie haya elegido a mano, sigue al campo de ciudad.
  useEffect(() => {
    if (sucursalManual || sucursales.length === 0) return;
    const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const valores = (selectedTemplate?.fields || [])
      .filter((f) => /ciudad/i.test(f.label) || /ciudad/i.test(f.variableName))
      .map((f) => sinTildes(String(fieldValues[f.variableName] ?? '')))
      .filter(Boolean);
    for (const v of valores) {
      const hallada = sucursales.find((x) => sinTildes(x.nombre) === v || x.ciudades.some((c) => sinTildes(c) === v));
      if (hallada) { setSucursalClave(hallada.clave); return; }
    }
  }, [fieldValues, sucursales, sucursalManual, selectedTemplate]);

  const handleGenerate = async () => {
    if (!selectedTemplate) { showToast('Selecciona una plantilla', 'error'); return; }
    if (!isEditMode && requiereContrato && !agreementId) { showToast(`Un documento tipo «${etiquetaTipoDocumento(selectedTemplate.documentType)}» pertenece a un contrato: elige cuál arriba.`, 'error'); document.getElementById('paso-contrato')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (!selectedClientId) { showToast('Elige el cliente de este documento', 'error'); return; }
    if (!clientName.trim()) { showToast('El nombre es requerido', 'error'); return; }
    if (!clientEmail.trim()) { showToast('El email es requerido', 'error'); return; }
    if (!isEditMode && sucursales.length > 0 && !sucursalClave) {
      showToast('Elige la sucursal del documento: de ella sale el prefijo del número.', 'error');
      document.getElementById('paso-sucursal')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // Los campos del cliente (isClientField) quedan fuera de esta validación:
    // si el asesor no puede llenarlos, el backend los deja como campo que el
    // propio cliente completa/firma al momento de firmar — exigirlos acá
    // bloquearía ese flujo aunque estén marcados como requeridos.
    const missingField = requiredCheckFields.find((f) => f.isRequired && !f.isClientField && isFieldEmpty(f));
    if (missingField) {
      showToast(`Falta llenar: ${missingField.label}`, 'error');
      focusField(missingField.variableName);
      return;
    }

    // Un valor del contrato (mensual o total) en cero o negativo no tiene sentido en un contrato: se avisa y no se guarda.
    const campoValor = allFields.find((f) => (claveContratoDe(f) === 'contrato:valorMensual' || claveContratoDe(f) === 'contrato:valorTotal') && !f.isClientField
      && String(fieldValues[f.variableName] ?? '').trim() !== '' && !((numeroDeDinero(fieldValues[f.variableName]) ?? 0) > 0));
    if (campoValor) {
      showToast(`El campo «${campoValor.label}» debe ser un valor mayor que cero.`, 'error');
      focusField(campoValor.variableName);
      return;
    }

    setLoading(true);
    try {
      if (isEditMode && contractId) {
        await updateContract(+contractId, {
          clientName, clientEmail,
          salesClientId: selectedClientId || null,
          fieldValues: { ...fieldValues, ...tableValues },
        });
        showToast('Campos actualizados', 'success');
        navigate(`/ventas/documentacion/${contractId}`);
      } else {
        const contract = await createContract({
          templateId: selectedTemplate.id,
          clientName, clientEmail,
          salesClientId: selectedClientId || undefined,
          agreementId: agreementId || undefined,
          sucursalClave: sucursalClave || undefined,
          fieldValues: { ...fieldValues, ...tableValues },
        });
        navigate(`/ventas/documentacion/${contract.id}`);
      }
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Error al guardar', 'error');
    } finally { setLoading(false); }
  };

  const handleBack = () => {
    if (isEditMode && contractId) navigate(`/ventas/documentacion/${contractId}`);
    else if (searchParams.get('contratoId')) navigate(`/ventas/contratos/${searchParams.get('contratoId')}`);
    else navigate('/ventas/documentacion');
  };

  const allFields = selectedTemplate?.fields || [];
  // Una plantilla clasificada (Contrato, Garantía…) siempre cuelga de un contrato; solo «Otro» y sin clasificar lo dejan opcional.
  const requiereContrato = !!selectedTemplate?.documentType && selectedTemplate.documentType !== 'OTRO';
  const companyTableFields = allFields.filter((f) => !f.isClientField && f.fieldType === 'TABLE');
  // Todo lo que le toca al cliente, con su etiqueta: las tablas (por enlace, antes de firmar) y los campos de firma.
  const camposCliente = camposDelCliente(allFields, fieldValues);
  const clienteEnlace = camposCliente.filter((c) => c.donde === 'ENLACE').map((c) => c.label);
  const clienteFirma = camposCliente.filter((c) => c.donde === 'FIRMA').map((c) => c.label);
  const hasContractNumber = allFields.some((f) => f.fieldType === 'CONTRACT_NUMBER');
  const requiredCheckFields = allFields.filter((f) => f.fieldType !== 'TABLE' && f.fieldType !== 'CONTRACT_NUMBER');

  // Variables tipo "Contrato.Nombre del Campo" se agrupan bajo "Campos de
  // (Contrato)"; las que no tienen punto van juntas en "Otros" (solo si hay
  // alguna). Se agrupan TODOS los campos, sean o no del cliente: si la
  // plantilla trae variables "Cliente.Algo", eso arma solo un grupo llamado
  // "Cliente" (ver render más abajo, ahí es donde aparece el botón de
  // autocompletar) — si la plantilla no usa ese prefijo, simplemente no
  // existe esa sección, no hace falta nada especial acá.
  const fieldGroups: { title: string; prefix: string; fields: SalesTemplateField[] }[] = [];
  {
    const byPrefix = new Map<string, SalesTemplateField[]>();
    const others: SalesTemplateField[] = [];
    for (const f of requiredCheckFields) {
      const dot = f.variableName.indexOf('.');
      if (dot > 0) {
        const prefix = f.variableName.slice(0, dot);
        if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
        byPrefix.get(prefix)!.push(f);
      } else {
        others.push(f);
      }
    }
    for (const [prefix, fs] of byPrefix) fieldGroups.push({ title: `Campos de ${prefix}`, prefix, fields: fs });
    if (others.length > 0) fieldGroups.push({ title: 'Otros', prefix: '', fields: others });
  }

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="page-container">
      <VentasPageHeader
        title={isEditMode ? 'Editar documento' : 'Nuevo documento'}
        onVolver={handleBack}
        ayuda={null}
      />

      {/* Paso 1: la plantilla. Es obligatoria: sin plantilla no hay campos que llenar. */}
      {!isEditMode && (
        <Section title="1. ¿Qué documento vas a generar?">
          {templateId && selectedTemplate ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <strong>{selectedTemplate.name}</strong>
              {etiquetaTipoDocumento(selectedTemplate.documentType) && <span style={estiloTipo}>{etiquetaTipoDocumento(selectedTemplate.documentType)}</span>}
              <button type="button" className="btn-secondary" onClick={() => navigate('/ventas/documentacion/nuevo')}>Cambiar plantilla</button>
            </div>
          ) : (
            <>
              <p className="form-seccion-ayuda">
                Elige la plantilla: define los campos que se llenan y el documento que se genera. Si es un tipo de documento que aún no tiene plantilla, créala primero; si ya está hecho y firmado, súbelo tal cual.
              </p>
              {templates.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10, marginBottom: 12 }} role="radiogroup" aria-label="Plantilla">
                  {templates.map((t) => {
                    const elegida = selectedTemplate?.id === t.id;
                    return (
                      <button key={t.id} type="button" role="radio" aria-checked={elegida} onClick={() => loadTemplate(t.id)}
                        style={{ textAlign: 'left', padding: '12px 14px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', background: elegida ? '#ebf4ff' : '#fff', border: elegida ? '2px solid #3182ce' : '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, color: '#1e293b', fontSize: 14 }}>
                          {elegida && <Check size={14} color="#3182ce" />}{t.name}
                        </span>
                        <span><span style={t.documentType ? estiloTipo : { ...estiloTipo, background: '#edf2f7', color: '#718096' }}>{etiquetaTipoDocumento(t.documentType) || 'Sin clasificar'}</span></span>
                        {t.description && <span style={{ fontSize: 12, color: '#64748b' }}>{t.description}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              {templates.length === 0 && <p className="campo-nota">Todavía no hay plantillas creadas.</p>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
                {[
                  { icono: <FileText size={18} color="#3182ce" />, titulo: '¿No existe la plantilla que buscas?',
                    texto: 'Créala aquí con sus campos y su tipo. Elígelo cuando el documento se va a repetir con otros clientes o hay que llenarlo con datos del contrato y mandarlo a firmar.',
                    boton: 'Crear una plantilla nueva', ir: '/ventas/documentacion/configuracion', icono2: <FileText size={14} /> },
                  { icono: <Upload size={18} color="#3182ce" />, titulo: '¿Ya tienes el documento hecho?',
                    texto: 'Súbelo tal cual (Word o PDF). Elígelo cuando es un papel único que no necesita plantilla, o ya viene firmado: no se llenan campos, solo queda guardado en el contrato.',
                    boton: 'Subir un documento ya hecho', ir: '/ventas/documentacion?subir=1', icono2: <Upload size={14} /> },
                ].map((o) => (
                  <div key={o.boton} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '14px 16px', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14, color: '#1e293b' }}>{o.icono}{o.titulo}</div>
                    <div style={{ fontSize: 13, color: '#64748b', flex: 1 }}>{o.texto}</div>
                    <div><button type="button" className="btn-secondary" onClick={() => navigate(o.ir)}>{o.icono2} {o.boton}</button></div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Section>
      )}

      {selectedTemplate && (
        <>
          {!isEditMode && (
            <div id="paso-contrato">
              <Section title={requiereContrato ? '2. ¿De qué contrato es? *' : '2. ¿De qué contrato es? (opcional)'}>
                <p className="form-seccion-ayuda">
                  La documentación de un contrato se arma con varios papeles: el contrato, la garantía (si aplica), adendas, acta de entrega, orden de compra… Primero se crea el contrato en «Contratos» y aquí eliges de cuál es este papel; el cliente, el envío y los datos del contrato se llenan solos.
                  {!requiereContrato && ' Esta plantilla permite generar documentos sin contrato.'}
                </p>
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <BuscadorSelect
                      value={agreementId}
                      options={opcionesContrato}
                      onChange={handleSelectContrato}
                      placeholder="Busca por cliente, servicio o título…"
                      vacio={requiereContrato ? undefined : 'Sin contrato (otro tipo de documento)'}
                      sinOpciones="Aún no hay contratos vigentes."
                    />
                  </div>
                  <button type="button" className="btn-secondary" style={{ flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    onClick={() => navigate('/ventas/contratos?nuevo=1')}>
                    <Plus size={14} /> Crear contrato nuevo
                  </button>
                </div>
                {!!agreementId && (
                  <div style={{ marginTop: 12 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Papeles de este contrato</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {TIPOS_DOCUMENTO.filter((t) => t.key !== 'OTRO').map((t) => {
                        const hechos = docsContrato.filter((d) => d.contract.documentType === t.key).length;
                        const esteDocumento = selectedTemplate.documentType === t.key;
                        return (
                          <span key={t.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                            background: hechos ? '#e6fffa' : '#f7fafc', color: hechos ? '#276749' : '#718096', border: esteDocumento ? '2px solid #3182ce' : '1px solid #e2e8f0' }}>
                            {hechos > 0 && <Check size={12} />}{t.label}{hechos > 1 ? ` ×${hechos}` : ''}{esteDocumento ? ' · el de ahora' : hechos ? '' : ' · pendiente'}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Section>
            </div>
          )}
          <Section title="3. Datos de envío">
            <p className="form-seccion-ayuda">
              A quién se le envía el link para firmar. Con el contrato elegido (o el cliente) el nombre y el email se llenan solos (igual editables).
            </p>
            <div className="form-grid-2">
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label>Cliente *</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <select value={selectedClientId} onChange={(e) => handleSelectClient(e.target.value ? +e.target.value : '')}
                    disabled={!isEditMode && !!agreementId} style={{ flex: 1, minWidth: 0 }}>
                    <option value="">Elegir cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ''}</option>
                    ))}
                  </select>
                  <button type="button" className="btn-secondary" onClick={() => navigate('/ventas/clientes?nuevo=1')}
                    style={{ flex: '0 0 auto' }}>Ir al Directorio</button>
                </div>
                {!isEditMode && !!agreementId && <small>Viene del contrato elegido.</small>}
              </div>
              <Input label="Nombre para el envío *" value={clientName} onChange={setClientName} />
              <Input label="Email para el envío *" value={clientEmail} onChange={setClientEmail} type="email" />
            </div>
          </Section>

          {/* Campos agrupados por prefijo de variable ("Contrato.Campo" -> "Campos de (Contrato)").
              Si la plantilla trae variables "Cliente.Algo" esto arma solo un grupo llamado
              "Cliente", y ese es el único que recibe el botón de autocompletar — si la
              plantilla no usa ese prefijo, la sección ni aparece. */}
          {fieldGroups.map(group => {
            const isClienteGroup = group.prefix.toLowerCase() === 'cliente';
            return (
              <Section
                key={group.title}
                title={group.title}
                headerExtra={isClienteGroup ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => handleAutocompleteClientFields(group.fields)}
                  >
                    Autocompletar campos de cliente{selectedClientId ? `: ${clients.find((c) => c.id === selectedClientId)?.name}` : ''}
                  </button>
                ) : undefined}
              >
                <div className="form-grid-2">
                  {group.fields.map(f => (
                    <div key={f.variableName} id={`field-${f.variableName}`}>
                      {f.isClientField ? (
                        <ClientField field={f} value={fieldValues[f.variableName]} />
                      ) : claveContratoDe(f) === 'contrato:servicios' ? (
                        <div className="form-group">
                          <label>{f.label} {f.isRequired ? '*' : ''}</label>
                          <SelectorEtiquetas value={valorServicios(f)} options={opcionesServicios(f)}
                            onAdd={(opt) => alternarServicio(f, opt, true)} onRemove={(opt) => alternarServicio(f, opt, false)}
                            placeholder="Busca un servicio para agregarlo…" vacio="Sin servicios: elige un contrato o agrégalos aquí." />
                        </div>
                      ) : f.fieldType === 'DROPDOWN' && f.allowMultiple ? (
                        <MultiSelect label={`${f.label} ${f.isRequired ? '*' : ''}`} value={Array.isArray(fieldValues[f.variableName]) ? fieldValues[f.variableName] : []}
                          onChange={(opt, checked) => handleMultiFieldToggle(f.variableName, opt, checked)}
                          onOtherChange={text => handleMultiOtherChange(f.variableName, f.dropdownOptions, text)}
                          options={f.dropdownOptions} allowOther={f.allowOther} />
                      ) : f.fieldType === 'DROPDOWN' ? (
                        <Select label={`${f.label} ${f.isRequired ? '*' : ''}`} value={fieldValues[f.variableName] || ''} onChange={v => handleFieldChange(f.variableName, v)}
                          options={f.dropdownOptions} allowOther={f.allowOther} />
                      ) : f.fieldType === 'CHECKBOX' ? (
                        <Checkbox label={f.label} checked={fieldValues[f.variableName] === 'true'} onChange={v => handleFieldChange(f.variableName, v ? 'true' : 'false')} />
                      ) : (
                        <Input label={`${f.label} ${f.isRequired ? '*' : ''}`} value={fieldValues[f.variableName] || ''} onChange={v => handleFieldChange(f.variableName, v)}
                          onBlur={() => alSalirDelValor(f)}
                          type={f.fieldType === 'DATE' ? 'date' : f.fieldType === 'EMAIL' ? 'email' : f.fieldType === 'NUMBER' ? 'number' : 'text'} />
                      )}
                    </div>
                  ))}
                </div>
              </Section>
            );
          })}

          {hasContractNumber && (
            <Section title="Número de contrato">
              {!isEditMode && sucursales.length > 0 ? (
                <div id="paso-sucursal" className="form-group" style={{ margin: 0, maxWidth: 420 }}>
                  <label htmlFor="sucursal-documento">Sucursal *</label>
                  <select id="sucursal-documento" value={sucursalClave} onChange={(e) => { setSucursalClave(e.target.value); setSucursalManual(true); }}>
                    <option value="">Elegir sucursal...</option>
                    {sucursales.map((x) => <option key={x.clave} value={x.clave}>{x.nombre} ({x.prefijo})</option>)}
                  </select>
                  <small>
                    {sucursalClave
                      ? `El número será ${sucursales.find((x) => x.clave === sucursalClave)?.proximo}. `
                      : ''}
                    Se propone según la ciudad del documento, pero la puedes cambiar. Se asigna al crear el documento y ya no cambia.
                  </small>
                </div>
              ) : (
                <p className="form-seccion-ayuda" style={{ margin: 0 }}>{isEditMode ? 'El número ya está asignado y no cambia al editar.' : 'Se asignará automáticamente al generar el contrato (numeración configurada en la plantilla).'}</p>
              )}
            </Section>
          )}

          {/* Tablas que llena el vendedor aquí (configuradas en la plantilla) */}
          {companyTableFields.map((field) => {
            const config = field.tableConfig!;
            const rows = tableValues[field.variableName] || [];
            return (
              <Section key={field.variableName} title={field.label}>
                {rows.length > 0 && (
                  // Los nombres de columna salen una sola vez arriba; cada fila nueva solo trae sus campos.
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${config.columns.length}, minmax(0, 1fr)) 40px`, gap: '6px 10px', alignItems: 'center', marginBottom: 10 }}>
                    {config.columns.map((col) => (
                      <span key={col.key} style={{ fontSize: 13, fontWeight: 600 }}>{col.label}</span>
                    ))}
                    <span />
                    {rows.map((row, i) => (
                      <Fragment key={i}>
                        {config.columns.map((col) => (
                          <Input key={col.key} sinEtiqueta label={`${col.label} (fila ${i + 1})`} value={row[col.key] || ''}
                            onChange={v => updateTableCell(field.variableName, i, col.key, v)}
                            type={col.type === 'DATE' ? 'date' : col.type === 'NUMBER' ? 'number' : 'text'} />
                        ))}
                        <button type="button" className="btn-secondary icon-btn" onClick={() => removeTableRow(field.variableName, i)}
                          style={{ color: '#c53030' }} title="Quitar fila" aria-label={`Quitar fila ${i + 1}`}>
                          <Trash2 size={14} />
                        </button>
                      </Fragment>
                    ))}
                  </div>
                )}
                <button type="button" className="btn-secondary" onClick={() => addTableRow(field.variableName, config.columns, config.maxRows)}>
                  + Agregar fila
                </button>
                {rows.length >= config.maxRows && (
                  <span style={{ marginLeft: 10, fontSize: 12, color: '#718096' }}>Máximo {config.maxRows} filas</span>
                )}
              </Section>
            );
          })}

          {/* Tablas que llenará el cliente (aviso — el link se genera al crear el contrato) */}
          {camposCliente.length > 0 && (
            <Section title="Información que completará el cliente">
              <p className="form-seccion-ayuda" style={{ margin: 0 }}>
                {clienteEnlace.length > 0 && <>El cliente completará <strong>{listaEnTexto(clienteEnlace)}</strong> en un enlace que se crea al guardar el documento, antes de firmar. </>}
                {clienteFirma.length > 0 && <>{clienteEnlace.length > 0 ? 'Después, al firmar, completará ' : 'El cliente completará al firmar '}<strong>{listaEnTexto(clienteFirma)}</strong>.</>}
              </p>
            </Section>
          )}

          {/* Generate/Save button */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
            <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} className="auth-btn" onClick={handleGenerate} disabled={fechasMalas.hay || loading}>
              {loading ? 'Guardando...' : isEditMode ? 'Guardar cambios' : 'Generar documento'}
            </button>
          </div>
        </>
      )}
    </div>
    </RegistroFechasContext.Provider>
  );
}

const estiloTipo: React.CSSProperties = { display: 'inline-block', padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, background: '#ede9fe', color: '#5b21b6' };

function Section({ title, headerExtra, children }: { title: string; headerExtra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="admin-section" style={{ marginBottom: 16 }}>
      <div className="form-seccion-cab">
        <h3 className="form-seccion-titulo">{title}</h3>
        {headerExtra}
      </div>
      {children}
    </div>
  );
}

// Campos con el formato de los formularios de la app (`form-group`), no con estilos sueltos (2026-11-19).
function Input({ label, value, onChange, onBlur, type = 'text', sinEtiqueta }: { label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; type?: string; sinEtiqueta?: boolean }) {
  const ariaLabel = sinEtiqueta ? label : undefined;
  return (
    <div className="form-group" style={sinEtiqueta ? { margin: 0 } : undefined}>
      {!sinEtiqueta && <label>{label}</label>}
      {type === 'date' ? (
        <DateInput value={value} onChange={onChange} />
      ) : (
        <input type={type} value={value} onChange={e => onChange(e.target.value)} onBlur={onBlur}
          {...(type === 'number' ? { step: 'any', inputMode: 'decimal' as const } : {})}
          aria-label={ariaLabel} />
      )}
    </div>
  );
}

const OTHER_SENTINEL = '__OTHER__';

function Select({ label, value, onChange, options, allowOther }: { label: string; value: string; onChange: (v: string) => void; options: string[]; allowOther?: boolean }) {
  // `forceOther` cubre el instante entre elegir "Otro" (que limpia `value`
  // para que el usuario escriba) y que escriba algo — sin esto, un `value`
  // vacío no alcanza para saber que seguimos en modo "Otro". Si `value` ya
  // trae un texto que no está en las opciones (ej. al editar un contrato
  // guardado), se detecta solo sin necesidad de este estado.
  const [forceOther, setForceOther] = useState(false);
  const isOther = !!allowOther && (forceOther || (!!value && !options.includes(value)));
  const yaTraeOtro = options.some((o) => o.trim().toLowerCase() === 'otro');
  if (isOther) {
    return (
      <div className="form-group">
        <label>{label}</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={value} onChange={e => onChange(e.target.value)} placeholder="Escribe la opción" style={{ flex: 1, minWidth: 0 }} />
          <button type="button" className="btn-secondary" onClick={() => { setForceOther(false); onChange(''); }}>
            Lista
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="form-group">
      <label>{label}</label>
      <select value={value} onChange={e => {
        if (e.target.value === OTHER_SENTINEL) { setForceOther(true); onChange(''); }
        else onChange(e.target.value);
      }}>
        <option value="">Elegir...</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
        {allowOther && !yaTraeOtro && <option value={OTHER_SENTINEL}>Otro (especifique)</option>}
      </select>
    </div>
  );
}

const CLIENT_FIELD_ACTION_LABEL: Record<string, string> = {
  CHECKBOX: 'marcará',
  SIGNATURE: 'firmará',
  INITIAL: 'rubricará',
};

// Campo del contrato marcado como "del cliente" en la plantilla: el asesor
// nunca lo llena a mano acá — solo se muestra en modo lectura, con el valor
// que trajo el autocompletar de cliente (si hay), o un aviso de que el
// cliente lo completa al momento de firmar (backend lo convierte en un
// text tag de SignWell cuando llega vacío, ver buildSignWellTextTag).
function ClientField({ field, value }: { field: SalesTemplateField; value: any }) {
  const action = CLIENT_FIELD_ACTION_LABEL[field.fieldType] || 'completará';
  const hasValue = Array.isArray(value) ? value.length > 0 : !!String(value ?? '').trim();
  return (
    <div className="form-group">
      <label>{field.label} {field.isRequired ? '*' : ''}</label>
      {hasValue ? (
        <p className="campo-lectura">{Array.isArray(value) ? value.join(', ') : value}</p>
      ) : (
        <p className="campo-nota">
          {field.clientFieldKey ? 'Se autocompleta desde el cliente elegido arriba.' : `El cliente lo ${action} al momento de firmar.`}
        </p>
      )}
    </div>
  );
}

function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="form-group" style={{ justifyContent: 'flex-end' }}>
      <label className="casilla">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
        {label}
      </label>
    </div>
  );
}

function MultiSelect({ label, value, onChange, onOtherChange, options, allowOther }: {
  label: string; value: string[]; onChange: (option: string, checked: boolean) => void;
  onOtherChange?: (text: string) => void; options: string[]; allowOther?: boolean;
}) {
  // A lo sumo un valor del arreglo es "personalizado" (no está entre las
  // opciones predefinidas) — ese es el texto de "Otro", si lo hay.
  const customValue = value.find(v => !options.includes(v)) || '';
  return (
    <div className="form-group">
      <label>{label}</label>
      <div className="casillas-caja">
        {options.map(o => (
          <label key={o} className="casilla">
            <input type="checkbox" checked={value.includes(o)} onChange={e => onChange(o, e.target.checked)} />
            {o}
          </label>
        ))}
        {allowOther && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label className="casilla">
              <input type="checkbox" checked={!!customValue} onChange={e => { if (!e.target.checked) onOtherChange?.(''); }} />
              Otro:
            </label>
            <input value={customValue} onChange={e => onOtherChange?.(e.target.value)} placeholder="Escribe la opción"
              style={{ flex: 1, minWidth: 0, padding: '8px 12px' }} />
          </div>
        )}
      </div>
    </div>
  );
}
