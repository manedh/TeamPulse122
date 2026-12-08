export const maxOrganizationLogoBytes=1024*1024;
const allowedLogoTypes=new Set(['image/png','image/jpeg','image/webp']);
const allowedLogoExtensions=new Set(['png','jpg','jpeg','webp']);
export async function validateOrganizationLogo(file){
 if(!file)return 'Choose a PNG, JPG, or WebP logo.';
 const extension=String(file.name||'').split('.').pop().toLowerCase();
 if(!allowedLogoTypes.has(file.type)||!allowedLogoExtensions.has(extension)){
  return 'Choose a PNG, JPG, or WebP logo. SVG files are not supported.';
 }
 if(file.size>maxOrganizationLogoBytes)return 'The logo must be 1 MB or smaller.';
 if(typeof file.slice==='function'){
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const png=[137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value);
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const webp=String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
  if(!(png||jpeg||webp))return 'The selected file is not a valid PNG, JPG, or WebP image. SVG files are not supported.';
  if(file.type==='image/png'&&!png||file.type==='image/jpeg'&&!jpeg||file.type==='image/webp'&&!webp){
   return 'The selected file content does not match its image type.';
  }
 }
 return '';
}
export function validateOrganizationRegistration(values){
 const errors={};
 if(String(values.name||'').trim().length<2)errors.name='Enter a company name with at least 2 characters.';
 if(!String(values.industry||'').trim())errors.industry='Select an industry.';
 if(!String(values.size||'').trim())errors.size='Select a company size.';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(values.email||'').trim()))errors.email='Enter a valid company email.';
 if(String(values.address||'').trim().length<2)errors.address='Enter your company address.';
 if(values.phone&&!/^[+0-9 ()-]{7,25}$/.test(String(values.phone).trim()))errors.phone='Enter a valid phone number.';
 if(!String(values.country||'').trim())errors.country='Select a country.';
 if(!String(values.timezone||'').trim())errors.timezone='Select a timezone.';
 if(String(values.adminName||'').trim().length<2)errors.adminName='Enter the admin full name.';
 if(String(values.adminDesignation||'').trim().length<2)errors.adminDesignation='Enter the admin designation.';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(values.adminEmail||'').trim()))errors.adminEmail='Enter a valid admin email.';
 const password=String(values.password||'');
 if(password.length<12)errors.password='Password must contain at least 12 characters.';
 else if(new TextEncoder().encode(password).length>72)errors.password='Password must be no more than 72 UTF-8 bytes.';
 if(password!==String(values.confirmPassword||''))errors.confirmPassword='Passwords do not match.';
 if(!values.termsAccepted)errors.termsAccepted='Accept the Terms and Privacy Policy to continue.';
 return errors;
}
