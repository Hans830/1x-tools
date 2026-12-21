import assert from 'node:assert/strict';
import { createAuthSession } from '../src/authSession';

const origin='https://example.test';
const identity={id:'a',username:'alice',role:'USER',admin:false};
const renewed=()=>Response.json(identity);
const reject=(marker='SESSION_RENEW_REQUIRED')=>new Response('Unauthorized',{status:401,headers:{'X-Bet-Error':marker}});
const lock=<T>(fn:()=>Promise<T>)=>fn();
let count=0;
const test=async(name:string,fn:()=>Promise<void>)=>{await fn();count++;console.log('PASS:',name);};

await test('concurrent rejected mutations cause one renewal and one exact retry each',async()=>{
  let authorized=false, checks=0, executed=0, expired=0;
  const bodies:string[]=[];
  const fake:typeof fetch=async(input,init)=>{
    const req=input instanceof Request?input:new Request(input,init);
    if(new URL(req.url).pathname==='/api/auth/me'){
      checks++;await new Promise(r=>setTimeout(r,5));authorized=true;return renewed();
    }
    assert.equal(req.headers.get('X-Bet-Account'),'a');
    if(!authorized)return reject();
    executed++;bodies.push(await req.text());return new Response('ok');
  };
  const client=createAuthSession(fake,origin,lock);
  client.bind('a',()=>expired++);
  const requests=['one','two'].map(body=>client.fetch('/api/sync/batches',{method:'POST',body}));
  const results=await Promise.all(requests);
  assert.ok(results.every(r=>r.ok));assert.equal(executed,2);assert.equal(checks,1);assert.equal(expired,0);assert.deepEqual(bodies.sort(),['one','two']);
});
await test('unmarked 401 and 403 are not replayed or treated as expiry',async()=>{
  let calls=0, expired=0;
  const fake:typeof fetch=async()=>{calls++;return new Response('',{status:calls===1?401:403});};
  const client=createAuthSession(fake,origin,lock);client.bind('a',()=>expired++);
  assert.equal((await client.fetch('/api/auth/password',{method:'POST',body:'bad'})).status,401);
  assert.equal((await client.fetch('/api/sets')).status,403);
  assert.equal(calls,2);assert.equal(expired,0);
});
await test('temporary auth outage preserves active account, no speculative write retry',async()=>{
  let expired=0, writes=0, checks=0;
  const fake:typeof fetch=async(input)=>{
    const address=input instanceof Request?input.url:String(input);
    if(address.endsWith('/api/auth/me')){checks++;return new Response('',{status:503});}
    writes++;return reject();
  };
  const client=createAuthSession(fake,origin,lock);client.bind('a',()=>expired++);
  assert.equal((await client.fetch('/api/sync/batches',{method:'POST',body:'batch'})).status,401);
  assert.equal(checks,1);assert.equal(writes,1);assert.equal(expired,0);
});
await test('explicit renewal rejection expires session only once',async()=>{
  let expired=0;
  const fake:typeof fetch=async(input)=>String(input).endsWith('/api/auth/me')?new Response('',{status:401}):reject();
  const client=createAuthSession(fake,origin,lock);client.bind('a',()=>expired++);
  await Promise.all([client.fetch('/api/sets'),client.fetch('/api/sets')]);
  assert.equal(expired,1);
});
await test('account mismatch blocks mutation rather than replaying into another account',async()=>{
  let expired=0, writes=0;
  const fake:typeof fetch=async(input)=>{
    if(String(input).endsWith('/api/auth/me'))return Response.json({...identity,id:'b'});
    writes++;return reject();
  };
  const client=createAuthSession(fake,origin,lock);client.bind('a',()=>expired++);
  await client.fetch('/api/sync/batches',{method:'POST',body:'batch'});
  assert.equal(writes,1);assert.equal(expired,1);
});
await test('a second gateway 401 is not replayed a second time',async()=>{
  let calls=0, expired=0;
  const fake:typeof fetch=async(input)=>{if(String(input).endsWith('/api/auth/me'))return renewed();calls++;return reject();};
  const client=createAuthSession(fake,origin,lock);client.bind('a',()=>expired++);
  assert.equal((await client.fetch('/api/sets')).status,401);
  assert.equal(calls,2);assert.equal(expired,0);
});
console.log(`${count} auth-session test groups passed.`);
