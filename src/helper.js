// The assistant on the first page: answers questions, starts games and opens them.
// It uses the same AI as Ask AI. Without one it still looks things up in the guide and finds the right game to start from.
import { h, icon, btn } from './ui.js';
import guide from '../READ ME.txt';
import notes from '../NOTES.md';
const words = t => (t.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => w.length > 1 && !STOP.has(w)).map(w => w.replace(/(ies|ing|ers|er|es|ed|s)$/, x => x === 'ies' ? 'y' : ''));
const STOP = new Set('the and for you how can does with that this what where when why who are was did have has get make game games want into from your put use using there then them its not but any all crate engine please tell about would like could should just to do in it is of on or my me an be if so at by we'.split(' '));
const flow = l => { // the guide's columns and short lines, as ordinary sentences
  const o = []; let long = false; for (const x of l) { const t = x.trim(); if (!t) { long = false; continue; } const col = /^(.*\S)\s{2,}(\S.*)$/.exec(t), own = /^(\d+\. |- |[A-Z][\w' ?-]{1,24}: )/.test(t) || col; if (o.length && !own && (/^\s{2,}/.test(x) || long)) o[o.length - 1] += ' ' + t; else o.push(col ? `${col[1].replace(/:$/, '').replace(/\s{2,}/g, ' ')}: ${col[2]}` : t); long = x.length > 50; } return o; };
const sections = guide.replace(/\r/g, '').split(/\n(?=[A-Z][A-Z ,.']{3,}\n)/).map(s => { const [t, ...b] = s.trim().split('\n'); return { t: t[0] + t.slice(1).toLowerCase(), b: flow(b) }; }).filter(s => s.b.length);
const news = () => { const [v, , ...l] = notes.replace(/\r/g, '').split(/\n## /)[0].replace(/^## /, '').split('\n'); return { v: v.trim(), l: l.filter(x => /^- \*\*/.test(x)).map(x => /\*\*(.+?)\*\*/.exec(x)[1]), all: l.join('\n').replace(/\*\*/g, '') }; };
export function look(q) { // the part of the guide that fits a question best
  const W = [...new Set(words(q))]; if (!W.length) return null; const lines = sections.flatMap(s => s.b.map((l, i) => ({ s, i, w: new Set(words(l)) }))), rare = Object.fromEntries(W.map(w => [w, Math.log(1 + lines.length / (1 + lines.filter(l => l.w.has(w)).length))])); let best = null, top = 0;
  for (const s of sections) { const tw = new Set(words(s.t)), all = new Set(s.b.flatMap(words)); const n = W.reduce((a, w) => a + (all.has(w) ? rare[w] : 0) + (tw.has(w) ? 4 : 0), 0); if (n > top) { top = n; best = s; } } const hit = new Set([...words(best?.t || ''), ...(best?.b || []).flatMap(words)]), sum = W.reduce((a, w) => a + rare[w], 0); if (!best || W.reduce((a, w) => a + (hit.has(w) ? rare[w] : 0), 0) < sum * .5) return null;
  if (best.b.length <= 14) return { t: best.t, text: best.b.join('\n') }; let at = 0, m = -1; best.b.forEach((l, i) => { const w = new Set(words(l)), n = W.reduce((a, k) => a + (w.has(k) ? rare[k] : 0), 0); if (n > m) { m = n; at = i; } }); const a = Math.max(0, Math.min(at - 5, best.b.length - 13)); return { t: best.t, text: best.b.slice(a, a + 13).join('\n') };
}
const near = (q, list, name) => { const t = ' ' + q.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ', W = new Set(words(q)); let b = null, top = 0; for (const x of list) { const n = name(x).toLowerCase(), k = n.replace(/[^a-z0-9]+/g, ' ').trim(), s = k && t.includes(` ${k} `) ? 10 + k.length : words(n).filter(w => W.has(w)).length; if (s > top) { top = s; b = x; } } return b; };
const KNOWN = { ladder: 'career garage money quarter mile drag parts upgrade', city: 'city town open world traffic police cops gta', race: 'race racing circuit laps street', drag: 'drag strip burnout', duel: 'two players split screen friend versus', mud: 'mud muddy offroad off road truck bog winch mudrunner snowrunner 4x4', rally: 'rally snow mountain ice', grudge: 'story cutscene talk', seasons: 'weather seasons day night drive country', derby: 'derby crash demolition smash', yard: 'physics crash test ropes hinges sandbox', stunt: 'stunt ramps jump loop', getaway: 'escape getaway chase police heist', coins: 'platform platformer jump coins mario', shootout: 'shoot shooter gun zombie zombies enemies fps', blank: 'empty blank nothing scratch' };
export class Helper {
  constructor(c) { // c: api, T (games to start from), games(), last(), open(id), make(key, name, wish), settings(), tutorial()
    this.c = c; this.msgs = []; this.busy = false; this.node = h('div', { class: 'helper' }); this.log = h('div', { class: 'hlog', role: 'log', 'aria-live': 'polite' }); this.text = h('textarea', { rows: 1, placeholder: 'Ask a question or describe a game', 'aria-label': 'Ask the assistant', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.form.requestSubmit(); } } });
    this.form = h('form', { onsubmit: e => { e.preventDefault(); const x = this.text.value.trim(); if (x && !this.busy) { this.text.value = ''; this.ask(x); } } }, this.text, h('button', { class: 'main' }, 'Send')); this.panel = h('div', { class: 'hpanel', role: 'dialog', 'aria-label': 'Assistant', onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); this.show(false); } } }, h('div', 'hhead', h('b', null, 'Ask AI'), h('button', { class: 'quiet', type: 'button', onclick: () => this.show(false) }, 'Close')), this.log, this.form);
    this.bub = h('button', { class: 'bubble', type: 'button', 'aria-expanded': 'false', onclick: () => this.show(!this.node.classList.contains('on')) }, icon('talk', 24), h('span', null, 'Ask AI')); this.node.append(this.panel, this.bub);
  }
  show(on) { this.node.classList.toggle('on', on); this.bub.setAttribute('aria-expanded', String(on)); if (on) { if (!this.msgs.length) this.hello(); this.text.focus(); this.log.scrollTop = 1e6; } else this.bub.focus(); }
  hello() { const last = this.c.last(); this.say('What would you like to make? Describe a game and I\'ll set it up, or ask me how something works.', ['Make a zombie shootout at night', 'How do I add mud and a winch?', 'What\'s new?', last && `Open ${last.name}`].filter(Boolean).map(t => [t, () => this.ask(t)])); }
  say(t, acts = [], o = {}) { const e = h('div', o.me ? 'me' : o.guide ? 'guide' : '', o.guide && h('b', null, o.guide), h('p', null, t), acts.length > 0 && h('div', 'hacts', acts.map(([l, f, main]) => h('button', { type: 'button', class: main ? 'main' : '', onclick: () => { if (!this.busy) f(); } }, l)))); this.msgs.push({ me: o.me, t }); this.log.append(e); this.log.scrollTop = 1e6; return e; }
  step(t) { if (this.wait) this.wait.textContent = t; }
  async ask(x) {
    this.say(x, [], { me: true }); this.busy = true; this.wait = h('div', 'wait', 'Checking LM Studio'); this.log.append(this.wait); this.log.scrollTop = 1e6; const G = this.c.games(), T = this.c.T, before = this.msgs.slice(-7, -1).map(m => (m.me ? 'User: ' : 'You: ') + m.t).join('\n'); let r = null, why = '';
    try {
      r = await this.c.api('ask', { system: `You are the assistant on the first page of Crate Engine, a Windows app for making 3D games without code. Answer in JSON. "reply" is what the user reads: plain, friendly words, 1 to 4 short sentences, or short lines starting with "- " for steps. No markdown. Use only the guide and notes below for facts about the app, and say so if they don't cover something.
"act" is what to do:
- make: the user wants a new game. Put a short title in "name", the closest game to start from in "start" (blank if none is close), and in "wish" everything they asked for that the starting game doesn't have yet, as one clear instruction. Leave wish empty if it already has it all.
- open: the user wants one of their own games. Put its exact name in "game".
- tutorial: they want to learn by doing. settings: they want to change settings or set up the AI.
- none: anything else.

GAMES TO START FROM
${Object.entries(T).map(([k, t]) => `${k}: ${t[0]}. ${t[1]}`).join('\n')}

GUIDE
${guide.replace(/\r/g, '')}

NEWEST VERSION ${news().v}
${news().all}`, text: `The user's own games, newest first: ${G.slice(0, 40).map(g => g.name).join(', ') || 'none yet'}\n\nThe chat so far:\n${before}\n\nThe user now says: ${x}`, schema: { type: 'object', additionalProperties: false, required: ['reply', 'act'], properties: { reply: { type: 'string' }, act: { type: 'string', enum: ['none', 'make', 'open', 'tutorial', 'settings'] }, start: { type: 'string', enum: Object.keys(T) }, name: { type: 'string' }, wish: { type: 'string' }, game: { type: 'string' } } } });
    } catch (e) { why = String(e.message); } this.wait.remove(); this.wait = null; this.busy = false; if (!r?.reply) return this.alone(x, why); this.then(r, x);
  }
  then(r, x) {
    const T = this.c.T, G = this.c.games(); if (r.act === 'make') { const k = T[r.start] ? r.start : 'blank', n = String(r.name || '').trim().slice(0, 60) || T[k][0], wish = String(r.wish ?? '').trim() || (k === 'blank' ? x : ''); return this.say(r.reply, [[`Make ${n}`, () => this.make(k, n, wish), true]]); }
    if (r.act === 'open') { const g = G.find(g => g.name.toLowerCase() === String(r.game || '').toLowerCase()) || near(r.game || x, G, g => g.name); if (g) return this.say(r.reply, [[`Open ${g.name}`, () => this.c.open(g.id), true]]); }
    this.say(r.reply, r.act === 'tutorial' ? [['Start the tutorial', () => this.c.tutorial(), true]] : r.act === 'settings' ? [['Open settings', () => this.c.settings(), true]] : []);
  }
  async make(k, n, wish) { this.busy = true; try { await this.c.make(k, n, wish); } catch (e) { this.say(String(e.message)); } this.busy = false; }
  alone(x, why) { // no AI to ask
    const off = /isn't running|no model|isn't answering/i.test(why), t = x.toLowerCase(), G = this.c.games(), T = this.c.T, acts = []; let m;
    if (/what'?s new|new version|changed/.test(t)) { const n = news(); this.say(`Version ${n.v}:\n${n.l.map(l => '- ' + l).join('\n')}`); return; }
    if (/^(please )?(open|load|continue|carry on|resume)\b/.test(t) && G.length) { const g = /\b(last|latest|recent)\b/.test(t) ? G[0] : near(t.replace(/^.*?(open|load|continue|resume)/, ''), G, g => g.name); if (g) { this.say(`Here it is.`, [[`Open ${g.name}`, () => this.c.open(g.id), true]]); return; } this.say('I couldn\'t find a game with that name.'); return; }
    if (/\b(make|create|build|start|want|new)\b/.test(t) && !/^(how|what|where|why|can i|is there)\b/.test(t)) { let b = null, top = 0; const W = new Set(words(t)); for (const k in T) { const n = [...new Set(words(`${KNOWN[k] || ''} ${T[k][0]}`))].filter(w => W.has(w)).length; if (n > top) { top = n; b = k; } } b ||= 'blank'; acts.push([b === 'blank' ? 'Start with an empty field' : `Start from ${T[b][0]}`, () => this.make(b, T[b][0], top && b !== 'blank' && words(t).length < 3 ? '' : x), true]); m = b === 'blank' ? 'No ready-made game is close to that, so this starts empty. Simple requests like "add 5 pine trees" work without an AI.' : `${T[b][0]} is the closest game to start from. I'll also make the simple changes you asked for.`; this.say(m); }
    else { const s = look(x); if (s) this.say(s.text, [], { guide: s.t }); else this.say('I couldn\'t find that in the guide.', [['Start the tutorial', () => this.c.tutorial()]]); }
    const set = [off ? 'Set up the AI' : 'Check the AI', () => this.c.settings()]; if (off && this.told && !acts.length) return; if (off && this.told) return this.say('Ready when you are.', acts); this.told = off; this.say(off ? 'The AI isn\'t running, so that\'s the best I can do alone. With a free model on this PC I can answer in my own words and build whole games.' : `The AI couldn't answer: ${why.replace(/\.$/, '')}.`, [...acts, set]);
  }
}
