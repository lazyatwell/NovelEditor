import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { connect } from 'node:tls';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve('test-results/account-sync');
await mkdir(root, {recursive:true});
const dir = await mkdtemp(join(root,'tls-'));
const openssl = process.env.OPENSSL_BIN || 'openssl';
const bin = process.env.NOVEL_SYNC_BIN || resolve('.tools', process.platform==='win32'?'novel-sync-test.exe':'novel-sync-test');
const ca = [];
for (const number of [1,2]) {
  execFileSync(openssl, ['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-days','1','-subj','/CN=localhost',
    '-addext','subjectAltName=DNS:localhost','-set_serial',String(number),'-keyout','key'+number+'.pem','-out','cert'+number+'.pem'],
    {cwd:dir,stdio:'ignore',windowsHide:true});
  ca.push(await readFile(join(dir,'cert'+number+'.pem')));
}
async function publish(n) {
  await copyFile(join(dir,'key'+n+'.pem'),join(dir,'active.key'));
  await copyFile(join(dir,'cert'+n+'.pem'),join(dir,'active.pem'));
}
await publish(1);
const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
const port=probe.address().port;await new Promise(done=>probe.close(done));
const child=spawn(bin,['serve','-listen','127.0.0.1:'+port,'-db','fixture.sqlite','-cert','active.pem','-key','active.key'],{cwd:dir,stdio:'ignore',windowsHide:true});
async function fingerprint(){
  const socket=connect({host:'127.0.0.1',port,servername:'localhost',ca,rejectUnauthorized:true});
  socket.setTimeout(1500,()=>socket.destroy(new Error('TLS timeout')));
  try {await once(socket,'secureConnect'); assert.equal(socket.authorized,true);return socket.getPeerCertificate().fingerprint256}
  finally {socket.destroy()}
}
try {
  let first;
  for(let tries=0;tries<30 && !first;tries++){
    try{first=await fingerprint()}catch(e){if(e.code!=='ECONNREFUSED')throw e;await delay(80)}
  }
  assert.ok(first);
  await publish(2);
  const renewed=await fingerprint();assert.notEqual(first,renewed);assert.equal(child.exitCode,null);
  await writeFile(join(root,'tls-rotation.json'),JSON.stringify({verifiedHostname:'localhost',sameProcess:true,changedFingerprint:true},null,2));
  console.log('New verified TLS handshakes used the replacement certificate without restarting the Go process.');
}finally{if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped}}
