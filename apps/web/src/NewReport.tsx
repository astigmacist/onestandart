import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {ArrowLeft, ArrowRight, MapPin, Pencil} from 'lucide-react';
import {services, type ServiceId} from '../../../packages/domain/src/index';
import type {Mutate} from './Forms';
import {Modal} from './ui';
import Stepper, {Step} from './components/reactbits/Stepper';
import './report-wizard.css';

type ReportDraft = {
  title: string;
  service: ServiceId;
  description: string;
  address: string;
  lat: string;
  lng: string;
};
type DraftField = keyof ReportDraft;
type ReportControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const initialDraft: ReportDraft = {
  title: '', service: 'drainage', description: '', address: '', lat: '', lng: ''
};
const fieldSteps: Record<DraftField, number> = {
  title: 1, service: 1, description: 1, address: 2, lat: 2, lng: 2
};

// The demo API accepts this bounding box, rather than a precise municipal boundary.
function withinKyzylorda(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 44.6 && lat <= 45.1 && lng >= 65.2 && lng <= 65.8;
}

function validateDraft(draft: ReportDraft): Partial<Record<DraftField, string>> {
  const errors: Partial<Record<DraftField, string>> = {};
  if (draft.title.trim().length < 4 || draft.title.trim().length > 180) errors.title = 'Введите описание от 4 до 180 символов.';
  if (!services.some(service => service.id === draft.service)) errors.service = 'Выберите направление.';
  if (draft.description.trim().length < 10 || draft.description.trim().length > 4000) errors.description = 'Опишите проблему: от 10 до 4000 символов.';
  if (draft.address.trim().length < 4 || draft.address.trim().length > 240) errors.address = 'Укажите место: от 4 до 240 символов.';
  const lat = Number(draft.lat), lng = Number(draft.lng);
  if (!draft.lat.trim() || !Number.isFinite(lat) || lat < 44.6 || lat > 45.1) errors.lat = 'Укажите широту от 44,6 до 45,1.';
  if (!draft.lng.trim() || !Number.isFinite(lng) || lng < 65.2 || lng > 65.8) errors.lng = 'Укажите долготу от 65,2 до 65,8.';
  if (!errors.lat && !errors.lng && !withinKyzylorda(lat, lng)) errors.lat = 'Укажите координаты в пределах Кызылорды.';
  return errors;
}

export function NewReport({onClose, mutate}: {onClose: () => void; mutate: Mutate}) {
  const [draft, setDraft] = useState<ReportDraft>(initialDraft);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const pendingInvalidField = useRef<DraftField | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {mountedRef.current = false;};
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const invalidName = pendingInvalidField.current;
      const field = invalidName ? formRef.current?.elements.namedItem(invalidName) as ReportControl | null : null;
      if (invalidName && field) {
        field.setCustomValidity(validateDraft(draft)[invalidName] || 'Проверьте значение.');
        field.focus();
        field.reportValidity();
        pendingInvalidField.current = null;
      } else headingRef.current?.focus({preventScroll: true});
    });
    return () => cancelAnimationFrame(frame);
    // Draft changes keep the focus in the field being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  function change(field: DraftField, control: ReportControl) {
    control.setCustomValidity('');
    setDraft(previous => ({...previous, [field]: control.value}));
    if (error) setError('');
  }

  function validateCurrentStep() {
    const form = formRef.current;
    if (!form) return false;
    const issues = validateDraft(draft);
    const fields = form.querySelectorAll<ReportControl>('[data-report-fields] input, [data-report-fields] textarea, [data-report-fields] select');
    for (const field of fields) field.setCustomValidity(issues[field.name as DraftField] || '');
    return form.reportValidity();
  }

  function goToStep(target: number) {
    if (submittingRef.current || target === step) return;
    setError('');
    if (target < step) setStep(target);
    // Even a previously reached step cannot skip an intermediate validation.
    else if (validateCurrentStep()) setStep(Math.min(step + 1, 3));
  }

  function close() {
    if (!submittingRef.current) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    if (step < 3) {
      goToStep(step + 1);
      return;
    }
    const invalidField = Object.keys(validateDraft(draft))[0] as DraftField | undefined;
    if (invalidField) {
      pendingInvalidField.current = invalidField;
      setStep(fieldSteps[invalidField]);
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      await mutate('/reports', 'POST', {
        title: draft.title.trim(), description: draft.description.trim(), service: draft.service,
        address: draft.address.trim(), lat: Number(draft.lat), lng: Number(draft.lng)
      }, 'Обращение зарегистрировано');
      if (mountedRef.current) onClose();
    } catch (cause) {
      if (mountedRef.current) setError(cause instanceof Error ? cause.message : 'Не удалось отправить обращение. Попробуйте ещё раз.');
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  return <Modal title="Новое обращение" onClose={close}>
    <form ref={formRef} className="report-wizard" onSubmit={submit} noValidate aria-busy={busy}>
      <Stepper step={step} onStepChange={goToStep} linear disableStepIndicators={busy}
        theme="light" accentColor="#1b48e8" frame={false} radius={14} width="100%" transition="fade" showFooter={false}>
        <Step title="Описание">
          <h3 ref={headingRef} className="report-wizard-heading" tabIndex={-1}>Описание проблемы</h3>
          <fieldset className="form-stack report-step-fields" data-report-fields disabled={busy}>
            <label htmlFor={`${id}-title`}>Краткое описание
              <input id={`${id}-title`} name="title" value={draft.title} onChange={event => change('title', event.currentTarget)}
                minLength={4} maxLength={180} placeholder="Например, забит арык возле перехода" required />
            </label>
            <label htmlFor={`${id}-service`}>Направление
              <select id={`${id}-service`} name="service" value={draft.service} onChange={event => change('service', event.currentTarget)} required>
                {services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
              </select>
            </label>
            <label htmlFor={`${id}-description`}>Что произошло?
              <textarea id={`${id}-description`} name="description" value={draft.description} onChange={event => change('description', event.currentTarget)}
                minLength={10} maxLength={4000} rows={4} placeholder="Расскажите о проблеме на русском или казахском" required />
            </label>
          </fieldset>
        </Step>
        <Step title="Место">
          <h3 ref={headingRef} className="report-wizard-heading" tabIndex={-1}>Место обращения</h3>
          <fieldset className="form-stack report-step-fields" data-report-fields disabled={busy}>
            <label htmlFor={`${id}-address`}>Адрес или ориентир
              <input id={`${id}-address`} name="address" value={draft.address} onChange={event => change('address', event.currentTarget)}
                minLength={4} maxLength={240} placeholder="Улица, номер дома или ближайший объект" required />
            </label>
            <div className="form-pair">
              <label htmlFor={`${id}-lat`}>Широта
                <input id={`${id}-lat`} name="lat" type="number" inputMode="decimal" value={draft.lat} onChange={event => change('lat', event.currentTarget)}
                  min="44.6" max="45.1" step="any" placeholder="44.85" aria-describedby={`${id}-coordinates`} required />
              </label>
              <label htmlFor={`${id}-lng`}>Долгота
                <input id={`${id}-lng`} name="lng" type="number" inputMode="decimal" value={draft.lng} onChange={event => change('lng', event.currentTarget)}
                  min="65.2" max="65.8" step="any" placeholder="65.50" aria-describedby={`${id}-coordinates`} required />
              </label>
            </div>
            <p className="field-hint" id={`${id}-coordinates`}><MapPin size={15} aria-hidden="true" />Укажите координаты места в пределах Кызылорды.</p>
          </fieldset>
        </Step>
        <Step title="Проверка">
          <h3 ref={headingRef} className="report-wizard-heading" tabIndex={-1}>Проверка обращения</h3>
          <div className="report-review-section">
            <div className="report-review-heading"><h4>Описание</h4><button type="button" className="text-button" disabled={busy} onClick={() => goToStep(1)} aria-label="Изменить описание"><Pencil size={14} aria-hidden="true" />Изменить</button></div>
            <dl className="report-review-details">
              <div><dt>Тема</dt><dd>{draft.title}</dd></div>
              <div><dt>Направление</dt><dd>{services.find(service => service.id === draft.service)?.name}</dd></div>
              <div><dt>Описание</dt><dd className="report-review-description">{draft.description}</dd></div>
            </dl>
          </div>
          <div className="report-review-section">
            <div className="report-review-heading"><h4>Место</h4><button type="button" className="text-button" disabled={busy} onClick={() => goToStep(2)} aria-label="Изменить место"><Pencil size={14} aria-hidden="true" />Изменить</button></div>
            <dl className="report-review-details">
              <div><dt>Адрес</dt><dd>{draft.address}</dd></div>
              <div><dt>Координаты</dt><dd>{draft.lat}, {draft.lng}</dd></div>
            </dl>
          </div>
        </Step>
      </Stepper>
      {error && <p ref={errorRef} className="form-error" role="alert" tabIndex={-1}>{error}</p>}
      <div className="report-wizard-actions">
        {step > 1
          ? <button type="button" className="button secondary" disabled={busy} onClick={() => goToStep(step - 1)}><ArrowLeft size={16} aria-hidden="true" />Назад</button>
          : <button type="button" className="button secondary" onClick={close}>Отмена</button>}
        <button type="submit" className="button primary" disabled={busy}>
          {step < 3 ? <>Далее<ArrowRight size={16} aria-hidden="true" /></> : busy ? 'Отправляем…' : 'Отправить обращение'}
        </button>
      </div>
    </form>
  </Modal>;
}
