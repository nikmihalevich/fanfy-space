import Link from 'next/link';
import { useState, type ComponentProps } from 'react';

// Подготавливаем только маршрут Next.js. Запрос к API начинается при переходе.
export function AdminLink(props: ComponentProps<typeof Link>) {
  const [intent, setIntent] = useState(false);
  return (
    <Link
      {...props}
      prefetch={intent}
      onNavigate={(event) => {
        window.dispatchEvent(new Event('fanfy:admin-navigation'));
        props.onNavigate?.(event);
      }}
      onMouseEnter={(event) => {
        props.onMouseEnter?.(event);
        setIntent(true);
      }}
      onFocus={(event) => {
        props.onFocus?.(event);
        setIntent(true);
      }}
    />
  );
}
