import {verifyWorkspaceSession} from '../../../../lib/verified-session.mjs';
import {productionWorkspace} from '../../../../lib/workspace-runtime.mjs';
import {productionOrganizationUsage} from '../../../../lib/organization-usage-runtime.mjs';
import {createAiGateway} from '../../_ai/ai-gateway.mjs';
import {createDeliveryNotePhoto,createDeliveryNotePhotoHandler,createGatewayDeliveryNoteReader} from '../../_ai/delivery-note-photo.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const POST=createDeliveryNotePhotoHandler({verify:verifyWorkspaceSession,store:createDeliveryNotePhoto({workspace:productionWorkspace,reader:createGatewayDeliveryNoteReader({gateway:createAiGateway()}),usage:productionOrganizationUsage})});
