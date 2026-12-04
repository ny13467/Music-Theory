'use strict';
/* =========================================================
   おんがく理論ラボ
   音名・度数・コードなどの基礎ロジック + Web Audio 再生
   ========================================================= */

// ---------- 音名ユーティリティ ----------
const SHARP_NAMES = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const FLAT_NAMES  = ['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
const KANA = ['ド','ド♯','レ','レ♯','ミ','ファ','ファ♯','ソ','ソ♯','ラ','ラ♯','シ'];
const LETTERS = ['C','D','E','F','G','A','B'];
const LETTER_PC = {C:0, D:2, E:4, F:5, G:7, A:9, B:11};

const BASE = 60; // C4 = MIDI 60 を基準に使う

function pc(midi){ return ((midi % 12) + 12) % 12; }
function freq(midi){ return 440 * Math.pow(2, (midi - 69) / 12); }
function nameSharp(midi){ return SHARP_NAMES[pc(midi)] + (Math.floor(midi / 12) - 1); }
function nameKana(midi){ return KANA[pc(midi)]; }

/* 音名のスペル（文字＋臨時記号）を返す。キーやスケールの文脈で正しく綴るため、
   目標の文字（letter）を指定できる。 */
function spell(midi, letter){
  const octave = Math.floor(midi / 12) - 1;
  if(!letter){
    const n = SHARP_NAMES[pc(midi)];
    return { text: n, letter: n.replace('♯',''), acc: n.includes('♯') ? 1 : 0, octave };
  }
  let diff = pc(midi) - LETTER_PC[letter];
  if(diff > 6) diff -= 12;
  if(diff < -6) diff += 12;
  const accStr = diff === 1 ? '♯' : diff === -1 ? '♭' : diff === 2 ? '𝄪' : '';
  return { text: letter + accStr, letter, acc: diff, octave };
}
function diatonicIndex(letter, octave){ return octave * 7 + LETTERS.indexOf(letter); }

// ---------- Web Audio ----------
let audioCtx = null, masterGain = null;
function ensureAudio(){
  if(!audioCtx){
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(audioCtx.destination);
  }
  if(audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
/* ピアノ風の音色：基本波＋倍音、指数減衰 */
function playTone(midi, when = 0, dur = 0.9, vol = 1){
  const ctx = ensureAudio();
  const t = ctx.currentTime + when;
  const f = freq(midi);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.55 * vol, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0008, t + Math.max(dur, 0.35));
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = Math.min(5200, f * 6 + 800);
  filter.Q.value = 0.4;
  const parts = [ [1, 'triangle', 1], [2, 'sine', 0.35], [3, 'sine', 0.12] ];
  const oscs = parts.map(([mult, type, amp]) => {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = f * mult;
    const g = ctx.createGain(); g.gain.value = amp;
    o.connect(g); g.connect(filter);
    o.start(t); o.stop(t + Math.max(dur, 0.35) + 0.1);
    return o;
  });
  filter.connect(gain); gain.connect(masterGain);
  return oscs;
}
function playNotes(midis, { stagger = 0, dur = 0.9, vol = 1 } = {}){
  ensureAudio();
  midis.forEach((m, i) => playTone(m, i * stagger, dur, vol));
}
/* メトロノーム／クリック音 */
function playClick(when = 0, accent = false){
  const ctx = ensureAudio();
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = 'square';
  o.frequency.value = accent ? 1560 : 980;
  const g = ctx.createGain();
  g.gain.setValueAtTime(accent ? 0.30 : 0.18, t);
  g.gain.exponentialRampToValueAtTime(0.0008, t + 0.06);
  o.connect(g); g.connect(masterGain);
  o.start(t); o.stop(t + 0.08);
}

// ---------- ピアノ鍵盤コンポーネント ----------
const BLACK_AFTER = { 0:true, 2:true, 5:true, 7:true, 9:true }; // その白鍵の右に黒鍵がある音
function buildPiano(container, { from = 48, to = 83, onKey = null } = {}){
  container.innerHTML = '';
  const piano = document.createElement('div');
  piano.className = 'piano';
  const keyEls = new Map();
  // 白鍵を並べ、黒鍵を絶対配置する
  let whiteIndex = 0;
  const whiteWidthPct = 100 / countWhites(from, to);
  for(let m = from; m <= to; m++){
    if(isBlack(m)) continue;
    const w = document.createElement('button');
    w.className = 'key-white'; w.type = 'button';
    w.dataset.midi = m;
    const label = document.createElement('span');
    label.className = 'klabel';
    if(pc(m) === 0) label.innerHTML = `C<small>${nameKana(m)}${Math.floor(m/12)-1}</small>`;
    else label.textContent = nameKana(m);
    w.appendChild(label);
    w.addEventListener('click', () => { playTone(m, 0, 1); flashKey(keyEls, m); if(onKey) onKey(m); });
    piano.appendChild(w);
    keyEls.set(m, w);
    // 右隣の黒鍵
    if(BLACK_AFTER[pc(m)] && m + 1 <= to){
      const b = document.createElement('button');
      b.className = 'key-black'; b.type = 'button';
      b.dataset.midi = m + 1;
      b.style.left = `calc(${(whiteIndex + 1) * whiteWidthPct}% - 13px)`;
      b.addEventListener('click', () => { playTone(m + 1, 0, 1); flashKey(keyEls, m + 1); if(onKey) onKey(m + 1); });
      piano.appendChild(b);
      keyEls.set(m + 1, b);
    }
    whiteIndex++;
  }
  container.appendChild(piano);
  return {
    els: keyEls,
    highlight(midis, rootMidi = null){
      keyEls.forEach((el, m) => {
        el.classList.toggle('hl', midis.includes(m) && m !== rootMidi);
        el.classList.toggle('hl-root', m === rootMidi);
      });
    },
    clear(){ keyEls.forEach(el => el.classList.remove('hl','hl-root','playing')); }
  };
}
function isBlack(m){ return [1,3,6,8,10].includes(pc(m)); }
function countWhites(from, to){ let n = 0; for(let m = from; m <= to; m++) if(!isBlack(m)) n++; return n; }
function flashKey(keyEls, midi){
  const el = keyEls.get(midi);
  if(!el) return;
  el.classList.add('playing');
  setTimeout(() => el.classList.remove('playing'), 320);
}
function flashSequence(piano, midis, stepMs = 300){
  midis.forEach((m, i) => setTimeout(() => flashKey(piano.els, m), i * stepMs));
}

// ---------- 五線譜（ト音記号のみ・簡易） ----------
/* midis: [{midi, letter?}] を右へ並べて描く */
function drawStaff(svg, notes, { color = '#26241f' } = {}){
  const W = 640, top = 34, lineGap = 11;
  const linesY = [0,1,2,3,4].map(i => top + i * lineGap); // 上から F5 D5 B4 G4 E4
  let html = '';
  linesY.forEach(y => { html += `<line x1="14" y1="${y}" x2="${W-14}" y2="${y}" stroke="#8a8474" stroke-width="1.2"/>`; });
  html += `<text x="18" y="${top + 40}" font-size="56" fill="${color}">𝄞</text>`;
  // E4 の線（最下線）を diatonic index の基準にする
  const baseIdx = diatonicIndex('E', 4);
  const baseY = linesY[4];
  const x0 = 84, dx = Math.min(64, (W - x0 - 30) / Math.max(notes.length, 1));
  notes.forEach((n, i) => {
    const s = spell(n.midi, n.letter);
    const idx = diatonicIndex(s.letter, s.octave);
    const y = baseY - (idx - baseIdx) * (lineGap / 2);
    const x = x0 + i * dx;
    // 加線
    for(let ly = baseY + lineGap; ly <= y + 1; ly += lineGap)
      html += `<line x1="${x-13}" y1="${ly}" x2="${x+13}" y2="${ly}" stroke="#8a8474" stroke-width="1.2"/>`;
    for(let ly = linesY[0] - lineGap; ly >= y - 1; ly -= lineGap)
      html += `<line x1="${x-13}" y1="${ly}" x2="${x+13}" y2="${ly}" stroke="#8a8474" stroke-width="1.2"/>`;
    const acc = s.acc === 1 ? '♯' : s.acc === -1 ? '♭' : '';
    if(acc) html += `<text x="${x-26}" y="${y+6}" font-size="20" fill="${color}">${acc}</text>`;
    html += `<ellipse cx="${x}" cy="${y}" rx="9" ry="6.4" fill="${color}" transform="rotate(-16 ${x} ${y})"/>`;
    html += `<line x1="${x+8.4}" y1="${y}" x2="${x+8.4}" y2="${y-40}" stroke="${color}" stroke-width="1.6"/>`;
    html += `<text x="${x}" y="${top + 108}" font-size="13" text-anchor="middle" fill="#6f6a5e">${s.text}</text>`;
  });
  svg.innerHTML = html;
}

// ---------- レッスン構成・ナビゲーション ----------
const LESSONS = [
  { id:'home',         title:'ホーム',                    desc:'全体マップと学び方' },
  { id:'notes',        title:'1. 音の名前と鍵盤',          desc:'白鍵・黒鍵・半音と全音' },
  { id:'scales',       title:'2. 音階（スケール）',        desc:'メジャー／マイナー／ペンタトニック' },
  { id:'intervals',    title:'3. 度数（インターバル）',    desc:'2音の距離を数える' },
  { id:'chords',       title:'4. コード（三和音）',        desc:'3度を積んで作る和音' },
  { id:'chords7',      title:'5. 四和音とテンション',      desc:'セブンスコードの響き' },
  { id:'circle',       title:'6. 五度圏',                  desc:'キーの地図' },
  { id:'progressions', title:'7. ダイアトニックと進行',    desc:'定番パターンを聴く' },
  { id:'rhythm',       title:'8. リズムと拍子',            desc:'メトロノームと音符の長さ' },
  { id:'quiz',         title:'9. 耳トレ・クイズ',          desc:'度数・コード・スケール当て' },
  { id:'modes',        title:'11. モード詳論',             desc:'7つの旋法と特性音' },
  { id:'functions',    title:'12. 機能和声とカデンツ',     desc:'T・S・D と終止形、二次ドミナント' },
  { id:'borrowed',     title:'13. 借用和音と転調',         desc:'モーダルインターチェンジ' },
  { id:'tensions',     title:'14. テンションとヴォイシング', desc:'9・11・13度とルートレス' },
  { id:'glossary',     title:'15. 用語集・まとめ表',       desc:'言葉の確認' },
];
const DONE_KEY = 'ongaku-lab-done-v1';
function loadDone(){ try { return JSON.parse(localStorage.getItem(DONE_KEY)) || {}; } catch { return {}; } }
function saveDone(d){ localStorage.setItem(DONE_KEY, JSON.stringify(d)); }

function showLesson(id){
  document.querySelectorAll('.lesson').forEach(s => s.classList.toggle('visible', s.id === 'lesson-' + id));
  document.querySelectorAll('#sidebar button').forEach(b => b.classList.toggle('active', b.dataset.go === id));
  if(location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function refreshProgress(){
  const done = loadDone();
  const targets = LESSONS.filter(l => l.id !== 'home');
  const n = targets.filter(l => done[l.id]).length;
  const pct = Math.round(n / targets.length * 100);
  document.getElementById('progress-fill').style.width = pct + '%';
  document.getElementById('progress-label').textContent = `学習進度 ${pct}%（${n}/${targets.length}）`;
  document.querySelectorAll('#sidebar button').forEach(b => {
    const mark = b.querySelector('.done');
    if(mark) mark.textContent = done[b.dataset.go] ? '✓' : '';
  });
  document.querySelectorAll('[data-complete]').forEach(btn => {
    const doneThis = !!done[btn.dataset.complete];
    btn.textContent = doneThis ? '✓ 完了済み（押すと取り消し）' : '✓ このレッスンを完了にする';
    btn.classList.toggle('done-state', doneThis);
  });
}
function initNav(){
  const nav = document.getElementById('sidebar');
  LESSONS.forEach(l => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.go = l.id;
    b.innerHTML = `<span>${l.title}</span><span class="done"></span>`;
    b.addEventListener('click', () => showLesson(l.id));
    nav.appendChild(b);
  });
  const grid = document.getElementById('map-grid');
  LESSONS.filter(l => l.id !== 'home').forEach(l => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<b>${l.title}</b><span>${l.desc}</span>`;
    b.addEventListener('click', () => showLesson(l.id));
    grid.appendChild(b);
  });
  document.querySelectorAll('[data-complete]').forEach(btn => {
    btn.addEventListener('click', () => {
      const done = loadDone();
      const id = btn.dataset.complete;
      done[id] = !done[id];
      if(!done[id]) delete done[id];
      saveDone(done); refreshProgress();
    });
  });
  const start = (location.hash || '#home').slice(1);
  showLesson(LESSONS.some(l => l.id === start) ? start : 'home');
  refreshProgress();
}

// ---------- セレクトの選択肢を作る ----------
function fillRootSelect(sel, defaultMidi = BASE){
  const roots = [];
  for(let m = BASE; m < BASE + 12; m++) roots.push(m);
  sel.innerHTML = roots.map(m =>
    `<option value="${m}" ${m === defaultMidi ? 'selected' : ''}>${SHARP_NAMES[pc(m)]}（${nameKana(m)}）</option>`).join('');
}

// =========================================================
// 1. 音の名前と鍵盤
// =========================================================
function initNotes(){
  const readout = document.getElementById('note-readout');
  const staff = document.getElementById('staff-notes');
  buildPiano(document.getElementById('piano-notes'), {
    from: 48, to: 83,
    onKey(m){
      drawStaff(staff, [{ midi: m }]);
      const s = spell(m);
      readout.textContent = `${s.text}（${nameKana(m)}）— MIDI番号 ${m}、周波数 約${freq(m).toFixed(1)} Hz`;
    }
  });
  drawStaff(staff, [{ midi: 60 }]);
  readout.textContent = '中央のド（C4）を表示しています。鍵盤を押してみてください。';

  document.querySelector('[data-play-octave]').addEventListener('click', () => {
    playNotes([60, 72], { stagger: 0.55, dur: 1.1 });
  });
  document.querySelector('[data-play-chromatic]').addEventListener('click', () => {
    const seq = []; for(let m = 60; m <= 72; m++) seq.push(m);
    playNotes(seq, { stagger: 0.22, dur: 0.5 });
  });

  // 半音・全音の階段
  const stair = document.getElementById('stair');
  const names = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B','C'];
  names.forEach((n, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'step';
    b.style.height = (34 + i * 9) + 'px';
    b.style.background = isBlack(60 + i) ? '#4a463c' : 'var(--accent-2)';
    b.innerHTML = `${n}<small>${i === 0 ? '基準' : '半音 +' + i}</small>`;
    b.addEventListener('click', () => playTone(60 + i, 0, 0.8));
    stair.appendChild(b);
  });
}

// =========================================================
// 2. スケール
// =========================================================
const SCALES = {
  major:      { label:'メジャースケール（長音階）', steps:[0,2,4,5,7,9,11], desc:'明るく安定した響き。あらゆる理論の基準になるスケールです。', formula:'全 全 半 全 全 全 半' },
  minor:      { label:'ナチュラルマイナー（短音階）', steps:[0,2,3,5,7,8,10], desc:'暗く切ない響き。メジャーの6音目から始めた並び（平行調）と同じです。', formula:'全 半 全 全 半 全 全' },
  hminor:     { label:'ハーモニックマイナー', steps:[0,2,3,5,7,8,11], desc:'7音目を半音上げたマイナー。ドミナントへの解決感が強まり、少しエキゾチックな香り。', formula:'全 半 全 全 半 増2 半' },
  mminor:     { label:'メロディックマイナー（上行）', steps:[0,2,3,5,7,9,11], desc:'6音目と7音目を上げたマイナー。ジャズで多用される滑らかなマイナー感。', formula:'全 半 全 全 全 全 半' },
  pentaMajor: { label:'メジャーペンタトニック', steps:[0,2,4,7,9], desc:'メジャーから4・7音目を抜いた5音階。ヨナ抜き音階にも通じ、外しにくい万能スケール。', formula:'全 全 増2* 全 増2*（*は全音+半音）' },
  pentaMinor: { label:'マイナーペンタトニック', steps:[0,3,5,7,10], desc:'ロック／ブルースの花形。ギターアドリブの第一歩はこれです。', formula:'短3 全 全 短3 全' },
  blues:      { label:'ブルーススケール', steps:[0,3,5,6,7,10], desc:'マイナーペンタに♭5（ブルーノート）を加えた6音階。粘るような個性の源。', formula:'短3 全 半 半 短3 全' },
  dorian:     { label:'ドリアン', steps:[0,2,3,5,7,9,10], desc:'マイナーだけど少し明るい。ファンクやジャズの定番モード。', formula:'全 半 全 全 全 半 全' },
  mixolydian: { label:'ミクソリディアン', steps:[0,2,4,5,7,9,10], desc:'メジャーだけど7音目が♭。ロックンロールやブルースロックの色。', formula:'全 全 半 全 全 半 全' },
  whole:      { label:'ホールトーン（全音音階）', steps:[0,2,4,6,8,10], desc:'全部全音の6音階。浮遊感・夢のような不安定さ。ドビュッシーが好んで使いました。', formula:'全 全 全 全 全 全' },
};
/* スケールの正しい綴り（文字の並び）を計算する。7音スケールは文字を1つずつ進める */
function spellScale(rootMidi, steps){
  const rootLetter = SHARP_NAMES[pc(rootMidi)].replace('♯','');
  const startIdx = LETTERS.indexOf(rootLetter);
  return steps.map((st, i) => {
    const midi = rootMidi + st;
    let letter = null;
    if(steps.length === 7 || steps.length === 6 && false) letter = LETTERS[(startIdx + i) % 7];
    if(steps.length === 7) letter = LETTERS[(startIdx + i) % 7];
    const oct = Math.floor(midi / 12) - 1 + ((startIdx + i) >= 7 && LETTERS[(startIdx + i) % 7] === 'C' && pc(midi) < pc(rootMidi) ? 0 : 0);
    return { midi, letter };
  });
}
function initScales(){
  const rootSel = document.getElementById('scale-root');
  const typeSel = document.getElementById('scale-type');
  fillRootSelect(rootSel);
  typeSel.innerHTML = Object.entries(SCALES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  const piano = buildPiano(document.getElementById('piano-scale'), { from: 48, to: 83 });
  const staff = document.getElementById('staff-scale');

  function current(){
    const root = parseInt(rootSel.value, 10);
    const sc = SCALES[typeSel.value];
    return { root, sc, midis: sc.steps.map(s => root + s) };
  }
  function render(){
    const { root, sc, midis } = current();
    document.getElementById('scale-desc').textContent = sc.desc;
    document.getElementById('scale-formula').textContent = sc.formula;
    piano.highlight([...midis, root + 12], root);
    const spelled = spellScale(root, sc.steps);
    drawStaff(staff, [...spelled, { midi: root + 12, letter: spelled[0].letter }]);
    document.getElementById('scale-notes').textContent =
      '構成音：' + midis.map(m => spell(m, spellScale(root, sc.steps).find(x => x.midi === m)?.letter).text).join(' – ') +
      ` – ${SHARP_NAMES[pc(root)]}`;
  }
  rootSel.addEventListener('change', render);
  typeSel.addEventListener('change', render);
  document.getElementById('scale-play-up').addEventListener('click', () => {
    const { root, midis } = current();
    const seq = [...midis, root + 12];
    playNotes(seq, { stagger: 0.28, dur: 0.7 });
    flashSequence(piano, seq, 280);
  });
  document.getElementById('scale-play-updown').addEventListener('click', () => {
    const { root, midis } = current();
    const up = [...midis, root + 12];
    const seq = [...up, ...midis.slice().reverse()];
    playNotes(seq, { stagger: 0.24, dur: 0.6 });
    flashSequence(piano, seq, 240);
  });
  render();
}

// =========================================================
// 3. 度数
// =========================================================
const INTERVALS = [
  { semi:0,  name:'完全1度（ユニゾン）', short:'P1',  feel:'まったく同じ音' },
  { semi:1,  name:'短2度',  short:'m2', feel:'半音。緊張感が強い（ジョーズのテーマ）' },
  { semi:2,  name:'長2度',  short:'M2', feel:'全音。歩くような距離' },
  { semi:3,  name:'短3度',  short:'m3', feel:'マイナーの色。少し暗い' },
  { semi:4,  name:'長3度',  short:'M3', feel:'メジャーの色。明るい' },
  { semi:5,  name:'完全4度', short:'P4', feel:'浮いた感じ。結婚行進曲の出だし' },
  { semi:6,  name:'三全音（増4度／減5度）', short:'TT', feel:'最も不安定。悪魔の音程とも' },
  { semi:7,  name:'完全5度', short:'P5', feel:'力強く澄んだ響き。パワーコード' },
  { semi:8,  name:'短6度',  short:'m6', feel:'切なさのある広がり' },
  { semi:9,  name:'長6度',  short:'M6', feel:'温かく開けた響き' },
  { semi:10, name:'短7度',  short:'m7', feel:'ブルージーな渋み' },
  { semi:11, name:'長7度',  short:'M7', feel:'オクターブ寸前のきらめき' },
  { semi:12, name:'完全8度（オクターブ）', short:'P8', feel:'同じ音の高い版。虹の彼方に、の出だし' },
];
function initIntervals(){
  const table = document.getElementById('interval-table');
  const piano = buildPiano(document.getElementById('piano-interval'), { from: 48, to: 83 });
  const readout = document.getElementById('interval-readout');
  let html = '<table><tr><th>度数</th><th>半音の数</th><th>響きの印象</th><th>聴く</th></tr>';
  INTERVALS.forEach(iv => {
    html += `<tr><td><b>${iv.name}</b>（${iv.short}）</td><td>${iv.semi}</td><td>${iv.feel}</td>
      <td><button class="btn" data-iv="${iv.semi}" data-mode="melodic">順番に</button>
      <button class="btn secondary" data-iv="${iv.semi}" data-mode="harmonic">和音で</button></td></tr>`;
  });
  html += '</table>';
  table.innerHTML = html;
  table.querySelectorAll('[data-iv]').forEach(btn => {
    btn.addEventListener('click', () => {
      const semi = parseInt(btn.dataset.iv, 10);
      const iv = INTERVALS[semi];
      const notes = [BASE, BASE + semi];
      piano.highlight(notes, BASE);
      readout.textContent = `C（ド）から ${iv.name}：${SHARP_NAMES[pc(BASE + semi)]}（${nameKana(BASE + semi)}）まで、半音 ${semi} 個分`;
      if(btn.dataset.mode === 'melodic'){
        playNotes(notes, { stagger: 0.5, dur: 1 });
        flashSequence(piano, notes, 500);
      } else {
        playNotes(notes, { stagger: 0, dur: 1.2 });
      }
    });
  });
}

// =========================================================
// 4. コード（三和音）／5. 四和音
// =========================================================
const TRIADS = {
  major: { label:'メジャー', symbol:'', steps:[0,4,7], parts:['ルート','長3度','完全5度'], desc:'長3度＋短3度の積み重ね。明るく安定した基本のコード。' },
  minor: { label:'マイナー', symbol:'m', steps:[0,3,7], parts:['ルート','短3度','完全5度'], desc:'短3度＋長3度。メジャーと比べて真ん中の音が半音低く、暗い響き。' },
  dim:   { label:'ディミニッシュ', symbol:'dim', steps:[0,3,6], parts:['ルート','短3度','減5度'], desc:'短3度＋短3度。窮屈で緊張感が高く、次のコードへ進みたがります。' },
  aug:   { label:'オーギュメント', symbol:'aug', steps:[0,4,8], parts:['ルート','長3度','増5度'], desc:'長3度＋長3度。宙に浮いたような不思議な広がり。' },
  sus4:  { label:'サスフォー', symbol:'sus4', steps:[0,5,7], parts:['ルート','完全4度','完全5度'], desc:'3度を4度に吊るした形。解決前の「ため」の響き。' },
};
const SEVENTHS = {
  maj7:  { label:'メジャーセブン', symbol:'maj7', steps:[0,4,7,11], parts:['ルート','長3度','完全5度','長7度'], desc:'爽やかで洗練された響き。シティポップやボサノバの彩り。' },
  dom7:  { label:'ドミナントセブン', symbol:'7', steps:[0,4,7,10], parts:['ルート','長3度','完全5度','短7度'], desc:'三全音を含む推進力のあるコード。トニック（三和音のI）に解決したがります。' },
  m7:    { label:'マイナーセブン', symbol:'m7', steps:[0,3,7,10], parts:['ルート','短3度','完全5度','短7度'], desc:'メロウで丸い響き。ネオソウル、R&B、チル系の中心選手。' },
  mM7:   { label:'マイナーメジャーセブン', symbol:'mM7', steps:[0,3,7,11], parts:['ルート','短3度','完全5度','長7度'], desc:'暗さと輝きが同居する、映画音楽のような妖しい響き。' },
  m7b5:  { label:'ハーフディミニッシュ', symbol:'m7(♭5)', steps:[0,3,6,10], parts:['ルート','短3度','減5度','短7度'], desc:'ジャズの ii–V–I 進行の出発点になるコード。' },
  dim7:  { label:'ディミニッシュセブン', symbol:'dim7', steps:[0,3,6,9], parts:['ルート','短3度','減5度','減7度'], desc:'短3度だけで積んだ対称形。転調の橋渡しに使われます。' },
  add9:  { label:'アドナイン', symbol:'add9', steps:[0,4,7,14], parts:['ルート','長3度','完全5度','9度'], desc:'三和音に9度（2度の1オクターブ上）を足した、透明感のある響き。' },
  six:   { label:'シックス', symbol:'6', steps:[0,4,7,9], parts:['ルート','長3度','完全5度','長6度'], desc:'maj7より穏やかな甘さ。古いジャズやハワイアンの色。' },
};
function chordName(rootMidi, type){
  return SHARP_NAMES[pc(rootMidi)] + type.symbol;
}
function renderChordModule(prefix, types){
  const rootSel = document.getElementById(prefix + '-root');
  const typeSel = document.getElementById(prefix + '-type');
  fillRootSelect(rootSel);
  typeSel.innerHTML = Object.entries(types).map(([k, v]) =>
    `<option value="${k}">${v.label}（${SHARP_NAMES[0]}${v.symbol} の形）</option>`).join('');
  const piano = buildPiano(document.getElementById('piano-' + prefix), { from: 48, to: 83 });
  const staff = document.getElementById('staff-' + prefix);

  function current(){
    const root = parseInt(rootSel.value, 10);
    const t = types[typeSel.value];
    return { root, t, midis: t.steps.map(s => root + s) };
  }
  function render(){
    const { root, t, midis } = current();
    // コードトーンは3度ずつ積むので、文字も進めて正しく綴る（例：Cm は E♭）
    const rootLetterIdx = LETTERS.indexOf(SHARP_NAMES[pc(root)].replace('♯',''));
    const LETTER_OFFSET = { 0:0, 1:1, 2:1, 3:2, 4:2, 5:3, 6:4, 7:4, 8:4, 9:5, 10:6, 11:6 };
    const spelled = midis.map((m, i) => {
      const letter = LETTERS[(rootLetterIdx + LETTER_OFFSET[pc(m - root)]) % 7];
      return { midi: m, letter, text: spell(m, letter).text };
    });
    document.getElementById(prefix + '-desc').textContent = t.desc;
    document.getElementById(prefix + '-stack').innerHTML = spelled.map((s, i) =>
      `<div class="block ${i === 0 ? 'root' : ''}"><b>${s.text}</b><span>${t.parts[i]}</span></div>`).join('');
    document.getElementById(prefix + '-notes').textContent =
      `${chordName(root, t)} ＝ ` + spelled.map(s => `${s.text}`).join(' ＋ ');
    piano.highlight(midis, root);
    if(staff) drawStaff(staff, spelled.map(s => ({ midi: s.midi, letter: s.letter })));
  }
  rootSel.addEventListener('change', render);
  typeSel.addEventListener('change', render);
  document.getElementById(prefix + '-play-block').addEventListener('click', () => {
    const { midis } = current();
    playNotes(midis, { dur: 1.4 });
    midis.forEach(m => flashKey(piano.els, m));
  });
  document.getElementById(prefix + '-play-arp').addEventListener('click', () => {
    const { midis } = current();
    playNotes(midis, { stagger: 0.26, dur: 0.9 });
    flashSequence(piano, midis, 260);
  });
  render();
  return { current };
}
function initChords(){ renderChordModule('chord', TRIADS); }
function initChords7(){ renderChordModule('chord7', SEVENTHS); }

// =========================================================
// 6. 五度圏
// =========================================================
const CIRCLE_KEYS = [
  // [表示名, ルートpc, ♯/♭数（+は♯）, 平行短調]
  ['C', 0, 0, 'Am'], ['G', 7, 1, 'Em'], ['D', 2, 2, 'Bm'], ['A', 9, 3, 'F♯m'],
  ['E', 4, 4, 'C♯m'], ['B', 11, 5, 'G♯m'], ['G♭', 6, -6, 'E♭m'], ['D♭', 1, -5, 'B♭m'],
  ['A♭', 8, -4, 'Fm'], ['E♭', 3, -3, 'Cm'], ['B♭', 10, -2, 'Gm'], ['F', 5, -1, 'Dm'],
];
let circleSelected = 0;
function initCircle(){
  const svg = document.getElementById('circle-svg');
  const cx = 210, cy = 210, R = 158;
  let html = '';
  CIRCLE_KEYS.forEach(([name], i) => {
    const ang = (i * 30 - 90) * Math.PI / 180;
    const x = cx + R * Math.cos(ang), y = cy + R * Math.sin(ang);
    html += `<g class="circle-key" data-idx="${i}">
      <circle cx="${x}" cy="${y}" r="33"></circle>
      <text x="${x}" y="${y + 2}">${name}</text>
      <text class="minor" x="${x}" y="${y + 19}">${CIRCLE_KEYS[i][3]}</text></g>`;
  });
  html += `<text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="15" font-weight="700" fill="#6f6a5e">五度圏</text>
           <text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="11.5" fill="#6f6a5e">クリックで詳細</text>`;
  svg.innerHTML = html;

  const detail = document.getElementById('circle-detail');
  function render(){
    svg.querySelectorAll('.circle-key').forEach((g, i) => g.classList.toggle('selected', i === circleSelected));
    const [name, rootPc, accCount, minorName] = CIRCLE_KEYS[circleSelected];
    const sig = accCount === 0 ? '調号なし' : accCount > 0 ? `♯ × ${accCount}` : `♭ × ${-accCount}`;
    const rootMidi = BASE + ((rootPc - 0 + 12) % 12);
    const scaleNotes = SCALES.major.steps.map(s => SHARP_NAMES[pc(rootMidi + s)]).join(' – ');
    const dia = diatonicChords(rootMidi, 'major').map(c => c.name).join(' / ');
    detail.innerHTML = `<b>${name} メジャーキー</b>（平行短調：${minorName}）<br>
      調号：${sig}<br>スケール：${scaleNotes}<br>ダイアトニックコード：${dia}`;
  }
  svg.querySelectorAll('.circle-key').forEach(g => {
    g.addEventListener('click', () => { circleSelected = parseInt(g.dataset.idx, 10); render(); });
  });
  document.getElementById('circle-play-scale').addEventListener('click', () => {
    const rootMidi = BASE + CIRCLE_KEYS[circleSelected][1];
    playNotes([...SCALES.major.steps.map(s => rootMidi + s), rootMidi + 12], { stagger: 0.26, dur: 0.7 });
  });
  document.getElementById('circle-play-chord').addEventListener('click', () => {
    const rootMidi = BASE + CIRCLE_KEYS[circleSelected][1];
    playNotes([0, 4, 7].map(s => rootMidi + s), { dur: 1.4 });
  });
  render();
}

// =========================================================
// 7. ダイアトニックコードと進行
// =========================================================
const MAJOR_DEGREES = [
  { roman:'I',   type:'major' }, { roman:'ii',  type:'minor' }, { roman:'iii', type:'minor' },
  { roman:'IV',  type:'major' }, { roman:'V',   type:'major' }, { roman:'vi',  type:'minor' },
  { roman:'vii°', type:'dim' },
];
const MINOR_DEGREES = [
  { roman:'i',   type:'minor' }, { roman:'ii°', type:'dim' }, { roman:'III', type:'major' },
  { roman:'iv',  type:'minor' }, { roman:'v',   type:'minor' }, { roman:'VI',  type:'major' },
  { roman:'VII', type:'major' },
];
function diatonicChords(keyRootMidi, mode){
  const scaleSteps = mode === 'major' ? SCALES.major.steps : SCALES.minor.steps;
  const degrees = mode === 'major' ? MAJOR_DEGREES : MINOR_DEGREES;
  return degrees.map((d, i) => {
    const root = keyRootMidi + scaleSteps[i];
    const t = TRIADS[d.type];
    return { roman: d.roman, root, type: d.type, name: chordName(root, t), midis: t.steps.map(s => root + s) };
  });
}
const PROGRESSIONS = [
  { id:'p1564', name:'I–V–vi–IV（王道進行／ポップパンク進行）', deg:[0,4,5,3], mode:'major',
    desc:'J-POPの王道進行。明るさと切なさが循環し、サビの定番です。' },
  { id:'p1645', name:'I–vi–IV–V（小室進行の原型）', deg:[0,5,3,4], mode:'major',
    desc:'90年代J-POPを支えた進行。I–vi の落差がドラマを作ります。' },
  { id:'p251', name:'ii–V–I（ツーファイブワン）', deg:[1,4,0], mode:'major',
    desc:'ジャズの最重要進行。五度圏を反時計回りに進む、最も自然な解決。' },
  { id:'p6415', name:'vi–IV–I–V（カノン進行の変形）', deg:[5,3,0,4], mode:'major',
    desc:'パッヘルベルのカノンに由来する、永遠に回り続ける安心感のある進行。' },
  { id:'p145', name:'I–IV–V（スリーコード）', deg:[0,3,4], mode:'major',
    desc:'ロックンロールとブルースの骨格。3つのコードだけで曲が成立します。' },
  { id:'m1656', name:'i–VI–III–VII（アンダルシア／マイナー王道）', deg:[0,5,2,6], mode:'minor',
    desc:'マイナーキーの定番循環。情熱的で、フラメンコにも通じる下降感。' },
  { id:'m154', name:'i–VII–VI–VII（マイナーの循環）', deg:[0,6,5,6], mode:'minor',
    desc:'ロックやメタルで多用される、重厚なマイナー循環進行。' },
];
let progTimer = null;
function initProgressions(){
  const keySel = document.getElementById('prog-key');
  const modeSel = document.getElementById('prog-mode');
  const presetSel = document.getElementById('prog-preset');
  const tempo = document.getElementById('prog-tempo');
  const piano = buildPiano(document.getElementById('piano-prog'), { from: 48, to: 83 });
  fillRootSelect(keySel);
  presetSel.innerHTML = PROGRESSIONS.map(p => `<option value="${p.id}">${p.name}</option>`).join('');

  function renderTable(){
    const root = parseInt(keySel.value, 10);
    const chords = diatonicChords(root, modeSel.value);
    let html = '<table><tr><th>度数</th><th>コード</th><th>種類</th></tr>';
    chords.forEach(c => {
      html += `<tr><td><b>${c.roman}</b></td><td><button class="chip-btn" data-root="${c.root}" data-type="${c.type}">${c.name}</button></td><td>${TRIADS[c.type].label}</td></tr>`;
    });
    html += '</table>';
    const table = document.getElementById('diatonic-table');
    table.innerHTML = html;
    table.querySelectorAll('[data-root]').forEach(b => {
      b.addEventListener('click', () => {
        const t = TRIADS[b.dataset.type];
        const r = parseInt(b.dataset.root, 10);
        const midis = t.steps.map(s => r + s);
        playNotes(midis, { dur: 1.2 });
        piano.highlight(midis, r);
      });
    });
  }
  function renderPresetDesc(){
    const p = PROGRESSIONS.find(x => x.id === presetSel.value);
    document.getElementById('prog-desc').textContent = p.desc + `（${p.mode === 'major' ? 'メジャーキー' : 'マイナーキー'}で再生されます）`;
    modeSel.value = p.mode;
    renderTable();
  }
  function stopProg(){
    if(progTimer){ clearInterval(progTimer); progTimer = null; }
    document.querySelectorAll('#diatonic-table .chip-btn').forEach(b => b.classList.remove('playing-now'));
  }
  document.getElementById('prog-stop').addEventListener('click', stopProg);
  document.getElementById('prog-play').addEventListener('click', () => {
    stopProg();
    ensureAudio();
    const p = PROGRESSIONS.find(x => x.id === presetSel.value);
    const root = parseInt(keySel.value, 10);
    const chords = diatonicChords(root, p.mode);
    const seq = p.deg.map(d => chords[d]);
    const beatMs = 60000 / parseInt(tempo.value, 10) * 2; // 1コード＝2拍
    let i = 0;
    const nowEl = document.getElementById('prog-now');
    function step(){
      const c = seq[i % seq.length];
      playNotes(c.midis, { dur: 1.6, vol: 0.9 });
      playTone(c.root - 12, 0, 1.2, 0.7); // ルートのベース音
      piano.highlight(c.midis, c.root);
      nowEl.textContent = `♪ ${c.roman} ： ${c.name}`;
      i++;
      if(i >= seq.length * 2){ /* 2周で止める */ 
        setTimeout(stopProg, beatMs);
      }
    }
    step();
    progTimer = setInterval(() => { if(i < seq.length * 2) step(); else stopProg(); }, beatMs);
  });
  tempo.addEventListener('input', () => {
    document.getElementById('prog-tempo-label').textContent = tempo.value + ' BPM';
  });
  keySel.addEventListener('change', renderTable);
  modeSel.addEventListener('change', renderTable);
  presetSel.addEventListener('change', renderPresetDesc);
  renderTable(); renderPresetDesc();
}

// =========================================================
// 8. リズムと拍子
// =========================================================
let metroTimer = null, metroBeat = 0;
function initRhythm(){
  const tempo = document.getElementById('metro-tempo');
  const sig = document.getElementById('metro-sig');
  const dots = document.getElementById('metro-dots');
  const toggle = document.getElementById('metro-toggle');

  function renderDots(){
    const n = parseInt(sig.value, 10);
    dots.innerHTML = '';
    for(let i = 0; i < n; i++){
      const d = document.createElement('div');
      d.className = 'dot' + (i === 0 ? ' accent' : '');
      dots.appendChild(d);
    }
  }
  function stopMetro(){
    if(metroTimer){ clearInterval(metroTimer); metroTimer = null; }
    toggle.textContent = '▶ メトロノーム開始';
    dots.querySelectorAll('.dot').forEach(d => d.classList.remove('on'));
  }
  toggle.addEventListener('click', () => {
    if(metroTimer){ stopMetro(); return; }
    ensureAudio();
    metroBeat = 0;
    toggle.textContent = '■ メトロノーム停止';
    const tick = () => {
      const n = parseInt(sig.value, 10);
      const beat = metroBeat % n;
      playClick(0, beat === 0);
      dots.querySelectorAll('.dot').forEach((d, i) => d.classList.toggle('on', i === beat));
      metroBeat++;
    };
    tick();
    metroTimer = setInterval(tick, 60000 / parseInt(tempo.value, 10));
  });
  tempo.addEventListener('input', () => {
    document.getElementById('metro-tempo-label').textContent = tempo.value + ' BPM';
    if(metroTimer){ stopMetro(); toggle.click(); }
  });
  sig.addEventListener('change', renderDots);
  renderDots();

  // 音符の長さ
  const values = [
    { name:'全音符', beats:4, w:320 }, { name:'2分音符', beats:2, w:160 },
    { name:'4分音符', beats:1, w:80 }, { name:'8分音符', beats:0.5, w:40 },
    { name:'16分音符', beats:0.25, w:20 },
  ];
  document.getElementById('note-values').innerHTML = values.map(v =>
    `<div class="noteval-row"><span class="nv-label">${v.name}（${v.beats}拍）</span><div class="noteval-bar" style="width:${v.w}px"></div></div>`).join('');

  // リズムパターン（1小節・8分音符グリッド8マス）
  const patterns = [
    { name:'四つ打ち', cells:[1,0,1,0,1,0,1,0], note:'4分音符でドン・ドン・ドン・ドン' },
    { name:'8ビート', cells:[1,1,1,1,1,1,1,1], note:'8分音符を均等に刻む' },
    { name:'裏拍（バックビート感）', cells:[0,1,0,1,0,1,0,1], note:'拍の裏だけを鳴らす。体が動き出すリズム' },
    { name:'3・3・2（トレシージョ）', cells:[1,0,0,1,0,0,1,0], note:'ラテン音楽の心臓部。3+3+2のグループ感' },
    { name:'シンコペーション', cells:[1,0,1,1,0,1,0,0], note:'拍を食って入ることで生まれる推進力' },
  ];
  const disp = document.getElementById('rhythm-display');
  const btnWrap = document.getElementById('rhythm-patterns');
  patterns.forEach(p => {
    const b = document.createElement('button');
    b.className = 'btn secondary'; b.type = 'button'; b.textContent = '▶ ' + p.name;
    b.addEventListener('click', () => {
      ensureAudio();
      disp.innerHTML = p.cells.map(c => `<div class="cell ${c ? 'hit' : ''}">${c ? '●' : '・'}</div>`).join('') +
        `<p class="hint" style="width:100%">${p.note}</p>`;
      const stepMs = 60000 / 112 / 2; // 112 BPM の8分音符
      for(let rep = 0; rep < 2; rep++){
        p.cells.forEach((c, i) => {
          const at = (rep * 8 + i) * stepMs / 1000;
          if(c) playTone(72, at, 0.25, 0.8);
          setTimeout(() => {
            disp.querySelectorAll('.cell').forEach((el, j) => el.classList.toggle('now', j === i));
          }, at * 1000);
        });
      }
    });
    btnWrap.appendChild(b);
  });
}

// =========================================================
// 9. 耳トレ・クイズ
// =========================================================
const quizState = { q: 0, score: 0, answer: null, mode: 'interval', busy: false };
function randOf(arr){ return arr[Math.floor(Math.random() * arr.length)]; }
function shuffle(arr){ return arr.slice().sort(() => Math.random() - 0.5); }

function quizPlay(){
  const a = quizState.answer;
  if(!a) return;
  if(quizState.mode === 'interval'){
    playNotes([BASE, BASE + a.semi], { stagger: 0.55, dur: 1 });
  } else if(quizState.mode === 'chord'){
    playNotes(a.midis, { stagger: 0.02, dur: 1.3 });
  } else {
    playNotes([...a.midis, a.midis[0] + 12], { stagger: 0.26, dur: 0.7 });
  }
}
function quizNext(){
  const area = document.getElementById('quiz-area');
  const scoreEl = document.getElementById('quiz-score');
  if(quizState.q >= 10){
    area.innerHTML = `<p class="quiz-q">終了！ ${quizState.score} / 10 正解</p>
      <p class="desc">${quizState.score >= 8 ? '素晴らしい耳です。この調子で他のモードもどうぞ。' :
        quizState.score >= 5 ? 'いい線です。レッスンに戻って聴き比べると、さらに伸びます。' :
        'まずはレッスンの表で聴き比べる練習がおすすめです。耳は必ず育ちます。'}</p>`;
    scoreEl.textContent = '';
    return;
  }
  quizState.q++;
  quizState.busy = false;
  let questionText = '', options = [];
  if(quizState.mode === 'interval'){
    const iv = randOf(INTERVALS.slice(1, 12));
    quizState.answer = iv;
    questionText = 'この2音の度数は？（低い音→高い音）';
    options = shuffle([iv, ...shuffle(INTERVALS.slice(1, 12).filter(x => x !== iv)).slice(0, 3)])
      .map(x => ({ label: x.name, value: x.semi }));
  } else if(quizState.mode === 'chord'){
    const all = { ...TRIADS, maj7: SEVENTHS.maj7, dom7: SEVENTHS.dom7, m7: SEVENTHS.m7, m7b5: SEVENTHS.m7b5 };
    const keys = Object.keys(all);
    const key = randOf(keys);
    const t = all[key];
    const root = BASE + randOf([0, 2, 4, 5, 7]);
    quizState.answer = { key, midis: t.steps.map(s => root + s) };
    questionText = `このコードの種類は？（ルートは ${SHARP_NAMES[pc(root)]}）`;
    options = shuffle([key, ...shuffle(keys.filter(k => k !== key)).slice(0, 3)])
      .map(k => ({ label: chordName(root, all[k]), value: k }));
  } else {
    const keys = ['major', 'minor', 'pentaMajor', 'pentaMinor', 'dorian', 'blues'];
    const key = randOf(keys);
    const root = BASE + randOf([0, 3, 5, 7]);
    quizState.answer = { key, midis: SCALES[key].steps.map(s => root + s) };
    questionText = `このスケールの種類は？（開始音は ${SHARP_NAMES[pc(root)]}）`;
    options = shuffle([key, ...shuffle(keys.filter(k => k !== key)).slice(0, 3)])
      .map(k => ({ label: SCALES[k].label, value: k }));
  }
  area.innerHTML = `
    <p class="quiz-q">第 ${quizState.q} 問：${questionText}</p>
    <div class="btn-row"><button class="btn" id="quiz-replay">▶ もう一度聴く</button></div>
    <div class="quiz-options">${options.map(o => `<button class="btn" data-val="${o.value}">${o.label}</button>`).join('')}</div>
    <p class="quiz-feedback" id="quiz-feedback"></p>
    <div class="btn-row"><button class="btn ghost" id="quiz-next" style="display:none">次の問題へ →</button></div>`;
  scoreEl.textContent = `スコア：${quizState.score} / ${quizState.q - 1}`;
  document.getElementById('quiz-replay').addEventListener('click', quizPlay);
  document.getElementById('quiz-next').addEventListener('click', quizNext);
  area.querySelectorAll('[data-val]').forEach(btn => {
    btn.addEventListener('click', () => {
      if(quizState.busy) return;
      quizState.busy = true;
      const fb = document.getElementById('quiz-feedback');
      const val = btn.dataset.val;
      const correct = quizState.mode === 'interval'
        ? parseInt(val, 10) === quizState.answer.semi
        : val === quizState.answer.key;
      if(correct){
        quizState.score++;
        fb.textContent = '⭕ 正解！';
        fb.className = 'quiz-feedback good';
      } else {
        const ans = quizState.mode === 'interval' ? quizState.answer.name
          : quizState.mode === 'chord' ? document.querySelector(`[data-val="${quizState.answer.key}"]`)?.textContent
          : SCALES[quizState.answer.key].label;
        fb.textContent = `❌ 正解は「${ans}」でした。もう一度聴いて比べてみましょう。`;
        fb.className = 'quiz-feedback bad';
      }
      document.getElementById('quiz-score').textContent = `スコア：${quizState.score} / ${quizState.q}`;
      document.getElementById('quiz-next').style.display = '';
    });
  });
  quizPlay();
}
function initQuiz(){
  document.getElementById('quiz-start').addEventListener('click', () => {
    quizState.mode = document.getElementById('quiz-mode').value;
    quizState.q = 0; quizState.score = 0;
    ensureAudio();
    quizNext();
  });
}

// =========================================================
// 10. 用語集
// =========================================================
const GLOSSARY = [
  ['ピッチ', '音の高さ。周波数で決まる。'],
  ['半音', '隣り合う鍵の距離。1オクターブは半音12個。'],
  ['全音', '半音2つ分の距離。'],
  ['オクターブ', '同じ音名の、次の同じ音までの距離（周波数2倍）。'],
  ['ルート（根音）', 'スケールやコードの土台になる音。'],
  ['スケール（音階）', '曲で使う音を高さ順に並べたセット。'],
  ['キー（調）', '曲の中心になるスケールの位置。例：キー＝C はハ長調。'],
  ['調号', 'キーに応じて五線譜の頭に付く ♯／♭ の指定。'],
  ['平行調', '同じ調号を持つメジャーキーとマイナーキー（例：C と Am）。'],
  ['度数', '2音の距離の数え方。完全・長・短などの種類がある。'],
  ['トライトーン（三全音）', '半音6つ分の距離（増4度／減5度）。最も不安定な音程。'],
  ['コード（和音）', '3つ以上の音を重ねたもの。'],
  ['三和音（トライアド）', 'ルート＋3度＋5度の基本コード。'],
  ['ダイアトニックコード', 'キーのスケール内の音だけで作れるコード群。'],
  ['トニック', 'キーの中心コード（I）。曲の「家」。'],
  ['ドミナント', 'V のコード。トニックに帰りたがる力を持つ。'],
  ['サブドミナント', 'IV のコード。トニックとドミナントの橋渡し。'],
  ['五度圏', '完全5度ずつキーを並べた円。調の関係の地図。'],
  ['テンション', 'コードに9度・11度・13度などを加えた彩りの音。'],
  ['シンコペーション', '拍の裏にアクセントを置いて生まれる推進力。'],
  ['BPM', '1分間の拍数。テンポの単位。'],
  ['モード（旋法）', 'スケールを始める音を変えて得られる7種の音階。特性音が性格を決める。'],
  ['特性音', 'そのモードらしさを決める音（ドリアンの♮6、リディアンの♯4など）。'],
  ['機能和声', 'コードをトニック／サブドミナント／ドミナントの役割で捉える考え方。'],
  ['カデンツ', 'フレーズの締め方。完全終止・変格終止・偽終止・半終止など。'],
  ['セカンダリードミナント', 'V 以外のコードに一時的に向けるドミナント（例：V/V）。'],
  ['借用和音', '平行短調など別のモードから借りてきたコード。モーダルインターチェンジ。'],
  ['ピボットコード', '転調の前後両方のキーに共通し、橋渡しになるコード。'],
  ['ガイドトーン', 'コードの性格を決める3度と7度の音。'],
  ['アボイドノート', '濁りの原因になるため通常避けるテンション（maj7での11度など）。'],
  ['ルートレスヴォイシング', 'ルートをベースに任せ、3・7・テンション中心で弾く並べ方。'],
  ['ドロップ2', '和音の上から2番目の音をオクターブ下げて広げるヴォイシング手法。'],
];
function initGlossary(){
  document.getElementById('glossary-list').innerHTML =
    '<dl class="glossary">' + GLOSSARY.map(([t, d]) => `<dt>${t}</dt><dd>${d}</dd>`).join('') + '</dl>';
  let html = '<table><tr><th>半音の数</th><th>度数</th><th>C からの例</th></tr>';
  INTERVALS.forEach(iv => {
    html += `<tr><td>${iv.semi}</td><td>${iv.name}</td><td>C → ${SHARP_NAMES[pc(BASE + iv.semi)]}</td></tr>`;
  });
  html += '</table>';
  document.getElementById('quick-table').innerHTML = html;
}

// =========================================================
// 共通：コード列を順に再生するプレイヤー
// =========================================================
function playChordSeq(piano, seq, readoutEl, { perChord = 1.05, bass = true } = {}){
  ensureAudio();
  seq.forEach((c, i) => {
    setTimeout(() => {
      playNotes(c.midis, { dur: perChord + 0.35, vol: 0.9 });
      if(bass) playTone(c.root - 12, 0, perChord, 0.6);
      if(piano) piano.highlight(c.midis, c.root);
      if(readoutEl) readoutEl.textContent = `♪ ${c.label}`;
    }, i * perChord * 1000);
  });
}
function triadMidis(root, typeKey){ return TRIADS[typeKey].steps.map(s => root + s); }
function seventhMidis(root, typeKey){ return SEVENTHS[typeKey].steps.map(s => root + s); }

// =========================================================
// 11. モード詳論
// =========================================================
const MODES = [
  { id:'ionian',     label:'イオニアン', degree:0, char:'（メジャースケールそのもの）', desc:'明るく安定。すべての基準です。' },
  { id:'dorian',     label:'ドリアン', degree:1, char:'♮6度（マイナーなのに6度が高い）', desc:'マイナー系だが少し明るい。ファンク、ジャズ、ケルト音楽の色。So What（Miles Davis）はこのモードです。' },
  { id:'phrygian',   label:'フリジアン', degree:2, char:'♭2度', desc:'暗くエキゾチック。フラメンコ、メタル、ヒップホップの不穏なループに。' },
  { id:'lydian',     label:'リディアン', degree:3, char:'♯4度', desc:'浮遊感のある明るさ。映画音楽で「夢・希望・宇宙」を表す定番。' },
  { id:'mixolydian', label:'ミクソリディアン', degree:4, char:'♭7度', desc:'メジャー系だが渋みがある。ロックンロール、ブルースロック、AC/DCの色。' },
  { id:'aeolian',    label:'エオリアン', degree:5, char:'（ナチュラルマイナーそのもの）', desc:'標準的な短調の暗さ。バラードの切なさ。' },
  { id:'locrian',    label:'ロクリアン', degree:6, char:'♭2度と♭5度', desc:'トニックが減三和音になり最も不安定。単独ではほぼ使われず、m7(♭5)コードのスケールとして登場します。' },
];
function modeSteps(degree){
  const base = SCALES.major.steps;
  const out = [];
  for(let i = 0; i < 7; i++){
    const j = i + degree;
    out.push(base[j % 7] + (j >= 7 ? 12 : 0) - base[degree]);
  }
  return out;
}
function initModes(){
  const rootSel = document.getElementById('mode-root');
  const typeSel = document.getElementById('mode-type');
  fillRootSelect(rootSel);
  typeSel.innerHTML = MODES.map(m => `<option value="${m.id}">${m.label}</option>`).join('');
  typeSel.value = 'dorian';
  const piano = buildPiano(document.getElementById('piano-mode'), { from: 48, to: 83 });

  // 見取り図
  let html = '<table><tr><th>モード</th><th>親メジャーから</th><th>特性音</th><th>雰囲気</th></tr>';
  MODES.forEach(m => {
    const st = modeSteps(m.degree);
    const diffs = st.map((s, i) => i === 0 ? '' : (s - st[i-1] === 2 ? '全' : '半'));
    html += `<tr><td><b>${m.label}</b></td><td>${m.degree + 1}番目の音から</td><td>${m.char}</td><td>${m.desc.split('。')[0]}</td></tr>`;
  });
  html += '</table>';
  document.getElementById('mode-table').innerHTML = html;

  function current(){
    const root = parseInt(rootSel.value, 10);
    const mode = MODES.find(m => m.id === typeSel.value);
    const steps = modeSteps(mode.degree);
    return { root, mode, steps, midis: steps.map(s => root + s) };
  }
  function render(){
    const { root, mode, steps, midis } = current();
    document.getElementById('mode-desc').textContent = mode.desc;
    const diffs = steps.map((s, i) => i === 0 ? null : (s - steps[i-1] === 2 ? '全' : '半')).filter(Boolean);
    document.getElementById('mode-formula').textContent = diffs.join(' ');
    // モードの音は文字を1つずつ進めて綴る（例：Cドリアンは E♭・B♭）
    const rootLetterIdx = LETTERS.indexOf(SHARP_NAMES[pc(root)].replace('♯',''));
    const spelled = midis.map((m, i) => spell(m, LETTERS[(rootLetterIdx + i) % 7]).text);
    const parentMidi = root - SCALES.major.steps[mode.degree];
    const parentLetter = LETTERS[(rootLetterIdx - mode.degree + 14) % 7];
    const parentName = spell(parentMidi, parentLetter).text;
    document.getElementById('mode-parent').innerHTML =
      `特性音：<b>${mode.char}</b> ／ 親メジャースケール：<b>${parentName} メジャー</b>と同じ音でできています`;
    document.getElementById('mode-notes').textContent =
      '構成音：' + spelled.join(' – ') + ` – ${spelled[0]}`;
    piano.highlight([...midis, root + 12], root);
  }
  rootSel.addEventListener('change', render);
  typeSel.addEventListener('change', render);
  document.getElementById('mode-play').addEventListener('click', () => {
    const { root, midis } = current();
    const seq = [...midis, root + 12];
    playNotes(seq, { stagger: 0.27, dur: 0.7 });
    flashSequence(piano, seq, 270);
  });
  document.getElementById('mode-play-chord').addEventListener('click', () => {
    const { root, midis } = current();
    const tri = [midis[0], midis[2], midis[4]];
    playNotes(tri, { dur: 1.4 });
    piano.highlight(tri, root);
  });
  render();
}

// =========================================================
// 12. 機能和声とカデンツ
// =========================================================
const CADENCES = [
  { name:'完全終止（V–I）', desc:'最も強い締め。曲の終わりの基本形。', chords:[['V', 55, 'major'], ['I', 60, 'major']] },
  { name:'変格終止（IV–I）', desc:'「アーメン終止」。教会音楽由来の穏やかな締め。', chords:[['IV', 53, 'major'], ['I', 60, 'major']] },
  { name:'偽終止（V–vi）', desc:'I に行くと思わせて vi へ。意外性でフレーズが続く。', chords:[['V', 55, 'major'], ['vi', 57, 'minor']] },
  { name:'半終止（I–V）', desc:'V で止まる「続きます」感のある締め。', chords:[['I', 60, 'major'], ['V', 55, 'major']] },
  { name:'ii–V–I', desc:'ジャズの基本形。S→D→T のフルコース。', chords:[['ii', 62, 'minor'], ['V', 55, 'major'], ['I', 60, 'major']] },
];
function initFunctions(){
  const piano = buildPiano(document.getElementById('piano-functions'), { from: 48, to: 83 });
  const readout = document.getElementById('functions-now');
  document.getElementById('function-table').innerHTML =
    '<table><tr><th>機能</th><th>役割</th><th>キー＝C のコード</th></tr>' +
    '<tr><td><b>トニック（T）</b></td><td>安定・帰着点</td><td>I（C）, iii（Em）, vi（Am）</td></tr>' +
    '<tr><td><b>サブドミナント（S）</b></td><td>展開・広がり</td><td>ii（Dm）, IV（F）</td></tr>' +
    '<tr><td><b>ドミナント（D）</b></td><td>緊張・解決への欲求</td><td>V（G）, vii°（Bdim）</td></tr></table>';
  const list = document.getElementById('cadence-list');
  CADENCES.forEach(c => {
    const b = document.createElement('button');
    b.className = 'btn secondary'; b.type = 'button';
    b.textContent = `▶ ${c.name}`;
    b.title = c.desc;
    b.addEventListener('click', () => {
      readout.textContent = `${c.name}：${c.desc}`;
      const seq = c.chords.map(([label, root, type]) => ({
        label: `${label}（${chordName(root, TRIADS[type])}）`, root, midis: triadMidis(root, type),
      }));
      playChordSeq(piano, seq, readout, { perChord: 1.15 });
    });
    list.appendChild(b);
  });
  document.getElementById('secdom-play').addEventListener('click', () => {
    const seq = [
      { label:'I（C）', root: 60, midis: triadMidis(60, 'major') },
      { label:'V/V（D7）', root: 62, midis: seventhMidis(62, 'dom7') },
      { label:'V（G7）', root: 55, midis: seventhMidis(55, 'dom7') },
      { label:'I（C）', root: 60, midis: triadMidis(60, 'major') },
    ];
    playChordSeq(piano, seq, readout, { perChord: 1.15 });
  });
}

// =========================================================
// 13. 借用和音と転調
// =========================================================
const BORROWED = [
  { label:'iv', name:'Fm', root:53, type:'minor', from:'サブドミナントマイナー。最もよく使われる借用。切ない影。' },
  { label:'♭III', name:'E♭', root:63, type:'major', from:'壮大で映画音楽的。ロックのブリッジにも。' },
  { label:'♭VI', name:'A♭', root:56, type:'major', from:'♭VII と組で使うと一気にスケール感が広がる。' },
  { label:'♭VII', name:'B♭', root:58, type:'major', from:'ミクソリディアン的な渋さ。ロックの定番。' },
  { label:'iiø', name:'Dm7(♭5)', root:62, type:'m7b5', from:'マイナーの ii。iv へ進む導入に。' },
  { label:'i', name:'Cm', root:60, type:'minor', from:'トニックそのものの借用。同主調への転調の入口。' },
];
const BORROWED_PRESETS = [
  { name:'C – F – Fm – C（サブドミナントマイナー）', chords:[['C', 60, 'major', 'tri'], ['F', 53, 'major', 'tri'], ['Fm', 53, 'minor', 'tri'], ['C', 60, 'major', 'tri']] },
  { name:'C – A♭ – B♭ – C（♭VI–♭VII–I）', chords:[['C', 60, 'major', 'tri'], ['A♭', 56, 'major', 'tri'], ['B♭', 58, 'major', 'tri'], ['C', 60, 'major', 'tri']] },
  { name:'C – E♭ – B♭ – C（♭III–♭VII–I）', chords:[['C', 60, 'major', 'tri'], ['E♭', 63, 'major', 'tri'], ['B♭', 58, 'major', 'tri'], ['C', 60, 'major', 'tri']] },
];
function initBorrowed(){
  const piano = buildPiano(document.getElementById('piano-borrowed'), { from: 48, to: 83 });
  const readout = document.getElementById('borrowed-now');
  let html = '<table><tr><th>度数</th><th>コード</th><th>解説</th></tr>';
  BORROWED.forEach(b => {
    html += `<tr><td><b>${b.label}</b></td><td><button class="chip-btn" data-b="${b.label}">${b.name}</button></td><td>${b.from}</td></tr>`;
  });
  html += '</table>';
  const table = document.getElementById('borrowed-table');
  table.innerHTML = html;
  table.querySelectorAll('[data-b]').forEach(btn => {
    btn.addEventListener('click', () => {
      const b = BORROWED.find(x => x.label === btn.dataset.b);
      const midis = b.type === 'm7b5' ? seventhMidis(b.root, 'm7b5') : triadMidis(b.root, b.type);
      playNotes(midis, { dur: 1.3 });
      piano.highlight(midis, b.root);
    });
  });
  const wrap = document.getElementById('borrowed-presets');
  BORROWED_PRESETS.forEach(p => {
    const b = document.createElement('button');
    b.className = 'btn secondary'; b.type = 'button';
    b.textContent = '▶ ' + p.name;
    b.addEventListener('click', () => {
      const seq = p.chords.map(([label, root, type]) => ({
        label, root, midis: triadMidis(root, type),
      }));
      playChordSeq(piano, seq, readout, { perChord: 1.15 });
    });
    wrap.appendChild(b);
  });
}

// =========================================================
// 14. テンションとヴォイシング
// =========================================================
const TENSIONS = {
  maj9:       { label:'maj9', symbol:'maj9', steps:[0,4,7,11,14], parts:['ルート','長3度','完全5度','長7度','9度'], desc:'maj7 に 9度を足した、透明で広がりのある響き。' },
  maj7s11:    { label:'maj7(♯11)', symbol:'maj7(♯11)', steps:[0,4,7,11,18], parts:['ルート','長3度','完全5度','長7度','♯11度'], desc:'リディアンの色。11度を半音上げることで濁りを消し、浮遊感に変えます。' },
  dom9:       { label:'9（ドミナント9th）', symbol:'9', steps:[0,4,7,10,14], parts:['ルート','長3度','完全5度','短7度','9度'], desc:'ファンクのカッティングの定番。きらっとした推進力。' },
  dom13:      { label:'13（ドミナント13th）', symbol:'13', steps:[0,4,7,10,14,21], parts:['ルート','長3度','完全5度','短7度','9度','13度'], desc:'ジャズギターのコンピングの顔。13度（6度）が甘さを加えます。' },
  m9:         { label:'m9', symbol:'m9', steps:[0,3,7,10,14], parts:['ルート','短3度','完全5度','短7度','9度'], desc:'ネオソウル／ローファイの中心的な響き。メロウで都会的。' },
  m11:        { label:'m11', symbol:'m11', steps:[0,3,7,10,17], parts:['ルート','短3度','完全5度','短7度','11度'], desc:'マイナーでは 11度が自然に馴染みます。ドリアン的な深さ。' },
  dom7b9:     { label:'7(♭9)', symbol:'7(♭9)', steps:[0,4,7,10,13], parts:['ルート','長3度','完全5度','短7度','♭9度'], desc:'緊張感の強いオルタード寄りの色。V として使うと解決感が際立ちます。' },
  dom7s5:     { label:'7(♯5)', symbol:'7(♯5)', steps:[0,4,8,10], parts:['ルート','長3度','増5度','短7度'], desc:'ホールトーン的な浮遊感を持つドミナント。' },
};
function initTensions(){
  const rootSel = document.getElementById('tension-root');
  const typeSel = document.getElementById('tension-type');
  fillRootSelect(rootSel);
  typeSel.innerHTML = Object.entries(TENSIONS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  const piano = buildPiano(document.getElementById('piano-tension'), { from: 36, to: 83 });

  function current(){
    const root = parseInt(rootSel.value, 10);
    const t = TENSIONS[typeSel.value];
    return { root, t, midis: t.steps.map(s => root + s) };
  }
  function spelledTones(){
    const { root, t, midis } = current();
    // 度数に応じた文字の進み方で綴る（例：Cm11 は E♭・B♭・F）
    const STEP_LETTER = { 0:0, 3:2, 4:2, 6:4, 7:4, 8:4, 10:6, 11:6, 13:1, 14:1, 17:3, 18:3, 21:5 };
    const rootLetterIdx = LETTERS.indexOf(SHARP_NAMES[pc(root)].replace('♯',''));
    return midis.map((m, i) => spell(m, LETTERS[(rootLetterIdx + STEP_LETTER[t.steps[i]]) % 7]).text);
  }
  function render(){
    const { root, t, midis } = current();
    const names = spelledTones();
    document.getElementById('tension-desc').textContent = t.desc;
    document.getElementById('tension-stack').innerHTML = midis.map((m, i) =>
      `<div class="block ${i === 0 ? 'root' : ''}"><b>${names[i]}</b><span>${t.parts[i]}</span></div>`).join('');
    document.getElementById('tension-notes').textContent =
      `${names[0]}${t.symbol} ＝ ` + names.join(' ＋ ');
    piano.highlight(midis, root);
  }
  rootSel.addEventListener('change', render);
  typeSel.addEventListener('change', render);
  document.getElementById('tension-play-block').addEventListener('click', () => {
    const { midis } = current();
    playNotes(midis, { dur: 1.5 });
    midis.forEach(m => flashKey(piano.els, m));
  });
  document.getElementById('tension-play-arp').addEventListener('click', () => {
    const { midis } = current();
    playNotes(midis, { stagger: 0.24, dur: 0.9 });
    flashSequence(piano, midis, 240);
  });
  document.getElementById('tension-play-rootless').addEventListener('click', () => {
    const { root, midis } = current();
    // ルートを除き、3度を少し下げて左手らしく並べる
    const rl = midis.slice(1).map((m, i) => i === 0 ? m - 12 : m);
    const names = spelledTones();
    playTone(root - 12, 0, 1.4, 0.7); // ベースだけ別に鳴らす想定
    playNotes(rl, { dur: 1.5 });
    piano.highlight(rl, null);
    document.getElementById('tension-notes').textContent =
      'ルートレス（ベースがルート担当）：' + names.slice(1).join(' ＋ ') + ' ＋ ベース ' + names[0];
  });
  document.getElementById('voicing-compare').addEventListener('click', () => {
    const now = document.getElementById('voicing-now');
    const dense = [60, 64, 67, 71, 74];
    const rootless = [64, 71, 74, 79];
    const drop2 = [59, 60, 64, 67, 74];
    const seq = [
      { label:'Cmaj9（密集ヴォイシング）', root: 60, midis: dense },
      { label:'Cmaj9（ルートレス：3・7・9・5）', root: 60, midis: rootless },
      { label:'Cmaj9（ドロップ2）', root: 60, midis: drop2 },
    ];
    seq.forEach((c, i) => {
      setTimeout(() => {
        playNotes(c.midis, { dur: 1.3 });
        piano.highlight(c.midis, null);
        now.textContent = '♪ ' + c.label;
      }, i * 1500);
    });
  });
  render();
}

// ---------- 初期化 ----------
document.addEventListener('DOMContentLoaded', () => {
  initNav();
  initNotes();
  initScales();
  initIntervals();
  initChords();
  initChords7();
  initCircle();
  initProgressions();
  initRhythm();
  initQuiz();
  initModes();
  initFunctions();
  initBorrowed();
  initTensions();
  initGlossary();
});
