export const DEFAULT_BRAND_COLORS=Object.freeze({primaryColor:'#e6007e',secondaryColor:'#0b1f44',accentColor:'#4f6bed'});
export const BRAND_THEME_VERSION=1;
export const BRAND_THEME_MODES=Object.freeze(['AUTO','MANUAL','DEFAULT']);
const validThemeMode=value=>BRAND_THEME_MODES.includes(String(value||'').toUpperCase());
export const contrastMeets=(ratio,target)=>Number.isFinite(Number(ratio))&&Number(ratio)>=Number(target);

const clamp=value=>Math.max(0,Math.min(255,Math.round(value)));
const parseHex=value=>{
 const hex=String(value||'').trim().replace(/^#/,'');
 if(!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex))return null;
 const expanded=hex.length===3?hex.split('').map(char=>char+char).join(''):hex;
 return [0,2,4].map(index=>parseInt(expanded.slice(index,index+2),16));
};
const toHex=rgb=>`#${rgb.map(value=>clamp(value).toString(16).padStart(2,'0')).join('')}`;
const normalizedHex=value=>{const rgb=parseHex(value);return rgb?toHex(rgb):'';};
const luminance=rgb=>{
 const channels=rgb.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
 return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
};
const mix=(first,second,amount)=>toHex(parseHex(first).map((value,index)=>value*(1-amount)+parseHex(second)[index]*amount));
const hsl=rgb=>{
 const [red,green,blue]=rgb.map(value=>value/255),max=Math.max(red,green,blue),min=Math.min(red,green,blue),delta=max-min;
 let hue=0,saturation=0;const lightness=(max+min)/2;
 if(delta){saturation=delta/(1-Math.abs(2*lightness-1));if(max===red)hue=((green-blue)/delta)%6;else if(max===green)hue=(blue-red)/delta+2;else hue=(red-green)/delta+4;hue=(hue*60+360)%360;}
 return [hue,saturation,lightness];
};
const fromHsl=(hue,saturation,lightness)=>{
 const chroma=(1-Math.abs(2*lightness-1))*saturation,section=(hue%360)/60,x=chroma*(1-Math.abs(section%2-1));
 const triplet=section<1?[chroma,x,0]:section<2?[x,chroma,0]:section<3?[0,chroma,x]:section<4?[0,x,chroma]:section<5?[x,0,chroma]:[chroma,0,x],match=lightness-chroma/2;
 return toHex(triplet.map(value=>(value+match)*255));
};
const textOn=color=>{
 const white=contrastRatio(color,'#ffffff'),black=contrastRatio(color,'#111111');
 return white>=black?'#ffffff':'#111111';
};
const surfaceFor=mode=>mode==='dark'?'#142033':'#ffffff';

export const contrastRatio=(first,second)=>{
 const a=parseHex(first),b=parseHex(second);
 if(!a||!b)return 0;
 const [lighter,darker]=[luminance(a),luminance(b)].sort((left,right)=>right-left);
 return (lighter+.05)/(darker+.05);
};

export function ensureContrastColor(color,background,target=4.5){
 const source=normalizedHex(color),surface=normalizedHex(background);
 if(!source||!surface)return '#0b1f44';
 if(contrastRatio(source,surface)>=target)return source;
 const candidates=[];
 for(const endpoint of ['#000000','#ffffff']){
  for(let step=1;step<=100;step++){
   const candidate=mix(source,endpoint,step/100);
   if(contrastRatio(candidate,surface)>=target){candidates.push({candidate,distance:parseHex(candidate).reduce((sum,value,index)=>sum+Math.abs(value-parseHex(source)[index]),0)});break;}
  }
 }
 candidates.sort((first,second)=>first.distance-second.distance);
 return candidates[0]?.candidate||textOn(surface);
}

function colorInput(colors,name,legacyName){
 return normalizedHex(colors?.[name]||colors?.[legacyName])||DEFAULT_BRAND_COLORS[name];
}

export function createOrganizationTheme(colors={}){
 const source=String(colors?.themeMode||'').toUpperCase()==='DEFAULT'?DEFAULT_BRAND_COLORS:colors;
 const primaryColor=colorInput(source,'primaryColor','brandColor'),secondaryColor=colorInput(source,'secondaryColor','brandSecondaryColor'),accentColor=colorInput(source,'accentColor','brandAccentColor');
 const variants={};
 for(const mode of ['light','dark']){
  const surface=surfaceFor(mode),primaryLink=ensureContrastColor(primaryColor,surface,4.5),secondaryLink=ensureContrastColor(secondaryColor,surface,4.5),accentLink=ensureContrastColor(accentColor,surface,4.5);
  const hoverBackground=mix(primaryColor,mode==='dark'?'#ffffff':'#000000',.08);
  variants[mode]={
   surface,primaryLink,secondaryLink,accentLink,
   primaryText:textOn(primaryColor),secondaryText:textOn(secondaryColor),accentText:textOn(accentColor),
   primaryLinkText:textOn(primaryLink),secondaryLinkText:textOn(secondaryLink),accentLinkText:textOn(accentLink),
   hoverBackground,hoverText:textOn(hoverBackground),focus:ensureContrastColor(accentColor,surface,3),
   soft:mix(primaryLink,surface,.09)
  };
 }
 return {version:BRAND_THEME_VERSION,primaryColor,secondaryColor,accentColor,variants};
}

export function normalizeOrganizationBranding(value={}){
 const branding=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
 const storedTheme=branding.theme&&typeof branding.theme==='object'&&!Array.isArray(branding.theme)?branding.theme:branding;
 const compatibleVersion=storedTheme.version===undefined||storedTheme.version===BRAND_THEME_VERSION;
 const candidateColors=compatibleVersion?storedTheme:DEFAULT_BRAND_COLORS;
 const hasExplicitMode=validThemeMode(branding.themeMode||storedTheme.themeMode);
 const hasLegacyCustomColors=compatibleVersion&&['primaryColor','secondaryColor','accentColor'].some((key,index)=>{
  const color=normalizedHex(candidateColors[key]||candidateColors[['brandColor','brandSecondaryColor','brandAccentColor'][index]]);
  return color&&color.toLowerCase()!==DEFAULT_BRAND_COLORS[key].toLowerCase();
 });
 const themeMode=hasExplicitMode?String(branding.themeMode||storedTheme.themeMode).toUpperCase():hasLegacyCustomColors?'MANUAL':'AUTO';
 const colors=themeMode==='DEFAULT'?DEFAULT_BRAND_COLORS:candidateColors;
 const logo=typeof branding.logo==='string'&&branding.logo.length<=12064&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(branding.logo)?branding.logo:'';
 const theme=createOrganizationTheme({...colors,themeMode});
 return {
  name:typeof branding.name==='string'&&branding.name.trim()?branding.name.trim().slice(0,120):'TeamPulse',logo,
  primaryColor:theme.primaryColor,secondaryColor:theme.secondaryColor,accentColor:theme.accentColor,
  themeMode,theme,themeVersion:theme.version,updatedAt:typeof storedTheme.updatedAt==='string'?storedTheme.updatedAt:'',updatedBy:typeof storedTheme.updatedBy==='string'?storedTheme.updatedBy:''
 };
}

export function getBrandTokens(brandingOrColor='#e6007e',mode='light'){
 const colors=typeof brandingOrColor==='string'?{primaryColor:brandingOrColor}:brandingOrColor||{};
 const theme=createOrganizationTheme(colors),variant=theme.variants[mode==='dark'?'dark':'light'];
 const sidebarBackground=ensureContrastColor(theme.secondaryColor,'#ffffff',7),navActive=ensureContrastColor(theme.primaryColor,sidebarBackground,3);
 const primaryOnDark=ensureContrastColor(theme.primaryColor,'#172339',4.5),accentOnDark=ensureContrastColor(theme.accentColor,'#172339',4.5);
 const meetingPrimary=ensureContrastColor(theme.primaryColor,'#2b2940',4.5),meetingSecondary=ensureContrastColor(theme.secondaryColor,'#2b2940',4.5),meetingAccent=ensureContrastColor(theme.accentColor,'#2b2940',4.5);
 return {
  '--brand':variant.primaryLink,'--brand-contrast':textOn(variant.primaryLink),'--brand-soft':variant.soft,
  '--brand-secondary':variant.secondaryLink,'--brand-secondary-contrast':variant.secondaryLinkText,
  '--brand-accent':variant.accentLink,'--brand-accent-contrast':variant.accentLinkText,
  '--brand-on-dark':primaryOnDark,'--brand-on-dark-contrast':textOn(primaryOnDark),
  '--brand-accent-on-dark':accentOnDark,'--brand-focus-on-dark':ensureContrastColor(variant.focus,'#172339',3),
  '--brand-hover':variant.hoverBackground,'--brand-hover-contrast':variant.hoverText,'--brand-focus':variant.focus,
  '--brand-nav-active':navActive,'--brand-nav-active-contrast':textOn(navActive),
  '--navy':sidebarBackground,'--sidebar-text':ensureContrastColor('#b2bed4',sidebarBackground,4.5),
  '--sidebar-muted':ensureContrastColor('#8e9dbb',sidebarBackground,4.5),
  '--brand-meeting-primary':meetingPrimary,'--brand-meeting-secondary':meetingSecondary,'--brand-meeting-accent':meetingAccent,
  '--brand-meeting-evening-accent':meetingSecondary,'--brand-meeting-tint':mix(meetingAccent,'#172033',.82),
  '--brand-meeting-evening-tint':mix(meetingSecondary,'#172033',.76),'--meeting-accent':meetingAccent
 };
}

export function applyBrandTokens(style,brandingOrColor,mode='light'){
 if(!style)return;
 const tokens=getBrandTokens(brandingOrColor,mode);
 for(const [name,value] of Object.entries(tokens))style.setProperty(name,value);
}

export function validateOrganizationTheme(colors={}){
 for(const key of ['primaryColor','secondaryColor','accentColor'])if(!/^#[0-9a-f]{6}$/i.test(String(colors?.[key]||'')))return `Enter a valid ${key.replace('Color','').toLowerCase()} color in #RRGGBB format.`;
 const theme=createOrganizationTheme(colors);
 for(const mode of ['light','dark']){
  const variant=theme.variants[mode];
  for(const [background,foreground] of [[theme.primaryColor,variant.primaryText],[theme.secondaryColor,variant.secondaryText],[theme.accentColor,variant.accentText],[variant.primaryLink,variant.primaryLinkText],[variant.secondaryLink,variant.secondaryLinkText],[variant.accentLink,variant.accentLinkText]])if(!contrastMeets(contrastRatio(background,foreground),4.5))return 'Choose colors that support accessible text contrast.';
  if(!contrastMeets(contrastRatio(variant.focus,variant.surface),3))return 'The focus indicator does not have enough contrast.';
 }
 return '';
}

export function getThemeContrastReport(colors={}){
 const theme=createOrganizationTheme(colors),report=[];
 for(const mode of ['light','dark']){
  const variant=theme.variants[mode];
  const normalText=Math.min(contrastRatio(theme.primaryColor,variant.primaryText),contrastRatio(theme.secondaryColor,variant.secondaryText),contrastRatio(theme.accentColor,variant.accentText),contrastRatio(variant.primaryLink,variant.primaryLinkText),contrastRatio(variant.secondaryLink,variant.secondaryLinkText),contrastRatio(variant.accentLink,variant.accentLinkText)),focus=contrastRatio(variant.focus,variant.surface);
  report.push({mode,primary:contrastRatio(theme.primaryColor,variant.primaryText),secondary:contrastRatio(theme.secondaryColor,variant.secondaryText),accent:contrastRatio(theme.accentColor,variant.accentText),normalText,passesNormalText:contrastMeets(normalText,4.5),focus,passesFocus:contrastMeets(focus,3)});
 }
 return report;
}

function quantizedKey(red,green,blue){return [red,green,blue].map(value=>Math.round(value/255*31)).join(':');}
function quantizedColor(key){return toHex(key.split(':').map(value=>Number(value)/31*255));}
function pixelSaturation(rgb){return hsl(rgb)[1];}
function colorDistance(first,second){return Math.sqrt(parseHex(first).reduce((sum,value,index)=>sum+(value-parseHex(second)[index])**2,0));}
function derivePaletteColor(primary,hueOffset,saturationScale,lightness){const [hue,saturation,currentLightness]=hsl(parseHex(primary));return fromHsl(hue+hueOffset,Math.min(.86,Math.max(.38,saturation*saturationScale)),Math.min(.68,Math.max(.34,lightness??currentLightness)));}

export function extractLogoPaletteFromPixels(imageData){
 const width=Number(imageData?.width),height=Number(imageData?.height),data=imageData?.data;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||!data||data.length<width*height*4)return {...DEFAULT_BRAND_COLORS,detected:false};
 const step=Math.max(1,Math.ceil(Math.sqrt(width*height/12000))),counts=new Map(),cornerCounts=new Map();
 const addPixel=(index,map)=>{
  const alpha=Number(data[index+3]);if(alpha<56)return;
  const key=quantizedKey(Number(data[index]),Number(data[index+1]),Number(data[index+2]));map.set(key,(map.get(key)||0)+1);
 };
 for(let y=0;y<height;y+=step)for(let x=0;x<width;x+=step)addPixel((y*width+x)*4,counts);
 for(const [x,y] of [[0,0],[width-1,0],[0,height-1],[width-1,height-1]])addPixel((y*width+x)*4,cornerCounts);
 const backgroundKeys=new Set([...cornerCounts].filter(([,count])=>count>=2).map(([key])=>key));
 const candidates=[...counts].map(([key,count])=>({color:quantizedColor(key),count,key})).filter(item=>{
  const rgb=parseHex(item.color),saturation=pixelSaturation(rgb),light=luminance(rgb);
  const chromatic=saturation>=.14&&light>.015&&light<.94,darkNeutral=saturation<.14&&light<=.16;
  return (chromatic||darkNeutral)&&!(backgroundKeys.has(item.key)&&counts.size>1);
 }).sort((first,second)=>second.count*(.45+pixelSaturation(parseHex(second.color)))-first.count*(.45+pixelSaturation(parseHex(first.color))));
 const chromatic=candidates.filter(item=>pixelSaturation(parseHex(item.color))>=.14);
 if(!chromatic.length)return {...DEFAULT_BRAND_COLORS,detected:false};
 const primary=chromatic[0],darkNeutral=candidates.find(item=>pixelSaturation(parseHex(item.color))<.14&&item.count>=Math.max(2,Math.ceil(primary.count*.06)));
 const secondary=darkNeutral||chromatic.find(item=>item!==primary&&colorDistance(item.color,primary.color)>=54);
 const accent=chromatic.find(item=>item!==primary&&item!==secondary&&colorDistance(item.color,primary.color)>=54&&(!secondary||colorDistance(item.color,secondary.color)>=54));
 const primaryColor=primary.color,secondaryColor=secondary?.color||derivePaletteColor(primaryColor,38,.76),accentColor=accent?.color||derivePaletteColor(primaryColor,178,.9,.52);
 return {primaryColor,secondaryColor,accentColor,detected:true};
}

export async function extractLogoPalette(file){
 try{
  if(!file||!/^image\/(png|jpeg|webp)$/i.test(String(file.type||''))||typeof createImageBitmap!=='function'||typeof document==='undefined')return {...DEFAULT_BRAND_COLORS,detected:false};
  const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),edge=128,scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d',{willReadFrequently:true});if(!context){bitmap.close?.();return {...DEFAULT_BRAND_COLORS,detected:false};}
  context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const palette=extractLogoPaletteFromPixels(context.getImageData(0,0,canvas.width,canvas.height));bitmap.close?.();return palette;
 }catch{return {...DEFAULT_BRAND_COLORS,detected:false};}
}

export async function extractLogoPaletteFromDataUrl(dataUrl){
 if(typeof dataUrl!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)||typeof fetch!=='function')return {...DEFAULT_BRAND_COLORS,detected:false};
 try{const blob=await (await fetch(dataUrl)).blob();return extractLogoPalette(blob);}catch{return {...DEFAULT_BRAND_COLORS,detected:false};}
}
