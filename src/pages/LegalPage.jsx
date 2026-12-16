import React from 'react';
import LegalLayout from '../components/LegalLayout.jsx';
import {legalPages} from './legalContent.js';

const paths={terms:'/terms',privacy:'/privacy',refund:'/refund',cookies:'/cookies',acceptableUse:'/acceptable-use'};
export default function LegalPage({type='terms'}){
 const page=legalPages[type]||legalPages.terms;
 return <LegalLayout path={paths[type]||paths.terms} title={page.title} lastUpdated="[Effective date]">
  {page.sections.map(([heading,paragraphs])=><section key={heading}><h2>{heading}</h2>{paragraphs.map((paragraph,index)=><p key={index}>{paragraph}</p>)}</section>)}
 </LegalLayout>;
}
