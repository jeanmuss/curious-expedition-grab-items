'use strict';
// Windows / Node.js 18+. No third-party modules or original game assets required.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const {execFileSync} = require('child_process');
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const supported = new Set([
  '580d5ec45d1aaab2e32bf64ed2d464a9353a0348bfc9a5fae93060986e847e6c',
  '10443bfc244bed99b469a8b8fe6ed8cb31ffbc8efb54e29c63cf4320fdd3345e'
]);
// Explicit previous v0.4.1 fingerprint.
function parse(data) {
  const start = 8 + data.readUInt32LE(4), length = data.readUInt32LE(12);
  if (start > data.length || 16 + length > start) throw Error('Invalid ASAR header');
  const tree = JSON.parse(data.subarray(16, 16 + length));
  function check(node) {
    for (const e of Object.values(node.files || {})) {
      if (e.files) check(e);
      else if (e.link || e.unpacked || e.integrity) throw Error('Unsupported ASAR entry');
      else if (!Number.isSafeInteger(Number(e.offset)) || Number(e.offset) < 0 || !Number.isSafeInteger(e.size) || e.size < 0 || start + Number(e.offset) + e.size > data.length) throw Error('Invalid ASAR extent');
    }
  }
  check(tree); return {tree, start};
}
function patch(data) {
  const {tree, start} = parse(data), payloads = [data.subarray(start)];
  let offset = payloads[0].length;
  function read(name) { const e = tree.files[name]; return data.subarray(start + Number(e.offset), start + Number(e.offset) + e.size).toString('utf8'); }
  function put(name, text) { const b = Buffer.from(text); tree.files[name] = {size:b.length,offset:String(offset)}; payloads.push(b); offset += b.length; }
  let code = read('min-cegame.js');
  const anchor = 'var a=new B;';
  if (code.split(anchor).length !== 2) throw Error('Game entry point is ambiguous');
  if (!code.includes(anchor + 'window.main=a;')) code = code.replace(anchor, anchor + 'window.main=a;');
  put('min-cegame.js', code);
  let html = read('play-electron.html');
  html = html.replace(/\s*<script type="text\/javascript" src="local-achievement-helper.js"><\/script>/g, '');
  if (html.split('</head>').length !== 2) throw Error('HTML entry point is ambiguous');
  put('play-electron.html', html.replace('</head>', '<script src="tce-helper-loader.js"></script>\n</head>'));
  put('tce-helper-loader.js', fs.readFileSync(path.join(__dirname,'loader.js'),'utf8'));
  delete tree.files['local-achievement-helper.js'];
  const json = Buffer.from(JSON.stringify(tree)), padded = Math.ceil((4 + json.length)/4)*4;
  const header = Buffer.alloc(12 + padded);
  header.writeUInt32LE(4,0); header.writeUInt32LE(4+padded,4); header.writeUInt32LE(padded,8); header.writeUInt32LE(json.length,12); json.copy(header,16);
  const result = Buffer.concat([header,...payloads]); parse(result); return result;
}
function main() {
  const [action, location] = process.argv.slice(2);
  if (!['install','uninstall','check'].includes(action) || !location) throw Error('Usage: node manage.js install|uninstall|check "GAME DIRECTORY"');
  const root = fs.realpathSync(location), target = path.join(root,'resources','app.asar');
  const dir = path.join(root,'tce-helper-backups'), record = path.join(dir,'installed.json');
  const data = fs.readFileSync(target), before = hash(data);
  const installed = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record,'utf8')) : null;
  if (action === 'check') { parse(data); console.log({sha256:before,supported:supported.has(before),installed:!!installed && installed.after === before}); return; }
  if (process.platform !== 'win32') throw Error('This installer currently supports Windows only');
  const processes = execFileSync('powershell.exe',['-NoProfile','-Command','Get-CimInstance Win32_Process | Select-Object -ExpandProperty ExecutablePath'],{encoding:'utf8'});
  if (processes.split(/\r?\n/).some(p => p.toLowerCase().startsWith(root.toLowerCase() + path.sep))) throw Error('Exit the game before installation/uninstallation');
  if (action === 'uninstall') {
    if (!installed || before !== installed.after) throw Error('Installation changed: refusing to overwrite');
    const backup = path.join(dir, path.basename(installed.backup)), original = fs.readFileSync(backup);
    if (hash(original) !== installed.before) throw Error('Backup hash mismatch');
    fs.writeFileSync(target,original);
    if (hash(fs.readFileSync(target)) !== installed.before) throw Error('Restore verification failed');
    fs.renameSync(record,record+'.removed-'+Date.now());
    console.log('Restored pre-install archive. MOD folder retained; it has no active loader in a clean original installation.'); return;
  }
  if (installed) { if (installed.after === before) { console.log('Already installed.'); return; } throw Error('Existing installation record conflicts; inspect backups first'); }
  if (!supported.has(before)) throw Error('Unknown game archive: refusing to overwrite. Supported: original v3.0.9 and local helper v0.4.1.');
  const destination = path.join(root,'mods','tce-local-achievement-helper');
  if (fs.existsSync(destination)) throw Error('MOD directory already exists; refusing to overwrite');
  const output = patch(data); fs.mkdirSync(dir,{recursive:true});
  const backup = 'app-'+Date.now()+'.asar'; fs.writeFileSync(path.join(dir,backup),data,{flag:'wx'});
  if (hash(fs.readFileSync(path.join(dir,backup))) !== before) throw Error('Backup verification failed');
  try {
    fs.cpSync(path.join(__dirname,'mods','tce-local-achievement-helper'),destination,{recursive:true,errorOnExist:true,force:false});
    if (hash(fs.readFileSync(target)) !== before) throw Error('Game archive changed during installation');
    fs.writeFileSync(target,output);
    if (hash(fs.readFileSync(target)) !== hash(output)) throw Error('Installation hash mismatch');
    fs.writeFileSync(record,JSON.stringify({before,after:hash(output),backup,version:'0.5.0'},null,2),{flag:'wx'});
  } catch (e) { fs.writeFileSync(target,data); throw e; }
  console.log('Installed. Enable Achievement Helper in Mods, then press F8 during an expedition. Backup: '+path.join(dir,backup));
}
module.exports = {parse,patch,hash,supported};
if (require.main === module) { try { main(); } catch(e) { console.error(e.message); process.exitCode=1; } }
