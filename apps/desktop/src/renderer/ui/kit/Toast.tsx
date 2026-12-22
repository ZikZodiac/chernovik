import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';

import { strings } from '../../../shared/strings.js';
import { Button } from './Button.js';
import { IconButton } from './IconButton.js';

type ToastRole = 'status' | 'alert';

interface ToastItem {
  id: number;
  message: string;
  role: ToastRole;
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastContextValue {
  showToast: (message: string, role?: ToastRole, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number): void => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (
      message: string,
      role: ToastRole = 'status',
      action?: ToastAction,
    ): void => {
      const item = {
        id: ++nextId.current,
        message,
        role,
        ...(action === undefined ? {} : { action }),
      };
      setItems((current) => [...current, item].slice(-3));
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-label={strings.notifications}
        className="kit-toast-viewport"
        data-testid="toast-viewport"
        role="region"
      >
        {items.map((item) => (
          <ToastItemView item={item} key={item.id} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used inside ToastProvider.');
  }
  return context;
}

function ToastItemView({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: number) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remaining = useRef(5000);
  const deadline = useRef(0);
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) {
      remaining.current = Math.max(0, deadline.current - Date.now());
      return;
    }
    deadline.current = Date.now() + remaining.current;
    const timer = window.setTimeout(
      () => onDismiss(item.id),
      remaining.current,
    );
    return () => window.clearTimeout(timer);
  }, [item.id, onDismiss, paused]);

  return (
    <div
      aria-atomic="true"
      className="kit-toast"
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (
          !(nextTarget instanceof Node) ||
          !event.currentTarget.contains(nextTarget)
        ) {
          setFocused(false);
        }
      }}
      onFocus={() => setFocused(true)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      role={item.role}
    >
      <span>{item.message}</span>
      {item.action ? (
        <Button
          onClick={() => {
            item.action?.onClick();
            onDismiss(item.id);
          }}
          size="sm"
          variant="ghost"
        >
          {item.action.label}
        </Button>
      ) : null}
      <IconButton
        icon={X}
        label={strings.dismissNotification}
        onClick={() => onDismiss(item.id)}
        size="sm"
      />
    </div>
  );
}
