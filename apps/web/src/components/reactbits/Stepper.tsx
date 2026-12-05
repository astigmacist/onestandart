/**
 * Adapted from React Bits Stepper (TypeScript + CSS).
 * Copyright (c) 2026 David Haz. MIT + Commons Clause.
 * Source: https://reactbits.dev/r/Stepper-TS-CSS.json
 * Exact license and modifications: LICENSE.react-bits.md / THIRD_PARTY_NOTICES.md.
 */

import {
  Children,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode
} from 'react';
import { ArrowLeft, ArrowRight, Check as CheckIcon } from 'lucide-react';

import './Stepper.css';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface StepProps {
  children?: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
}

interface StepIndicatorProps {
  step: number;
  currentStep: number;
  onStepClick: (step: number) => void;
}

interface StepperProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'style'> {
  children?: ReactNode;
  step?: number;
  initialStep?: number;
  onStepChange?: (step: number) => void;
  onFinalStepCompleted?: () => void;
  indicator?: 'numbers' | 'dots' | 'bars';
  orientation?: 'horizontal' | 'vertical';
  transition?: 'slide' | 'fade' | 'none';
  linear?: boolean;
  disableStepIndicators?: boolean;
  renderStepIndicator?: (props: StepIndicatorProps) => ReactNode;
  showFooter?: boolean;
  backButtonText?: string;
  nextButtonText?: string;
  completeButtonText?: string;
  backButtonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  nextButtonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  completedContent?: ReactNode;
  theme?: 'dark' | 'light';
  accentColor?: string;
  frame?: boolean;
  radius?: number;
  width?: number | string;
  className?: string;
  stepCircleContainerClassName?: string;
  stepContainerClassName?: string;
  contentClassName?: string;
  footerClassName?: string;
  style?: CSSProperties;
}

interface View {
  step: number;
  direction: number;
  id: number;
}

const THEMES: Record<string, Record<string, string>> = {
  dark: {
    '--os-stepper-frame': 'rgba(38, 35, 46, 0.66)',
    '--os-stepper-frame-edge': 'rgba(255, 255, 255, 0.08)',
    '--os-stepper-frame-highlight': 'rgba(255, 255, 255, 0.07)',
    '--os-stepper-frame-shadow': '0 22px 44px -20px rgba(0, 0, 0, 0.8), 0 6px 16px -8px rgba(0, 0, 0, 0.5)',
    '--os-stepper-tile': 'linear-gradient(180deg, #3a3644 0%, #27242f 100%)',
    '--os-stepper-tile-edge': 'rgba(255, 255, 255, 0.07)',
    '--os-stepper-tile-highlight': 'rgba(255, 255, 255, 0.12)',
    '--os-stepper-tile-shadow': '0 4px 10px -4px rgba(0, 0, 0, 0.7)',
    '--os-stepper-well': 'rgba(255, 255, 255, 0.07)',
    '--os-stepper-track': 'rgba(255, 255, 255, 0.1)',
    '--os-stepper-ink': '#f4f4f5',
    '--os-stepper-muted': 'rgba(244, 244, 245, 0.55)',
    '--os-stepper-faint': 'rgba(255, 255, 255, 0.22)',
    '--os-stepper-ring': 'rgba(244, 244, 245, 0.3)',
    '--os-stepper-solid': '#f4f4f5',
    '--os-stepper-solid-ink': '#18181b',
    '--os-stepper-hover': 'brightness(1.12)',
    '--os-stepper-hover-fill': 'rgba(255, 255, 255, 0.04)',
    '--os-stepper-solid-hover': 'brightness(0.9)',
    '--os-stepper-press': 'brightness(0.85)'
  },
  light: {
    '--os-stepper-frame': 'rgba(240, 240, 243, 0.8)',
    '--os-stepper-frame-edge': 'rgba(24, 24, 27, 0.07)',
    '--os-stepper-frame-highlight': 'rgba(255, 255, 255, 0.95)',
    '--os-stepper-frame-shadow': '0 22px 44px -22px rgba(24, 24, 27, 0.3), 0 6px 16px -10px rgba(24, 24, 27, 0.16)',
    '--os-stepper-tile': 'linear-gradient(180deg, #ffffff 0%, #f6f6f8 100%)',
    '--os-stepper-tile-edge': 'rgba(24, 24, 27, 0.08)',
    '--os-stepper-tile-highlight': 'rgba(255, 255, 255, 1)',
    '--os-stepper-tile-shadow': '0 4px 10px -5px rgba(24, 24, 27, 0.25)',
    '--os-stepper-well': 'rgba(24, 24, 27, 0.05)',
    '--os-stepper-track': 'rgba(24, 24, 27, 0.08)',
    '--os-stepper-ink': '#27272a',
    '--os-stepper-muted': 'rgba(39, 39, 42, 0.55)',
    '--os-stepper-faint': 'rgba(24, 24, 27, 0.16)',
    '--os-stepper-ring': 'rgba(24, 24, 27, 0.28)',
    '--os-stepper-solid': '#27272a',
    '--os-stepper-solid-ink': '#ffffff',
    '--os-stepper-hover': 'brightness(0.97)',
    '--os-stepper-hover-fill': 'rgba(24, 24, 27, 0.035)',
    '--os-stepper-solid-hover': 'brightness(1.3)',
    '--os-stepper-press': 'brightness(0.92)'
  }
};

const SPRING =
  'linear(0, 0.0603, 0.2033, 0.3821, 0.5633, 0.7258, 0.8584, 0.9574, 1.0242, 1.0634, 1.0809, 1.0828, 1.0747, 1.0613, 1.046, 1.0313, 1.0186, 1.0085, 1.0012, 0.9965, 0.994, 0.9931, 0.9933, 0.9941, 0.9953, 0.9966, 0.9978, 0.9988, 1)';
const SETTLE = 'cubic-bezier(0.22, 1, 0.36, 1)';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const size = (value: number | string) => (typeof value === 'number' ? `${value}px` : value);

const readableOn = (color: string) => {
  let hex = String(color || '')
    .trim()
    .replace('#', '');
  if (hex.length === 3) hex = hex.replace(/./g, c => c + c);
  if (!/^[0-9a-f]{6}$/i.test(hex)) return '#ffffff';
  const [r, g, b] = [0, 2, 4].map(index => {
    const c = parseInt(hex.slice(index, index + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#18181b' : '#ffffff';
};

const ease = () =>
  typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)')
    ? SPRING
    : 'cubic-bezier(0.34, 1.4, 0.64, 1)';

function Check() {
  const ref = useRef<HTMLSpanElement>(null);

  useIsomorphicLayoutEffect(() => {
    const path = ref.current?.querySelector<SVGElement>('path, polyline');
    if (!path || typeof path.animate !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    path.style.strokeDasharray = '24';
    path.animate([{ strokeDashoffset: 24 }, { strokeDashoffset: 0 }], {
      duration: 360,
      easing: SETTLE
    });
  }, []);

  return (
    <span ref={ref} className="os-stepper__check">
      <CheckIcon size={16} strokeWidth={2.4} aria-hidden="true" />
    </span>
  );
}

export function Step({ children }: StepProps) {
  return <div className="os-stepper__step">{children}</div>;
}

export default function Stepper({
  children,
  step,
  initialStep = 1,
  onStepChange = () => {},
  onFinalStepCompleted = () => {},
  indicator = 'numbers',
  orientation = 'horizontal',
  transition = 'slide',
  linear = false,
  disableStepIndicators = false,
  renderStepIndicator,
  showFooter = true,
  backButtonText = 'Назад',
  nextButtonText = 'Далее',
  completeButtonText = 'Готово',
  backButtonProps = {},
  nextButtonProps = {},
  completedContent,
  theme = 'dark',
  accentColor,
  frame = true,
  radius = 24,
  width = 440,
  className = '',
  stepCircleContainerClassName = '',
  stepContainerClassName = '',
  contentClassName = '',
  footerClassName = '',
  style,
  ...rest
}: StepperProps) {
  const steps = Children.toArray(children).filter(isValidElement) as ReactElement<StepProps>[];
  const total = steps.length;
  const controlled = typeof step === 'number';
  const [internal, setInternal] = useState(initialStep);
  const current = clamp(Math.round(controlled ? step : internal), 1, total + 1);
  const completed = current > total;
  const vertical = orientation === 'vertical';
  const kind = vertical ? 'numbers' : indicator;
  const labelled = steps.some(entry => entry.props.title);

  const [compact, setCompact] = useState(false);
  const [tight, setTight] = useState(false);
  const rail = vertical && !compact;
  const [reached, setReached] = useState(current);
  if (current > reached) setReached(current);

  const [view, setView] = useState<View>({ step: current, direction: 1, id: 0 });
  if (view.step !== current) {
    setView({ step: current, direction: current > view.step ? 1 : -1, id: view.id + 1 });
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const gliderRef = useRef<HTMLSpanElement>(null);
  const markerRefs = useRef<(HTMLElement | null)[]>([]);
  const titleRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const heightRef = useRef(0);
  const labelWidths = useRef<number[]>([]);
  const tightRef = useRef(false);
  tightRef.current = tight;
  const placedRef = useRef(false);

  const go = (target: number) => {
    const next = clamp(target, 1, total + 1);
    if (next === current) return;
    if (!controlled) setInternal(next);
    if (next > total) onFinalStepCompleted();
    else onStepChange(next);
  };

  const reachable = (number: number) =>
    !disableStepIndicators && number !== current && (!linear || number <= Math.min(reached, total));

  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const folded = vertical && root.clientWidth < 520;
      setCompact(folded);
      const track = trackRef.current;
      if (!track || !labelled || (vertical && !folded)) {
        setTight(false);
        return;
      }
      const segments = markerRefs.current.slice(0, total);
      if (!tightRef.current) {
        segments.forEach((segment, index) => {
          const title = titleRefs.current[index];
          labelWidths.current[index] = title && segment?.contains(title) ? title.scrollWidth + 8 : 0;
        });
      }
      const badges = segments.reduce(
        (sum, segment) => sum + (segment?.firstElementChild?.getBoundingClientRect().width ?? 22) + 20,
        0
      );
      const labels = labelWidths.current.slice(0, total).reduce((sum, value) => sum + (value || 0), 0);
      const room = track.clientWidth - 8 - 4 * Math.max(0, total - 1);
      setTight(badges + labels > room + 0.5);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [vertical, labelled, frame, total, kind]);

  useIsomorphicLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    heightRef.current = viewport.offsetHeight;
    const observer = new ResizeObserver(() => {
      heightRef.current = viewport.offsetHeight;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  // Keep only the active pane: outgoing form fields must not be duplicated or focusable.
  useIsomorphicLayoutEffect(() => {
    if (view.id === 0) return;
    const viewport = viewportRef.current;
    const pane = paneRef.current;
    if (!viewport || !pane || typeof viewport.animate !== 'function') return;
    if (transition === 'none' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const element of [viewport, pane]) element.getAnimations().forEach(animation => animation.cancel());
    const from = heightRef.current;
    const to = viewport.offsetHeight;
    const animations: Animation[] = [];
    if (Math.abs(from - to) > 0.5) {
      animations.push(viewport.animate([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: 220,
        easing: SETTLE
      }));
    }
    const axis = vertical ? 'Y' : 'X';
    const shift = transition === 'slide' ? 12 : 0;
    animations.push(pane.animate([
      { opacity: 0, transform: `translate${axis}(${view.direction * shift}px)` },
      { opacity: 1, transform: 'none' }
    ], { duration: 180, easing: SETTLE }));
    return () => animations.forEach(animation => animation.cancel());
  }, [view.id, transition, vertical]);

  useIsomorphicLayoutEffect(() => {
    const track = trackRef.current;
    const glider = gliderRef.current;
    if (!track || !glider) return;
    const place = (animate: boolean) => {
      const segment = markerRefs.current[Math.min(current, total) - 1];
      if (!segment) return;
      const spring = ease();
      glider.style.transition = animate
        ? `transform 560ms ${spring}, width 560ms ${spring}, height 560ms ${spring}, opacity 200ms ease`
        : 'opacity 200ms ease';
      glider.style.transform = `translate3d(${segment.offsetLeft}px, ${segment.offsetTop}px, 0)`;
      glider.style.width = `${segment.offsetWidth}px`;
      glider.style.height = `${segment.offsetHeight}px`;
      glider.style.opacity = completed ? '0' : '1';
    };
    place(placedRef.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    placedRef.current = true;
    const observer = new ResizeObserver(() => place(false));
    observer.observe(track);
    return () => observer.disconnect();
  }, [current, total, completed, kind, labelled, vertical, compact, tight]);

  const paneContent = (number: number) => (number > total ? (completedContent ?? null) : steps[number - 1]);
  const accentVars: Record<string, string> = accentColor
    ? { '--os-stepper-solid': accentColor, '--os-stepper-solid-ink': readableOn(accentColor) }
    : {};

  const badge = (entry: ReactElement<StepProps>, number: number, status: 'complete' | 'active' | 'upcoming') => (
    <span className="os-stepper__badge" data-status={status}>
      {status === 'complete' ? (
        <Check />
      ) : entry.props.icon ? (
        <span className="os-stepper__glyph">{entry.props.icon}</span>
      ) : (
        number
      )}
    </span>
  );

  const header = () => {
    if (kind === 'dots') {
      return (
        <div className="os-stepper__dots">
          {steps.map((entry, index) => {
            const number = index + 1;
            const status = completed || number < current ? 'complete' : number === current ? 'active' : 'upcoming';
            return (
              <button
                key={number}
                type="button"
                className="os-stepper__dot"
                data-status={status}
                aria-label={entry.props.title ? `Шаг ${number}: ${entry.props.title}` : `Шаг ${number}`}
                aria-current={number === current ? 'step' : undefined}
                disabled={!reachable(number)}
                onClick={() => go(number)}
              >
                <span className="os-stepper__dot-mark" data-status={status} />
              </button>
            );
          })}
        </div>
      );
    }
    if (kind === 'bars') {
      return (
        <div className="os-stepper__bars">
          {steps.map((entry, index) => {
            const number = index + 1;
            const filled = completed || number <= current;
            return (
              <button
                key={number}
                type="button"
                className="os-stepper__bar"
                data-status={completed || number < current ? 'complete' : number === current ? 'active' : 'upcoming'}
                aria-label={entry.props.title ? `Шаг ${number}: ${entry.props.title}` : `Шаг ${number}`}
                aria-current={number === current ? 'step' : undefined}
                disabled={!reachable(number)}
                onClick={() => go(number)}
              >
                <span className="os-stepper__bar-track">
                  <span className="os-stepper__bar-fill" data-filled={filled ? '' : undefined} />
                </span>
              </button>
            );
          })}
        </div>
      );
    }
    return (
      <div ref={trackRef} className="os-stepper__track" data-layout={rail ? 'rail' : 'row'}>
        <span ref={gliderRef} className="os-stepper__glider" aria-hidden="true" />
        {steps.map((entry, index) => {
          const number = index + 1;
          const status = completed || number < current ? 'complete' : number === current ? 'active' : 'upcoming';
          const title = entry.props.title;
          const text = title && !(tight && !rail) && (
            <span className="os-stepper__text">
              <span
                ref={element => {
                  titleRefs.current[index] = element;
                }}
                className="os-stepper__title"
                data-status={status}
              >
                {title}
              </span>
              {rail && entry.props.description && (
                <span className="os-stepper__description">{entry.props.description}</span>
              )}
            </span>
          );
          const ref = (element: HTMLElement | null) => {
            markerRefs.current[index] = element;
          };
          if (renderStepIndicator) {
            return (
              <div key={number} ref={ref} className="os-stepper__segment" data-status={status}>
                {renderStepIndicator({ step: number, currentStep: current, onStepClick: clicked => go(clicked) })}
                {text}
              </div>
            );
          }
          return (
            <button
              key={number}
              ref={ref}
              type="button"
              className="os-stepper__segment"
              data-status={status}
              aria-label={typeof title === 'string' ? `Шаг ${number}: ${title}` : `Шаг ${number}`}
              aria-current={number === current ? 'step' : undefined}
              disabled={!reachable(number)}
              onClick={() => go(number)}
            >
              {badge(entry, number, status)}
              {text}
            </button>
          );
        })}
      </div>
    );
  };

  const isLast = current === total;
  const nextLabel = isLast ? completeButtonText : nextButtonText;
  const { className: backClass = '', onClick: onBackClick, ...backRest } = backButtonProps;
  const { className: nextClass = '', onClick: onNextClick, ...nextRest } = nextButtonProps;

  return (
    <div
      {...rest}
      ref={rootRef}
      className={`os-stepper os-stepper--${rail ? 'vertical' : 'horizontal'}${frame ? ' os-stepper--framed' : ''} ${stepCircleContainerClassName} ${className}`
        .replace(/\s+/g, ' ')
        .trim()}
      data-completed={completed ? '' : undefined}
      style={
        {
          ...(THEMES[theme] ?? THEMES.dark),
          '--os-stepper-radius': `${Math.max(0, radius)}px`,
          '--os-stepper-spring': SPRING,
          '--os-stepper-width': size(width),
          ...accentVars,
          ...style
        } as CSSProperties
      }
    >
      <div className={`os-stepper__header os-stepper__header--${kind} ${stepContainerClassName}`.trim()}>{header()}</div>
      <div className="os-stepper__body">
        <div ref={viewportRef} className={`os-stepper__viewport ${contentClassName}`.trim()}>
          <div key={view.id} ref={paneRef} className="os-stepper__pane" tabIndex={-1}>
            {paneContent(view.step)}
          </div>
        </div>
        {showFooter && (
          <div
            className="os-stepper__footer-wrap"
            data-hidden={completed ? '' : undefined}
            aria-hidden={completed ? true : undefined}
          >
            <div className="os-stepper__footer-clip">
              <div className={`os-stepper__footer ${footerClassName}`.trim()}>
                <button
                  type="button"
                  {...backRest}
                  className={`os-stepper__button os-stepper__button--back ${backClass}`.trim()}
                  data-hidden={current <= 1 ? '' : undefined}
                  tabIndex={completed ? -1 : backRest.tabIndex}
                  onClick={event => {
                    onBackClick?.(event);
                    if (!event.defaultPrevented) go(current - 1);
                  }}
                >
                  <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
                  <span>{backButtonText}</span>
                </button>
                <button
                  type="button"
                  {...nextRest}
                  className={`os-stepper__button os-stepper__button--next ${nextClass}`.trim()}
                  tabIndex={completed ? -1 : nextRest.tabIndex}
                  onClick={event => {
                    onNextClick?.(event);
                    if (!event.defaultPrevented) go(current + 1);
                  }}
                >
                  <span>{nextLabel}</span>
                  {isLast ? <CheckIcon size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {frame && <span className="os-stepper__rim" aria-hidden="true" />}
    </div>
  );
}
