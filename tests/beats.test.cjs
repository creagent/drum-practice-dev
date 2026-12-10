const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),ctx=vm.createContext({TextEncoder});
for(const file of ['melodies.js','beats.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1],ctx);
const patterns=JSON.parse(vm.runInContext('JSON.stringify(BEAT_PATTERNS)',ctx)),plain=x=>JSON.parse(JSON.stringify(x));
let seed=9182;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const settings={bpm:93,metronome:true,volume:60,sounds:ctx.normalizeSoundSettings()};
let generated=0,rejected=0;
function verify(ex){
  const n=ex.subdivision*4,flat=ex.strokes.flat(),base=[];let hand=ex.startingHand;
  for(const id of ex.blocks){const p=patterns.find(p=>p.id===(id==="quiet"?"stroke":id));for(let i=0;i<p.hands.length;i++)base.push({hand:hand==='R'?p.hands[i]:p.hands[i]==='R'?'L':'R',accent:id!=="quiet"&&p.accents.includes(i)});hand=base.at(-1).hand==='R'?'L':'R';}
  assert.equal(hand,ex.startingHand);assert.equal(base.length,ex.bars*n);
  flat.forEach((e,i)=>{assert.equal(e.hand,base[(i+ex.phase)%base.length].hand);assert.equal(e.accented,base[(i+ex.phase)%base.length].accent);assert.equal(e.ticks,120/ex.subdivision);assert.equal(e.time,i%n*120/ex.subdivision);
    if(e.hand==='R'&&e.instrument==='snare')assert.ok(e.accented?ex.rules.rightAccentSnare:ex.rules.rightGhostSnare);
    if(e.hand==='L'&&e.instrument==='hat')assert.ok(ex.rules.leftHat);
    if(i%n===ex.subdivision||i%n===3*ex.subdivision){assert.equal(e.accented,true);assert.equal(e.instrument,'snare');}
  });
  ex.measures.forEach((bar,b)=>{assert.equal(bar.reduce((sum,e)=>sum+e.ticks,0),480);assert.deepEqual(Array.from(bar.filter(e=>!e.rest),e=>e.time),Array.from(ex.strokes[b].filter(e=>e.accented),e=>e.time),'Upper melody preserves every accent and never invents attacks');});
  for(const bpm of [40,93,240]){
    const plan=ctx.makePlaybackPlan(ex,bpm,true),q=60/bpm;
    assert.equal(plan.loop,true);assert.equal(plan.duration,ex.bars*4*q);assert.equal(plan.positions.length,flat.length);
    flat.forEach((e,i)=>{const at=i*q/ex.subdivision,events=plan.sounds.filter(s=>Math.abs(s.at-at)<1e-8&&!['click','accent'].includes(s.kind)).map(s=>s.kind);
      assert.deepEqual(Array.from(events),e.instrument==='snare'?[e.accented?'drum':'softDrum']:e.accented?['hat','kick']:['softHat']);
      assert.equal(plan.positions[i].stroke,i%n);assert.ok(Math.abs(plan.positions[i].at-at)<1e-8);
    });
    for(let b=0;b<ex.bars;b++)for(const beat of [1,3])assert.ok(plan.sounds.some(s=>s.kind==='drum'&&Math.abs(s.at-(b*4+beat)*q)<1e-8));
  }
  const text=ctx.serializeExerciseFile(ex,settings),restored=ctx.parseExerciseFile(text);assert.equal(JSON.parse(text).version,3);assert.deepEqual(plain(restored.exercise),plain(ex));
}
for(let mask=1;mask<2**patterns.length;mask++)for(const subdivision of [3,4,6,8])for(let flags=0;flags<8;flags++)for(const bars of [1,2,4]){
  const selected=patterns.filter((_,i)=>mask&(1<<i)).map(p=>p.id),rules={snareOnly24:false,kickEvery:0,rightGhostSnare:!!(flags&1),rightAccentSnare:!!(flags&2),leftHat:!!(flags&4)};
  let ex;try{ex=ctx.makeBeatExercise(bars,subdivision,selected,rules,rng);}catch(e){assert.match(e.message,/не собрать бит/);rejected++;continue;}
  assert.ok(ex.blocks.every(id=>selected.includes(id==="quiet"?"stroke":id)));verify(ex);generated++;
}
// Singles must open up off-grid accents with the default hand rules.
const defaults={snareOnly24:false,kickEvery:0,rightGhostSnare:false,rightAccentSnare:false,leftHat:false};
const rhythms=new Set();
for(let i=0;i<50;i++){
  const beat=ctx.makeBeatExercise(4,4,patterns.map(p=>p.id),defaults,rng);
  for(const bar of beat.strokes)rhythms.add(bar.map(e=>e.accented?e.hand:'.').join(''));
}
assert.ok(rhythms.size>10);
assert.ok([...rhythms].some(row=>[...row].some((h,i)=>i%2&&h!=='.')));
const singles=ctx.makeBeatExercise(64,8,['stroke'],defaults,rng);
assert.equal(singles.blocks.length,2048);
assert.ok(singles.strokes.flat().every((e,i)=>e.hand===(i%2?'R':'L')));
assert.deepEqual(plain(ctx.parseExerciseFile(ctx.serializeExerciseFile(singles,settings)).exercise),plain(singles));
assert.equal((ctx.scoreSVG(singles,1).match(/>…?О…?<\/text>/g)||[]).length,64);
let pair=false;
for(const strokeLimit of [0,1,2])for(const pulse of [3,4,6,8])for(let trial=0;trial<20;trial++){
  const beat=ctx.makeBeatExercise(4,pulse,patterns.map(p=>p.id),{...defaults,strokeLimit,rightAccentSnare:true},rng);
  const hits=beat.strokes.flat();
  hits.forEach((e,i)=>{
    if(!strokeLimit&&e.pattern==='stroke')assert.ok(!e.accented);
    if(e.accented&&hits[(i+1)%hits.length].accented){
      assert.equal(strokeLimit,2);pair=true;assert.ok(!hits[(i+2)%hits.length].accented);
    }
  });
  if(!trial)verify(beat);
}
assert.ok(pair);
assert.throws(()=>ctx.makeBeatExercise(1,4,['stroke'],{...defaults,strokeLimit:0},rng),/не собрать/);
const old={bars:1,subdivision:4,startingHand:'L',phase:0,blocks:Array(16).fill('stroke'),rules:defaults,instruments:Array.from({length:16},(_,i)=>i%2?'hat':'snare')};
assert.ok(ctx.buildBeatExercise(old).strokes.flat().every(e=>e.accented));
assert.throws(()=>ctx.buildBeatExercise({...old,rules:{...defaults,strokeLimit:2}}),/предел/);
// Check actual simultaneous sounds, including odd-length loops and unrestricted bars.
let freeStart=false;
for(const kickEvery of [0,1,2])for(const pulse of [3,4,6,8])for(const bars of [1,3,4]){
  const rules={...defaults,rightAccentSnare:true,leftHat:true,kickEvery};
  if(kickEvery===2)delete rules.kickEvery;
  const beat=ctx.makeBeatExercise(bars,pulse,patterns.map(p=>p.id),rules,rng);
  assert.equal(beat.rules.kickEvery,kickEvery);verify(beat);
  const plan=ctx.makePlaybackPlan(beat,60,false);
  beat.strokes.forEach((bar,b)=>{
    const sounds=plan.sounds.filter(e=>Math.abs(e.at-b*4)<1e-8).map(e=>e.kind);
    if(kickEvery&&b%kickEvery===0)assert.ok(sounds.includes('kick')&&sounds.includes('hat'));
    else if(kickEvery===2&&!sounds.includes('kick'))freeStart=true;
  });
}
assert.ok(freeStart);
for(const pulse of [3,4,6,8]){
  const beat=ctx.makeBeatExercise(4,pulse,patterns.map(p=>p.id),{rightGhostSnare:false,rightAccentSnare:false,leftHat:false},rng);
  for(const b of [0,2])assert.ok(beat.strokes[b][0].accented&&beat.strokes[b][0].hand==='R'&&beat.strokes[b][0].instrument==='hat');
}
delete old.rules.snareOnly24;
assert.equal(ctx.buildBeatExercise(old).rules.snareOnly24,false);
assert.throws(()=>ctx.buildBeatExercise({...old,rules:{...old.rules,snareOnly24:true}}));
assert.throws(()=>ctx.buildBeatExercise({...old,rules:{...old.rules,snareOnly24:1}}));
for(const pulse of [3,4,6,8])for(let flags=0;flags<8;flags++){
  const rules={rightGhostSnare:!!(flags&1),rightAccentSnare:!!(flags&2),leftHat:!!(flags&4)};
  const beat=ctx.makeBeatExercise(4,pulse,patterns.map(p=>p.id),rules,rng);
  assert.equal(beat.rules.snareOnly24,true);
  verify(beat);
  const plan=ctx.makePlaybackPlan(beat,60,false);
  assert.deepEqual(Array.from(plan.sounds.filter(s=>s.kind==='drum'),s=>s.at),[1,3,5,7,9,11,13,15]);
  if(!flags)assert.ok(plan.sounds.some(s=>s.kind==='softDrum'));
}
delete old.rules.kickEvery;
assert.equal(ctx.buildBeatExercise(old).rules.kickEvery,0);
assert.throws(()=>ctx.buildBeatExercise({...old,rules:{...old.rules,kickEvery:1}}));
assert.throws(()=>ctx.buildBeatExercise({...old,rules:{...old.rules,kickEvery:3}}));
// Compare actual kick events over many grooves, not just the slider value.
for(const pulse of [3,4,6,8]){
  const totals=[0,50,100].map(difficulty=>{
    let kicks=0,offbeat=0;
    for(let i=0;i<40;i++){
      const beat=ctx.makeBeatExercise(4,pulse,patterns.map(p=>p.id),{rightGhostSnare:false,rightAccentSnare:false,leftHat:pulse===3,difficulty},rng);
      if(!i)verify(beat);
      for(const hit of ctx.makePlaybackPlan(beat,60,false).sounds)if(hit.kind==='kick'){
        kicks++;if(!Number.isInteger(hit.at))offbeat++;
      }
    }
    return {kicks,offbeat};
  });
  for(const key of ['kicks','offbeat'])assert.ok(totals[0][key]<totals[1][key]&&totals[1][key]<totals[2][key],JSON.stringify(totals));
  console.log(pulse,totals);
}
assert.equal(ctx.buildBeatExercise(old).rules.difficulty,50);
assert.throws(()=>ctx.buildBeatExercise({...old,rules:{...old.rules,difficulty:101}}));
// Independently enumerate small cycles and every possible rotation; compare solver feasibility.
function brute(n,subdivision,selected,rightSnare){
  let found=false;
  function walk(events,hand,start){
    if(found)return;
    if(events.length===n){if(hand!==start)return;for(let phase=0;phase<n;phase++){let good=true;for(const pos of [subdivision,subdivision*3]){const e=events[(phase+pos)%n];if(!e.accent||(e.hand==='R'&&!rightSnare)||events[(phase+pos+1)%n].fixed)good=false;}if(good){found=true;break;}}return;}
    for(const p of selected)if(events.length+p.hands.length<=n){const part=[...p.hands].map((h,i)=>({hand:hand==='R'?h:h==='R'?'L':'R',accent:p.accents.includes(i),fixed:p.id!=="stroke"&&p.accents.includes(i)}));walk([...events,...part],part.at(-1).hand==='R'?'L':'R',start);}
  }
  for(const hand of ['R','L'])walk([],hand,hand);return found;
}
for(let mask=1;mask<2**patterns.length;mask++)for(const sub of [3,4])for(const right of [false,true]){
  const selected=patterns.filter((_,i)=>mask&(1<<i)),expected=brute(sub*4,sub,selected,right);let actual=true;
  try{ctx.makeBeatExercise(1,sub,selected.map(p=>p.id),{snareOnly24:false,kickEvery:0,rightGhostSnare:false,rightAccentSnare:right,leftHat:false},rng);}catch{actual=false;}
  assert.equal(actual,expected,`Feasibility mask ${mask}, pulse ${sub}, right snare ${right}`);
}
for(const sub of [3,4,6,8]){
  const ex=ctx.makeBeatExercise(64,sub,patterns.map(p=>p.id),{snareOnly24:false,kickEvery:0,rightGhostSnare:true,rightAccentSnare:true,leftHat:true},rng);verify(ex);
  const pages=ctx.scorePDFPages(ex),svg=ctx.scoreSVG(ex,1);assert.ok(!/NaN|undefined/.test(pages.join('')+svg));
  assert.equal((svg.match(/data-stroke=/g)||[]).length,64*sub*4);assert.equal((pages.join('').match(/data-hand=/g)||[]).length,64*sub*4);
  assert.equal((svg.match(/class="repeat-start"/g)||[]).length,1);assert.equal((svg.match(/class="repeat-end"/g)||[]).length,1);
}
const ex=ctx.makeBeatExercise(2,4,['single'],{snareOnly24:false,kickEvery:0,rightGhostSnare:false,rightAccentSnare:false,leftHat:false},rng),saved=JSON.parse(ctx.serializeExerciseFile(ex,settings));
for(const change of [x=>{x.exercise.instruments[4]='hat';},x=>{x.exercise.phase=9;},x=>{delete x.exercise.rules.leftHat;},x=>{x.exercise.blocks[0]='unknown';},x=>{x.exercise.subdivision=5;},x=>{x.exercise.bars=65;},x=>{x.exercise.instruments.pop();}]){const bad=structuredClone(saved);change(bad);assert.throws(()=>ctx.parseExerciseFile(JSON.stringify(bad)));}
console.log(`PASS: ${generated} valid beats, ${rejected} incompatible settings, independent feasibility search, exact 2/4 snare, hand permissions, every pulse, accents, loops, exports and file round-trips.`);
