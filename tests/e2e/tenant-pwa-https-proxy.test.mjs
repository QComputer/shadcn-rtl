import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

const openssl = process.env.OPENSSL_BIN || 'openssl';
const host = 'tenant-delta.pwa-ci.localhost';
async function freePort() { const s = net.createServer(); s.listen(0, '127.0.0.1'); await once(s, 'listening'); const {port} = s.address(); await new Promise(r => s.close(r)); return port; }

test('TLS proxy confines fixture hosts and removes forged routing authority', { timeout: 20000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'bb-pwa-proxy-test-'));
  const key = path.join(dir, 'key.pem'); const cert = path.join(dir, 'cert.pem');
  let proxy; let upstream;
  try {
    const generated = spawnSync(openssl, ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',key,'-out',cert,'-subj','/CN=*.pwa-ci.localhost','-addext','subjectAltName=DNS:*.pwa-ci.localhost'], {stdio:'ignore'});
    assert.equal(generated.status, 0, 'test certificate creation succeeds');
    upstream = http.createServer((req,res) => { res.setHeader('content-type','application/json'); res.end(JSON.stringify(req.headers)); });
    upstream.listen(0,'127.0.0.1'); await once(upstream,'listening');
    const port = await freePort();
    proxy = spawn(process.execPath, ['scripts/e2e/tenant-pwa-https-proxy.mjs'], {env:{...process.env,TENANT_PWA_HTTPS_PROXY_PORT:String(port),TENANT_PWA_HTTPS_UPSTREAM_PORT:String(upstream.address().port),TENANT_PWA_HTTPS_KEY:key,TENANT_PWA_HTTPS_CERT:cert},stdio:['ignore','pipe','pipe']});
    await Promise.race([once(proxy.stdout,'data'),once(proxy,'exit').then(()=>{throw Error('proxy exited before listening');})]);
    const request = (servername, hostHeader, headers = {}) => new Promise((resolve,reject) => {
      const req = https.request({hostname:'127.0.0.1',port,servername,ca:readFileSync(cert),headers:{...headers,host:hostHeader}},res => { let body='';res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,body})); });
      req.on('error',reject);req.end();
    });
    const good = await request(host,host,{'x-forwarded-host':'evil.example','x-forwarded-proto':'http','forwarded':'host=evil.example','x-bazar-tenant-organization-id':'forged','x-bazarbaaz-proxy-token':'forged','x-internal-secret':'forged','x-real-ip':'1.2.3.4','origin':`https://${host}`});
    assert.equal(good.status,200); const received=JSON.parse(good.body);
    assert.equal(received.host,host);assert.equal(received['x-forwarded-host'],host);assert.equal(received['x-forwarded-proto'],'https');assert.equal(received.origin,`https://${host}`);
    for (const key of ['forwarded','x-real-ip','x-bazar-tenant-organization-id','x-bazarbaaz-proxy-token','x-internal-secret']) assert.equal(received[key],undefined,key);
    const crossOrigin = await request(host, host, {origin:'https://evil.example'});
    assert.equal(JSON.parse(crossOrigin.body).origin, 'https://evil.example', 'proxy preserves the caller origin for application-level denial');
    assert.equal((await request(host,'tenant-epsilon.pwa-ci.localhost')).status,421);
    assert.equal((await request(host,'tenant-unlisted.pwa-ci.localhost')).status,421);
    assert.equal((await request(host,`${host}:443`)).status,421);
    await assert.rejects(request('example.com',host), /hostname|certificate/i);
    const addresses = Object.values(os.networkInterfaces()).flat().filter(Boolean).filter(a => a.family === 'IPv4' && !a.internal);
    if (addresses.length) {
      await assert.rejects(new Promise((resolve,reject) => {
        const socket=net.connect({host:addresses[0].address,port});
        socket.setTimeout(1500,()=>socket.destroy(new Error('non-loopback connection timed out')));
        socket.on('connect',()=>{socket.destroy();resolve();}); socket.on('error',reject);
      }), undefined, 'proxy must not accept connections on a non-loopback interface');
    }

  } finally {
    if(proxy && proxy.exitCode === null) { proxy.kill(); await once(proxy,'exit').catch(()=>{}); }
    if(upstream?.listening) await new Promise(r=>upstream.close(r));
    rmSync(dir,{recursive:true,force:true});
  }
});
