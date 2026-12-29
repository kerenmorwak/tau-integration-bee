// Presentation navigation retains the original deck's links and reserve pool.
export const MAIN = ['cover','thanks','structure','rules','group_a','a_q1','a_q2','a_q3','group_b','b_q1','b_q2','b_q3','group_c','c_q1','c_q2','c_q3','audience','semi_intro','semi_q1','duel_intro','duel_q1','duel_q2','duel_q3','awards'];
// Keep earlier private deck files usable with the updated event order.
export function continuationTarget(page, target) {
  if ((page==='c_q3'||page==='tie_menu_c'||/^tie_c_[1-4]$/.test(page)) && target==='semi_intro') return 'audience';
  if ((page==='semi_q1'||page==='tie_menu_semi'||/^tie_semi_[1-4]$/.test(page)) && target==='audience') return 'duel_intro';
  if (page==='audience'&&target==='duel_intro') return 'semi_intro';
  return target;
}
export const RESERVES = [5,4,6,10];
export const isMenu = k => k.startsWith('tie_menu_');
export const isReserve = k => k.startsWith('tie_') && !isMenu(k);
export const secondsFor = k => /^(?:[abc]_q[123]|semi_q1|duel_q[123]|tie_(?:a|b|c|semi|duel)_[1-4])$/.test(k) ? (/^(?:tie_)?(?:semi|duel)_/.test(k) ? 300 : 180) : 0;
export function validateDeck(d) {
  if (d?.format !== 'tau-event-deck-v1' || !d.slides || !d.rosters) throw new Error('קובץ המצגת אינו בפורמט המתאים.');
  const keys = Object.keys(d.slides);
  if (keys.length !== 49 || MAIN.some(k => !d.slides[k])) throw new Error('חסרות שקופיות במצגת.');
  for (const [k,s] of Object.entries(d.slides)) {
    if (!MAIN.includes(k) && !/^tie_(?:menu_(?:a|b|c|semi|duel)|(?:a|b|c|semi|duel)_[1-4])$/.test(k)) throw new Error('מזהה שקופית לא מוכר.');
    if (typeof s.title !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s.src) || !Array.isArray(s.links)) throw new Error('שקופית לא תקינה.');
    for (const l of s.links) if (!Array.isArray(l.rect) || l.rect.length !== 4 || !l.rect.every(Number.isFinite) || (l.target && !d.slides[l.target])) throw new Error('קישור פנימי לא תקין.');
  }
  for (const g of ['group_a','group_b','group_c']) if (d.rosters[g]?.length !== 3 || d.rosters[g].some(n => typeof n !== 'string' || n.length > 60)) throw new Error('חלוקת משתתפים לא תקינה.');
  return d;
}
export class DeckRun {
  constructor(slides, saved = {}) {
    this.slides = slides;
    this.page = Object.hasOwn(slides, saved.page) ? saved.page : 'cover';
    this.used = new Set((saved.used || []).filter(n => RESERVES.includes(n)));
    this.ready = secondsFor(this.page)>0 && saved.ready!==false;
  }
  snapshot() { return { page:this.page, used:[...this.used], ready:this.ready }; }
  go(k) { if (Object.hasOwn(this.slides,k)) {this.page=k;this.ready=secondsFor(k)>0;} return this.page; }
  next() {
    if(this.ready){
      this.ready=false;
      if(isReserve(this.page))this.used.add(RESERVES[Number(this.page.split('_').pop())-1]);
      return this.page;
    }
    const i=MAIN.indexOf(this.page);
    return this.go(i>=0 ? MAIN[Math.min(i+1,MAIN.length-1)] : continuationTarget(this.page,this.slides[this.page].links.find(l=>MAIN.includes(l.target))?.target));
  }
  previous() {
    if(secondsFor(this.page)&&!this.ready){this.ready=true;return this.page;}
    if(isReserve(this.page)) return this.go(this.slides[this.page].links.find(l=>isMenu(l.target||''))?.target);
    if(isMenu(this.page)) return this.go(MAIN.find(k=>this.slides[k].links.some(l=>l.target===this.page)));
    return this.go(MAIN[Math.max(0,MAIN.indexOf(this.page)-1)]);
  }
  pick(link) {
    const n=Number(link.label.split(' ').pop());
    if(!isMenu(this.page)||!RESERVES.includes(n)||this.used.has(n)||!this.slides[this.page].links.some(l=>l.target===link.target)) return false;
    this.go(link.target); return true;
  }
}
// A deadline, not a decrementing interval: throttled frames do not lengthen a round.
export class SlideClock {
  constructor(now=()=>performance.now()) {this.now=now;this.remaining=0;this.running=false;this.deadline=0;}
  start(seconds) {this.remaining=seconds*1000;this.deadline=this.now()+this.remaining;this.running=seconds>0;}
  read() {if(this.running){this.remaining=Math.max(0,this.deadline-this.now());if(!this.remaining)this.running=false;}return Math.ceil(this.remaining/1000);}
  pause() {this.read();const was=this.running;this.running=false;return was;}
  resume() {if(this.remaining>0){this.deadline=this.now()+this.remaining;this.running=true;}}
  toggle() {this.running?this.pause():this.resume();}
}
