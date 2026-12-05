import React from 'react';
import {usePreferences} from './PreferencesProvider.jsx';
export default function DemoBadge(){
 const {t}=usePreferences();
 return <span className="demo-badge" aria-label={t('Mock data')}>{t('Demo data')}</span>;
}
