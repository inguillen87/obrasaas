import {exactSecretMatch} from '../../../../lib/legacy-access-boundary.js';
import {productionAttendanceNotice} from '../../_ai/attendance-notice-runtime.mjs';
import {createAttendanceNoticeJob} from '../../_ai/attendance-notice.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
// Sólo el cron programado, con su secreto, puede iniciar el aviso diario.
export const GET=createAttendanceNoticeJob({notice:productionAttendanceNotice,exactSecretMatch});
