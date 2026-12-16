export function meetingPopupStorageKey(organizationId,userId,date){
 return `teampulse-meeting-popup-${organizationId||''}-${userId||''}-${date||''}`;
}

export function getTodayMeetingCount(meetings){
 return Array.isArray(meetings)?meetings.length:0;
}

export function chooseMeetingPopup(todayMeetings,{dismissed=false,seenMeetingIds=[],seenUrgentIds=[]}={}){
 const meetings=Array.isArray(todayMeetings)?todayMeetings:[];
 const urgent=meetings.find(meeting=>meeting.urgent&&!seenUrgentIds.includes(meeting.id));
 if(urgent)return urgent;
 const fresh=meetings.find(meeting=>!seenMeetingIds.includes(meeting.id));
 if(fresh)return fresh;
 return dismissed?null:meetings[0]||null;
}

export function orderPopupMeetings(meetings){
 return [...(Array.isArray(meetings)?meetings:[])].sort((a,b)=>Number(!!b.urgent)-Number(!!a.urgent)||String(a.time||'').localeCompare(String(b.time||'')));
}
