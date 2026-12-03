import {Client,Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createWorkspaceStore} from '../../src/lib/workspace-store.mjs';
import {createSelfieHandoffStore} from '../../src/lib/selfie-handoff-store.mjs';
import {scopeStamp} from '../../src/lib/workspace-policy.mjs';

const schema=`
 CREATE TABLE "Organization"(id text PRIMARY KEY,name text,"clerkOrganizationId" text UNIQUE,metadata jsonb);
 CREATE TABLE "PlatformUser"(id text PRIMARY KEY,"clerkUserId" text UNIQUE);
 CREATE TABLE "TenantMembership"(id text PRIMARY KEY,"organizationId" text REFERENCES "Organization","userId" text REFERENCES "PlatformUser","tenantRole" text,"clerkRole" text,status text);
 CREATE TABLE "Project"(id text PRIMARY KEY,"organizationId" text REFERENCES "Organization",name text,status text,metadata jsonb);
 CREATE TABLE "ProjectMembership"(id text PRIMARY KEY,"projectId" text REFERENCES "Project","tenantMembershipId" text REFERENCES "TenantMembership",status text);
 CREATE TABLE "Worker"(id text PRIMARY KEY,"projectId" text REFERENCES "Project",name text,active boolean,metadata jsonb,phone text,"updatedAt" timestamp DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE "AuditLog"(id text PRIMARY KEY,"organizationId" text,"actorId" text,action text,metadata jsonb);
 INSERT INTO "Organization" VALUES ('test-organization','Prueba','org_selfie','{}');
 INSERT INTO "PlatformUser" VALUES ('actor-selfie','user_selfie'),('actor-other','user_other');
 INSERT INTO "TenantMembership" VALUES ('membership-selfie','test-organization','actor-selfie','SITE_MANAGER','org:member','ACTIVE'),('membership-other','test-organization','actor-other','ADMIN','org:admin','ACTIVE');
 INSERT INTO "Project" VALUES ('selfie-project','test-organization','Obra sintética','ACTIVE','{}');
 INSERT INTO "ProjectMembership" VALUES ('project-mem-self','selfie-project','membership-selfie','ACTIVE'),('project-mem-other','selfie-project','membership-other','ACTIVE');
 INSERT INTO "Worker" VALUES ('selfie-worker','selfie-project','Persona sintética',true,'{"participant":{"version":1,"status":"ACTIVE","clerkUserId":"user_selfie","permissions":{"attendance":false,"report":false}}}');
`;

export async function createSelfieHandoffPostgresFixture({port,password,user='postgres',installHandoff=true}){
 if(!Number.isInteger(port)||port<1||port>65535||typeof password!=='string') throw Error('A local test PostgreSQL port and password are required');
 const config={host:'127.0.0.1',port,user,password,connectionTimeoutMillis:5000};
 const admin=new Client({...config,database:'postgres'});
 await admin.connect();
 const database='selfie_lab_'+randomUUID().replaceAll('-','');
 const pool=new Pool({...config,database});
 let created=false;
 async function dispose(){
   await pool.end();
   try{if(created){await admin.query('DROP DATABASE "'+database+'"');created=false;}}finally{await admin.end();}
 }
 try{
   await admin.query('CREATE DATABASE "'+database+'"');
   created=true;
   await pool.query(schema);
   if(installHandoff) await pool.query(await readFile(new URL('../../scripts/lib/selfie-handoff-adoption.sql',import.meta.url),'utf8'));
   const connect=()=>pool.connect();
   const workspace=createWorkspaceStore({connect});
   const store=createSelfieHandoffStore({workspace,connect});
   const desktop={authenticated:true,verification:'clerk-production-jwt',userId:'user_selfie',organizationId:'org_selfie',organizationRole:'org:member',sessionId:'sess_desktop'};
   const mobile={...desktop,sessionId:'sess_mobile'};
   const context={projectId:'selfie-project',workerId:'selfie-worker',scope:scopeStamp(desktop,{membershipId:'membership-selfie',organizationId:'test-organization',role:'SITE_MANAGER'})};
   return {pool,store,workspace,connect,desktop,mobile,context,dispose};
 }catch(error){await dispose();throw error;}
}
