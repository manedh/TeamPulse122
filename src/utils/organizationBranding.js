const clamp=value=>Math.max(0,Math.min(255,Math.round(value)));
const parseHex=value=>{
 const hex=String(value||'').trim().replace(/^#/,'');
 if(!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex))return null;
 const expanded=hex.length===3?hex.split('').map(char=>char+char).join(''):hex;
 return [0,2,4].map(index=>parseInt(expanded.slice(index,index+2),16));
};
const toHex=([red,green,blue])=>`#${[red,green,blue].map(value=>clamp(value).toString(16).padStart(2,'0')).join('')}`;
const luminance=rgb=>{
 const channels=rgb.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
 return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
};
export const contrastRatio=(first,second)=>{
 const a=parseHex(first),b=parseHex(second);
 if(!a||!b)return 0;
 const [lighter,darker]=[luminance(a),luminance(b)].sort((left,right)=>right-left);
 return (lighter+.05)/(darker+.05);
};
export function getBrandTokens(brandColor='#e6007e',theme='light'){
 const rgb=parseHex(brandColor)||parseHex('#e6007e');
 const brand=toHex(rgb);
 const contrast=contrastRatio(brand,'#ffffff')>=4.5?'#ffffff':'#111827';
 const soft=theme==='dark'
  ?toHex(rgb.map(channel=>channel*.26+18))
  :toHex(rgb.map(channel=>channel*.12+255*.88));
 return {'--brand':brand,'--brand-contrast':contrast,'--brand-soft':soft};
}
export function applyBrandTokens(style,brandColor,theme='light'){
 const tokens=getBrandTokens(brandColor,theme);
 for(const [name,value] of Object.entries(tokens)){
  if(name==='--brand'&&!parseHex(brandColor)){style.removeProperty(name);continue;}
  style.setProperty(name,value);
 }
}
