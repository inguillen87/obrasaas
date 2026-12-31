import {productionWorkspace,connectWorkspace} from '../../../lib/workspace-runtime.mjs';
import {createMetaCustomerProvider} from '../../../lib/meta-customer-provider.mjs';
import {resolveWorkerTemplateRecipient} from '../../../lib/worker-channel-identity.mjs';
import {createAttendanceNotice} from './attendance-notice.mjs';
export const productionAttendanceNotice=createAttendanceNotice({workspace:productionWorkspace,connect:connectWorkspace,resolveRecipient:resolveWorkerTemplateRecipient,provider:createMetaCustomerProvider()});
