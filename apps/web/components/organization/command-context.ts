'use client';
import { createContext, useContext } from 'react';
import type { OrganizationCommand, OrganizationIdentity } from '../identity/organization-types';
export const Context = createContext<{
  command: OrganizationCommand;
  busy: boolean;
  schoolId: string;
  identity: OrganizationIdentity;
} | null>(null);
export function useOrganizationCommands() {
  const ctx = useContext(Context);
  if (!ctx) throw Error('OrganizationCommands required');
  return ctx;
}
