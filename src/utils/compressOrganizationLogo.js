import {validateOrganizationLogo} from './organizationValidation.js';

export async function compressOrganizationLogo(file){
 const validation=await validateOrganizationLogo(file);if(validation)throw new Error(validation);
 const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),context=canvas.getContext('2d');let result=null;
 try{
  for(const edge of [384,320,256,192]){
   const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   for(const quality of [.72,.58,.44]){result=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));if(!result)result=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(result&&result.size<=9000)break;}
   if(result&&result.size<=9000)break;
  }
 }finally{bitmap.close?.();}
 if(!result||result.size>9000)throw new Error('This logo cannot be compressed enough for the 32 KB request limit. Remove it and continue without a logo.');
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('Could not read image.'));reader.onload=()=>resolve(String(reader.result||''));reader.readAsDataURL(result);});
}
