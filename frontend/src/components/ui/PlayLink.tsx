import type { AnchorHTMLAttributes } from 'react';
import { buttonClassName, type ButtonSize, type ButtonVariant } from '@/components/ui/Button';

interface PlayLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

// The 3D game is a separate static page, so this is a plain anchor styled like Button.
function PlayLink({
  href = '/skybound/',
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: PlayLinkProps) {
  return (
    <a href={href} className={buttonClassName(variant, size, className)} {...props}>
      {children}
    </a>
  );
}

export default PlayLink;
