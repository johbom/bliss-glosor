/**
 * Memory: vänd två kort i taget och hitta paren (logiken i src/glosor-memory.js). Kort som inte är ett par
 * vänds tillbaka efter 2 eller 4 sekunder, eller vid nästa tryck. En spelare (par, drag och rekord) eller upp
 * till fyra som turas om: varje spelare har ett kort i sin färg, vems tur det är syns på banderollen och i
 * brädets ram, den som leder bär kronan, och på slutet visas vem som vann. Kortet som vänds läses upp. Pilarna flyttar mellan korten, Enter/mellanslag vänder.
 * Inställningarna sparas i S.settings.memory (finns först när man ändrat något).
 */
(() => {
const {
  S, save, esc, symbolSVG, card, pickEntries, makeDeck, newState, turnCard, leaders, coverCards, gridFor, memoryPool, ownEntries,
} = window.Glosor;
const UI = window.GlosorUI;
const { tx, app, register, say, canSpeak, stop } = UI;

const DEFAULTS = { pairs: 6, kind: 'same', level: 'latt', players: 1, back: '2000', label: true, speak: true, own: '' };
const opt = () => ({ ...DEFAULTS, ...(S.settings.memory || {}) });
function setOpt(k, v) { S.settings.memory = { ...opt(), [k]: v }; save(); }

let G = null, backT = null, winT = null, ro = null;
const player = (k) => tx(`Spelare ${k + 1}`, `Player ${k + 1}`);
const speak = (t) => { if (opt().speak && canSpeak && t) say(t, true); };
/* Spelarnas färger (vit text läses på alla fyra) och BCI-symbolerna i spelet. */
const PCOL = ['#2463c9', '#c2540f', '#1f7f45', '#8a3fc4'];
const GSYM = { person: 16161, turn: 17956, crown: 22618, prize: 25773, pair: 15959, winner: 29705, again: [12350, 14418], look: 16747, press: 14180, secs: 13363 };
const ICON_FRAME = [400, 1750];
const icon = (ids) => `<span class="mic" aria-hidden="true">${[].concat(ids).map((id) => { const c = card(id); return c ? symbolSVG(c, 2.4, '', ICON_FRAME, 70) : ''; }).join('')}</span>`;
/* Bästa resultatet för en spelare: minst drag för så här många par av det här slaget. */
const recKey = () => `${G.deck.length / 2}|${G.kind}`;
const record = () => (S.settings.memoryBest || {})[recKey()] || 0;
function saveRecord(moves) { S.settings.memoryBest = { ...(S.settings.memoryBest || {}), [recKey()]: moves }; save(); }
function msg(t, cls = '') { const m = document.getElementById('mem-msg'); if (m) { m.textContent = t; m.className = `mem-msg ${cls}`; } }

// ---------------------------------------------------------------- spel
function newGame() {
  clearTimeout(backT); clearTimeout(winT);
  stop();
  const win = document.getElementById('mem-win');
  if (win) win.hidden = true;
  const o = opt();
  let note = '', pool;
  if (o.level === 'egna') {
    const r = ownEntries(o.own);
    pool = r.entries;
    if (r.missing.length) note = tx(`Ingen blissymbol för: ${r.missing.join(', ')}. `, `No Bliss symbol for: ${r.missing.join(', ')}. `);
  } else pool = memoryPool(o.level);
  const entries = pickEntries(pool, +o.pairs);
  if (entries.length < 2) {
    G = null;
    document.getElementById('mem-board').innerHTML = '';
    renderScore();
    msg(note + (o.level === 'egna' ? tx('Skriv minst två ord som har blissymboler.', 'Write at least two words that have Bliss symbols.')
      : o.level === 'larda' ? tx('Öva på några ord först – sedan kan du spela med dem här.', 'Practise some words first – then you can play with them here.')
        : o.level === 'mina' ? tx('Lägg till minst två ord i Mina ord (☆ i Ordlista).', 'Add at least two words to My words (☆ in the Word list).')
          : tx('Det finns inte tillräckligt många ord här.', 'There are not enough words here.')), 'bad');
    return;
  }
  if (entries.length < +o.pairs) note += tx(`Bara ${entries.length} par den här gången. `, `Only ${entries.length} pairs this time. `);
  G = newState(makeDeck(entries, o.kind), +o.players);
  G.kind = o.kind;
  G.best = G.scores.length === 1 ? record() : 0;
  buildBoard();
  msg(note + (G.scores.length > 1 ? tx(`${player(0)} börjar.`, `${player(0)} begins.`) : tx('Vänd två kort.', 'Turn two cards.')), note ? 'bad' : '');
  if (G.scores.length > 1) banner();
}

function faceHTML(c) {
  if (c.show === 'word') return `<span class="mface"><span class="mword">${esc(c.word)}</span></span>`;
  const label = opt().label;
  // Utsnitt runt mittfältet (samma ritning, mindre luft), så att symbolen blir stor på kortet.
  return `<span class="mface${label ? '' : ' nolabel'}">${symbolSVG(c.c, 4, '', [400, 1750], 90)}${label ? `<span class="mlbl">${esc(c.word)}</span>` : ''}</span>`;
}
function cardLabel(i) {
  const c = G.deck[i], n = i + 1;
  if (!c.found && !G.up.includes(i)) return tx(`Kort ${n}`, `Card ${n}`);
  const what = c.show === 'word' ? tx(`ordet ${c.word}`, `the word ${c.word}`) : c.word;
  return tx(`Kort ${n}: `, `Card ${n}: `) + what + (c.found ? tx(', hittat', ', found') : '');
}
function buildBoard() {
  const b = document.getElementById('mem-board');
  b.classList.remove('won');
  b.innerHTML = G.deck.map((c, i) => `<button type="button" class="mcard" data-mi="${i}"><span class="mback"><span class="mnum" aria-hidden="true">${i + 1}</span></span>${faceHTML(c)}</button>`).join('');
  layout();
  paint();
}
function layout() {
  const b = document.getElementById('mem-board');
  if (!G || !b) return;
  const r = b.getBoundingClientRect();
  const g = gridFor(G.deck.length, r.width || 800, r.height || 500);
  b.style.setProperty('--cols', g.cols);
  b.style.setProperty('--rows', g.rows);
}
function paint(miss = false) {
  const board = document.getElementById('mem-board');
  if (!G || !board) return;   // vyn har lämnats medan ett fel par väntade på att vändas
  const cards = board.children;
  G.deck.forEach((c, i) => {
    const el = cards[i];
    el.classList.toggle('up', G.up.includes(i));
    el.classList.toggle('found', c.found);
    el.classList.toggle('miss', miss && G.up.includes(i));
    el.disabled = c.found;
    // Hittat av en spelare: hens färg och nummer på kortet.
    if (c.found && G.scores.length > 1) { el.dataset.by = c.by + 1; el.style.setProperty('--by', PCOL[c.by]); }
    else { delete el.dataset.by; el.style.removeProperty('--by'); }
    el.setAttribute('aria-label', cardLabel(i));
  });
  board.classList.toggle('won', G.over);
  renderScore();
}
/** Spelarnas kort: namn, vems tur, vem som leder, poäng och de par man hittat. */
function foundBy(k) {
  const seen = new Map();
  for (const c of G.deck) if (c.found && c.by === k && !seen.has(c.p)) seen.set(c.p, c);
  return [...seen.values()].sort((x, y) => x.at - y.at);
}
function tokens(k) {
  return foundBy(k).map((c) => `<span class="tok" title="${esc(c.word)}">${symbolSVG(c.c, 2.4, '', ICON_FRAME, 70)}</span>`).join('');
}
function renderScore(bump) {
  const box = document.getElementById('mem-players'), wrap = document.getElementById('mem-wrap'), ban = document.getElementById('mem-turn');
  if (!box) return;
  box.innerHTML = '';
  wrap?.style.removeProperty('--turn');
  if (ban) ban.hidden = true;
  if (!G) return;
  const multi = G.scores.length > 1, lead = multi ? leaders(G) : [], pairs = G.deck.length / 2;
  if (multi && !G.over && ban) {
    wrap.style.setProperty('--turn', PCOL[G.turn]);
    ban.innerHTML = `${icon(GSYM.turn)}<span>${tx(`${player(G.turn)}:s tur`, `${player(G.turn)}'s turn`)}</span>`;
    ban.style.setProperty('--pc', PCOL[G.turn]);
    ban.hidden = false;
  }
  G.scores.forEach((v, k) => {
    const el = document.createElement('div');
    const on = multi && k === G.turn && !G.over, leads = lead.includes(k);
    el.className = 'pc' + (on ? ' on' : '') + (multi && !on && !G.over ? ' wait' : '') + (leads ? ' lead' : '');
    el.style.setProperty('--pc', multi ? PCOL[k] : 'var(--accent)');
    if (multi) {
      const leadTxt = !leads ? '' : lead.length > 1 ? tx('Delar ledningen', 'Shares the lead') : G.over ? tx('Vinnare', 'Winner') : tx('Leder', 'Leads');
      el.innerHTML = `<div class="pc-head">${icon(GSYM.person)}<span class="pname">${player(k)}</span>` +
        (on ? `<span class="badge turn">${icon(GSYM.turn)}${tx('Din tur', 'Your turn')}</span>` : '') +
        (leads ? `<span class="badge lead">${icon(GSYM.crown)}${leadTxt}</span>` : '') + '</div>' +
        `<div class="pc-body"><span class="pts${bump === k ? ' bump' : ''}">${v}</span><span class="tokens">${tokens(k)}</span></div>`;
      el.setAttribute('aria-label', `${player(k)}: ${v} ${tx('par', 'pairs')}` + (on ? ', ' + tx('din tur', 'your turn') : '') + (leadTxt ? ', ' + leadTxt.toLowerCase() : ''));
    } else {
      el.innerHTML = '<div class="pc-body">' +
        `<span class="stat">${icon(GSYM.pair)}${tx('Par', 'Pairs')} <b class="pts${bump === 0 ? ' bump' : ''}">${v}</b>/${pairs}</span>` +
        `<span class="stat">${icon(GSYM.turn)}${tx('Drag', 'Moves')} <b>${G.moves}</b></span>` +
        (G.best ? `<span class="stat">${icon(GSYM.prize)}${tx('Rekord', 'Record')} <b>${G.best}</b></span>` : '') +
        `</div><div class="tokens">${tokens(0)}</div>`;
      el.setAttribute('aria-label', `${v} ${tx('av', 'of')} ${pairs} ${tx('par', 'pairs')}, ${G.moves} ${tx('drag', 'moves')}` + (G.best ? `, ${tx('rekord', 'record')} ${G.best}` : ''));
    }
    box.append(el);
  });
}
/* Turen har bytt spelare: remsan överst på brädet hoppar till. */
function banner() {
  const b = document.getElementById('mem-turn');
  if (!b) return;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}
function endText() {
  if (G.scores.length === 1) return tx(`Alla par hittade på ${G.moves} drag!`, `All pairs found in ${G.moves} moves!`);
  const w = leaders(G), m = Math.max(...G.scores);
  if (w.length === G.scores.length) return tx(`Oavgjort – ${m} par var!`, `A draw – ${m} pairs each!`);
  if (w.length > 1) {
    const names = w.map(player), and = tx(' och ', ' and ');
    const list = names.slice(0, -1).join(', ') + and + names[names.length - 1];
    return tx(`${list} delar segern med ${m} par var!`, `${list} share the win, ${m} pairs each!`);
  }
  if (G.scores.length === 2) {
    const o = G.scores[1 - w[0]];
    return tx(`${player(w[0])} vann med ${m} par mot ${o}!`, `${player(w[0])} wins, ${m} pairs to ${o}!`);
  }
  return tx(`${player(w[0])} vann med ${m} par!`, `${player(w[0])} wins with ${m} pairs!`);
}
/* Slutet: vinnaren, allas par och Spela igen. */
function showWin(newRecord) {
  const win = document.getElementById('mem-win');
  if (!win || !G) return;
  const multi = G.scores.length > 1, lead = leaders(G), list = document.getElementById('mem-win-list');
  const col = multi && lead.length === 1 ? PCOL[lead[0]] : '';
  win.querySelector('.winBox').style.setProperty('--win', col || 'var(--ok)');
  win.querySelector('.big').innerHTML = icon(multi && lead.length === 1 ? GSYM.winner : GSYM.prize);
  document.getElementById('mem-win-title').textContent = endText() + (newRecord ? ' ' + tx('Nytt rekord!', 'A new record!') : '');
  list.innerHTML = '';
  list.hidden = !multi;
  if (multi) {
    G.scores.map((v, k) => [v, k]).sort((x, y) => y[0] - x[0] || x[1] - y[1]).forEach(([v, k]) => {
      const li = document.createElement('li');
      li.style.setProperty('--pc', PCOL[k]);
      li.innerHTML = `${icon(lead.includes(k) ? GSYM.crown : GSYM.person)}<span>${player(k)}</span><span class="n">${v}</span>`;
      list.append(li);
    });
  }
  // Lite konfetti i spelarnas färger.
  const conf = win.querySelector('.confetti');
  conf.innerHTML = '';
  const cols = multi ? PCOL.slice(0, G.scores.length).concat('#f2c230') : ['#f2c230', '#2463c9', '#1f7f45', '#c2540f'];
  for (let n = 0; n < 48; n++) {
    const i = document.createElement('i');
    i.style.left = (Math.random() * 100).toFixed(1) + '%';
    i.style.background = cols[n % cols.length];
    i.style.animationDuration = (2.2 + Math.random() * 2).toFixed(2) + 's';
    i.style.animationDelay = (Math.random() * 0.8).toFixed(2) + 's';
    conf.append(i);
  }
  win.hidden = false;
  document.getElementById('mem-again')?.focus();
}
function onCard(i) {
  if (!G) return;
  clearTimeout(backT);
  const r = turnCard(G, i);
  if (r.what === 'none') return;
  if (r.what === 'cover') { paint(); msg(''); return; }
  paint(r.what === 'miss');
  const c = G.deck[i];
  const multi = G.scores.length > 1;
  if (r.what === 'pair' || r.what === 'end') {
    // Paret hoppar, och finnarens poäng med det.
    renderScore(G.deck[r.a].by);
    const bd = document.getElementById('mem-board');
    for (const k of [r.a, r.b]) { const el = bd.children[k]; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }
  if (r.what === 'up') { msg(c.word); speak(c.word); return; }
  if (r.what === 'pair') {
    msg(tx(`Ett par: ${c.word}!`, `A pair: ${c.word}!`) + (G.scores.length > 1 ? ' ' + tx(`${player(G.turn)} fortsätter.`, `${player(G.turn)} goes again.`) : ''), 'good');
    speak(c.word);
  } else if (r.what === 'end') {
    let rec = false;
    if (!multi && (!G.best || G.moves < G.best)) { rec = !!G.best; saveRecord(G.moves); G.best = G.moves; }
    const t = endText() + (rec ? ' ' + tx('Nytt rekord!', 'A new record!') : '');
    msg(t, 'good');
    renderScore();
    speak([c.word, t].join('. '));
    winT = setTimeout(() => showWin(rec), 900);   // sista paret syns först
    return;
  } else {
    const manual = opt().back === 'tryck';
    msg(tx('Inte ett par.', 'Not a pair.') + (G.scores.length > 1 ? ' ' + tx(`Nu är det ${player(G.turn)}:s tur.`, `Now it is ${player(G.turn)}'s turn.`) : '')
      + (manual ? ' ' + tx('Tryck på ett kort för att fortsätta.', 'Press a card to go on.') : ''), 'bad');
    if (multi) { banner(); speak(`${c.word}. ${tx(`${player(G.turn)}:s tur`, `${player(G.turn)}'s turn`)}`); }
    else speak(c.word);
    if (!manual) backT = setTimeout(() => { if (G && coverCards(G)) paint(); }, +opt().back || 2000);
  }
  // Ett hittat kort kan inte ha fokus: nästa kort som är kvar får det.
  const a = document.activeElement;
  if (!G.over && (!a || a === document.body || a.disabled)) {
    const cards = [...document.getElementById('mem-board').children];
    cards.slice(i).concat(cards.slice(0, i)).find((el) => !el.disabled)?.focus();
  }
}

// ---------------------------------------------------------------- sidan
function memory() {
  const o = opt();
  const sel = (id, label, options, value) => `<label class="set-row"><span class="set-text">${label}</span>
      <select id="${id}" class="set-select">${options.map(([v, t]) => `<option value="${v}"${String(v) === String(value) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const sw = (id, label, on) => `<label class="set-row"><span class="set-text">${label}</span><input type="checkbox" class="switch" id="${id}" ${on ? 'checked' : ''}></label>`;
  // Par, spelare och tillbakavändning som stora knappar med bild (samma val som i selecten, som inte behövs här).
  const choices = (key, head, cls, values, face, value) => `<div class="set-row mem-choice"><span class="set-text" id="mem-${key}-h">${head}</span>
      <div class="choices ${cls}" role="group" aria-labelledby="mem-${key}-h">${values.map(([v, name]) =>
    `<button type="button" class="choice" data-choice="${key}" data-v="${v}" aria-label="${name}" aria-pressed="${String(v) === String(value)}">${face(v)}</button>`).join('')}</div></div>`;
  const CARDS_COLS = { 4: 4, 6: 4, 8: 4, 10: 5, 12: 6 };
  app.innerHTML = `
    <div class="tool-head"><h2 class="page-title">Memory</h2>
      <button type="button" class="ghost back" data-act="home">${tx('← Start', '← Home')}</button></div>
    <section class="panel mem-play">
      <div id="mem-players" class="mem-players" aria-label="${tx('Spelarna', 'The players')}"></div>
      <p id="mem-msg" class="mem-msg" aria-live="polite"></p>
      <div id="mem-wrap" class="mem-wrap">
        <div id="mem-turn" class="mem-turn" aria-hidden="true" hidden></div>
        <div id="mem-board" class="mem-board" aria-label="${tx('Spelplan', 'Game board')}"></div>
        <div id="mem-win" class="mem-win" hidden role="dialog" aria-labelledby="mem-win-title">
          <div class="confetti" aria-hidden="true"></div>
          <div class="winBox">
            <span class="big" aria-hidden="true"></span>
            <h2 id="mem-win-title"></h2>
            <ol id="mem-win-list" class="win-list"></ol>
            <div class="win-btns">
              <button type="button" class="primary" id="mem-again">${icon(GSYM.again)}${tx('Spela igen', 'Play again')}</button>
              <button type="button" class="ghost" id="mem-look">${icon(GSYM.look)}${tx('Titta på brädet', 'Look at the board')}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="tool-actions"><button type="button" class="primary say-main" id="mem-new">${tx('Nytt spel', 'New game')}</button></div>
    </section>
    <section class="set-group mem-settings"><h3>${tx('Inställningar', 'Settings')}</h3><div class="set-card">
      ${sel('mem-level', tx('Ord', 'Words'), [
        ['latt', tx('Lätt · vardagsord', 'Easy · everyday words')], ['larda', tx('Ord du övat på', 'Words you have practised')],
        ['mina', tx('Mina ord', 'My words')], ['gula', tx('Medel · alla saker (gula ord)', 'Medium · all things (yellow words)')],
        ['alla', tx('Svår · hela ordlistan', 'Hard · the whole word list')], ['egna', tx('Egna ord', 'My own words')]], o.level)}
      <div class="set-row mem-own" ${o.level === 'egna' ? '' : 'hidden'}>
        <label class="set-text" for="mem-own-words">${tx('Skriv orden, med komma emellan', 'Write the words, with commas between')}
          <small>${tx('Ett ord utan blissymbol tas inte med.', 'A word without a Bliss symbol is left out.')}</small></label>
        <textarea id="mem-own-words" class="write-in" rows="2" placeholder="${tx('katt, hund, boll, sol …', 'cat, dog, ball, sun …')}">${esc(o.own)}</textarea>
        <button type="button" class="ghost" id="mem-own-play">${tx('Spela med orden', 'Play with these words')}</button>
      </div>
      ${choices('pairs', tx('Antal par', 'Pairs'), 'pairs', [4, 6, 8, 10, 12].map((n) => [n, `${n} ${tx('par', 'pairs')}`]), (v) =>
        `<span class="mini" style="--c:${CARDS_COLS[v] || 4}" aria-hidden="true">${'<i></i>'.repeat(2 * v)}</span><span class="n">${v}</span><span class="u">${tx('par', 'pairs')}</span>`, o.pairs)}
      ${sel('mem-kind', tx('Ett par är', 'A pair is'), [['same', tx('samma symbol två gånger', 'the same symbol twice')], ['word', tx('en symbol och dess ord', 'a symbol and its word')]], o.kind)}
      ${choices('players', tx('Spelare', 'Players'), 'players', [[1, tx('En spelare', 'One player')], [2, tx('Två spelare, turas om', 'Two players, taking turns')], [3, tx('Tre spelare', 'Three players')], [4, tx('Fyra spelare', 'Four players')]], (v) =>
        `<span class="ppl" aria-hidden="true">${PCOL.slice(0, +v).map((col) => `<span style="--pc:${col}">${icon(GSYM.person)}</span>`).join('')}</span><span class="n">${v}</span>`, o.players)}
      ${choices('back', tx('Fel par vänds tillbaka', 'A wrong pair turns back'), 'back', [['2000', tx('efter 2 sekunder', 'after 2 seconds')], ['4000', tx('efter 4 sekunder', 'after 4 seconds')], ['tryck', tx('vid nästa tryck', 'at the next press')]], (v) =>
        v === 'tryck' ? `${icon(GSYM.press)}<span>${tx('Tryck', 'Press')}</span>` : `${icon(GSYM.secs)}<span>${+v / 1000} s</span>`, o.back)}
      ${sw('mem-label', tx('Ordet under symbolen', 'The word under the symbol'), o.label)}
      ${canSpeak ? sw('mem-speak', tx('Läs upp kortet som vänds', 'Read the turned card aloud'), o.speak) : ''}
    </div></section>`;
  ro?.disconnect();
  ro = new ResizeObserver(() => layout());
  ro.observe(document.getElementById('mem-board'));
  newGame();
}

register('memory', {
  render: memory,
  top: true,
  relang() { memory(); },
  click(t) {
    if (t.id === 'memory-open') return UI.setView('memory'), true;
    if (UI.view() !== 'memory') return false;
    if (t.dataset.mi != null) { onCard(+t.dataset.mi); return true; }
    if (t.id === 'mem-new' || t.id === 'mem-again') { newGame(); return true; }
    if (t.id === 'mem-look') { document.getElementById('mem-win').hidden = true; document.getElementById('mem-new').focus(); return true; }
    if (t.dataset.choice) {
      const k = t.dataset.choice, v = k === 'back' ? t.dataset.v : +t.dataset.v;
      for (const b of t.parentElement.children) b.setAttribute('aria-pressed', String(b === t));
      if (String(opt()[k]) !== String(v)) { setOpt(k, v); if (k !== 'back') newGame(); }
      return true;
    }
    if (t.id === 'mem-own-play') { setOpt('own', document.getElementById('mem-own-words').value); newGame(); return true; }
    return false;
  },
  change(t) {
    const map = { 'mem-level': 'level', 'mem-kind': 'kind', 'mem-label': 'label', 'mem-speak': 'speak', 'mem-own-words': 'own' };
    const k = map[t.id];
    if (!k) return;
    setOpt(k, t.type === 'checkbox' ? t.checked : t.value);
    if (k === 'level') {
      const own = document.querySelector('.mem-own');
      own.hidden = t.value !== 'egna';
      if (t.value === 'egna' && !opt().own.trim()) { document.getElementById('mem-own-words').focus(); return; }
    }
    if (['level', 'pairs', 'kind', 'players'].includes(k)) newGame();
    if (k === 'label' && G) buildBoard();
  },
  // Pilarna flyttar mellan korten, rad för rad; hittade kort hoppas över.
  key(e) {
    if (e.key === 'Escape' && document.getElementById('mem-win') && !document.getElementById('mem-win').hidden) {
      document.getElementById('mem-look').click(); return;
    }
    const b = document.getElementById('mem-board');
    if (!b || !G || !b.contains(document.activeElement)) return;
    const cols = +getComputedStyle(b).getPropertyValue('--cols') || 4;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (!step) return;
    e.preventDefault();
    const cards = [...b.children];
    for (let j = cards.indexOf(document.activeElement) + step; j >= 0 && j < cards.length; j += step) {
      if (!cards[j].disabled) { cards[j].focus(); return; }
    }
  },
});
})();
