import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('invitation route is no-store/no-referrer and withholds invite details until validation',async t=>{
 const main=fs.readFileSync('src/main.jsx','utf8');
 assert.match(main,/currentPath==='\/accept-invitation'/);
 assert.match(main,/get\('page'\)==='accept-invitation'/);
 assert.match(main,/invitationDashboardRoute/);
 assert.match(fs.readFileSync('src/App.jsx','utf8'),/invitationsEnabled=\{!demoMode\}/);
 const config=JSON.parse(fs.readFileSync('vercel.json','utf8'));
 assert.ok(config.rewrites.some(rule=>rule.source==='/accept-invitation'&&rule.destination==='/index.html'));
 const headers=config.headers.find(rule=>rule.source==='/accept-invitation')?.headers||[];
 assert.ok(headers.some(header=>header.key==='Cache-Control'&&header.value==='no-store'));
 assert.ok(headers.some(header=>header.key==='Referrer-Policy'&&header.value==='no-referrer'));
 const pageSource=fs.readFileSync('src/pages/AcceptInvitation.jsx','utf8');
 assert.ok(pageSource.indexOf('replaceState')<pageSource.indexOf("request('getInvitation'"));
 assert.doesNotMatch(pageSource,/localStorage|console\.(log|error)|analytics/i);
 globalThis.sessionStorage={getItem:()=>null,setItem(){},removeItem(){}};
 const {createServer}=await import('vite');
 const React=await import('react');
 const {renderToStaticMarkup}=await import('react-dom/server');
 const server=await createServer({server:{middlewareMode:true},appType:'custom'});
 t.after(async()=>{await server.close();delete globalThis.sessionStorage;});
 const {default:Screen}=await server.ssrLoadModule('/src/pages/AcceptInvitation.jsx');
 const markup=renderToStaticMarkup(React.createElement(Screen));
 assert.match(markup,/Checking your invitation/);
 assert.doesNotMatch(markup,/Sawai Associates|invitee@example\.test|Invited Teammate/);
});
