import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,Eye,Palette,RefreshCw} from 'lucide-react';
import {BRAND_THEME_MODES,DEFAULT_BRAND_COLORS,extractLogoPaletteFromDataUrl,createOrganizationTheme,getBrandTokens,getThemeContrastReport,validateOrganizationTheme} from '../utils/organizationBranding.js';
import {usePreferences} from './PreferencesProvider.jsx';

const colorFields=[['primaryColor','Primary color'],['secondaryColor','Secondary color'],['accentColor','Accent color']];
const modeOptions=[['AUTO','Automatic from logo','Uses colors extracted from the company logo.'],['MANUAL','Manual colors','Keeps the palette you choose.'],['DEFAULT','TeamPulse default','Uses the default TeamPulse palette.']];
const previewSurface={light:{background:'#ffffff',color:'#172440',border:'#dfe5ee'},dark:{background:'#0b1220',color:'#e3ebf8',border:'#34455f'}};
const validHex=value=>/^#[0-9a-f]{6}$/i.test(String(value||''));
const hasColorCorrection=theme=>['light','dark'].some(mode=>{
 const variant=theme.variants[mode];
 return variant.primaryLink.toLowerCase()!==theme.primaryColor.toLowerCase()||variant.secondaryLink.toLowerCase()!==theme.secondaryColor.toLowerCase()||variant.accentLink.toLowerCase()!==theme.accentColor.toLowerCase();
});

export default function BrandPaletteEditor({branding,setBranding,onReset,disabled=false,onBusyChange}){
 const {t}=usePreferences();
 const [message,setMessage]=useState(''),[detecting,setDetecting]=useState(false);
 const extractedLogo=useRef('');

 async function extractForLogo(logo,{announce=true}={}){
  if(!logo){
   setBranding(current=>current.themeMode==='AUTO'?{...current,...DEFAULT_BRAND_COLORS}:current);
   if(announce)setMessage('No logo is available. TeamPulse default colors are selected for automatic mode.');
   return;
  }
  setDetecting(true);onBusyChange?.(true);setMessage('');
  try{
   const palette=await extractLogoPaletteFromDataUrl(logo),colors={primaryColor:palette.primaryColor,secondaryColor:palette.secondaryColor,accentColor:palette.accentColor};
   setBranding(current=>current.themeMode==='AUTO'&&current.logo===logo?{...current,...colors}:current);
   if(announce)setMessage(palette.detected?'Logo colors detected successfully. Accessible colors are adjusted automatically when needed.':'No reliable logo colors were found. TeamPulse default colors are selected.');
  }catch{
   setBranding(current=>current.themeMode==='AUTO'&&current.logo===logo?{...current,...DEFAULT_BRAND_COLORS}:current);
   if(announce)setMessage('Logo colors could not be read. TeamPulse default colors are selected.');
  }finally{setDetecting(false);onBusyChange?.(false);}
 }

 useEffect(()=>{
  const logo=branding.logo;
  if(branding.themeMode!=='AUTO')return;
  if(!logo){extractedLogo.current='';setBranding(current=>current.themeMode==='AUTO'?{...current,...DEFAULT_BRAND_COLORS}:current);return;}
  if(extractedLogo.current===logo)return;
  extractedLogo.current=logo;
  extractForLogo(logo,{announce:false});
 },[branding.logo,branding.themeMode]);

 function changeColor(field,value){
  setBranding(current=>({...current,[field]:value,themeMode:'MANUAL'}));
  setMessage('Manual theme selected. Your color choices override logo detection.');
 }
 async function changeMode(mode){
  if(!BRAND_THEME_MODES.includes(mode)||disabled)return;
  setMessage('');
  if(mode==='MANUAL'){
   setBranding(current=>({...current,themeMode:'MANUAL'}));
   setMessage('Manual theme selected. Your color choices override logo detection.');
   return;
  }
  if(mode==='DEFAULT'){
   onReset?.();
   setMessage('Default theme restored.');
   return;
  }
  const logo=branding.logo;
  setBranding(current=>({...current,themeMode:'AUTO'}));
  extractedLogo.current='';
  if(!logo){setBranding(current=>({...current,...DEFAULT_BRAND_COLORS,themeMode:'AUTO'}));setMessage('No logo is available. TeamPulse default colors are selected for automatic mode.');return;}
  extractedLogo.current=logo;
  await extractForLogo(logo);
 }

 const contrast=getThemeContrastReport(branding),validation=validateOrganizationTheme(branding),theme=createOrganizationTheme(branding);
 const colorAdjusted=hasColorCorrection(theme);
 return <section className="brand-palette-editor" aria-labelledby="brand-palette-title" aria-busy={detecting}>
  <div className="brand-palette-heading"><span><Palette size={17}/></span><div><h4 id="brand-palette-title">{t('Organization theme')}</h4><p>{t('Detect logo colors automatically, or choose a manual or default palette.')}</p></div></div>
  <fieldset className="brand-theme-mode" disabled={disabled||detecting}>
   <legend>{t('Theme mode')}</legend>
   {modeOptions.map(([mode,label,help])=><label className={branding.themeMode===mode?'selected':''} key={mode}>
    <input type="radio" name="organizationThemeMode" value={mode} checked={branding.themeMode===mode} onChange={()=>changeMode(mode)}/>
    <span><strong>{t(label)}</strong><small>{t(help)}</small></span>
   </label>)}
  </fieldset>
  <div className="brand-palette-fields">{colorFields.map(([field,label])=><label className="brand-color-field" key={field}>{t(label)}<span>
   <input type="color" aria-label={t(label)} value={validHex(branding[field])?branding[field]:'#e6007e'} disabled={disabled||detecting} onChange={event=>changeColor(field,event.target.value)}/>
   <input type="text" aria-label={t('{label} hex value',{label:t(label)})} aria-invalid={!validHex(branding[field])} value={branding[field]||''} maxLength={7} disabled={disabled||detecting} onChange={event=>changeColor(field,event.target.value)}/>
  </span></label>)}</div>
  {validation&&<p className="brand-palette-validation" role="alert">{t(validation)}</p>}
  <div className="brand-palette-actions">
   <button type="button" onClick={()=>extractForLogo(branding.logo)} disabled={disabled||detecting||!branding.logo}><Eye size={15}/>{t(detecting?'Detecting colors…':'Automatic color detection')}</button>
   <button type="button" onClick={()=>changeMode('AUTO')} disabled={disabled||detecting}><RefreshCw size={15}/>{t('Switch to automatic logo theme')}</button>
   <button type="button" onClick={()=>changeMode('DEFAULT')} disabled={disabled||detecting}>{t('Reset to default TeamPulse theme')}</button>
  </div>
  {detecting&&<p className="brand-palette-message" role="status">{t('Detecting logo colors…')}</p>}
  {message&&<p className="brand-palette-message" role="status">{colorAdjusted&&message.includes('detected')&&<CheckCircle2 size={14}/>}<span>{t(message)}</span></p>}
  <div className={'brand-contrast-report '+(contrast.every(item=>item.passesNormalText&&item.passesFocus)?'passes':'needs-adjustment')} role="status">
   <CheckCircle2 size={15}/><div><strong>{t('Contrast validation')}</strong>
    <p>{t(contrast.every(item=>item.passesNormalText&&item.passesFocus)?'Normal text meets WCAG AA at 4.5:1 or higher in light and dark modes. Focus indicators meet the 3:1 target.':'Colors are being adjusted to meet contrast requirements.')}</p>
    <small>{contrast.map(item=>`${item.mode==='light'?'Light':'Dark'}: ${item.normalText.toFixed(2)}:1 text ${item.passesNormalText?'pass':'adjusted'} · ${item.focus.toFixed(2)}:1 focus ${item.passesFocus?'pass':'adjusted'}`).join(' · ')}</small>
    {colorAdjusted&&<small>{t('Accessible colors adjusted automatically while keeping the selected palette recognizable.')}</small>}
   </div>
  </div>
  <div className="brand-theme-previews" aria-label={t('Live theme previews')}>
   {['light','dark'].map(mode=>{
    const surface=previewSurface[mode],tokens=getBrandTokens(branding,mode),variant=theme.variants[mode];
    return <section className="brand-theme-preview" data-mode={mode} key={mode} style={{...tokens,'--preview-surface':surface.background,'--preview-text':surface.color,'--preview-border':surface.border}} aria-label={t(mode==='light'?'Light mode preview':'Dark mode preview')}>
     <div className="brand-theme-preview-head"><span className="brand-theme-preview-mark" style={{background:variant.primaryLink,color:variant.primaryLinkText}}>{(branding.name||'TP').trim().slice(0,2).toUpperCase()}</span><span><strong>{branding.name||t('Your organization')}</strong><small>{t(mode==='light'?'Light mode preview':'Dark mode preview')}</small></span></div>
     <nav className="brand-theme-preview-nav"><span className="selected">{t('Overview')}</span><span>{t('Employees')}</span><span>{t('Settings')}</span></nav>
     <div className="brand-theme-preview-card"><strong>{t('Your workspace, in sync')}</strong><p>{t('Names, labels and controls stay readable.')}</p><div><button type="button" className="brand-preview-primary">{t('Sample button')}</button><a href="#brand-preview" onClick={event=>event.preventDefault()}>{t('Sample link')}</a></div></div>
    </section>;
   })}
  </div>
 </section>;
}
