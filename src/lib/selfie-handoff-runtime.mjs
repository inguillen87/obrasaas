import {productionWorkspace,connectWorkspace} from './workspace-runtime.mjs';
import {createSelfieHandoffStore} from './selfie-handoff-store.mjs';

export const productionSelfieHandoff=createSelfieHandoffStore({workspace:productionWorkspace,connect:connectWorkspace});
