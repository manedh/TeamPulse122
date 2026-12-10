import fs from 'node:fs';
fs.mkdirSync('deployment',{recursive:true});
const js=fs.readFileSync('dist/app.js','utf8').replace(/<\/script/gi,'<\\/script').replace(/<\?/g,'\\x3c?').replace(/\?>/g,'?\\x3e');
const favicon='data:image/png;base64,'+fs.readFileSync('public/favicon.png').toString('base64');
const css=fs.readFileSync('dist/style.css','utf8');
const html=`<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Cache-Control" content="no-store"><base target="_top"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TeamPulse</title><link rel="icon" type="image/png" href="${favicon}"><style>${css}</style></head><body><div id="root"></div><!-- TEAMPULSE_INVITATION_BOOTSTRAP --><script type="module">${js}</script></body></html>`;
fs.writeFileSync('deployment/Index.html',html);
fs.copyFileSync('apps-script/InvitationBootstrap.html','deployment/InvitationBootstrap.html');
for(const [name,content] of [['Index.html',html],['InvitationBootstrap.html',fs.readFileSync('deployment/InvitationBootstrap.html','utf8')]]){
 const scriptlets=content.match(/<\?|\?>/g)||[];
 if(name==='Index.html'&&scriptlets.length)throw Error('Generated Index.html must be plain HTML without Apps Script template delimiters.');
 if(name==='InvitationBootstrap.html'&&(scriptlets.length!==2||!content.includes('<?!= invitationBootstrap ?>')))throw Error('InvitationBootstrap.html must contain only the invitation bootstrap scriptlet.');
}
console.log('Apps Script Index.html and InvitationBootstrap.html packaged successfully');
