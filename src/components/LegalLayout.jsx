import React,{useState} from 'react';
import PreferencesControls from './PreferencesControls.jsx';
import '../styles/legal.css';

const groups=[
 {id:'terms',label:'Terms',items:[['Terms of Service','/terms']]},
 {id:'privacy',label:'Privacy',items:[['Privacy Policy','/privacy']]},
 {id:'policies',label:'Policies',items:[['Refund Policy','/refund'],['Cookie Policy','/cookies'],['Acceptable Use Policy','/acceptable-use']]}
];
export default function LegalLayout({path,title,lastUpdated='[Effective date]',children}){
 const currentGroup=groups.find(group=>group.items.some(([,href])=>href===path))?.id||'terms';
 const [openGroup,setOpenGroup]=useState(currentGroup);
 return <div className="legal-page">
  <header className="legal-header"><a className="legal-brand" href="/" aria-label="TeamPulse home"><span>T</span>TeamPulse</a><PreferencesControls/></header>
  <div className="legal-center">
   <aside className="legal-sidebar" aria-label="Legal center navigation">
    <p className="legal-sidebar-label">LEGAL CENTER</p>
    {groups.map(group=>{const open=openGroup===group.id;return <section className="legal-nav-group" key={group.id}>
     <button type="button" className="legal-nav-toggle" aria-expanded={open} aria-controls={'legal-links-'+group.id} onClick={()=>setOpenGroup(open?'':group.id)}><span>{group.label}</span><span className="legal-chevron" aria-hidden="true">{open?'-':'+'}</span></button>
     {open&&<nav id={'legal-links-'+group.id} className="legal-nav-links">{group.items.map(([label,href])=><a key={href} href={href} className={path===href?'active':''} aria-current={path===href?'page':undefined}>{label}</a>)}</nav>}
    </section>;})}
   </aside>
   <article className="legal-document">
    <div className="legal-document-top"><a className="legal-back" href="/">&lt;- Back to TeamPulse</a><p className="legal-updated">Last updated on: <time>{lastUpdated}</time></p></div>
    <p className="legal-eyebrow">TEAMPULSE · COMPANY INFORMATION</p><h1>{title}</h1>
    <div className="legal-meta"><span>Company: [Company name]</span><span>Effective date: [Effective date]</span></div>
    <p className="legal-draft-note">Draft - to be reviewed by legal before publishing.</p>
    <div className="legal-sections">{children}</div>
    <footer className="legal-footer"><span>Copyright {new Date().getFullYear()} TeamPulse</span><nav aria-label="Legal pages"><a href="/terms">Terms</a><a href="/privacy">Privacy Policy</a></nav></footer>
   </article>
  </div>
 </div>;
}
