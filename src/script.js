// The scripting language is JavaScript, with a small set of friendly words on top.
import * as THREE from 'three';
import { paint } from './game.js';
import { LENS } from './prefs.js';
const V = THREE.Vector3, rad = Math.PI / 180;
export class Me { // what a script sees as "me", "player" or anything it finds
  constructor(t) { Object.defineProperty(this, '_t', { value: t }); }
  get name() { return this._t.name; } get kind() { return this._t.kind; } get isPlayer() { return this._t === this._t.game.meThing() || this._t === this._t.game.player; } get exists() { return !this._t.gone; }
  get x() { return this._t.pos().x; } get y() { return this._t.pos().y; } get z() { return this._t.pos().z; }
  set x(v) { this.goTo(v, this.y, this.z); } set y(v) { this.goTo(this.x, v, this.z); } set z(v) { this.goTo(this.x, this.y, v); }
  get speed() { return this._t.velocity().length(); } get mph() { return this.speed * 2.237; }
  get health() { const t = this._t; return t.car ? Math.round((1 - t.car.damage) * 100) : t.health ?? 0; } set health(v) { const t = this._t; if (t.car) t.car.damage = Math.min(1, Math.max(0, 1 - v / 100)); else { t.health = v; t.maxHealth = Math.max(t.maxHealth || 0, v); if (v <= 0) t.die(); } }
  get visible() { return !this._t.hidden; } set visible(v) { this._t.show(!!v); }
  get color() { return this._t.def.color; } set color(c) { this._t.def.color = c; paint(this._t, c); }
  goTo(x, y, z) { this._t.moved = true; this._t.place(new V(+x || 0, +y || 0, +z || 0)); }
  move(x = 0, y = 0, z = 0) { this.goTo(this.x + x, this.y + y, this.z + z); }
  slide(x = 0, y = 0, z = 0, seconds = 1) { const t = this._t; t.moved = true; t.sliding = { a: t.base.clone(), b: t.base.clone().add(new V(x, y, z)), t: 0, sec: seconds }; }
  turn(deg) { const t = this._t; t.moved = true; t.turn(new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), deg * rad).multiply(t.rq)); }
  push(x = 0, y = 0, z = 0) { this._t.push(x, y, z); }
  hide() { this._t.show(false); } show() { this._t.show(true); }
  remove() { this._t.remove(); } explode(power = 15) { const t = this._t, p = t.center(), g = t.game; t.remove(); g.blast(p, power, t); }
  hurt(n = 10) { this._t.hurt(n); } heal(n = 10) { this._t.heal(n); }
  distanceTo(o) { return o?._t ? this._t.pos().distanceTo(o._t.pos()) : Infinity; }
}
// "player" is whoever is being played right now, on foot or in a car
const withPlayer = c => c.replace(/(["'`])(?:\\[^]|(?!\1)[^\\])*\1|\/\/.*|\/\*[^]*?\*\/|(?<![.\w$])player(?![\w$]|\s*:)/g, m => m === 'player' ? 'game.player' : m);
export function compile(game, t, code) {
  const wrap = q => q ? (q.api ||= new Me(q)) : null, me = wrap(t), on = (k, f) => { if (typeof f !== 'function') throw Error('Give it something to do, like: () => { game.say("Hi") }'); (t.on[k] ||= []).push(f); };
  for (const q of game.things) wrap(q);
  const api = {
    say: (x, s) => game.say(x, s), sound: (n, v) => game.audio.play(n, null, v), win: x => game.win(x), lose: x => game.lose(x), restart: () => game.after(0, () => game.restart()), scene: n => game.goScene(n), signal: n => game.signalAll(n), checkpoint: () => game.checkpoint(), respawn: () => game.respawn(),
    find: n => wrap(game.things.find(q => q.name === n)), all: k => game.things.filter(q => !k || q.kind === k || q.name === k || q.name.replace(/ \d+$/, '') === k).map(wrap), copy: async (n, x, y, z) => wrap(await game.spawn(n instanceof Me ? n._t.def : n, x === undefined ? null : new V(x, y, z))), explode: (x, y, z, p) => game.blast(new V(x, y, z), p),
    after: (s, f) => { game.after(s, f, t); }, every: (s, f) => { game.every(s, f, t); }, random: (a = 0, b = 1) => a + Math.random() * (b - a), pick: a => a[Math.random() * a.length | 0], key: k => game.keys.has(String(k).toLowerCase()), shake: (n = .5) => { game.shake = n; }, save: (k, v) => { game.saved['my:' + k] = v; game.tell('save', game.saved); }, load: (k, d = 0) => game.saved['my:' + k] ?? d,
    story: n => game.after(0, () => game.playStory(n)), screen: n => game.after(0, () => game.screens.show(n)), closeScreen: () => game.screens.close(true), speak: (x, who = t.name) => game.audio.voice(String(x), { who }),
    get money() { return game.career ? game.career.s.cash : +game.numbers.cash || 0; }, set money(v) { game.cash((+v || 0) - this.money); }, get wanted() { return game.town?.level || 0; }, set wanted(v) { if (!game.town) return; if (v > 0) { if (v < game.town.level) game.town.clear(); game.town.want(v); } else game.town.clear(); },
    get weather() { return game.weather?.kind || 'clear'; }, set weather(v) { game.weather?.set(v); }, get clock() { return game.weather?.hour ?? 12; }, set clock(v) { game.weather?.time(v); }, get clockText() { return game.weather?.words('clock') || ''; }, get day() { return game.weather?.day || 1; }, get weekday() { return game.weather?.weekday || ''; }, get isNight() { return !!game.weather?.night; }, get season() { return game.weather?.season || 'spring'; }, set season(v) { game.weather?.turn(v); }, get dayLength() { return game.weather?.cycle || 0; }, set dayLength(v) { game.weather?.days(v); },
    get temperature() { return Math.round((game.weather?.temp ?? 15) * 1.8 + 32); }, get wind() { return Math.round((game.weather?.speed || 0) * 2.237); }, set wind(v) { game.weather?.winds(v); }, skipHours: (n, s) => game.weather?.skip(n, s), forecast: (n = 3) => game.weather?.ahead(n) || { weather: 'clear', temperature: 60, wind: 0 },
    effect: (n, v = 1) => { if (!(n in LENS)) throw Error(`There's no camera effect called ${n}. Use one of ${Object.keys(LENS).join(', ')}`); game.effect(n, v); }, get time() { return game.time; }, get score() { return game.numbers.score || 0; }, set score(v) { game.numbers.score = v; game.hud.bump('score'); }, get slowmo() { return game.slow; }, set slowmo(v) { game.slow = Math.min(3, Math.max(.05, v)); }, get(n) { return game.numbers[n] ?? game.weather?.words(n) ?? 0; }, set(n, v) { game.numbers[n] = v; game.hud.bump(n); }, get player() { return wrap(game.meThing()); },
  };
  t.game.api ||= api; const args = { me, game: api, onStart: f => on('start', f), onUpdate: f => on('update', f), onTouch: f => { on('touch', f); t.watch = true; }, onLeave: f => { on('leave', f); t.watch = true; }, onCrash: f => on('crash', f), onBroken: f => on('broken', f), onKey: (k, f) => { if (typeof k === 'function') { f = k; k = ''; } if (typeof f !== 'function') throw Error('onKey needs a key and something to do'); (t.on.key ||= []).push({ key: String(k).toLowerCase(), f }); }, onUse: (n, f) => { if (typeof n === 'function') { f = n; n = 'Use'; } if (typeof f !== 'function') throw Error('onUse needs something to do'); t.uses ||= { when: { text: String(n) } }; on('use', f); }, onWanted: f => on('wanted', f), onWeather: f => on('weather', f), onTime: (at, f) => { if (typeof f !== 'function') throw Error('onTime needs an hour, like 20 or "sunset", and something to do'); const hour = { noon: 12, midnight: 0 }[at] ?? ((+at % 24) + 24) % 24; if (isNaN(hour) && at !== 'sunrise' && at !== 'sunset') throw Error(`onTime doesn't know "${at}". Use an hour from 0 to 24, or "sunrise", "noon", "sunset" or "midnight"`); (t.on.time ||= []).push({ at, hour, f }); }, onBusted: f => on('busted', f), onSignal: (n, f) => { if (typeof f !== 'function') throw Error('onSignal needs a name and something to do'); (t.on.signal ||= []).push({ name: n, f }); } };
  const names = Object.keys(args);
  const fn = new Function(...names, `"use strict";${withPlayer(code)}\n//# sourceURL=crate-script-${t.id}.js`); fn(...names.map(n => args[n]));
}
