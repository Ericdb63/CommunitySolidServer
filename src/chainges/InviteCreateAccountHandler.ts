import { createHash } from 'node:crypto';
import { promises as fsPromises } from 'node:fs';
import { dirname, join } from 'node:path';
import { BadRequestHttpError } from '../util/errors/BadRequestHttpError';
import { ForbiddenHttpError } from '../util/errors/ForbiddenHttpError';
import type { AccountStore } from '../identity/interaction/account/util/AccountStore';
import type { CookieStore } from '../identity/interaction/account/util/CookieStore';
import { CreateAccountHandler } from '../identity/interaction/account/CreateAccountHandler';
import type { JsonInteractionHandlerInput } from '../identity/interaction/JsonInteractionHandler';
import type { JsonRepresentation } from '../identity/interaction/InteractionUtil';
import type { LoginOutputType } from '../identity/interaction/login/ResolveLoginHandler';

/** One family's invitation, as stored: only a hash of the code, never the code itself. */
export interface ChaingesInvite {
  /** SHA-256 of the normalized code, hex. */
  hash: string;
  /** A label for the person running the server ("Family 3"); no names needed. */
  label: string;
  /** How many more accounts this code may create. */
  accountsLeft: number;
  /** ISO date after which the code no longer works. */
  expires: string;
}

/** Codes are typed by people: ignore case, spaces and dashes, and read O as 0 and I or L as 1. */
export function normalizeInviteCode(code: string): string {
  return code.toUpperCase().replaceAll(/[\s-]/gu, '').replaceAll('O', '0').replaceAll(/[IL]/gu, '1');
}

export function hashInviteCode(code: string): string {
  return createHash('sha256').update(normalizeInviteCode(code)).digest('hex');
}

/**
 * Chaînges pilot: account creation only with a family invitation code.
 *
 * The app sends `{ "invite": "XXXX-XXXX-XXXX" }` when it creates an account. A code is valid until
 * it expires or its accounts are used up. The codes are made on the server with
 * `chainges/pilot/add-invite.sh`, which stores only their hashes in the invites file.
 */
export class InviteCreateAccountHandler extends CreateAccountHandler {
  private readonly invitesPath: string;
  // One check at a time, so two sign-ups cannot use the last account of a code together.
  private queue: Promise<unknown> = Promise.resolve();

  public constructor(accountStore: AccountStore, cookieStore: CookieStore, invitesPath: string) {
    super(accountStore, cookieStore);
    // The environment variable lets a test server use its own file.
    this.invitesPath = process.env.CHAINGES_INVITES_FILE ?? invitesPath;
  }

  public async login(input?: JsonInteractionHandlerInput): Promise<JsonRepresentation<LoginOutputType>> {
    const invite = (input?.json as Record<string, unknown> | undefined)?.invite;
    const code = typeof invite === 'string' ? invite : '';
    if (normalizeInviteCode(code).length < 8) {
      throw new BadRequestHttpError('An invitation code is needed to create an account.');
    }
    await this.useInvite(code);
    return super.login();
  }

  private async useInvite(code: string): Promise<void> {
    const run = this.queue.then(async(): Promise<void> => {
      const invites = await this.readInvites();
      const hash = hashInviteCode(code);
      const invite = invites.find((entry): boolean => entry.hash === hash);
      // A date that can't be read, or a count that isn't a whole number, means the code is not valid
      // (code review 15 Dec 2026: a bad date used to make a code last for ever).
      const ends = invite ? Date.parse(invite.expires) : Number.NaN;
      if (!invite || !Number.isInteger(invite.accountsLeft) || invite.accountsLeft < 1 ||
        !Number.isFinite(ends) || ends < Date.now()) {
        throw new ForbiddenHttpError('This invitation code is not valid, has expired, or has been used up.');
      }
      invite.accountsLeft -= 1;
      await this.writeInvites(invites);
      this.logger.info(`Account created with invitation "${invite.label}" (${invite.accountsLeft} left).`);
    });
    // Keep the queue going even when a code is refused.
    this.queue = run.catch((): void => undefined);
    return run;
  }

  private async readInvites(): Promise<ChaingesInvite[]> {
    try {
      const parsed = JSON.parse(await fsPromises.readFile(this.invitesPath, 'utf8')) as unknown;
      return Array.isArray(parsed) ? parsed as ChaingesInvite[] : [];
    } catch {
      return [];
    }
  }

  private async writeInvites(invites: ChaingesInvite[]): Promise<void> {
    const temporary = join(dirname(this.invitesPath), `.invites-${process.pid}.tmp`);
    await fsPromises.writeFile(temporary, `${JSON.stringify(invites, null, 2)}\n`, { mode: 0o640 });
    await fsPromises.rename(temporary, this.invitesPath);
  }
}
