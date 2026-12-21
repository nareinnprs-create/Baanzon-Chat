import { createContext, useContext } from 'react';
import type { HTMLAttributes, InputHTMLAttributes, ReactNode, SVGProps } from 'react';

type ToastValue = { showToast: (...args: unknown[]) => void };

export const ToastContext = createContext<ToastValue>({ showToast: () => undefined });
export const useToastContext = () => useContext(ToastContext);

type ButtonProps = HTMLAttributes<HTMLButtonElement> & {
  variant?: string;
  size?: string;
  shape?: string;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
};

export function Button({ variant: _variant, size: _size, shape: _shape, ...props }: ButtonProps) {
  return <button {...props} />;
}

type ChipProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: string;
  size?: string;
  shape?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
};

export function Chip({
  tone: _tone,
  size: _size,
  shape: _shape,
  leading: _l,
  trailing: _t,
  ...props
}: ChipProps) {
  return <span {...props} />;
}

type AlertProps = HTMLAttributes<HTMLDivElement> & {
  variant?: string;
  icon?: ReactNode | false;
};

export function Alert({ variant: _variant, icon: _icon, ...props }: AlertProps) {
  return <div {...props} />;
}

type EmptyStateProps = {
  icon?: unknown;
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
};

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div>
      {title ? <p>{title}</p> : null}
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}

type FilterInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'placeholder'> & {
  label: string;
  inputId: string;
  containerClassName?: string;
};

export function FilterInput({
  label,
  inputId,
  containerClassName: _c,
  ...props
}: FilterInputProps) {
  return (
    <div>
      <label htmlFor={inputId}>{label}</label>
      <input id={inputId} aria-label={label} {...props} />
    </div>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />;
}

export function Spinner(props: SVGProps<SVGSVGElement>) {
  return <svg role="presentation" {...props} />;
}
