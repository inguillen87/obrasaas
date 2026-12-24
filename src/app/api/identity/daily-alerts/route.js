import {verifyWorkspaceSession} from '../../../../lib/verified-session.mjs';
import {productionWorkspace} from '../../../../lib/workspace-runtime.mjs';
import {createDailyAlerts,createDailyAlertsHandler} from '../../_ai/daily-alerts.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const GET=createDailyAlertsHandler({verify:verifyWorkspaceSession,store:createDailyAlerts({workspace:productionWorkspace})});
