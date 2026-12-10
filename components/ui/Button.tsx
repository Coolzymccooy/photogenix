import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading,
  icon,
  className = '',
  disabled,
  ...props
}) => {
  const baseStyles =
    'inline-flex items-center justify-center rounded-sm font-sans font-medium text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-line focus-visible:ring-offset-2 focus-visible:ring-offset-ground disabled:opacity-40 disabled:cursor-not-allowed';

  const variants = {
    primary: 'bg-accent text-white hover:bg-accent-hover border border-transparent',
    secondary: 'bg-sunken text-pg-text border border-line-strong hover:bg-elevated',
    ghost: 'bg-transparent text-pg-text-2 hover:bg-elevated hover:text-pg-text border border-transparent',
    danger: 'bg-danger text-white border border-transparent hover:opacity-90',
  };

  const sizes = {
    sm: 'h-7 px-2.5 text-xs',
    md: 'h-8 px-3.5 text-xs',
    lg: 'h-10 px-5 text-[13px]',
  };

  return (
    <button
      className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
          <span>Working…</span>
        </span>
      ) : (
        <>
          {icon ? <span className="mr-1.5 opacity-90">{icon}</span> : null}
          {children}
        </>
      )}
    </button>
  );
};
