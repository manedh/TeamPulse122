import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chooseMeetingPopup,getTodayMeetingCount,meetingPopupStorageKey,orderPopupMeetings} from '../src/utils/meetingSchedule.js';

const morning={id:'morning',time:'09:00',urgent:false};
const evening={id:'evening',time:'18:00',urgent:false};
const urgent={id:'urgent',time:'15:00',urgent:true};

test('today meeting count covers none, one, and morning plus evening',()=>{
 assert.equal(getTodayMeetingCount([]),0);
 assert.equal(getTodayMeetingCount([morning]),1);
 assert.equal(getTodayMeetingCount([morning,evening]),2);
});

test('popup is shown once per day, then only for a new or unseen urgent meeting',()=>{
 assert.equal(chooseMeetingPopup([]),null);
 assert.equal(chooseMeetingPopup([morning],{dismissed:true,seenMeetingIds:['morning']}),null);
 assert.equal(chooseMeetingPopup([morning,evening],{dismissed:true,seenMeetingIds:['morning']}).id,'evening');
 assert.equal(chooseMeetingPopup([morning,urgent],{dismissed:true,seenMeetingIds:['morning','urgent']}).id,'urgent','urgent meetings can resurface until their urgent popup has been shown');
 assert.equal(chooseMeetingPopup([morning,urgent],{dismissed:true,seenMeetingIds:['morning','urgent'],seenUrgentIds:['urgent']}),null);
 assert.deepEqual(orderPopupMeetings([evening,urgent,morning]).map(meeting=>meeting.id),['urgent','morning','evening']);
});

test('meeting popup storage is isolated by organization, user, and India date',()=>{
 const first=meetingPopupStorageKey('org-one','user-one','2026-12-15');
 assert.notEqual(first,meetingPopupStorageKey('org-two','user-one','2026-12-15'));
 assert.notEqual(first,meetingPopupStorageKey('org-one','user-two','2026-12-15'));
 assert.notEqual(first,meetingPopupStorageKey('org-one','user-one','2026-12-16'));
});
