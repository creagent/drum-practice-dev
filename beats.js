'use strict';
const BEAT_PATTERNS=[...MELODY_PATTERNS,{id:'stroke',name:'Одиночные удары',short:'О',hands:'R',accents:[0]}];
const BEAT_PULSES={3:'Триоли',4:'Шестнадцатые',6:'Секстоли',8:'Тридцать вторые'};
const BEAT_RULE_KEYS=['rightGhostSnare','rightAccentSnare','leftHat'];
function beatRules(value){
  if(!value||BEAT_RULE_KEYS.some(key=>typeof value[key]!=='boolean'))throw new Error('Некорректные разрешения для рук.');
  // Files saved before the limit was introduced accent every single stroke.
  const strokeLimit=value.strokeLimit===undefined?null:value.strokeLimit;
  if(![null,0,1,2].includes(strokeLimit))throw new Error('Некорректный предел акцентов.');
  const kickEvery=value.kickEvery===undefined?0:value.kickEvery; // Older files have no downbeat constraint.
  if(![0,1,2].includes(kickEvery))throw new Error("Некорректное правило начала такта.");
  const snareOnly24=value.snareOnly24===undefined?false:value.snareOnly24; // Preserve older exercises.
  if(typeof snareOnly24!=='boolean')throw new Error('Некорректное правило акцентов малого.');
  const difficulty=value.difficulty===undefined?50:value.difficulty;
  if(!Number.isInteger(difficulty)||difficulty<0||difficulty>100)throw new Error('Некорректная сложность бита.');
  return {difficulty,snareOnly24,...Object.fromEntries(BEAT_RULE_KEYS.map(key=>[key,value[key]])),strokeLimit,kickEvery};
}
function beatBackbeat(slot,subdivision){return slot%(subdivision*4)===subdivision||slot%(subdivision*4)===subdivision*3;}
function requiredBeatVoice(slot,subdivision,rules){
  if(beatBackbeat(slot,subdivision))return 'snare';
  return rules.kickEvery&&slot%(4*subdivision*rules.kickEvery)===0?'hat':null;
}
function canPlayRequired(hand,voice,rules){
  return voice==='hat'?hand==='R'||rules.leftHat:hand==='L'||rules.rightAccentSnare;
}
function beatChoices(stroke,rules,required){
  if(!required&&stroke.accented&&rules.snareOnly24)required='hat';
  if(required)return stroke.accented&&canPlayRequired(stroke.hand,required,rules)?[required]:[];
  if(stroke.hand==='L')return rules.leftHat?['snare','hat']:['snare'];
  return (stroke.accented?rules.rightAccentSnare:rules.rightGhostSnare)?['hat','snare']:['hat'];
}
function beatPulseEvent(subdivision,i){
  return {type:({3:'triplet',4:'sixteenth',6:'sextuplet',8:'sixteenth'})[subdivision],beams:subdivision===3?1:subdivision===8?3:2,ticks:120/subdivision,time:i*120/subdivision,dotted:false,rest:false,tuplet:subdivision===3||subdivision===6?Math.floor(i/subdivision)*120:null,tupletCount:subdivision===3||subdivision===6?subdivision:undefined};
}
function beatMelody(bar,subdivision){
  const raw=bar.map(e=>({...e,rest:!e.accented,accented:false}));
  // Tuplet brackets retain every position; binary rhythms absorb silence within the beat.
  if(subdivision===3||subdivision===6)return raw;
  const values=[['half',240,0,false],['quarter',180,0,true],['quarter',120,0,false],['eighth',90,1,true],['eighth',60,1,false],['sixteenth',30,2,false],['sixteenth',15,3,false]];
  const result=[];
  for(let i=0;i<raw.length;){
    const first=raw[i];let end=i+1;
    while(end<raw.length&&raw[end].rest)end++;
    let time=first.time,remaining=(end-i)*first.ticks,rest=first.rest;
    while(remaining){
      const [type,ticks,beams,dotted]=values.find(([,ticks])=>ticks<=remaining&&respectsBeat(time,ticks));
      result.push({type,ticks,beams,dotted,time,rest,accented:false,tuplet:null});
      time+=ticks;remaining-=ticks;rest=true;
    }
    i=end;
  }
  return result;
}
function buildBeatExercise(data){
  const {bars,subdivision,blocks,startingHand,phase,instruments}=data||{};
  if(!Number.isInteger(bars)||bars<1||bars>64||![3,4,6,8].includes(subdivision)||!['R','L'].includes(startingHand)||!Number.isInteger(phase)||phase<0||phase>7)throw new Error('Некорректные параметры бита.');
  const rules=beatRules(data.rules),total=bars*4*subdivision;
  if(!Array.isArray(blocks)||blocks.length<1||blocks.length>total||!Array.isArray(instruments)||instruments.length!==total)throw new Error('Некорректная последовательность бита.');
  let hand=startingHand;const base=[];
  for(const [block,id] of blocks.entries()){
    const pattern=BEAT_PATTERNS.find(p=>p.id===(id==='quiet'?'stroke':id));
    if(!pattern||base.length+pattern.hands.length>total)throw new Error('Неизвестная фигура или неполный такт.');
    if(block===0&&phase>=pattern.hands.length)throw new Error('Начало бита выходит за первую фигуру.');
    for(let offset=0;offset<pattern.hands.length;offset++)base.push({hand:hand==='R'?pattern.hands[offset]:oppositeHand(pattern.hands[offset]),accented:id!=='quiet'&&pattern.accents.includes(offset),pattern:pattern.id,block,offset});
    hand=melodyNextHand(pattern,hand);
  }
  if(base.length!==total||hand!==startingHand)throw new Error('Бит должен заполнять целые такты и сохранять аппликатуру на репризе.');
  if(rules.strokeLimit!==null){
    const limit=Math.max(1,rules.strokeLimit);
    if(base.some((e,i)=>e.accented&&((!rules.strokeLimit&&e.pattern==='stroke')||
      (base[(i+1)%total].accented&&(limit===1||base[(i+2)%total].accented)))))
      throw new Error('Превышен предел акцентов подряд.');
  }
  const strokes=Array.from({length:bars},()=>[]),measures=[];
  for(let i=0;i<total;i++){
    const e={...beatPulseEvent(subdivision,i%(subdivision*4)),...base[(i+phase)%total],instrument:instruments[i],backbeat:beatBackbeat(i,subdivision)};
    if(e.backbeat&&!e.accented)throw new Error('На 2-й и 4-й долях нужен акцент.');
    if(!beatChoices(e,rules,requiredBeatVoice(i,subdivision,rules)).includes(e.instrument))throw new Error('Удар нарушает правило начала такта, акценты малого или ограничения рук.');
    strokes[Math.floor(i/(subdivision*4))].push(e);
  }
  for(const bar of strokes){
    const melody=beatMelody(bar,subdivision);let index=0;
    bar.forEach(e=>{while(index+1<melody.length&&melody[index+1].time<=e.time)index++;e.melodyIndex=index;});measures.push(melody);
  }
  return {mode:'beats',bars,beats:4,subdivision,blocks:[...blocks],startingHand,phase,rules,instruments:[...instruments],strokes,measures};
}
function makeBeatExercise(bars,subdivision,selected,rules,random=Math.random){
  if(!Number.isInteger(bars)||bars<1||bars>64||![3,4,6,8].includes(subdivision))throw new Error('Выбери от 1 до 64 тактов и пульсацию.');
  rules=beatRules({...rules,snareOnly24:rules?.snareOnly24??true,kickEvery:rules?.kickEvery??2,strokeLimit:rules?.strokeLimit??1});
  if(!Array.isArray(selected)||!selected.length||selected.some(id=>!BEAT_PATTERNS.some(p=>p.id===id)))throw new Error('Выбери хотя бы одну фигуру.');
  const patterns=BEAT_PATTERNS.filter(p=>selected.includes(p.id)),total=bars*subdivision*4;
  // The score is a rotation of a closed sticking cycle. This permits triplet backbeats
  // without inventing accents or changing the rudiments, including across barlines.
  for(let phase=0;phase<8;phase++){
    const requiredAt=slot=>requiredBeatVoice((slot-phase+total)%total,subdivision,rules);
    const starts=random()<.5?['R','L']:['L','R'];
    for(const start of starts){
      function fits(p,slot,hand){
        if(slot+p.hands.length>total||(slot===0&&phase>=p.hands.length))return false;
        // A fixed first accent cannot immediately follow a mandatory accent.
        if(rules.strokeLimit===1&&p.id!=='stroke'&&requiredAt(slot-1))return false;
        for(let j=0;j<p.hands.length;j++){
          const required=requiredAt(slot+j);
          const fixedAccent=p.id!=='stroke'&&p.accents.includes(j);
          if(!required&&!(fixedAccent&&rules.snareOnly24))continue;
          const actual=hand==='R'?p.hands[j]:oppositeHand(p.hands[j]);
          if((p.id==='stroke'&&!rules.strokeLimit)||!p.accents.includes(j)||!canPlayRequired(actual,required||'hat',rules))return false;
        }
        return true;
      }
      // A 64-bar cycle can contain 2048 individual strokes. Avoid deep recursion.
      const reachable={R:new Uint8Array(total+1),L:new Uint8Array(total+1)};
      reachable[start][total]=1;
      const finish=(slot,hand)=>reachable[hand][slot];
      for(let pos=total-1;pos>=0;pos--)for(const lead of ['R','L']){
        reachable[lead][pos]=patterns.some(p=>fits(p,pos,lead)&&finish(pos+p.hands.length,melodyNextHand(p,lead)));
      }
      if(!finish(0,start))continue;
      const level=rules.difficulty/100;
      function candidate(){
        const blocks=[],base=[],counts={};let slot=0,hand=start;
        while(slot<total){
          const choices=patterns.filter(p=>fits(p,slot,hand)&&finish(slot+p.hands.length,melodyNextHand(p,hand)));
          const weights=choices.map(p=>{
            // At low levels prefer figures whose fixed accents land on quarter beats.
            const offbeats=p.id==='stroke'?0:p.accents.filter(j=>(slot+j-phase)%subdivision!==0).length;
            return Math.pow(Math.min(1,.05+1.9*level),offbeats)/(1+(counts[p.id]||0));
          });
          let pick=random()*weights.reduce((a,b)=>a+b,0);
          const p=choices.find((_,i)=>(pick-=weights[i])<0)||choices.at(-1);
          blocks.push(p.id);counts[p.id]=(counts[p.id]||0)+1;
          for(let j=0;j<p.hands.length;j++)base.push({hand:hand==='R'?p.hands[j]:oppositeHand(p.hands[j]),accented:p.accents.includes(j),block:blocks.length-1});
          slot+=p.hands.length;hand=melodyNextHand(p,hand);
        }
        // Reserve all fixed accents first, including backbeats across the repeat.
        const optional=[];
        base.forEach((e,i)=>{
          if(blocks[e.block]==='stroke'&&!requiredAt(i)){
            e.accented=false;optional.push(i);
          }
        });
        const accent=i=>base[(i+total)%total].accented;
        while(optional.length){
          const k=Math.floor(random()*optional.length),i=optional[k];
          optional[k]=optional.at(-1);optional.pop();
          const adjacent=accent(i-1)||accent(i+1);
          const triple=(accent(i-2)&&accent(i-1))||(accent(i-1)&&accent(i+1))||(accent(i+1)&&accent(i+2));
          const offbeat=(i-phase)%subdivision!==0;
          const chance=offbeat?level:.35+.3*level;
          if((!rules.snareOnly24||canPlayRequired(base[i].hand,'hat',rules))&&rules.strokeLimit&&!triple&&(rules.strokeLimit===2||!adjacent)&&random()<chance)base[i].accented=true;
          else blocks[base[i].block]='quiet';
        }
        const instruments=Array.from({length:total},(_,i)=>{
          const e={...base[(i+phase)%total],backbeat:beatBackbeat(i,subdivision)},choices=beatChoices(e,rules,requiredBeatVoice(i,subdivision,rules));
          if(e.accented&&choices.length===2&&level!==.5)return random()<level?'hat':'snare';
          return choices[Math.min(choices.length-1,Math.floor(random()*choices.length))];
        });
        // Score the actual kick pattern, including accents built into rudiments.
        let score=0;
        instruments.forEach((voice,i)=>{
          if(voice==='hat'&&base[(i+phase)%total].accented)score+=i%subdivision===0?1:3;
        });
        return {score,blocks,instruments};
      }
      // Pick a percentile of valid grooves. The midpoint keeps the original random draw.
      const options=Array.from({length:level===.5?1:11},candidate).sort((a,b)=>a.score-b.score);
      const {blocks,instruments}=options[Math.round(level*(options.length-1))];
      return buildBeatExercise({bars,subdivision,blocks,startingHand:start,phase,rules,instruments});
    }
  }
  throw new Error('С этими настройками не собрать бит с малым на 2 и 4. Попробуй изменить правило начала такта, добавить фигуры или ослабить ограничения рук и малого.');
}
function beatPlaybackPlan(exercise,bpm,metronome){
  const seconds=60/bpm/exercise.subdivision,sounds=[],positions=[],perBar=exercise.subdivision*4;
  exercise.strokes.forEach((bar,b)=>bar.forEach((e,i)=>{
    const at=(b*perBar+i)*seconds;
    positions.push({at,end:at+seconds,bar:b,index:e.melodyIndex,stroke:i});
    sounds.push({at,kind:e.instrument==='snare'?(e.accented?'drum':'softDrum'):(e.accented?'hat':'softHat')});
    if(e.instrument==='hat'&&e.accented)sounds.push({at,kind:'kick'});
  }));
  if(metronome)for(let beat=0;beat<exercise.bars*4;beat++)sounds.push({at:beat*60/bpm,kind:beat%4===0?'accent':'click'});
  sounds.sort((a,b)=>a.at-b.at);
  return {sounds,positions,duration:exercise.bars*4*60/bpm,bars:exercise.bars,loop:true,gain:.65};
}
function beatLayout(exercise,availableWidth,forcedColumns,firstBar=0,lastBar=exercise.bars){
  const count=exercise.subdivision*4,minimum=count*22+54;
  const columns=forcedColumns||(availableWidth>=minimum*4&&exercise.bars>=4?4:availableWidth>=minimum*2&&exercise.bars>=2?2:1);
  const width=Math.max((count*18+54)*columns,availableWidth),measureWidth=width/columns,rows=[];
  for(let start=firstBar;start<lastBar;start+=columns){
    let content='';const end=Math.min(lastBar,start+columns);
    for(let b=start;b<end;b++){
      const bar=exercise.strokes[b],left=b===0?30:16,right=b===exercise.bars-1?24:12,step=(measureWidth-left-right)/count,xs=bar.map((_,i)=>left+i*step);
      const top=drawMeasure(exercise.measures[b],measureWidth,0,0,exercise.measures[b].map(e=>left+e.time/120*exercise.subdivision*step));
      const lower=drawMeasure(bar,measureWidth/.72,0,0,xs.map(x=>x/.72)).replaceAll('data-event=','data-stroke=');
      const beats=Array.from({length:4},(_,i)=>`<text x="${xs[i*exercise.subdivision]}" y="101" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="${i%2?750:450}" opacity="${i%2?1:.5}">${i+1}</text>`).join('');
      const hands=bar.map((e,i)=>`<g data-hand="${i}"><text x="${xs[i]}" y="185" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="${e.accented?750:450}">${e.hand}</text><text x="${xs[i]}" y="203" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="${e.accented?750:450}" opacity="${e.accented?1:.65}">${e.instrument==='snare'?'S':'H'}</text>${e.instrument==='hat'&&e.accented?`<text x="${xs[i]}" y="218" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10">K</text>`:''}</g>`).join('');
      let groups='';
      for(let i=0;i<bar.length;){
        const singles=bar[i].pattern==='stroke';
        let j=i+1;
        while(j<bar.length&&(singles?bar[j].pattern==='stroke':bar[j].block===bar[i].block&&bar[j].offset===bar[j-1].offset+1))j++;
        const continued=singles?i===0&&exercise.strokes[b-1]?.at(-1).pattern==='stroke':bar[i].offset>0;
        const p=BEAT_PATTERNS.find(p=>p.id===bar[i].pattern),x1=xs[i]-5,x2=xs[j-1]+5;
        groups+=`<path d="M${x1} 229v3H${x2}v-3" fill="none" stroke="currentColor" opacity=".35"/><text x="${(x1+x2)/2}" y="248" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10" opacity=".65">${continued?'…':''}${p.short}${(singles?j===bar.length&&exercise.strokes[b+1]?.[0].pattern==='stroke':bar[j-1].offset<p.hands.length-1)?'…':''}</text>`;i=j;
      }
      const opening=b===0?repeatBarline(2,true):'<path d="M1 35V85M1 135V175" fill="none" stroke="currentColor"/>';
      const closing=b===exercise.bars-1?repeatBarline(measureWidth-2,false):`<path d="M${measureWidth-4} 35V85M${measureWidth-4} 135V175" fill="none" stroke="currentColor"/>`;
      content+=`<g data-measure="${b}" transform="translate(${(b-start)*measureWidth} 0)"><rect class="playback-bar" x="2" y="3" width="${measureWidth-7}" height="253" rx="5" fill="#f4ecd2" opacity="0"/>${opening}${top}${beats}<g transform="translate(0 110) scale(.72)">${lower}</g>${hands}${groups}${closing}</g>`;
    }
    rows.push({start,end,width,height:262,content});
  }
  return {columns,width,rows};
}
