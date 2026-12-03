import {createOperationsStatus,createOperationsStatusHandler} from '../../src/lib/operations-status.mjs';
import {createCompanySubscription} from '../../src/lib/company-subscription-store.mjs';
import {createCompanySubscriptionHandlers} from '../../src/lib/company-subscription-http.mjs';
import {createProjectPreparation} from '../../src/lib/project-preparation-store.mjs';
import {createProjectPreparationHandlers} from '../../src/lib/project-preparation-http.mjs';
import {createProjectCreation} from '../../src/lib/project-creation-store.mjs';
import {createProjectCreationHandlers} from '../../src/lib/project-creation-http.mjs';
import {createOfficeReviewStore} from '../../src/lib/office-review-store.mjs';
import {createOfficeReviewHandlers} from '../../src/lib/office-review-http.mjs';

// Additional account reads issued by the actual workspace before opening Cronograma.
export function accountReadHandlers({workspace, connect, observer}) {
  const verify = async () => observer;
  const root = '/api/identity/';
  return new Map([
    [root + 'operations-status', createOperationsStatusHandler({verify, store: createOperationsStatus({workspace})})],
    [root + 'project-creation', createProjectCreationHandlers({verify, store: createProjectCreation({workspace})}).GET],
    [root + 'project-preparation', createProjectPreparationHandlers({verify, store: createProjectPreparation({workspace})}).GET],
    [root + 'office-review', createOfficeReviewHandlers({verify, store: createOfficeReviewStore({workspace, connect, environment: {}})}).GET],
    [root + 'company-subscription', createCompanySubscriptionHandlers({verifySession: verify, store: createCompanySubscription({workspace, connect})}).GET]
  ]);
}
