import {
  EnvironmentProviders,
  inject,
  provideAppInitializer,
} from '@angular/core';
import { Sharing } from './sharing';

/**
 * Takes invites out of the address bar before the router sees them: it uses
 * what follows the # as well, and the link must not stay in the history.
 */
export function provideInviteAddress(): EnvironmentProviders {
  return provideAppInitializer(() => {
    const sharing = inject(Sharing);
    const take = () => {
      const { hash, pathname, search } = window.location;
      if (hash.startsWith('#join=')) {
        window.history.replaceState(null, '', pathname + search);
        sharing.open(hash);
      }
    };
    take();
    // A link opened while the app runs only changes the hash. Capturing comes
    // before the router's own listeners.
    window.addEventListener('popstate', take, { capture: true });
    window.addEventListener('hashchange', take, { capture: true });
  });
}
