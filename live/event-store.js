// Uses the existing organizer-only /admin/{docId} rules. No game data is changed.
import {getApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getFirestore,doc,getDoc,setDoc,writeBatch} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
const db=getFirestore(getApp());
export async function loadDeck() {
  const m=await getDoc(doc(db,'admin','eventDeck'));
  if(!m.exists())return null;
  const {parts,length}=m.data();
  if(!Array.isArray(parts)||parts.length>100||parts.some(p=>!/^eventDeck_[a-z0-9_]+$/.test(p)))throw new Error('נתוני המצגת אינם תקינים.');
  const chunks=await Promise.all(parts.map(p=>getDoc(doc(db,'admin',p))));
  if(chunks.some(s=>!s.exists()))throw new Error('חלק מהמצגת חסר. טענו שוב את קובץ הגיבוי.');
  const text=chunks.map(s=>s.data().text).join('');
  if(text.length!==length)throw new Error('המצגת לא נטענה בשלמותה.');
  return JSON.parse(text);
}
export async function saveDeck(deck) {
  const text=JSON.stringify(deck),prefix='eventDeck_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8),parts=[];
  // Keep each document well below 1 MiB and each batch below 10 MiB.
  for(let offset=0;offset<text.length;offset+=350000)parts.push(prefix+'_'+parts.length);
  for(let start=0;start<parts.length;start+=8){
    const batch=writeBatch(db);
    for(let i=start;i<Math.min(parts.length,start+8);i++)batch.set(doc(db,'admin',parts[i]),{text:text.slice(i*350000,(i+1)*350000)});
    await batch.commit();
  }
  // Publish the pointer only after all chunks exist. Previous version remains recoverable.
  await setDoc(doc(db,'admin','eventDeck'),{parts,length:text.length,title:deck.title,updatedAt:Date.now()});
}
