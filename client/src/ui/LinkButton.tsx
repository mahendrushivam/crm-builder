import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, type ButtonProps } from './Button';

export interface LinkButtonProps extends Omit<ButtonProps, 'href' | 'onClick'> {
  /** In-app route to navigate to. */
  to: string;
}

/**
 * A link that looks like a button. Renders a single <a href> (never a <button> nested in an <a>,
 * which is invalid and confuses screen readers) and navigates client-side on plain clicks, while
 * keeping open-in-new-tab behaviour for modified clicks.
 */
export function LinkButton({ to, ...props }: LinkButtonProps) {
  const navigate = useNavigate();

  function handleClick(event: MouseEvent<HTMLElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    event.preventDefault();
    navigate(to);
  }

  return <Button href={to} onClick={handleClick} {...props} />;
}
