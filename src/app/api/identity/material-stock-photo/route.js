import {verifyWorkspaceSession} from '../../../../lib/verified-session.mjs';
import {productionWorkspace} from '../../../../lib/workspace-runtime.mjs';
import {productionOrganizationUsage} from '../../../../lib/organization-usage-runtime.mjs';
import {createAiGateway} from '../../_ai/ai-gateway.mjs';
import {createMaterialStockPhoto,createMaterialStockPhotoHandler,createGatewayMaterialStockAnalyzer} from '../../_ai/material-stock-photo.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const POST=createMaterialStockPhotoHandler({verify:verifyWorkspaceSession,store:createMaterialStockPhoto({workspace:productionWorkspace,analyzer:createGatewayMaterialStockAnalyzer({gateway:createAiGateway()}),usage:productionOrganizationUsage})});
