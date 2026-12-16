import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {test} from 'node:test';
import {createServer} from 'vite';
import {
 DEFAULT_BRAND_COLORS,applyBrandTokens,contrastMeets,contrastRatio,createOrganizationTheme,
 extractLogoPaletteFromPixels,getBrandTokens,normalizeOrganizationBranding,validateOrganizationTheme
} from '../src/utils/organizationBranding.js';

function rgbaImage(width,height,pixel){
 const data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const value=pixel(x,y),index=(y*width+x)*4;
  data[index]=value[0];data[index+1]=value[1];data[index+2]=value[2];data[index+3]=value[3];
 }
 return {width,height,data};
}

test('logo sampling handles transparency, backgrounds, monochrome marks, gradients, and corrupt data',()=>{
 const transparent=rgbaImage(32,32,(x,y)=>x>=8&&x<24&&y>=8&&y<24?[20,126,203,255]:[255,255,255,0]);
 const transparentPalette=extractLogoPaletteFromPixels(transparent);assert.equal(transparentPalette.detected,true);assert.notEqual(transparentPalette.primaryColor,DEFAULT_BRAND_COLORS.primaryColor);
 const whiteBackground=rgbaImage(30,30,(x,y)=>x>=8&&x<22&&y>=8&&y<22?[32,86,166,255]:[255,255,255,255]);
 const whitePalette=extractLogoPaletteFromPixels(whiteBackground);assert.equal(whitePalette.detected,true);assert.ok(whitePalette.primaryColor.toLowerCase().startsWith('#'));
 const monochrome=rgbaImage(20,20,(x,y)=>x>=5&&x<15&&y>=5&&y<15?[0,0,0,255]:[0,0,0,0]);
 assert.deepEqual(extractLogoPaletteFromPixels(monochrome),{...DEFAULT_BRAND_COLORS,detected:false});
 const multicolor=rgbaImage(40,40,(x,y)=>x<20&&y<20?[224,40,73,255]:x>=20&&y<20?[33,141,99,255]:x<20?[44,95,196,255]:[255,255,255,0]);
 const colors=extractLogoPaletteFromPixels(multicolor);assert.equal(colors.detected,true);assert.equal(new Set([colors.primaryColor,colors.secondaryColor,colors.accentColor]).size,3);
 assert.deepEqual(extractLogoPaletteFromPixels({width:10,height:10,data:new Uint8Array(3)}),{...DEFAULT_BRAND_COLORS,detected:false});
});

test('light and dark organization themes correct contrast and reject unsafe color syntax',()=>{
 for(const color of ['#ffffff','#000000','#fff2b2','#17182b','#e6007e']){
  const palette=createOrganizationTheme({primaryColor:color,secondaryColor:color,accentColor:color});
  for(const mode of ['light','dark']){
   const variant=palette.variants[mode];
   assert.ok(contrastRatio(color,variant.primaryText)>=4.5,`${mode} primary button text`);
   assert.ok(contrastRatio(variant.primaryLink,variant.primaryLinkText)>=4.5,`${mode} primary link`);
   assert.ok(contrastRatio(variant.secondaryLink,variant.secondaryLinkText)>=4.5,`${mode} secondary link`);
   assert.ok(contrastRatio(variant.accentLink,variant.accentLinkText)>=4.5,`${mode} accent link`);
   assert.ok(contrastRatio(variant.focus,variant.surface)>=3,`${mode} focus indicator`);
  }
 }
 assert.equal(validateOrganizationTheme({primaryColor:'#fff',secondaryColor:'#000000',accentColor:'#123456'}).includes('#RRGGBB'),true);
 assert.equal(validateOrganizationTheme({primaryColor:'url(javascript:alert(1))',secondaryColor:'#000000',accentColor:'#123456'}).includes('#RRGGBB'),true);
 const safe=normalizeOrganizationBranding({name:'Tenant',logo:'data:image/svg+xml,<svg/>',theme:{version:999,primaryColor:'#fff'}});
 assert.equal(safe.name,'Tenant');assert.equal(safe.logo,'');assert.deepEqual([safe.primaryColor,safe.secondaryColor,safe.accentColor],Object.values(DEFAULT_BRAND_COLORS));
});

test('brand tokens switch by organization and mode without changing saved palettes',()=>{
 const first=getBrandTokens({primaryColor:'#2563a6',secondaryColor:'#172440',accentColor:'#b45309'},'light'),second=getBrandTokens({primaryColor:'#147d83',secondaryColor:'#244443',accentColor:'#905f0e'},'light'),dark=getBrandTokens({primaryColor:'#2563a6',secondaryColor:'#172440',accentColor:'#b45309'},'dark');
 assert.notEqual(first['--brand'],second['--brand']);assert.notEqual(first['--brand'],dark['--brand']);
 const properties=new Map(),style={setProperty:(key,value)=>properties.set(key,value)};
 applyBrandTokens(style,{primaryColor:'#2563a6',secondaryColor:'#172440',accentColor:'#b45309'},'light');assert.equal(properties.get('--brand'),first['--brand']);
 applyBrandTokens(style,{primaryColor:'#147d83',secondaryColor:'#244443',accentColor:'#905f0e'},'light');assert.equal(properties.get('--brand'),second['--brand']);
});

test('theme modes are normalized, defaults reset colors, and WCAG thresholds are not rounded up',()=>{
 const automatic=normalizeOrganizationBranding({name:'Automatic',themeMode:'AUTO',primaryColor:'#d92532',secondaryColor:'#111111',accentColor:'#4a6bc2'});
 const manual=normalizeOrganizationBranding({name:'Manual',themeMode:'MANUAL',primaryColor:'#d92532',secondaryColor:'#111111',accentColor:'#4a6bc2'});
 const defaults=normalizeOrganizationBranding({name:'Default',themeMode:'DEFAULT',primaryColor:'#d92532',secondaryColor:'#111111',accentColor:'#4a6bc2'});
 assert.equal(automatic.themeMode,'AUTO');assert.equal(manual.themeMode,'MANUAL');assert.equal(manual.primaryColor,'#d92532');
 assert.equal(defaults.themeMode,'DEFAULT');assert.deepEqual([defaults.primaryColor,defaults.secondaryColor,defaults.accentColor],Object.values(DEFAULT_BRAND_COLORS));
 assert.equal(normalizeOrganizationBranding({primaryColor:'#123456'}).themeMode,'MANUAL','legacy custom palettes remain manual');
 assert.equal(normalizeOrganizationBranding({}).themeMode,'AUTO','default organizations use logo auto mode');
 assert.equal(contrastMeets(4.46,4.5),false);assert.equal(contrastMeets(4.5,4.5),true);
});

test('red and black logo pixels retain their dark neutral secondary color',()=>{
 const logo=rgbaImage(48,32,(x,y)=>x>=3&&x<27&&y>=4&&y<28?[224,35,54,255]:x>=29&&x<45&&y>=6&&y<26?[0,0,0,255]:[0,0,0,0]);
 const palette=extractLogoPaletteFromPixels(logo);
 assert.equal(palette.detected,true);assert.match(palette.primaryColor,/^#[c-f][0-9a-f]{5}$/i);
 assert.ok(['#000000','#080808','#101010','#181818','#212121'].includes(palette.secondaryColor),`dark logo color retained, got ${palette.secondaryColor}`);
});

test('dark Dashboard and sidebar tokens preserve accent and focus contrast',()=>{
 const tokens=getBrandTokens({primaryColor:'#111111',secondaryColor:'#eeeeee',accentColor:'#c00000'},'dark');
 assert.ok(contrastRatio(tokens['--brand-on-dark'],'#172339')>=4.5);
 assert.ok(contrastRatio(tokens['--brand-on-dark'],tokens['--brand-on-dark-contrast'])>=4.5);
 assert.ok(contrastRatio(tokens['--brand-meeting-accent'],'#2b2940')>=4.5);
 assert.ok(contrastRatio(tokens['--brand-meeting-evening-accent'],'#2b2940')>=4.5);
 assert.ok(contrastRatio(tokens['--brand-focus-on-dark'],'#172339')>=3);
});

test('Admin branding settings render logo detection, manual palette, previews, contrast, cancel and save controls',async()=>{
 const originalStorage=globalThis.sessionStorage;globalThis.sessionStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const server=await createServer({configFile:false,envDir:false,root,server:{middlewareMode:true,hmr:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},resolve:{alias:{'@organization-api':path.join(root,'src/data/organizationApi.real.js')}}});
 try{
  const [{default:PreferencesProvider},{TenantBrandingSettings}]=await Promise.all([
   server.ssrLoadModule('/src/components/PreferencesProvider.jsx'),server.ssrLoadModule('/src/components/OrganizationSettings.jsx')
  ]);
  const html=renderToStaticMarkup(React.createElement(PreferencesProvider,{initialPreferences:{theme:'light'}},React.createElement(TenantBrandingSettings,{branding:{name:'Sawai Associates',logo:'',...DEFAULT_BRAND_COLORS},onBrandingChange:()=>{},onDirtyChange:()=>{}})));
  for(const text of ['Sawai Associates','Automatic color detection','Switch to automatic logo theme','Reset to default TeamPulse theme','Contrast validation','Cancel changes','Save branding','Light mode preview','Dark mode preview','Automatic from logo','Manual colors','TeamPulse default'])assert.ok(html.includes(text),`rendered branding UI contains ${text}`);
  assert.match(html,/data-mode="light"/);assert.match(html,/data-mode="dark"/);assert.match(html,/aria-label="Primary color"/);assert.match(html,/aria-label="Accent color hex value"/);
  for(const mode of ['light','dark']){
   const match=html.match(new RegExp(`<section class="brand-theme-preview" data-mode="${mode}" style="([^"]+)"`));assert.ok(match,`${mode} preview has generated CSS tokens`);
   const token=name=>match[1].match(new RegExp(`${name}:([^;]+)`))?.[1];
   assert.ok(contrastRatio(token('--brand'),token('--brand-contrast'))>=4.5,`${mode} rendered button text is readable`);
   assert.ok(contrastRatio(token('--brand-focus'),token('--preview-surface'))>=3,`${mode} rendered focus indicator is visible`);
  }
  const styles=await (await import('node:fs/promises')).readFile(path.join(root,'src/styles/tenantBranding.css'),'utf8');
  assert.match(styles,/@media\(max-width:680px\)/);assert.match(styles,/:root button:focus-visible/);assert.match(styles,/--brand-hover/);
 }finally{await server.close();if(originalStorage===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=originalStorage;}
});
