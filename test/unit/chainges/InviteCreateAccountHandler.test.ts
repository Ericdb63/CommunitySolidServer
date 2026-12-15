import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChaingesInvite } from '../../../src/chainges/InviteCreateAccountHandler';
import {
  hashInviteCode,
  InviteCreateAccountHandler,
  normalizeInviteCode,
} from '../../../src/chainges/InviteCreateAccountHandler';
import type { AccountStore } from '../../../src/identity/interaction/account/util/AccountStore';
import { BadRequestHttpError } from '../../../src/util/errors/BadRequestHttpError';
import { ForbiddenHttpError } from '../../../src/util/errors/ForbiddenHttpError';

function input(invite?: unknown): any {
  return { json: invite === undefined ? {} : { invite }};
}

describe('An InviteCreateAccountHandler', (): void => {
  const accountId = 'accountId';
  const code = 'K7QM-2XRA-9TBD';
  let folder: string;
  let file: string;
  let accountStore: jest.Mocked<AccountStore>;
  let handler: InviteCreateAccountHandler;

  async function invites(): Promise<ChaingesInvite[]> {
    return JSON.parse(await readFile(file, 'utf8')) as ChaingesInvite[];
  }
  const future = new Date(Date.now() + 86_400_000).toISOString();

  beforeEach(async(): Promise<void> => {
    folder = await mkdtemp(join(tmpdir(), 'invites-'));
    file = join(folder, 'invites.json');
    await writeFile(file, JSON.stringify([
      { hash: hashInviteCode(code), label: 'Family', accountsLeft: 2, expires: future },
      { hash: hashInviteCode('OLD0-0000-0000'), label: 'Expired', accountsLeft: 5, expires: '2020-01-01T00:00:00Z' },
      { hash: hashInviteCode('BAD0-DATE-0000'), label: 'Bad date', accountsLeft: 5, expires: 'not a date' },
      { hash: hashInviteCode('HALF-0000-0000'), label: 'Bad count', accountsLeft: 1.5, expires: future },
    ]));
    accountStore = {
      create: jest.fn().mockResolvedValue(accountId),
    } satisfies Partial<AccountStore> as any;
    delete process.env.CHAINGES_INVITES_FILE;
    handler = new InviteCreateAccountHandler(accountStore, {} as any, file);
  });

  afterEach(async(): Promise<void> => {
    await rm(folder, { recursive: true, force: true });
  });

  it('forgives typing slips in codes.', async(): Promise<void> => {
    expect(normalizeInviteCode('k7qm 2xra-9tbd')).toBe('K7QM2XRA9TBD');
    expect(normalizeInviteCode('oil')).toBe('011');
  });

  it('needs a code.', async(): Promise<void> => {
    await expect(handler.login(input())).rejects.toThrow(BadRequestHttpError);
    await expect(handler.login()).rejects.toThrow(BadRequestHttpError);
    await expect(handler.login(input(42))).rejects.toThrow(BadRequestHttpError);
    expect(accountStore.create).toHaveBeenCalledTimes(0);
  });

  it('refuses unknown and expired codes.', async(): Promise<void> => {
    await expect(handler.login(input('AAAA-BBBB-CCCC'))).rejects.toThrow(ForbiddenHttpError);
    await expect(handler.login(input('old0-0000-0000'))).rejects.toThrow(ForbiddenHttpError);
    expect(accountStore.create).toHaveBeenCalledTimes(0);
  });

  it('refuses a code whose expiry date or count cannot be read.', async(): Promise<void> => {
    await expect(handler.login(input('bad0-date-0000'))).rejects.toThrow(ForbiddenHttpError);
    await expect(handler.login(input('half-0000-0000'))).rejects.toThrow(ForbiddenHttpError);
    expect(accountStore.create).toHaveBeenCalledTimes(0);
  });

  it('creates accounts until the code is used up.', async(): Promise<void> => {
    await expect(handler.login(input('k7qm 2xra 9tbd'))).resolves.toEqual({ json: { accountId }});
    await expect(handler.login(input(code))).resolves.toEqual({ json: { accountId }});
    await expect(handler.login(input(code))).rejects.toThrow(ForbiddenHttpError);
    expect(accountStore.create).toHaveBeenCalledTimes(2);
    expect((await invites())[0].accountsLeft).toBe(0);
  });

  it('never uses the last account of a code twice at the same time.', async(): Promise<void> => {
    const results = await Promise.allSettled([
      handler.login(input(code)),
      handler.login(input(code)),
      handler.login(input(code)),
    ]);
    expect(results.filter((result): boolean => result.status === 'fulfilled')).toHaveLength(2);
    expect(accountStore.create).toHaveBeenCalledTimes(2);
  });

  it('treats a missing or broken invites file as no codes.', async(): Promise<void> => {
    await writeFile(file, '{"not": "a list"}');
    await expect(handler.login(input(code))).rejects.toThrow(ForbiddenHttpError);
    await rm(file);
    await expect(handler.login(input(code))).rejects.toThrow(ForbiddenHttpError);
  });

  it('can use another file through an environment variable.', async(): Promise<void> => {
    process.env.CHAINGES_INVITES_FILE = join(folder, 'other.json');
    const other = new InviteCreateAccountHandler(accountStore, {} as any, file);
    await expect(other.login(input(code))).rejects.toThrow(ForbiddenHttpError);
    delete process.env.CHAINGES_INVITES_FILE;
  });
});
