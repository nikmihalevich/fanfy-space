'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';

import { useNavigationGuard } from '../../lib/navigation-guard';

export function NavigationLink(
  props: Omit<ComponentProps<typeof Link>, 'onNavigate'>,
) {
  const guard = useNavigationGuard();
  return <Link {...props} onNavigate={guard} />;
}
