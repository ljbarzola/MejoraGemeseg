import { useEffect } from 'react';

const MARCA = 'data-validacion-propia';

type Campo = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** El texto en español de lo que falta en un campo (el del navegador sale en el idioma del navegador, p. ej. «Please fill out this field»). */
function textoDe(el: Campo): string {
  const v = el.validity;
  if (v.valueMissing) {
    if (el instanceof HTMLSelectElement) return 'Elige una opción de la lista.';
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) return 'Marca esta casilla para continuar.';
    if (el instanceof HTMLInputElement && el.type === 'file') return 'Elige un archivo.';
    return 'Este campo es obligatorio.';
  }
  if (v.typeMismatch) {
    if (el instanceof HTMLInputElement && el.type === 'email') return 'Escribe un correo válido, por ejemplo nombre@empresa.com.';
    if (el instanceof HTMLInputElement && el.type === 'url') return 'Escribe una dirección web válida.';
    return 'El formato no es válido.';
  }
  if (v.badInput) return 'Escribe un número válido.';
  if (v.patternMismatch) return 'El formato no es válido. Revísalo.';
  if (v.rangeUnderflow) return `El valor mínimo es ${(el as HTMLInputElement).min}.`;
  if (v.rangeOverflow) return `El valor máximo es ${(el as HTMLInputElement).max}.`;
  if (v.tooShort) return `Escribe al menos ${(el as HTMLInputElement).minLength} caracteres.`;
  if (v.tooLong) return `Escribe máximo ${(el as HTMLInputElement).maxLength} caracteres.`;
  if (v.stepMismatch) return 'El valor no es válido.';
  return 'Revisa este campo.';
}

function quitarMensaje(el: Campo) {
  el.classList.remove('input-error');
  el.removeAttribute('aria-invalid');
  const s = el.nextElementSibling;
  if (s?.hasAttribute(MARCA)) s.remove();
}

/**
 * Validación con los mensajes de la app (2026-12-22). Los campos «obligatorios» de los formularios de Operaciones usaban la
 * burbuja del navegador («Please fill out this field», en inglés y con otro estilo). Este gancho la reemplaza en todas las
 * ventanas de la pantalla: al intentar guardar, cada campo que falta se marca en rojo con su mensaje en español debajo, y el
 * primero recibe el foco y se muestra aunque esté fuera de vista. El mensaje desaparece al corregir el campo.
 */
export function useValidacionPropia() {
  useEffect(() => {
    let primero: Campo | null = null;
    let agendado = false;

    const alInvalido = (e: Event) => {
      const el = e.target as Campo;
      if (!(el instanceof HTMLElement) || !el.closest('form')) return;
      e.preventDefault(); // sin la burbuja del navegador
      quitarMensaje(el);
      el.classList.add('input-error');
      el.setAttribute('aria-invalid', 'true');
      const span = document.createElement('span');
      span.className = 'field-error';
      span.setAttribute(MARCA, '');
      span.setAttribute('role', 'alert');
      span.textContent = textoDe(el);
      el.insertAdjacentElement('afterend', span);
      const limpiar = () => quitarMensaje(el);
      el.addEventListener('input', limpiar, { once: true });
      el.addEventListener('change', limpiar, { once: true });
      if (!primero) primero = el;
      if (!agendado) {
        agendado = true;
        // El navegador avisa campo por campo, en el orden de la pantalla: el primero es el que se enseña.
        window.setTimeout(() => {
          primero?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          primero?.focus({ preventScroll: true });
          primero = null;
          agendado = false;
        }, 0);
      }
    };

    document.addEventListener('invalid', alInvalido, true);
    return () => document.removeEventListener('invalid', alInvalido, true);
  }, []);
}
