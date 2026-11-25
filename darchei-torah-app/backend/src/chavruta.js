'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, timingSafeEqual } = require('node:crypto');
const waits = [120000, 300000, 300000];
function mountChavruta(app, verify, env = process.env, now = Date.now, send = fetch) {
  if (env.CHAVRUTA_ENABLED !== 'true') return;
  const { CHAVRUTA_STATE_FILE: file, CHAVRUTA_BASE_URL: base, CHAVRUTA_FROM: from,
    CHAVRUTA_PARTNER: partner, CHAVRUTA_OWNER_PIN: ownerPin,
    CHAVRUTA_PARTNER_PIN: partnerPin, SIGNALWIRE_SPACE: space, SIGNALWIRE_PROJECT_ID: project,
    SIGNALWIRE_API_TOKEN: token, SIGNALWIRE_SIGNING_KEY: key } = env;
  const number = s => /^\+[1-9]\d{7,14}$/.test(s || '');
  const slots = (env.CHAVRUTA_TIMES || '').split(',').map(s => s.trim());
  const time = /^(?:[1-9]|1[0-2]):[0-5]\d (?:AM|PM)$/i;
  const invalid = [];
  const pin = value => /^\d{6,12}$/.test(value || '');
  if (!path.isAbsolute(file || '')) invalid.push('CHAVRUTA_STATE_FILE');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(base || '')) invalid.push('CHAVRUTA_BASE_URL');
  if (!number(from)) invalid.push('CHAVRUTA_FROM');
  if (!number(partner) || from === partner) invalid.push('CHAVRUTA_PARTNER');
  if (!pin(ownerPin)) invalid.push('CHAVRUTA_OWNER_PIN');
  if (!pin(partnerPin) || ownerPin === partnerPin) invalid.push('CHAVRUTA_PARTNER_PIN');
  if (!/^[a-z0-9-]+\.signalwire\.com$/i.test(space || '')) invalid.push('SIGNALWIRE_SPACE');
  if (!/^[a-f0-9-]{36}$/i.test(project || '')) invalid.push('SIGNALWIRE_PROJECT_ID');
  if (!token?.trim()) invalid.push('SIGNALWIRE_API_TOKEN');
  if (!key?.trim()) invalid.push('SIGNALWIRE_SIGNING_KEY');
  if (slots.length !== 3 || !slots.every(s => time.test(s))) invalid.push('CHAVRUTA_TIMES');
  if (invalid.length) {
    console.error('Chavruta disabled. Check settings: ' + invalid.join(', '));
    return;
  }
  const prefix = base + '/api/chavruta/';
  let state;
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  function save(next) {
    const tmp = file + '.' + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
    state = next;
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const say = s => '<Say voice="Polly.Joey" language="en-US">' + esc(s) + '</Say>';
  const gather = (route, prompt, digits) => '<Gather action="' + esc(prefix + route) +
    '" method="POST" ' + (digits ? 'numDigits="' + digits + '"' : 'finishOnKey="#"') + '>' + say(prompt) + '</Gather>';
  const callUrl = 'https://'+space+'/api/laml/2010-04-01/Accounts/'+project+'/Calls';
  const headers = {Authorization:'Basic '+Buffer.from(project+':'+token).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'};
  const choices = slots.map((s,i) => 'Press '+(i+1)+' for '+s+'.').join(' ') + ' Press 4 to suggest another time, or 9 if you cannot learn today.';
  const menu = gather('owner', 'Press 1 to request a time. Press 2 to hear the answer. Press 3 to cancel.', 1);
  const sessions = new Map();
  const failures = new Map();
  function route(name, fn) {
    app.post('/api/chavruta/'+name, (req,res) => {
      if (!verify({signature:req.get('x-signalwire-signature') || req.get('x-twilio-signature'),
        signingKey:key, url:base+req.originalUrl, params:req.body || {}})) return res.sendStatus(403);
      const out = fn(req.body || {},req.query || {});
      if (out === null) return res.sendStatus(204);
      res.type('text/xml').send('<Response>'+out+'<Hangup/></Response>');
    });
  }
  const active = () => state?.status === 'pending';
  route('pin', b => {
    if (!b.CallSid) return say('Access denied.');
    const entered = Buffer.from(String(b.Digits || ''));
    const matches = pin => {
      const expected = Buffer.from(pin);
      return entered.length === expected.length && timingSafeEqual(entered, expected);
    };
    const role = matches(ownerPin) ? 'owner' : matches(partnerPin) ? 'partner' : null;
    const count = failures.get('shared');
    if (count?.until > now() && count.n >= 8) return say('Try again in fifteen minutes.');
    if (!role) {
      failures.set('shared',{n:(count?.until > now() ? count.n : 0)+1,until:count?.until > now() ? count.until : now()+900000});
      if ((failures.get('shared')?.n || 0) >= 8) return say('Too many incorrect attempts. Please try again in fifteen minutes.');
      return gather('pin', 'That PIN did not match. Try again, then press pound.');
    }
    const session = { role, from:b.From, expires:now()+300000 };
    sessions.set(b.CallSid,session);
    return role === 'owner' ? menu : active() ? (session.id=state.id,gather('response',choices,1)) : say('No pending request.');
  });
  function session(b, role) {
    const s = sessions.get(b.CallSid);
    return s?.role === role && s.from === b.From && s.expires > now() ? s : null;
  }
  route('owner', b => {
    if (!session(b,'owner')) return say('Please call back and press star at the main menu, then enter your PIN followed by pound.');
    if (b.Digits === '1') {
      if (active() || state?.status === 'uncertain') return say('Cancel the existing request before trying again.')+menu;
      save({id:randomUUID(),status:'pending',attempt:0,due:now()});
      return say('Request started.')+menu;
    }
    if (b.Digits === '3' && (active() || state?.status === 'uncertain')) { save({...state,status:'cancelled',due:null}); return say('Cancelled.')+menu; }
    if (b.Digits === '2') return say(!state ? 'No request yet.' : state.answer || ({
      pending:'No answer yet. Attempts made: '+state.attempt+'.',cancelled:'Request cancelled.',
      exhausted:'No response after four attempts.',uncertain:'Call delivery could not be verified. Cancel before starting a new request.',
      answered:'Your partner picked up without selecting a time.'
    }[state.status]))+menu;
    return menu;
  });
  function matching(q) { return active() && q.id === state.id && q.attempt === String(state.attempt); }
  const action = () => 'response?id='+state.id+'&attempt='+state.attempt;
  route('answer', (b,q) => {
    if (!matching(q)) return say('This request is no longer active.');
    return gather(action(),'Hi, this is Aharon Bakhshi. What time works for you? '+choices,1);
  });
  route('voicemail', (_b,q) => matching(q) && state.machine
    ? say('Hi, this is Aharon Bakhshi calling to find a time to learn. Please call '+from.slice(1).split('').join(' ')+' and enter your PIN.') : '');
  route('amd', (b,q) => {
    if (!matching(q) || state.due !== null || state.machine ||
        !String(b.AnsweredBy || '').startsWith('machine_end_') ||
        !/^[a-zA-Z0-9-]{16,64}$/.test(b.CallSid || '')) return null;
    save({...state,machine:true});
    send(callUrl+'/'+b.CallSid,{
      method:'POST',headers,signal:AbortSignal.timeout(12000),
      body:new URLSearchParams({Url:prefix+'voicemail?id='+q.id+'&attempt='+q.attempt,Method:'POST'})
    }).then(result => { if (!result.ok) console.error('Chavruta voicemail redirect rejected'); })
      .catch(() => console.error('Chavruta voicemail redirect failed'));
    return null;
  });
  route('response',(b,q) => {
    if (!matching(q) && !(active() && session(b,'partner')?.id === state.id)) return say('This request is no longer active.');
    if (b.Digits === '4') return customPrompt(q);
    const answer = /^[123]$/.test(b.Digits) ? 'Your partner selected '+slots[Number(b.Digits)-1]+'.' :
      b.Digits === '9' ? 'Your partner cannot learn today.' : null;
    if (!answer) return say('No selection saved.');
    save({...state,status:'complete',answer,due:null});
    return say('Your response was saved.');
  });
  function nextRoute(name,q) { return matching(q) ? name+'?id='+q.id+'&attempt='+q.attempt : name; }
  function customPrompt(q) {
    return gather(nextRoute('custom',q),'Enter a time, then press pound. For eight thirty two, enter eight three two, then pound.');
  }
  route('custom',(b,q) => {
    if (!matching(q) && !(active() && session(b,'partner')?.id === state.id)) return say('This request is no longer active.');
    const match = /^(1[0-2]|[1-9])([0-5][0-9])$/.exec(String(b.Digits || ''));
    if (!match) return say('That time did not match the format.')+customPrompt(q);
    return gather(nextRoute('period',q)+(matching(q) ? '&' : '?')+'time='+match[0],
      'Press 1 for A M or 2 for P M.',1);
  });
  route('period',(b,q) => {
    if (!matching(q) && !(active() && session(b,'partner')?.id === state.id)) return say('This request is no longer active.');
    const match = /^(1[0-2]|[1-9])([0-5][0-9])$/.exec(String(q.time || ''));
    if (!match || !['1','2'].includes(b.Digits)) return customPrompt(q);
    const time = match[1]+':'+match[2]+(b.Digits === '1' ? ' AM' : ' PM');
    save({...state,status:'complete',answer:'Your partner suggested '+time+'.',due:null});
    return say('Your suggested time is '+time+'.');
  });
  route('status',(b,q) => {
    if (!matching(q) || state.due !== null) return null;
    const missed = ['no-answer','busy'].includes(b.CallStatus) ||
      (b.CallStatus === 'completed' && state.machine);
    if (missed && state.attempt <= waits.length) save({...state,due:now()+waits[state.attempt-1]});
    else if (missed) save({...state,status:'exhausted'});
    else if (b.CallStatus === 'completed') save({...state,status:'answered'});
    else if (['failed','canceled'].includes(b.CallStatus)) save({...state,status:'uncertain'});
    return null;
  });
  let running = false;
  async function tick() {
    for (const [id,s] of sessions) if (s.expires <= now()) sessions.delete(id);
    if (running || !active()) return;
    if (state.due === null && state.claimedAt + 180000 <= now()) save({...state,status:'uncertain'});
    if (!active() || state.due === null || state.due > now()) return;
    running = true;
    try {
      const claim = {...state,attempt:state.attempt+1,due:null,claimedAt:now(),machine:false};
      save(claim);
      const q = '?id='+claim.id+'&attempt='+claim.attempt;
      try {
        const result = await send(callUrl, {
          method:'POST',signal:AbortSignal.timeout(12000),
          headers,
          body:new URLSearchParams({From:from,To:partner,Url:prefix+'answer'+q,StatusCallback:prefix+'status'+q,
            StatusCallbackEvent:'completed',AsyncAmd:'true',AsyncAmdStatusCallback:prefix+'amd'+q,MachineDetection:'DetectMessageEnd',MachineDetectionTimeout:'45',MachineDetectionSilenceTimeout:'2500',
            MachineDetectionSpeechEndThreshold:'800',Timeout:'45'})
        });
        if (!result.ok) throw Error('Provider rejected call');
      } catch {
        if (state.id === claim.id && active() && state.due === null) save({...state,status:'uncertain'});
      }
    } finally { running = false; }
  }
  return {pinPrompt: () => '<Response>'+gather('pin','Enter your PIN, then press pound.')+'<Hangup/></Response>',tick,start() { setInterval(() => tick().catch(() => console.error('Chavruta worker failed')),1000).unref(); }};
}
module.exports = { mountChavruta };
