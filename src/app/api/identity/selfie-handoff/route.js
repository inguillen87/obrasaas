import {verifyWorkspaceSession} from '../../../../lib/verified-session.mjs';
import {productionSelfieHandoff} from '../../../../lib/selfie-handoff-runtime.mjs';
import {createSelfieHandoffHandler} from '../../../../lib/selfie-handoff-http.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const POST=createSelfieHandoffHandler({verify:verifyWorkspaceSession,store:productionSelfieHandoff});
