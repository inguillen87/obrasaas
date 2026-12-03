import {sessionIdentityConfig} from '../../../lib/production-identity-config.mjs';
import {MobileSelfieEntry} from './mobile-selfie-entry';

export const dynamic='force-dynamic';
export const metadata={title:'Selfie con el celular · ObraSaaS',robots:{index:false,follow:false},referrer:'no-referrer'};
export default function MobileSelfiePage(){
 const config=sessionIdentityConfig();
 return <MobileSelfieEntry publishableKey={config.configured?config.publishableKey:null}/>;
}
