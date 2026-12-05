import React,{createContext,useCallback,useContext,useEffect,useMemo,useState} from 'react';
import {usePreferences} from './PreferencesProvider.jsx';
import {
 getOrganization,getOrganizationSession,listOrganizations,registerOrganization as register,
 setActiveOrganization,setOrganizationStatus as changeStatus,updateOrganization as update
} from '../data/organizationApi.js';
import {getBrandTokens} from '../utils/organizationBranding.js';

const neutralOrganization={id:'teampulse-default',name:'TeamPulse',logo:'',brandColor:'#2563a6',status:'Active',plan:'Demo'};
const unavailable=async()=>{throw new Error('Organization provider is unavailable.');};
const OrganizationContext=createContext({
 organization:neutralOrganization,organizations:[],loading:false,selectOrganization:unavailable,
 registerOrganization:unavailable,updateOrganization:unavailable,setOrganizationStatus:unavailable,
 refresh:unavailable,superAdminPreview:false,setSuperAdminPreview:()=>{}
});
export function useOrganization(){
 return useContext(OrganizationContext);
}
export default function OrganizationProvider({children}){
 const {theme}=usePreferences();
 const [organizations,setOrganizations]=useState([]);
 const [organization,setOrganization]=useState(neutralOrganization);
 const [loading,setLoading]=useState(true);
 const [superAdminPreview,setSuperAdminPreview]=useState(false);
 const refresh=useCallback(async()=>{
  setLoading(true);
  try{
   const items=await listOrganizations();
   setOrganizations(items);
   const selectedId=getOrganizationSession()?.activeOrganizationId;
   const selected=items.find(item=>item.id===selectedId)||items.find(item=>item.id==='teampulse-default');
   setOrganization(selected||neutralOrganization);
  }finally{setLoading(false);}
 },[]);
 useEffect(()=>{refresh().catch(error=>console.error('Unable to load demo organizations.',error));},[refresh]);
 useEffect(()=>{
  const tokens=getBrandTokens(organization.brandColor,theme);
  for(const [name,value] of Object.entries(tokens))document.documentElement.style.setProperty(name,value);
  document.documentElement.dataset.brandTheme=theme;
 },[organization.brandColor,theme]);
 const selectOrganization=useCallback(async id=>{
  const session=await setActiveOrganization(id);
  const selected=await getOrganization(id);
  setOrganization(selected);
  return session;
 },[]);
 const registerOrganization=useCallback(async details=>{
  const result=await register(details);
  await refresh();
  return result;
 },[refresh]);
 const updateOrganization=useCallback(async(id,changes)=>{
  const result=await update(id,changes);
  setOrganizations(items=>items.some(item=>item.id===id)?items.map(item=>item.id===id?result:item):[result,...items]);
  if(organization.id===id)setOrganization(result);
  return result;
 },[organization.id]);
 const setStatus=useCallback(async(id,status,reason)=>{
  const result=await changeStatus(id,status,reason);
  setOrganizations(items=>items.map(item=>item.id===id?result:item));
  if(organization.id===id)setOrganization(result);
  return result;
 },[organization.id]);
 const value=useMemo(()=>({
  organization,organizations,loading,selectOrganization,registerOrganization,
  updateOrganization,setOrganizationStatus:setStatus,refresh,
  superAdminPreview,setSuperAdminPreview
 }),[organization,organizations,loading,selectOrganization,registerOrganization,updateOrganization,setStatus,refresh,superAdminPreview]);
 return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>;
}
