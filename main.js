let audioCtx;
function getAudioContext() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
}

const PC_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const PC_FLAT  = ['C','Db','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
const BLACK_PCS = new Set([1,3,6,8,10]);

let selectedPCs  = new Set();
let chainOps     = [];
let steps        = [];   
let flatSeq      = [];     
let sectionMap   = [];      // 'a'|'b'|'ap' per flat note
let isPlaying    = false;
let playTimeouts = [];
let animFrameId  = null;
let masterGain   = null;
let dryGain      = null;
let wetGain      = null;
let reverbNode   = null;
let analyserNode = null;

const mod12 = n => ((n % 12) + 12) % 12;
function transpose(set, n)           { return set.map(p => mod12(p + n)); }
function invert(set, n = 0)          { return set.map(p => mod12(n - p)); }
function retrograde(set)             { return [...set].reverse(); }
function retrogradeInversion(set, n) { return retrograde(invert(set, n)); }

function intervalClassVector(set) {
    const icv = [0,0,0,0,0,0,0];
    for (let i = 0; i < set.length; i++)
        for (let j = i+1; j < set.length; j++) {
            const d = Math.abs(set[i]-set[j]);
            icv[Math.min(d,12-d)]++;
        }
    return icv.slice(1);
}

function normalForm(set) {
    if (!set.length) return [];
    const s = [...new Set(set)].map(mod12).sort((a,b)=>a-b);
    let best = s;
    for (let r = 1; r < s.length; r++) {
        const rot = [...s.slice(r),...s.slice(0,r)].map(p => mod12(p - s[r]));
        if (lexLess(rot, best)) best = rot;
    }
    return best;
}
function lexLess(a, b) {
    for (let i = a.length-1; i >= 0; i--) {
        if (a[i] < b[i]) return true;
        if (a[i] > b[i]) return false;
    }
    return false;
}

function pcToMidi(pc, baseMidi) {
    const octBase = Math.floor(baseMidi / 12) * 12;
    let midi = octBase + pc;
    while (midi < baseMidi - 6) midi += 12;
    while (midi > baseMidi + 5) midi -= 12;
    return Math.max(0, Math.min(127, midi));
}

function midiToFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

const sortedPCs = () => [...selectedPCs].sort((a,b) => a-b);
const baseMidi  = () => parseInt(document.getElementById('base-midi').value) || 60;

function buildPitchGrid() {
    const grid = document.getElementById('pitch-grid');
    grid.innerHTML = '';
    for (let pc = 0; pc < 12; pc++) {
        const btn = document.createElement('button');
        btn.className = 'pg-btn' + (BLACK_PCS.has(pc) ? ' black-key' : '');
        btn.dataset.pc = pc;
        btn.innerHTML = `<span class="pg-note">${PC_FLAT[pc]}</span><span class="pg-num">${pc}</span>`;
        btn.addEventListener('click', () => togglePC(pc));
        grid.appendChild(btn);
    }
}

function togglePC(pc) {
    pc = Number(pc);
    selectedPCs.has(pc) ? selectedPCs.delete(pc) : selectedPCs.add(pc);
    syncGridHighlights(); updateBanner(); updateSetInfo(); drawClock(); drawMatrix();
}

function syncGridHighlights() {
    document.querySelectorAll('.pg-btn').forEach(b =>
        b.classList.toggle('active', selectedPCs.has(Number(b.dataset.pc))));
}

function updateBanner() {
    const arr = sortedPCs();
    const el  = document.getElementById('selected-banner');
    if (!arr.length) { el.textContent = 'Selected: { }'; return; }
    el.textContent = `Selected: {${arr.map(p => PC_FLAT[p]).join(', ')}}  {${arr.join(', ')}}`;
}

function updateSetInfo() {
    const arr = sortedPCs();
    document.getElementById('info-card').textContent   = arr.length || '—';
    document.getElementById('info-normal').textContent = arr.length ? '{'+normalForm(arr).join(',')+'}' : '—';
    document.getElementById('info-icv').textContent    = arr.length > 1 ? '<'+intervalClassVector(arr).join(',')+'>' : '—';
}


function doConvert() {
    const n = parseInt(document.getElementById('converter-input').value);
    if (isNaN(n) || n < 0 || n > 11) {
        document.getElementById('converter-result').innerHTML = '<b>Error:</b> enter a number 0–11';
        return;
    }
    const name = PC_FLAT[n];
    document.getElementById('converter-result').innerHTML =
        `<b>Number:</b> ${n} &nbsp; <b>Note Name:</b> ${name} &nbsp; <b>Pitch Class:</b> [${n}]<sub>12</sub><br>` +
        `<b>Octave Classes:</b> …, ${name}0, ${name}1, ${name}2, ${name}3, ${name}4, …`;
}

function drawClock() {
    const canvas = document.getElementById('pitch-clock');
    const ctx    = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height, cx = W/2, cy = H/2, R = W*0.38;
    ctx.clearRect(0,0,W,H);

    ctx.beginPath(); ctx.arc(cx,cy,R+13,0,Math.PI*2);
    ctx.strokeStyle='rgba(255,255,255,0.05)'; ctx.lineWidth=18; ctx.stroke();

    const pcs = sortedPCs();
    if (pcs.length > 1) {
        ctx.beginPath();
        pcs.forEach((pc,i) => {
            const a=(pc/12)*Math.PI*2-Math.PI/2;
            const x=cx+R*Math.cos(a), y=cy+R*Math.sin(a);
            i===0?ctx.moveTo(x,y):ctx.lineTo(x,y);
        });
        ctx.closePath();
        ctx.strokeStyle='rgba(255,255,255,0.3)'; ctx.lineWidth=1.5; ctx.stroke();
        ctx.fillStyle='rgba(255,255,255,0.05)'; ctx.fill();
    }

    for (let pc = 0; pc < 12; pc++) {
        const a=(pc/12)*Math.PI*2-Math.PI/2;
        const x=cx+R*Math.cos(a), y=cy+R*Math.sin(a);
        const sel=selectedPCs.has(pc), nr=sel?13:9;
        ctx.beginPath(); ctx.arc(x,y,nr,0,Math.PI*2);
        if (sel) {
            const g=ctx.createRadialGradient(x,y,0,x,y,nr);
            g.addColorStop(0,'#fff'); g.addColorStop(1,'rgba(180,180,180,0.5)');
            ctx.fillStyle=g; ctx.shadowBlur=16; ctx.shadowColor='rgba(255,255,255,0.5)';
            ctx.fill(); ctx.shadowBlur=0;
            ctx.strokeStyle='rgba(255,255,255,0.75)'; ctx.lineWidth=1.5; ctx.stroke();
        } else {
            ctx.fillStyle=BLACK_PCS.has(pc)?'rgba(10,5,20,0.9)':'rgba(255,255,255,0.06)';
            ctx.fill(); ctx.strokeStyle='rgba(255,255,255,0.14)'; ctx.lineWidth=1; ctx.stroke();
        }
        ctx.fillStyle=sel?'black':'rgba(255,255,255,0.42)';
        ctx.font=`${sel?'bold ':''} ${sel?10:9}px Arial`;
        ctx.textAlign='center'; ctx.textBaseline='middle';
        ctx.fillText(PC_FLAT[pc],x,y);
    }
    ctx.fillStyle='rgba(255,255,255,0.18)'; ctx.font='11px Arial';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(pcs.length?'{'+pcs.join(',')+'}'  :'○', cx, cy);
}

function drawMatrix() {
    const canvas = document.getElementById('matrix-canvas');
    const ctx    = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0,0,W,H);
    const set = sortedPCs();
    if (set.length < 2) {
        ctx.fillStyle='rgba(255,255,255,0.18)'; ctx.font='13px Arial';
        ctx.textAlign='center'; ctx.textBaseline='middle';
        ctx.fillText('Select ≥2 notes to see matrix', W/2, H/2); return;
    }
    const cols=set.length, rows=12;
    const cW=W/cols, rH=H/rows;
    const fz=Math.max(7,Math.min(13,rH*0.55));
    for (let r=0;r<rows;r++) {
        const row=transpose(set,r);
        for (let c=0;c<cols;c++) {
            const pc=row[c], x=c*cW, y=r*rH;
            ctx.fillStyle=r===0?'rgba(255,255,255,0.10)':'rgba(255,255,255,0.02)';
            ctx.fillRect(x+1,y+1,cW-2,rH-2);
            ctx.strokeStyle='rgba(255,255,255,0.05)'; ctx.lineWidth=0.5; ctx.strokeRect(x,y,cW,rH);
            ctx.fillStyle=r===0?'rgba(255,255,255,0.9)':'rgba(255,255,255,0.3)';
            ctx.font=`${r===0?'bold ':''} ${fz}px monospace`;
            ctx.textAlign='center'; ctx.textBaseline='middle';
            ctx.fillText(pc, x+cW/2, y+rH/2);
        }
    }
    ctx.fillStyle='rgba(255,255,255,0.22)'; ctx.font='9px Arial';
    ctx.textAlign='left'; ctx.textBaseline='top'; ctx.fillText('P →',2,2);
}

function addToChain(op) {
    const n      = parseInt(document.getElementById('chain-n').value) || 0;
    const repeat = Math.max(1, parseInt(document.getElementById('chain-repeat').value) || 1);
    for (let i = 0; i < repeat; i++) {
        if (op === 'RAND') {
            const ops = ['T','I','R','RI'];
            chainOps.push({ op: ops[Math.floor(Math.random()*ops.length)], n: Math.floor(Math.random()*11)+1 });
        } else {
            chainOps.push({ op, n });
        }
    }
    renderChain();
}

function renderChain() {
    const el = document.getElementById('chain-display');
    el.innerHTML = '';
    if (!chainOps.length) {
        el.innerHTML='<span style="color:var(--muted);font-size:12px;font-style:italic;">add operations above…</span>';
        return;
    }
    chainOps.forEach((item,i) => {
        const tag = document.createElement('div');
        tag.className='op-tag'; tag.title='Click to remove';
        tag.textContent=opLabel(item);
        tag.addEventListener('click',()=>{ chainOps.splice(i,1); renderChain(); });
        el.appendChild(tag);
        if (i < chainOps.length-1) {
            const arr=document.createElement('span'); arr.className='op-arrow'; arr.textContent='→';
            el.appendChild(arr);
        }
    });
}

function opLabel(item) {
    if (item.op==='R')  return 'R';
    if (item.op==='RI') return `T${item.n}RI`;
    if (item.op==='T')  return `T${item.n}`;
    if (item.op==='I')  return `T${item.n}I`;
    return item.op;
}

function applyOp(set, item) {
    if (item.op==='T')  return transpose(set, item.n);
    if (item.op==='I')  return invert(set, item.n);
    if (item.op==='R')  return retrograde(set);
    if (item.op==='RI') return retrogradeInversion(set, item.n);
    return set;
}

function loadExample(piece) {
    chainOps = [];
    if (piece === 1) {
        selectedPCs = new Set([0,2,4,5]);
        chainOps = [{op:'I',n:0}];
    } else if (piece === 2) {
        selectedPCs = new Set([0,4,7]);
        chainOps = [
            {op:'T',n:3},{op:'I',n:6},{op:'T',n:4},{op:'I',n:11},{op:'I',n:8},
            {op:'T',n:3},{op:'I',n:6},{op:'T',n:1},{op:'I',n:8},{op:'I',n:1}
        ];
    } else {
        selectedPCs = new Set([0,1,7,8]);
        chainOps = [
            {op:'T',n:3},{op:'I',n:6},{op:'T',n:4},{op:'I',n:11},{op:'I',n:8},
            {op:'T',n:3},{op:'I',n:6},{op:'T',n:1},{op:'I',n:8},{op:'I',n:1},
            {op:'T',n:3},{op:'I',n:6},{op:'T',n:4},{op:'I',n:11},{op:'I',n:8}
        ];
    }
    document.getElementById('form-mode').value = 'through';
    syncFormMode();
    document.getElementById('iterations').value = Math.min(chainOps.length, 9);
    document.getElementById('iterations-val').textContent = document.getElementById('iterations').value;
    syncGridHighlights(); updateBanner(); updateSetInfo(); drawClock(); drawMatrix(); renderChain();
    fillAllTracks();
    setStatus(`Loaded Piece ${piece} from the Haskell PitchSetTheory repository.`);
}

function generateComposition() {
    const inputSet = sortedPCs();
    if (!inputSet.length) { setStatus('⚠ Select at least one pitch class.'); return; }
    const form = document.getElementById('form-mode').value;
    form === 'aba' ? generateABA(inputSet) : generateThrough(inputSet);
}

function generateThrough(inputSet) {
    const iters = parseInt(document.getElementById('iterations').value);
    const ops   = chainOps.length > 0 ? chainOps : autoChain(iters, 'T');
    steps = []; flatSeq = []; sectionMap = [];
    let current = [...inputSet];
    for (let i = 0; i < iters; i++) {
        steps.push({ pcs: [...current], sec: 'a' });
        current.forEach(p => { flatSeq.push(p); sectionMap.push('a'); });
        current = applyOp(current, ops[i % ops.length]);
    }
    document.getElementById('aba-bar-wrap').style.display = 'none';
    finishGenerate(`${flatSeq.length} notes · ${iters} steps · through-composed`);
}

function generateABA(inputSet) {
    const iA  = parseInt(document.getElementById('iters-a').value);
    const iB  = parseInt(document.getElementById('iters-b').value);
    const opsA = chainOps.length > 0 ? chainOps : autoChain(iA, 'T');
    const opsB = autoChain(iB, 'RI');
    steps = []; flatSeq = []; sectionMap = [];

    // A — prime
    let cur = [...inputSet];
    for (let i=0;i<iA;i++) { steps.push({pcs:[...cur],sec:'a'}); cur.forEach(p=>{flatSeq.push(p);sectionMap.push('a');}); cur=applyOp(cur,opsA[i%opsA.length]); }
    // B — T6I
    cur = invert([...inputSet],6);
    for (let i=0;i<iB;i++) { steps.push({pcs:[...cur],sec:'b'}); cur.forEach(p=>{flatSeq.push(p);sectionMap.push('b');}); cur=applyOp(cur,opsB[i%opsB.length]); }
    // A′ — T5
    cur = transpose([...inputSet],5);
    for (let i=0;i<iA;i++) { steps.push({pcs:[...cur],sec:'ap'}); cur.forEach(p=>{flatSeq.push(p);sectionMap.push('ap');}); cur=applyOp(cur,opsA[i%opsA.length]); }

    document.getElementById('aba-bar-wrap').style.display = 'block';
    document.querySelector('#sec-a  .sdesc').textContent = opsA.slice(0,3).map(opLabel).join('→');
    document.querySelector('#sec-b  .sdesc').textContent = opsB.slice(0,3).map(opLabel).join('→');
    document.querySelector('#sec-ap .sdesc').textContent = 'T5 · '+opsA.slice(0,2).map(opLabel).join('→');
    finishGenerate(`A–B–A′ · ${flatSeq.length} notes (A:${iA} B:${iB} A′:${iA} steps)`);
}

function autoChain(len, bias='T') {
    const pool = bias==='RI' ? ['RI','R','RI','I','R'] : ['T','T','I','T','RI','R'];
    return Array.from({length:len},(_,i)=>({op:pool[i%pool.length], n:Math.floor(Math.random()*11)+1}));
}

function finishGenerate(msg) {
    document.getElementById('seq-label').textContent = `(${flatSeq.length} notes, ${steps.length} steps)`;
    renderStepCards();
    setStatus(`Generated: ${msg}`);
}

function renderStepCards() {
    const el  = document.getElementById('steps-container');
    const base = baseMidi();
    el.innerHTML = '';
    steps.forEach((step, i) => {
        const card  = document.createElement('div');
        card.className = `step-card sec-${step.sec}`;
        card.id = `step-${i}`;
        const names = step.pcs.map(p => PC_FLAT[p]).join(', ');
        const midis = step.pcs.map(p => pcToMidi(p, base)).join(', ');
        card.innerHTML =
            `<div class="step-lbl">Step ${i}</div>` +
            `<div class="step-notes">${names}</div>` +
            `<div class="step-midi">MIDI: ${midis}</div>`;
        el.appendChild(card);
    });
}

function makeReverb(ctx) {
    const conv=ctx.createConvolver(), sr=ctx.sampleRate, len=sr*2.8;
    const ir=ctx.createBuffer(2,len,sr);
    for (let ch=0;ch<2;ch++) { const d=ir.getChannelData(ch); for (let i=0;i<len;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.3); }
    conv.buffer=ir; return conv;
}

function setupAudioGraph() {
    const ctx=getAudioContext();
    masterGain=ctx.createGain(); masterGain.gain.value=0.6;
    reverbNode=makeReverb(ctx);
    dryGain=ctx.createGain(); wetGain=ctx.createGain();
    analyserNode=ctx.createAnalyser(); analyserNode.fftSize=512;
    masterGain.connect(dryGain); masterGain.connect(reverbNode);
    reverbNode.connect(wetGain); dryGain.connect(analyserNode); wetGain.connect(analyserNode);
    analyserNode.connect(ctx.destination);
    updateReverbMix();
}

function updateReverbMix() {
    const mix=parseFloat(document.getElementById('reverb-mix').value);
    if (dryGain) dryGain.gain.value=1-mix*0.7;
    if (wetGain) wetGain.gain.value=mix*0.7; 
}

function playSequence() {
    if (!flatSeq.length) { setStatus('⚠ Generate first.'); return; }
    stopPlayback(false);
    const ctx=getAudioContext(); ctx.resume();
    if (!masterGain) setupAudioGraph();

    const bpm    = parseInt(document.getElementById('tempo').value);
    const base   = baseMidi();
    const spread = parseInt(document.getElementById('oct-spread').value);
    const wave   = document.getElementById('waveform').value;
    const gate   = parseFloat(document.getElementById('note-len').value);
    const attack = parseFloat(document.getElementById('adsr-a').value);
    const release= parseFloat(document.getElementById('adsr-r').value);
    const mode   = document.getElementById('play-mode').value;
    const noteDur= 60/bpm;
    const stepSize = steps[0]?.pcs.length || 1;

    isPlaying=true; startVisualizer();

    function scheduleNote(pc, idx, midiOffset=0) {
        const ms=idx*noteDur*1000, dur=noteDur*gate;
        const to=setTimeout(()=>{
            if (!isPlaying) return;
            document.querySelectorAll('.step-card').forEach(c=>c.classList.remove('lit'));
            const stepIdx=Math.floor(idx/stepSize);
            const card=document.getElementById(`step-${stepIdx}`);
            if (card) { card.classList.add('lit'); card.scrollIntoView({behavior:'smooth',block:'nearest',inline:'nearest'}); }
            const sec=sectionMap[idx]||'a';
            document.querySelectorAll('.aba-section').forEach(e=>e.classList.remove('active-a','active-b','active-ap'));
            const secEl=document.getElementById(sec==='ap'?'sec-ap':sec==='b'?'sec-b':'sec-a');
            if (secEl) secEl.classList.add(`active-${sec}`);
            const spreadOff = spread>0?Math.floor(Math.random()*(spread+1))*12:0;
            const midi = pcToMidi(pc, base+spreadOff) + midiOffset;
            const osc=ctx.createOscillator(), env=ctx.createGain();
            osc.type=wave; osc.frequency.value=midiToFreq(midi);
            const now=ctx.currentTime;
            const sustainEnd = Math.max(now + attack, now + dur - release);
            env.gain.setValueAtTime(0.0001, now);
            env.gain.exponentialRampToValueAtTime(0.45, now + attack);
            env.gain.setValueAtTime(0.45, sustainEnd);
            env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
            osc.connect(env); env.connect(masterGain);
            osc.start(now); osc.stop(now + dur + 0.06);
        }, ms);
        playTimeouts.push(to);
    }

    if (mode==='layered') {
        flatSeq.forEach((pc,i) => { scheduleNote(pc,i,0); scheduleNote(mod12(pc+7),i,12); });
    } else {
        flatSeq.forEach((pc,i) => scheduleNote(pc,i,0));
    }

    const total=flatSeq.length*noteDur*1000;
    if (mode==='loop') {
        playTimeouts.push(setTimeout(playSequence, total));
    } else {
        playTimeouts.push(setTimeout(()=>{ stopPlayback(false); setStatus('Playback complete.'); }, total+400));
    }
    setStatus(`▶ Playing · ${bpm} BPM · ${mode}`);
}

function stopPlayback(msg=true) {
    isPlaying=false;
    playTimeouts.forEach(clearTimeout); playTimeouts=[];
    document.querySelectorAll('.step-card').forEach(c=>c.classList.remove('lit'));
    document.querySelectorAll('.aba-section').forEach(e=>e.classList.remove('active-a','active-b','active-ap'));
    stopVisualizer();
    if (msg) setStatus('Stopped.');
}

function startVisualizer() {
    const canvas=document.getElementById('visualizer'), c=canvas.getContext('2d');
    function draw() {
        if (!isPlaying) return;
        animFrameId=requestAnimationFrame(draw);
        const W=canvas.width=canvas.offsetWidth, H=canvas.height=canvas.offsetHeight;
        c.clearRect(0,0,W,H);
        if (!analyserNode) return;
        const buf=new Uint8Array(analyserNode.frequencyBinCount);
        analyserNode.getByteTimeDomainData(buf);
        c.beginPath();
        buf.forEach((v,i)=>{ const x=i*(W/buf.length), y=(v/128)*(H/2); i===0?c.moveTo(x,y):c.lineTo(x,y); });
        c.strokeStyle='rgba(255,255,255,0.75)'; c.lineWidth=2;
        c.shadowBlur=8; c.shadowColor='rgba(255,255,255,0.3)'; c.stroke(); c.shadowBlur=0;
    }
    draw();
}
function stopVisualizer() {
    if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId=null; }
    const c=document.getElementById('visualizer'); c.getContext('2d').clearRect(0,0,c.width,c.height);
}

function exportMIDI() {
    if (!flatSeq.length) { setStatus('⚠ Generate first.'); return; }
    const bpm=parseInt(document.getElementById('tempo').value);
    const base=baseMidi(), gate=parseFloat(document.getElementById('note-len').value);
    const TPB=480, usPB=Math.round(60_000_000/bpm);
    const be=(v,bytes)=>{ const o=[]; for(let i=bytes-1;i>=0;i--){o[i]=v&0xff;v>>=8;} return o; };
    const vlq=v=>{ if(v<128)return[v]; const o=[]; o.unshift(v&0x7f); v>>=7; while(v>0){o.unshift((v&0x7f)|0x80);v>>=7;} return o; };
    const ev=[];
    ev.push(0x00,0xff,0x51,0x03,...be(usPB,3));
    ev.push(0x00,0xff,0x58,0x04,0x04,0x02,0x18,0x08);
    ev.push(0x00,0xc0,0x00);
    const prog={'a':0,'b':48,'ap':0}; let lastSec=null;
    flatSeq.forEach((pc,i)=>{
        const sec=sectionMap[i]||'a', midi=pcToMidi(pc,base);
        const gT=Math.round(TPB*gate), rT=TPB-gT, vel=sec==='b'?80:95;
        if(sec!==lastSec){ev.push(0x00,0xc0,prog[sec]);lastSec=sec;}
        ev.push(0x00,0x90,midi&0x7f,vel);
        ev.push(...vlq(gT),0x80,midi&0x7f,0x00);
        if(rT>0)ev.push(...vlq(rT),0x00);
    });
    ev.push(0x00,0xff,0x2f,0x00);
    const hdr=[0x4d,0x54,0x68,0x64,...be(6,4),...be(0,2),...be(1,2),...be(TPB,2)];
    const trk=[0x4d,0x54,0x72,0x6b,...be(ev.length,4),...ev];
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([new Uint8Array([...hdr,...trk])],{type:'audio/midi'}));
    const form=document.getElementById('form-mode').value;
    a.download=form==='aba'?'pitch-set-aba.mid':'pitch-set-composition.mid';
    a.click();
    setStatus(`⬇ MIDI exported · ${flatSeq.length} notes · ${bpm} BPM`);
}

function previewOp(fn, label) {
    const set=sortedPCs();
    if (!set.length) { document.getElementById('preview-result').textContent='⚠ select a set first'; return; }
    const res=fn(set);
    document.getElementById('preview-result').textContent=`${label}: {${res.map(p=>`${PC_FLAT[p]}(${p})`).join(', ')}}`;
}

function setStatus(msg) { document.getElementById('status').textContent=msg; }
function wire(id, vid, fmt) {
    const s=document.getElementById(id), v=document.getElementById(vid);
    if (!s||!v) return;
    v.textContent=fmt(s.value);
    s.addEventListener('input',()=>{ v.textContent=fmt(s.value); fillTrack(s); });
    fillTrack(s);
}
function fillTrack(s) {
    const min=parseFloat(s.min)||0, max=parseFloat(s.max)||1, val=parseFloat(s.value);
    const pct=((val-min)/(max-min))*100;
    s.style.background=`linear-gradient(to right,rgba(255,255,255,0.7) 0%,rgba(255,255,255,0.7) ${pct}%,rgba(255,255,255,0.10) ${pct}%,rgba(255,255,255,0.10) 100%)`;
}
function fillAllTracks() { document.querySelectorAll('input[type=range]').forEach(fillTrack); }

wire('iterations','iterations-val',v=>v);
wire('tempo','tempo-val',v=>v+' BPM');
wire('oct-spread','oct-spread-val',v=>`±${v}`);
wire('note-len','note-len-val',v=>parseFloat(v).toFixed(2));
wire('reverb-mix','reverb-mix-val',v=>Math.round(v*100)+'%');
wire('adsr-a','adsr-a-val',v=>parseFloat(v).toFixed(3)+' s');
wire('adsr-r','adsr-r-val',v=>parseFloat(v).toFixed(2)+' s');
wire('iters-a','iters-a-val',v=>v);
wire('iters-b','iters-b-val',v=>v);

document.getElementById('reverb-mix').addEventListener('input', updateReverbMix);

function syncFormMode() {
    const aba=document.getElementById('form-mode').value==='aba';
    document.getElementById('row-iters-a').style.display=aba?'flex':'none';
    document.getElementById('row-iters-b').style.display=aba?'flex':'none';
}
document.getElementById('form-mode').addEventListener('change', syncFormMode);
syncFormMode();

document.querySelectorAll('.preset-btn').forEach(b=>b.addEventListener('click',()=>{
    document.querySelectorAll('.preset-btn').forEach(x=>x.classList.remove('selected'));
    b.classList.add('selected');
    selectedPCs.clear();
    b.dataset.set.split(',').map(Number).forEach(p=>selectedPCs.add(p));
    syncGridHighlights(); updateBanner(); updateSetInfo(); drawClock(); drawMatrix();
}));

document.getElementById('btn-load-manual').addEventListener('click',()=>{
    const vals=document.getElementById('manual-input').value
        .split(',').map(s=>parseInt(s.trim())).filter(n=>!isNaN(n)&&n>=0&&n<=11);
    if(!vals.length){setStatus('⚠ Enter comma-separated numbers 0–11.');return;}
    selectedPCs.clear(); vals.forEach(p=>selectedPCs.add(p));
    syncGridHighlights(); updateBanner(); updateSetInfo(); drawClock(); drawMatrix();
});

document.getElementById('btn-clear').addEventListener('click',()=>{
    selectedPCs.clear();
    document.querySelectorAll('.preset-btn').forEach(b=>b.classList.remove('selected'));
    syncGridHighlights(); updateBanner(); updateSetInfo(); drawClock(); drawMatrix();
});

document.getElementById('btn-convert').addEventListener('click', doConvert);
document.getElementById('converter-input').addEventListener('keydown', e=>{ if(e.key==='Enter') doConvert(); });
document.querySelectorAll('[data-op]').forEach(b=>b.addEventListener('click',()=>addToChain(b.dataset.op)));
document.getElementById('btn-clear-chain').addEventListener('click',()=>{ chainOps=[]; renderChain(); });
document.querySelectorAll('.load-example').forEach(b=>b.addEventListener('click',()=>loadExample(Number(b.dataset.piece))));
document.getElementById('preview-t').addEventListener('click',()=>{ const n=parseInt(document.getElementById('n-value').value)||0; previewOp(s=>transpose(s,n),`T${n}`); });
document.getElementById('preview-i').addEventListener('click',()=>{ const n=parseInt(document.getElementById('n-value').value)||0; previewOp(s=>invert(s,n),`T${n}I`); });
document.getElementById('preview-r').addEventListener('click',()=>previewOp(s=>retrograde(s),'R'));
document.getElementById('preview-ri').addEventListener('click',()=>{ const n=parseInt(document.getElementById('n-value').value)||0; previewOp(s=>retrogradeInversion(s,n),`T${n}RI`); });

document.getElementById('btn-generate').addEventListener('click',async()=>{
    const ctx=getAudioContext(); await ctx.resume();
    if(!masterGain) setupAudioGraph();
    stopPlayback(false); generateComposition();
});
document.getElementById('btn-play').addEventListener('click',async()=>{
    const ctx=getAudioContext(); await ctx.resume();
    if(!masterGain) setupAudioGraph();
    playSequence();
});
document.getElementById('btn-stop').addEventListener('click',()=>stopPlayback());
document.getElementById('btn-midi').addEventListener('click',exportMIDI);
document.getElementById('base-midi').addEventListener('change',()=>{ if(steps.length) renderStepCards(); });

buildPitchGrid(); drawClock(); drawMatrix(); fillAllTracks();