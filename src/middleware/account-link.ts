import type { RequestHandler } from 'express';
import type { AccountLinkReason, AccountLinkService } from '../services/account-link.service.js';
import { callerOf } from './api-key.js';

const WHY: Record<Exclude<AccountLinkReason, 'linked'>, string> = {
  never: 'The owner has not signed in yet.',
  expired: 'The sign-in could not be confirmed with the website for a week.',
  removed: "This gateway was removed from the owner's account.",
};

/**
 * Refuses the agent key until the owner has signed in on the website (the desktop app, M1-A). The owner key and
 * paired browsers are never held back: signing in is done from them. Runs after requireApiKey.
 */
export function requireAccountLink(link: Pick<AccountLinkService, 'state'> | undefined): RequestHandler {
  return (_req, res, next) => {
    const state = link?.state();
    if (!state || state.linked || callerOf(res) !== 'agent') {
      next();
      return;
    }
    const why = state.reason === 'linked' ? '' : `${WHY[state.reason]} `;
    res.status(403).json({
      message: `${why}Ask the owner to open the Job Gateway app, press "Sign in on the website" and sign in with Google in a browser paired with this gateway. Then carry on.`,
      code: 'ACCOUNT_LINK_REQUIRED',
    });
  };
}
