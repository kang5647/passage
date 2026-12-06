import http from 'node:http';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = new URL('../', import.meta.url);
const port = Number(process.env.PORT || 4173);
try { process.loadEnvFile(new URL('.env', root).pathname); } catch {}
let secret = process.env.COINGECKO_API_KEY?.trim();
// Local development only. The child pipe stays in process memory and is never logged.
if (!secret) try { secret = execFileSync('python3', ['-c', `import ctypes,ctypes.util,sys
s=ctypes.CDLL(ctypes.util.find_library('Security'));a=b'codex-long-tail-coingecko';b=b'long-tail-hackathon';n=ctypes.c_uint32();p=ctypes.c_void_p();f=s.SecKeychainFindGenericPassword
f.argtypes=[ctypes.c_void_p,ctypes.c_uint32,ctypes.c_char_p,ctypes.c_uint32,ctypes.c_char_p,ctypes.POINTER(ctypes.c_uint32),ctypes.POINTER(ctypes.c_void_p),ctypes.c_void_p];f.restype=ctypes.c_int32
if f(None,len(a),a,len(b),b,ctypes.byref(n),ctypes.byref(p),None)==0:
 v=ctypes.string_at(p,n.value);s.SecKeychainItemFreeContent(None,p);sys.stdout.buffer.write(v)`], {encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:5000}).trim(); } catch {}
const env = secret ? {COINGECKO_API_KEY:secret} : {};
let module, mtime = 0;
async function worker() {
 const file = new URL('worker/index.js', root); const stat = await fs.stat(file);
 if (!module || mtime !== stat.mtimeMs) { mtime = stat.mtimeMs; module = (await import(pathToFileURL(file.pathname).href + '?v=' + mtime)).default; }
 return module;
}
http.createServer(async (req,res) => {
 try {
  const handler = await worker(); const request = new Request(`http://127.0.0.1:${port}${req.url}`, {method:req.method,headers:req.headers});
  const response = await handler.fetch(request,env,{waitUntil:promise=>promise.catch(()=>{})});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 } catch {res.writeHead(500,{'Content-Type':'text/plain'});res.end('Preview could not complete the request.');}
}).listen(port,'127.0.0.1',()=>console.log(`Local: http://127.0.0.1:${port}`));
