import fs from 'node:fs';
import vm from 'node:vm';
fs.mkdirSync('deployment',{recursive:true});
const combined=['Bcrypt.gs','Master.gs','Platform.gs','Code.gs','Auth.gs'].map(name=>`\n// ---- ${name} ----\n`+fs.readFileSync('apps-script/'+name,'utf8')).join('\n')+'\n// ---- SawaiLogo.gs ----\n'+fs.readFileSync('apps-script/SawaiLogo.gs','utf8');
if(/[\u2028\u2029]/.test(combined))throw Error('Generated Code.gs must not contain literal U+2028 or U+2029 characters.');
new vm.Script(combined,{filename:'deployment/Code.gs'});
fs.writeFileSync('deployment/Code.gs',combined);
for(const name of ['appsscript.json','BCRYPT-LICENSE.txt'])fs.copyFileSync('apps-script/'+name,'deployment/'+name);
console.log('Deployment prepared. Paste Code.gs, Index.html and InvitationBootstrap.html into Apps Script.');
