import { createContext, useContext } from 'react';
import { usePermissions } from '../hooks/usePermissions';

type PermissionsContextType = ReturnType<typeof usePermissions>;

const PermissionsContext = createContext<PermissionsContextType>({
  isSuperAdmin: false,
  sections: [],
  permissions: {},
  fixedSections: [],
  loading: true,
  error: false,
  canView: () => false,
  canWrite: () => false,
  tieneModulo: () => false,
  landingRoute: null,
  reload: async () => {},
});

export const PermissionsProvider = PermissionsContext.Provider;

export function usePerm() {
  return useContext(PermissionsContext);
}
