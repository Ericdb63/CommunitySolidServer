import { CreatePodHandler } from '../identity/interaction/pod/CreatePodHandler';
import type { PodIdRoute } from '../identity/interaction/pod/PodIdRoute';
import type { PodCreator } from '../identity/interaction/pod/util/PodCreator';
import type { PodStore } from '../identity/interaction/pod/util/PodStore';
import type { WebIdLinkRoute } from '../identity/interaction/webid/WebIdLinkRoute';
import type { JsonInteractionHandlerInput } from '../identity/interaction/JsonInteractionHandler';
import type { JsonRepresentation } from '../identity/interaction/InteractionUtil';
import { assertAccountId } from '../identity/interaction/account/util/AccountUtil';
import { BadRequestHttpError } from '../util/errors/BadRequestHttpError';
import { ForbiddenHttpError } from '../util/errors/ForbiddenHttpError';

/**
 * For the chaînges pilot (code review 15 Dec 2026): the family invitation code gates the account, but an
 * account could then make any number of Pods with any name, such as a person's name in a public
 * address (law A7). This allows at most `maxPods` Pods per account, each named by the pattern the
 * chaînges app uses (neutral random names).
 */
export class LimitedCreatePodHandler extends CreatePodHandler {
  private readonly podsStore: PodStore;
  private readonly namePattern: RegExp;
  private readonly maxPods: number;

  public constructor(
    podStore: PodStore,
    podCreator: PodCreator,
    webIdLinkRoute: WebIdLinkRoute,
    podIdRoute: PodIdRoute,
    namePattern: string,
    maxPods: number,
  ) {
    super(podStore, podCreator, webIdLinkRoute, podIdRoute, false);
    this.podsStore = podStore;
    this.namePattern = new RegExp(namePattern, 'u');
    this.maxPods = maxPods;
  }

  public async handle(input: JsonInteractionHandlerInput): Promise<JsonRepresentation<{
    pod: string;
    podResource: string;
    webId: string;
    webIdResource?: string;
  }>> {
    const { accountId, json } = input;
    assertAccountId(accountId);
    const name = typeof (json as { name?: unknown })?.name === 'string' ? (json as { name: string }).name.trim() : '';
    if (!this.namePattern.test(name)) {
      throw new BadRequestHttpError('Pod names on this server are made by the chaînges app.');
    }
    const existing = await this.podsStore.findPods(accountId);
    if (existing.length >= this.maxPods) {
      throw new ForbiddenHttpError('This account already has its Pod.');
    }
    return super.handle(input);
  }
}
