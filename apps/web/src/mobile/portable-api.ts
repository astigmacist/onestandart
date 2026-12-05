import type {AppState,Role} from '../../../../packages/domain/src/index.ts';
import {createPortableClient} from './PortableClient';
import seed from './seed.json';
let client:ReturnType<typeof createPortableClient>|undefined;
export async function portableRequest<T>(path:string,role:Role,method='GET',body?:unknown,staffId?:string):Promise<T>{
 const perform=async()=>{
  if(!client)client=createPortableClient(seed as unknown as AppState,localStorage);
  return client.request<T>(path,role,method,body,staffId);
 };
 // Serialize two tabs sharing the same on-device demo. Storage is reloaded before each request.
 if(navigator.locks)return navigator.locks.request('one-standart-local-data',perform);
 return perform();
}
