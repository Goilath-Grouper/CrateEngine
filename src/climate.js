// The weather worked out by numbers: where the sun is, how warm it is, and which fronts pass over. Nothing here draws anything.
// For a pattern number the weather at any hour is always the same, so it can be looked up ahead of time. That's the forecast.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, rad = Math.PI / 180;
const hash = (s, i, k) => { let h = Math.imul(s | 0, 374761393) + Math.imul(i | 0, 668265263) + Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const wave = (s, k, x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(s, i, k) * (1 - u) + hash(s, i + 1, k) * u; }; // a slow wander between 0 and 1
const near = (h, at, w) => { let d = Math.abs(h - at) % 24; if (d > 12) d = 24 - d; return Math.exp(-d * d / w / w); };

export const SEASONS = { spring: 'Spring', summer: 'Summer', autumn: 'Fall', winter: 'Winter' };
const START = { spring: 110, summer: 201, autumn: 292, winter: 18 };
// how far north, the year's middle temperature in °C, how much summer and winter differ, how much day and night differ, clouds, dampness, hours between fronts, how often one is strong, wind in m/s
export const CLIMATES = { mild: 'Mild, four seasons', desert: 'Desert', tropical: 'Tropical', north: 'Cold north', coast: 'Rainy coast', mountain: 'Mountains' };
const LAND = {
  mild: [42, 11.5, 12, 5, .34, .62, 30, .62, 3.4], desert: [32, 23, 10, 9.5, .1, .24, 52, .3, 4.6], tropical: [12, 27, 1.6, 3.6, .42, .8, 22, .6, 3],
  north: [62, -1, 14, 3.6, .46, .72, 26, .66, 4.6], coast: [51, 11.5, 4.4, 2.4, .56, .82, 17, .8, 7], mountain: [46, 3.5, 9.5, 6, .42, .66, 20, .68, 6],
};
// The kinds of weather a person can ask for. grey: cover of cloud, haze: how thick the air is, wind in m/s
export const KINDS = {
  clear: { grey: 0, wind: 2 }, cloudy: { grey: .62, haze: .05, wind: 4, shade: .5 }, windy: { grey: .18, haze: .02, wind: 15, shade: .6 }, fog: { grey: .55, haze: .55, wind: .8 },
  rain: { grey: .8, haze: .12, rain: .7, wind: 5 }, storm: { grey: 1, haze: .2, rain: 1, wind: 13, thunder: 1 }, hail: { grey: .95, haze: .15, rain: .35, hail: 1, wind: 11, thunder: .5 },
  snow: { grey: .6, haze: .22, snow: .8, wind: 3 }, blizzard: { grey: .85, haze: .6, snow: 1.6, wind: 18 }, sandstorm: { grey: .35, haze: .72, sand: 1, wind: 18 },
};
export const KIND_NAMES = { clear: 'Clear', cloudy: 'Cloudy', windy: 'Windy', fog: 'Fog', rain: 'Rain', storm: 'Thunderstorm', hail: 'Hail', snow: 'Snow', blizzard: 'Blizzard', sandstorm: 'Sandstorm' };

export class Climate {
  constructor({ climate = 'mild', season = 'spring', seasonDays = 0, seed = 1, doy } = {}) { this.land = LAND[climate] || LAND.mild; this.desert = climate === 'desert'; this.still = this.desert || climate === 'tropical'; this.perDay = seasonDays > 0 ? 91.25 / seasonDays : doy ? 1 : 0; this.from = doy ?? (START[season] ?? START.spring) - (seasonDays > 0 ? 45.6 : 0); this.seed = (seed | 0) || 1; }
  yearDay(t) { t = this.hold ?? t; return (((this.from + t / 24 * this.perDay) % 365) + 365) % 365; }
  season(t) { const d = this.yearDay(t); return d < 64.3 || d >= 338.1 ? 'winter' : d < 155.6 ? 'spring' : d < 246.9 ? 'summer' : 'autumn'; }
  turn(season, t) { this.from = (START[season] ?? START.spring) - t / 24 * this.perDay; }
  tilt(t) { return -23.44 * Math.cos(2 * Math.PI * (this.yearDay(t) + 10) / 365); }
  // where the sun is: degrees above the ground, and round from south (east is positive)
  sun(t, h = ((t % 24) + 24) % 24) { const L = this.land[0] * rad, d = this.tilt(t) * rad, H = (h - 12) * 15 * rad, el = Math.asin(Math.sin(L) * Math.sin(d) + Math.cos(L) * Math.cos(d) * Math.cos(H)); return { el: el / rad, az: -Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(L) - Math.tan(d) * Math.cos(L)) / rad }; }
  // sunrise and sunset in hours. Far north they never stray past 2:30 and 9:30
  rise(t) { const c = clamp(-Math.tan(this.land[0] * rad) * Math.tan(this.tilt(t) * rad), -.79, .79); return 12 - Math.acos(c) / rad / 15; }
  set(t) { return 24 - this.rise(t); }
  moon(t) { return (((t / 24 + this.seed % 29 + 11) % 29.5) + 29.5) % 29.5 / 29.5; } // 0 new, .5 full
  fronts(t) { const [, , , , , , gap, often] = this.land, o = [], n = Math.floor(t / gap); for (let i = n - 2; i <= n + 2; i++) { const big = hash(this.seed, i, 1) < often; o.push({ i, at: (i + .5 + (hash(this.seed, i, 2) - .5) * .7) * gap, s: big ? .55 + .45 * hash(this.seed, i, 3) : .25 * hash(this.seed, i, 3), w: 3.6 + 4.6 * hash(this.seed, i, 4), turn: hash(this.seed, i, 5) }); } return o; }
  base(t, h) { const [, mean, year, day] = this.land; return mean - year * Math.cos(2 * Math.PI * (this.yearDay(t) - 20) / 365) + day * Math.cos((h - 15) / 12 * Math.PI); } // what's normal for the date and hour
  at(t, h = ((t % 24) + 24) % 24) {
    const [, mean, year, day, cover, damp, , , breeze] = this.land, s = this.seed, F = this.fronts(t); let low = 0, push = 0, cold = 0;
    for (const f of F) { const x = (t - f.at) / f.w, g = f.s * Math.exp(-x * x); low += g; push += Math.abs(2 * x * g); if (x > -1) cold += f.s * 4.5 * step(-1, 1, x) * Math.exp(-Math.max(0, x) / 2.5); } low = Math.min(1, low);
    const cloud = clamp(cover + (wave(s, 11, t / 7) - .5) * .8 + low * .9), hum = clamp(damp + low * .24 + (wave(s, 12, t / 11) - .5) * .24 - .1 * Math.cos((h - 15) / 12 * Math.PI));
    const temp = mean - year * Math.cos(2 * Math.PI * (this.yearDay(t) - 20) / 365) + day * Math.cos((h - 15) / 12 * Math.PI) * (1.25 - .85 * cloud) + (wave(s, 13, t / 31) - .5) * 9 - cold;
    const day1 = Math.floor((t + 8) / 24), pop = step(21, 30, temp) * step(.5, .78, hum) * near(h, 15.5 + 3 * hash(s, day1, 21), 1.7) * (hash(s, day1, 22) < .55 ? 1 : 0); // afternoon thunderstorms on hot, damp days
    const fall = Math.max(step(.34, .72, low * (.45 + .75 * hum)) * (.55 + .45 * wave(s, 14, t / .9)), pop), icy = 1 - step(-.3, 2.2, temp);
    const wind = Math.max(.3, breeze * (.35 + 1.1 * wave(s, 15, t / 5)) * (.8 + .3 * Math.cos((h - 15) / 12 * Math.PI)) + push * 6.5 + low * low * 6 + pop * 8), thunder = temp > 9 ? clamp(Math.max(pop > .45 ? pop : 0, low > .66 && temp > 15 ? (low - .5) * 2 : 0)) : 0;
    const fog = step(.78, .93, hum + .13 * near(h, 6, 2.6)) * (1 - step(2, 5, wind)) * (near(h, 6.2, 3) * .9 + .1) * (1 - Math.min(1, fall * 2)), sand = this.desert ? step(6.8, 10.5, wind) * (1 - step(.1, .3, fall)) : 0, hail = thunder > .6 && hash(s, Math.floor(t / 6), 23) < .22 ? step(.6, .95, fall) : 0;
    const dir = 250 + (wave(s, 16, t / 19) - .5) * 190 + F.reduce((a, f) => a + f.s * 70 * (f.turn - .2) * step(-1, 1, (t - f.at) / f.w) * Math.exp(-Math.max(0, t - f.at) / 14), 0);
    const a = { cloud: Math.max(cloud, step(0, .25, fall) * .86), hum, temp, rain: fall * (1 - icy), snow: fall * icy * 1.15, wind, dir, thunder, fog, sand, hail, low };
    a.grey = Math.max(step(.42, .95, a.cloud) * .92, fog * .5, sand * .35); a.haze = fall * .14 + a.snow * (.12 + step(9, 16, wind) * .3) + fog * .58 + sand * .7 + step(.75, 1, hum) * .05; a.shade = step(.08, .3, a.cloud) * (1 - step(.6, .9, a.cloud)) * .75; a.kind = kindOf(a); return a;
  }
  // what the next hours bring: a list of { t, kind, temp, wind, rain }
  ahead(t, hours = 24, every = 1) { const o = []; for (let i = 0; i <= hours; i += every) { const a = this.at(t + i); o.push({ t: t + i, kind: a.kind, temp: a.temp, wind: a.wind, rain: a.rain + a.snow, cloud: a.cloud }); } return o; }
  next(t, hours = 24) { const k = this.at(t).kind; for (let i = .5; i <= hours; i += .5) { const a = this.at(t + i); if (a.kind !== k && !(QUIET[a.kind] && QUIET[k])) return { in: i, t: t + i, kind: a.kind }; } return null; } // the next real change
}
const QUIET = { clear: 1, cloudy: 1, windy: 1 };
export function kindOf(a) { // one word for what's going on
  if (a.sand > .4) return 'sandstorm'; if (a.hail > .35) return 'hail'; if (a.snow > .12) return a.snow > .5 && a.wind > 12 ? 'blizzard' : 'snow'; if (a.rain > .12) return a.thunder > .4 ? 'storm' : 'rain'; if (a.fog > .4 || a.haze > .5) return 'fog'; if (a.wind > 11.5) return 'windy'; return (a.cloud ?? a.grey) > .62 ? 'cloudy' : 'clear';
}
export const F_ = c => c * 9 / 5 + 32, toC = f => (f - 32) * 5 / 9, mph = v => v * 2.23694;
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const from8 = d => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round((((d % 360) + 360) % 360) / 45) % 8];
export function say12(h, mins = true) { h = ((h % 24) + 24) % 24; let m = Math.floor(h * 60 + 1e-6), H = Math.floor(m / 60); m %= 60; return `${H % 12 || 12}${mins ? ':' + String(m).padStart(2, '0') : ''} ${H < 12 ? 'AM' : 'PM'}`; }
