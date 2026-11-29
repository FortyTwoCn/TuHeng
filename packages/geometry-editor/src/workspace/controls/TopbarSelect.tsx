import type { ComponentProps } from 'react';

export function TopbarSelect(props: ComponentProps<'select'>) {
  return (
    <span className="cad-top-select">
      <select {...props} />
    </span>
  );
}
