const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const {parse,patch,hash,supported} = require('./manage');
for(const file of process.argv.slice(2)) {
 const input=fs.readFileSync(file); assert(supported.has(hash(input)));
 const output=patch(input), old=parse(input), fresh=parse(output);
 const read=(b,p,n)=>{const e=p.tree.files[n];return b.subarray(p.start+Number(e.offset),p.start+Number(e.offset)+e.size)};
 for(const n of Object.keys(old.tree.files)) {
  if(['min-cegame.js','play-electron.html','local-achievement-helper.js'].includes(n)) continue;
  assert.deepStrictEqual(fresh.tree.files[n],old.tree.files[n]);
  if(!old.tree.files[n].files) assert(read(input,old,n).equals(read(output,fresh,n)));
 }
 new vm.Script(read(output,fresh,'min-cegame.js').toString());
 assert(!read(output,fresh,'play-electron.html').toString().includes('src="local-achievement-helper.js"'));
 assert(read(output,fresh,'play-electron.html').toString().includes('src="tce-helper-loader.js"'));
 console.log('Archive preservation and script syntax passed:',path.basename(file));
}
let handler,tick,prevented=0;
const main={modding:{enabled:false,enabledMods:{'tce-local-achievement-helper':true},mods:[{id:'tce-local-achievement-helper'}]}};
const context={window:{main,addEventListener(){},console:{log(){}},setInterval(fn){tick=fn}},document:{addEventListener(type,fn){if(type==='keydown' && !handler) handler=fn}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'mods/tce-local-achievement-helper/helper.js'),'utf8'),context);
handler({key:'F8',preventDefault(){prevented++},stopImmediatePropagation(){}});tick();assert.equal(prevented,0);
main.modding.enabled=true;main.modding.enabledMods['tce-local-achievement-helper']=false;
handler({key:'F8',preventDefault(){prevented++},stopImmediatePropagation(){}});assert.equal(prevented,0);
console.log('Disabled mod does not consume F8 or create panel.');
