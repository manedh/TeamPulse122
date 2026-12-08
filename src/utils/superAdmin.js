const statusTransitions={
 Pending:['Active','Rejected'],
 Active:['Suspended'],
 Suspended:['Active'],
 Rejected:[]
};

export function getSuperAdminAllowedStatuses(status){
 return statusTransitions[status]||[];
}

export function validateSuperAdminStatusChange(currentStatus,nextStatus,reason=''){
 if(!Object.prototype.hasOwnProperty.call(statusTransitions,currentStatus)||!statusTransitions[currentStatus].includes(nextStatus)){
  return `Cannot change organization status from ${currentStatus} to ${nextStatus}.`;
 }
 if(['Rejected','Suspended'].includes(nextStatus)&&String(reason).trim().length<10){
  return 'Enter a reason of at least 10 characters.';
 }
 return '';
}

export function sanitizeAuditCsvCell(value){
 const text=String(value??'');
 const safe=/^[\s]*[=+\-@]/.test(text)?`'${text}`:text;
 return `"${safe.replace(/"/g,'""')}"`;
}

export function serializePlatformAuditCsv(rows){
 const columns=['Actor','Action','Target organization','Reason','Time'];
 return [columns,...rows.map(row=>[row.actor,row.action,row.target,row.reason,row.time])]
  .map(row=>row.map(sanitizeAuditCsvCell).join(',')).join('\r\n');
}
