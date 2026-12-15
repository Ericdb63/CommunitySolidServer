import { LimitedCreatePodHandler } from '../../../src/chainges/LimitedCreatePodHandler';
import type { PodStore } from '../../../src/identity/interaction/pod/util/PodStore';
import type { PodCreator } from '../../../src/identity/interaction/pod/util/PodCreator';
import { BadRequestHttpError } from '../../../src/util/errors/BadRequestHttpError';
import { ForbiddenHttpError } from '../../../src/util/errors/ForbiddenHttpError';

describe('A LimitedCreatePodHandler', (): void => {
  const accountId = 'account';
  let podStore: jest.Mocked<PodStore>;
  let podCreator: jest.Mocked<PodCreator>;
  let handler: LimitedCreatePodHandler;

  beforeEach(async(): Promise<void> => {
    podStore = { findPods: jest.fn().mockResolvedValue([]) } satisfies Partial<PodStore> as any;
    podCreator = {
      handleSafe: jest.fn().mockResolvedValue({ podUrl: 'https://p/f0123456789ab/', podId: 'id', webId: 'w' }),
    } satisfies Partial<PodCreator> as any;
    const route = { getPath: jest.fn().mockReturnValue('https://p/.account/x') } as any;
    handler = new LimitedCreatePodHandler(podStore, podCreator, route, route, '^(f[0-9a-f]{12}|p[0-9a-f]{8})$', 1);
  });

  it('allows one Pod with a name the chaînges app makes.', async(): Promise<void> => {
    await expect(handler.handle({ accountId, json: { name: 'f0123456789ab' }} as any)).resolves.toBeDefined();
    expect(podCreator.handleSafe).toHaveBeenCalledTimes(1);
  });

  it('refuses names a person chose.', async(): Promise<void> => {
    for (const name of [ 'Marguerite-Dupont', 'fam1', 'F0123456789AB', 'f0123456789ab/../x', '' ]) {
      await expect(handler.handle({ accountId, json: { name }} as any)).rejects.toThrow(BadRequestHttpError);
    }
    expect(podCreator.handleSafe).toHaveBeenCalledTimes(0);
  });

  it('refuses a second Pod for the same account.', async(): Promise<void> => {
    podStore.findPods.mockResolvedValue([{ id: 'id', baseUrl: 'https://p/f0123456789ab/' }]);
    const second = handler.handle({ accountId, json: { name: 'fabcdefabcdef' }} as any);
    await expect(second).rejects.toThrow(ForbiddenHttpError);
    expect(podCreator.handleSafe).toHaveBeenCalledTimes(0);
  });
});
