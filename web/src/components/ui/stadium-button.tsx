import { forwardRef, ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { PressWatermark } from './press-watermark'
import { type ButtonVariant, type ButtonSize, stadiumClasses } from './stadium-classes'

export type { ButtonSize, ButtonVariant } from './stadium-classes'

interface StadiumButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
  iconPosition?: 'left' | 'right'
  fullWidth?: boolean
  glow?: boolean
  /**
   * Holographic watermark text drawn inside the button (the operator's brand
   * name on the auth screens). Requires the button to sit inside a
   * `.press-zone` (`<PressPlate>`) for the torch to follow the cursor; without
   * one the faint stencil still shows, the torch stays centred.
   */
  watermark?: string
}

export const StadiumButton = forwardRef<HTMLButtonElement, StadiumButtonProps>(
  function StadiumButton(
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      icon,
      iconPosition = 'left',
      fullWidth = false,
      glow = false,
      watermark,
      children,
      className,
      disabled,
      ...props
    },
    ref,
  ) {
    const isDisabled = disabled || loading

    return (
      <button
        ref={ref}
        disabled={isDisabled}
        className={cn(
          stadiumClasses({ variant, size, fullWidth }),
          glow && variant === 'primary' && 'animate-pulse-glow',
          className,
        )}
        {...props}
      >
        {watermark ? <PressWatermark text={watermark} /> : null}
        {loading ? (
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <>
            {icon && iconPosition === 'left' && <span className="shrink-0">{icon}</span>}
            {children && <span>{children}</span>}
            {icon && iconPosition === 'right' && <span className="shrink-0">{icon}</span>}
          </>
        )}
      </button>
    )
  },
)
