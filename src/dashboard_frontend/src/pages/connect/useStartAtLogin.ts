import { useEffect, useState } from 'react';
import { getJson } from '../../api/client';

interface StartAtLogin {
  /** Null when the system of the dashboard cannot do it, such as a container. */
  on: boolean | null;
  port: number;
}

export const START_AT_LOGIN = 'npx -y @pimzino/spec-workflow-mcp@latest --start-at-login';

export function useStartAtLogin(): StartAtLogin | undefined {
  const [state, setState] = useState<StartAtLogin>();
  useEffect(() => {
    getJson<StartAtLogin>('/api/start-at-login').then(setState, (error) => console.error('Start at login is unknown:', error));
  }, []);
  return state;
}
