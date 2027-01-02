import { tidyCareer } from './career.js';
import { tidyScreen } from './screens.js';
import { tidyStory } from './story.js';
import { LENS, tidyLens } from './prefs.js';
import { tidyStyle } from './people.js';
import { ENGINES, tidySound } from './synth.js';
import { KIND_NAMES, SEASONS, CLIMATES } from './climate.js';
export { KIND_NAMES, SEASONS, CLIMATES, LENS };
// What a game is made of. The editor, the game player, the AI helper and the guide all read these lists.

export const FORMAT = 1;
export const clone = o => JSON.parse(JSON.stringify(o));
export const uid = () => Math.random().toString(36).slice(2, 9);

export const FINISHES = { matte: 'Matte', satin: 'Satin', gloss: 'Glossy paint', metal: 'Metal', chrome: 'Chrome', glass: 'Glass', glow: 'Glowing' };
export const TEXTURES = { plain: 'Plain', grid: 'Grid', asphalt: 'Asphalt', concrete: 'Concrete', brick: 'Brick', wood: 'Wood', metal: 'Metal plate', grass: 'Grass', dirt: 'Dirt', sand: 'Sand', rock: 'Rock', snow: 'Snow', tiles: 'Tiles', stripes: 'Hazard stripes', checker: 'Checkered', gravel: 'Gravel', cobble: 'Cobblestone', plaster: 'Plaster', marble: 'Marble', rust: 'Rusty metal', corrugated: 'Corrugated metal', roof: 'Roof shingles', brushed: 'Brushed metal', carbon: 'Carbon fiber', leather: 'Leather', fabric: 'Fabric', ice: 'Ice' };
export const okTexture = t => !!TEXTURES[t] || /^assets\/[^"\\/]+\.(png|jpe?g|webp|gif)$/i.test(t || '');
export const GROUNDS = { grass: 'Grass', asphalt: 'Asphalt', concrete: 'Concrete', dirt: 'Dirt', sand: 'Sand', snow: 'Snow', gravel: 'Gravel', cobble: 'Cobblestone', tiles: 'Tiles', ice: 'Ice', grid: 'Grid', none: 'No ground' };
export const TIMES = { morning: 'Morning', day: 'Day', sunset: 'Sunset', night: 'Night', overcast: 'Overcast' };
export const START_TIMES = { ...TIMES, clock: 'An exact time', real: 'The real time' };
export const DAYPARTS = { sunrise: 'Sunrise', noon: 'Noon', sunset: 'Sunset', midnight: 'Midnight' };
export const WINDS = { '': 'Any way it likes', north: 'The north', northeast: 'The northeast', east: 'The east', southeast: 'The southeast', south: 'The south', southwest: 'The southwest', west: 'The west', northwest: 'The northwest' };
export const TIRES = { road: 'Road', all: 'All terrain', mud: 'Mud' };
export const SURFACES = { normal: 'Normal', dirt: 'Loose dirt', ice: 'Ice', sticky: 'Extra grip' };
export const PHYSICS = { fixed: 'Stays put', moves: 'Can be knocked around', falls: 'Stands until a car hits it', none: 'Nothing can touch it' };
export const CRASHES = { full: 'Dents, smoke and lost wheels', light: 'Dents and smoke', none: 'No damage' };
export const BRAINS = { race: 'Race along a road', ram: 'Chase and ram the player', cruise: 'Drive slowly along a road' };
export const MINDS = { stand: 'Stands still', wander: 'Wanders around', chase: 'Chases the player', shoot: 'Shoots at the player', flee: 'Runs from the player' };
export const SOUNDS = { pickup: 'Pickup', coin: 'Coin', jump: 'Jump', boing: 'Boing', crash: 'Crash', splash: 'Splash', explosion: 'Explosion', hit: 'Hit', shoot: 'Shot', win: 'Win', lose: 'Lose', click: 'Click', beep: 'Beep', horn: 'Car horn', whoosh: 'Whoosh', powerup: 'Power up', door: 'Door', cash: 'Cash register', crowd: 'Crowd cheer', thunder: 'Thunder', wrench: 'Air wrench', shift: 'Gear shift' };
// what can be picked where a sound is asked for: the ready-made ones, the game's own, and files
const AUDIO = /\.(mp3|wav|ogg|m4a)$/i, made = (p, k) => Object.fromEntries((p?.sounds || []).filter(s => s.kind === k).map(s => ['made/' + s.id, s.name])), tunes = files => Object.fromEntries((files || []).filter(f => AUDIO.test(f)).map(f => ['assets/' + f, f]));
export const soundPicks = (p, files) => ({ ...made(p, 'hit'), ...SOUNDS, ...tunes(files) }), musicPicks = (p, files) => ({ '': 'No music', ...made(p, 'music'), ...tunes(files) }), enginePicks = p => ({ '': 'Usual V8', ...made(p, 'engine'), ...Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v[0]])) });
export const ENGINE_KEYS = Object.keys(ENGINES);
export const WEATHERS = { ...KIND_NAMES, changes: 'Changes at random', live: 'Live: a real climate' };
export const LOOKS = { none: 'None', clear: 'Clear', vivid: 'Vivid', movie: 'Movie', golden: 'Golden hour', steel: 'Cold steel', neon: 'Neon night', street: 'Street racer', bleached: 'Bleached', film: 'Old film', tape: 'Camcorder', bw: 'Black and white', noir: 'Noir' };
export const DISTANCES = { eighth: 'An eighth of a mile', thousand: '1000 feet', quarter: 'A quarter mile', half: 'Half a mile' };
export const TREES = { sportsman: 'Sportsman: one amber at a time', pro: 'Pro: all ambers at once', flash: 'No prep: one flash, no clocks' };
export const MODES = { free: 'No goal, just play', race: 'Race: finish the laps', drag: 'Drag race: tree, lanes and a time slip', garage: 'Garage: buy cars, upgrade, pick races', score: 'Reach a score', survive: 'Survive until time runs out', derby: 'Demolition derby: last car running' };

const shape = (kind, size, x = {}) => ({ kind, size, color: '#c9ccc6', finish: 'matte', texture: 'plain', tile: 0, physics: 'fixed', weight: 0, bounce: .1, slip: .7, ...x });
export const DEFAULTS = {
  box: shape('box', [2, 1, 2]),
  ball: shape('ball', [1, 1, 1], { physics: 'moves', bounce: .5 }),
  cylinder: shape('cylinder', [1, 1, 1]),
  cone: shape('cone', [1, 1.5, 1]),
  ramp: shape('ramp', [8, 2, 4], { texture: 'wood', color: '#c08a55' }),
  loop: shape('loop', [17, 17, 9], { color: '#e8a21d', finish: 'satin' }),
  sign: { kind: 'sign', size: [4, 1.6, .15], text: 'Hello', color: '#f3f1e7', back: '#1f3d36', physics: 'none' },
  model: { kind: 'model', model: '', scale: 1, turn: 0, physics: 'fixed', weight: 0, bounce: .1, slip: .7 },
  car: { kind: 'car', model: 'lib/muscle.glb', turn: 0, paint: '', power: 420, weight: 1500, grip: 1, drive: 'rear', assist: .7, nitro: 3, driver: 'none', gears: '', engine: '', tires: 'road', winch: false, brain: 'race', skill: .8, road: '', tough: 1, lights: false },
  startree: { kind: 'startree', physics: 'fixed' },
  trafficlight: { kind: 'trafficlight', physics: 'falls', weight: 130 },
  player: { kind: 'player', model: 'lib/man.glb', view: 'third', speed: 5.5, jump: 1.3, gun: false, health: 100, style: {} },
  person: { kind: 'person', model: 'lib/thug.glb', mind: 'wander', speed: 3, health: 50, damage: 10, style: {} },
  road: { kind: 'road', points: [[-30, 0, 0], [0, 0, 0], [30, 0, 0]], width: 11, loop: false, surface: 'asphalt', lines: true, curbs: true, walls: 'none', bank: 0, worn: .7, depth: .4, wet: .7 },
  terrain: { kind: 'terrain', size: [240, 0, 240], res: 97, hills: 8, seed: 1, color: '#5d7a3c', rock: '#7b756a', top: '#d9dde0', heights: '' },
  mud: { kind: 'mud', size: [18, 1, 12], depth: .5, wet: .7, physics: 'none' },
  water: { kind: 'water', size: [40, 1, 40], color: '#1d5c70', physics: 'none' },
  light: { kind: 'light', color: '#ffd9a0', power: 30, reach: 20, spot: false, night: false, shadows: false },
  zone: { kind: 'zone', size: [4, 3, 4] },
  effect: { kind: 'effect', effect: 'fire', amount: 1 },
};
export const KIND_LABEL = { box: 'Box', ball: 'Ball', cylinder: 'Cylinder', cone: 'Cone', ramp: 'Ramp', loop: 'Loop', sign: 'Sign', model: 'Model', car: 'Car', player: 'Player', person: 'Person', road: 'Road', terrain: 'Hills', mud: 'Mud', water: 'Water', light: 'Light', zone: 'Trigger zone', effect: 'Effect', startree: 'Starting tree', trafficlight: 'Traffic light' };

const r = (when, ...doing) => ({ when, do: doing });
const coinRule = (n, s = 'coin') => r({ type: 'touch', who: 'player' }, { type: 'add', name: 'score', amount: n }, { type: 'sound', name: s }, { type: 'remove', target: 'me' });
const lib = (id, label, group, o) => ({ id, label, group, o: { ...o, name: o.name || label } });
const prop = (id, label, group, file, x) => lib(id, label, group, { kind: 'model', model: `lib/${file}.glb`, ...x });
export const LIBRARY = [
  lib('box', 'Box', 'Shapes', { kind: 'box' }), lib('ball', 'Ball', 'Shapes', { kind: 'ball', color: '#d1452f', finish: 'gloss', weight: 5 }),
  lib('cylinder', 'Cylinder', 'Shapes', { kind: 'cylinder' }), lib('cone', 'Cone', 'Shapes', { kind: 'cone' }),
  lib('wall', 'Wall', 'Shapes', { kind: 'box', size: [8, 3, .4], texture: 'brick', color: '#a8614a' }),
  lib('platform', 'Platform', 'Shapes', { kind: 'box', size: [4, .4, 4], texture: 'metal', color: '#8d9794', finish: 'metal' }),
  lib('water', 'Water', 'Shapes', { kind: 'water' }), lib('mud', 'Mud', 'Shapes', { kind: 'mud' }), lib('sign', 'Sign', 'Shapes', { kind: 'sign' }),

  lib('road', 'Road', 'Track', { kind: 'road' }), lib('mudroad', 'Mud road', 'Track', { kind: 'road', surface: 'mud', width: 7, curbs: false, lines: false }),
  lib('oval', 'Oval track', 'Track', { kind: 'road', loop: true, width: 13, walls: 'concrete', bank: 10, points: [[-50, 0, 34], [0, 0, 36], [50, 0, 34], [78, 0, 0], [50, 0, -34], [0, 0, -36], [-50, 0, -34], [-78, 0, 0]] }),
  lib('ramp', 'Jump ramp', 'Track', { kind: 'ramp' }), lib('bigramp', 'Big ramp', 'Track', { kind: 'ramp', size: [18, 6, 8], texture: 'metal', color: '#97a19d' }),
  lib('loop', 'Loop', 'Track', { kind: 'loop' }),
  lib('boost', 'Boost pad', 'Track', { kind: 'box', size: [4, .08, 4], color: '#19c2b0', finish: 'glow', texture: 'stripes', physics: 'none', abilities: [{ type: 'boost', power: 14 }] }),
  prop('barrier', 'Concrete barrier', 'Track', 'barrier'), prop('trafficcone', 'Traffic cone', 'Track', 'cone', { physics: 'moves', weight: 4 }),
  prop('tires', 'Tire stack', 'Track', 'tires', { physics: 'moves', weight: 60, bounce: .4 }), prop('grandstand', 'Grandstand', 'Track', 'grandstand'), lib('startree', 'Starting tree', 'Track', { kind: 'startree' }), prop('waterbarrier', 'Plastic barrier', 'Track', 'waterbarrier', { physics: 'moves', weight: 35 }), prop('floodlight', 'Floodlight', 'Track', 'floodlight', { physics: 'falls', weight: 320 }),

  lib('muscle', 'Muscle car', 'Cars', { kind: 'car', model: 'lib/muscle.glb', power: 450, weight: 1650 }), lib('sports', 'Sports car', 'Cars', { kind: 'car', model: 'lib/sports.glb', power: 520, weight: 1380, grip: 1.15 }),
  lib('hotrod', 'Hot rod', 'Cars', { kind: 'car', model: 'lib/hotrod.glb', power: 480, weight: 1150 }), lib('truck', 'Pickup truck', 'Cars', { kind: 'car', model: 'lib/truck.glb', power: 400, weight: 2300, drive: 'all', tough: 1.6, tires: 'all', winch: true }),
  lib('police', 'Police car', 'Cars', { kind: 'car', model: 'lib/police.glb', power: 430, weight: 1850, tough: 1.3 }), lib('van', 'Van', 'Cars', { kind: 'car', model: 'lib/van.glb', power: 260, weight: 2200, tough: 1.4 }),
  lib('drag', 'Drag car', 'Cars', { kind: 'car', model: 'lib/drag.glb', power: 1400, weight: 1250, grip: 2, assist: .9 }),

  lib('super', 'Supercar', 'Cars', { kind: 'car', model: 'lib/super.glb', power: 720, weight: 1480, grip: 1.35, drive: 'all' }), lib('hatch', 'Hatchback', 'Cars', { kind: 'car', model: 'lib/hatch.glb', power: 170, weight: 1200, drive: 'front', nitro: 0 }),
  lib('sedan', 'Sedan', 'Cars', { kind: 'car', model: 'lib/sedan.glb', power: 260, weight: 1600 }), lib('suv', 'SUV', 'Cars', { kind: 'car', model: 'lib/suv.glb', power: 380, weight: 2250, drive: 'all', tough: 1.5, tires: 'all' }),
  lib('classic', 'Classic coupe', 'Cars', { kind: 'car', model: 'lib/classic.glb', power: 290, weight: 1550, grip: .95 }), lib('oldtruck', 'Old pickup', 'Cars', { kind: 'car', model: 'lib/oldtruck.glb', power: 230, weight: 1900, grip: .9, tough: 1.5 }), lib('junker', 'Rusty junker', 'Cars', { kind: 'car', model: 'lib/junker.glb', power: 130, weight: 1500, grip: .85, nitro: 0 }),

  lib('player', 'Player', 'People', { kind: 'player' }), lib('person', 'Person', 'People', { kind: 'person', model: 'lib/woman.glb', health: 50 }),
  lib('enemy', 'Enemy', 'People', { kind: 'person', model: 'lib/thug.glb', mind: 'chase', speed: 3.8 }), lib('shooter', 'Shooter', 'People', { kind: 'person', model: 'lib/thug.glb', mind: 'shoot', speed: 2.5, damage: 6 }),
  lib('mechanic', 'Mechanic', 'People', { kind: 'person', model: 'lib/mechanic.glb', mind: 'stand' }), lib('officer', 'Police officer', 'People', { kind: 'person', model: 'lib/officer.glb', mind: 'stand' }), lib('boss', 'Rival boss', 'People', { kind: 'person', model: 'lib/boss.glb', mind: 'stand' }),

  prop('tree', 'Oak tree', 'Scenery', 'tree', { scale: 1.6 }), prop('pine', 'Pine tree', 'Scenery', 'pine', { scale: 1.3 }), prop('palm', 'Palm tree', 'Scenery', 'palm'), prop('bush', 'Bush', 'Scenery', 'bush', { physics: 'none', scale: .13 }), prop('rock', 'Rock', 'Scenery', 'rock'),
  prop('house', 'House', 'Scenery', 'house'), prop('shop', 'Shop', 'Scenery', 'shop'), prop('tower', 'Apartments', 'Scenery', 'tower'), prop('garage', 'Garage', 'Scenery', 'garage'), prop('gaspump', 'Gas pump', 'Scenery', 'gaspump'),
  prop('streetlight', 'Street light', 'Scenery', 'streetlight', { physics: 'falls', weight: 140 }), prop('gasstation', 'Gas station', 'Scenery', 'gasstation'), prop('diner', 'Diner', 'Scenery', 'diner'), prop('dealer', 'Car dealer', 'Scenery', 'dealer'), prop('warehouse', 'Warehouse', 'Scenery', 'warehouse'), prop('office', 'Office tower', 'Scenery', 'office'), prop('deadtree', 'Dead tree', 'Scenery', 'deadtree', { scale: 1.3 }),
  prop('toolbox', 'Tool chest', 'Scenery', 'toolbox'), prop('v8', 'V8 engine', 'Scenery', 'v8'), lib('trafficlight', 'Traffic light', 'Scenery', { kind: 'trafficlight' }), lib('terrain', 'Hills', 'Scenery', { kind: 'terrain' }),

  lib('crate', 'Breakable crate', 'Action', { kind: 'model', model: 'lib/crate.glb', physics: 'moves', weight: 25, abilities: [{ type: 'breaks', force: 4 }] }),
  lib('drum', 'Explosive barrel', 'Action', { kind: 'model', model: 'lib/drum.glb', physics: 'moves', weight: 40, abilities: [{ type: 'breaks', force: 6, explode: true }] }),
  lib('coin', 'Coin', 'Action', { kind: 'cylinder', size: [.9, .12, .9], rot: [90, 0, 0], color: '#f2b51d', finish: 'metal', physics: 'none', abilities: [{ type: 'spin', speed: 120, axis: 'up' }], rules: [coinRule(1)] }),
  lib('medkit', 'Health pack', 'Action', { kind: 'box', size: [.7, .45, .7], color: '#d8352a', finish: 'gloss', physics: 'none', abilities: [{ type: 'bob', height: .2, speed: 1 }, { type: 'spin', speed: 60, axis: 'up' }], rules: [r({ type: 'touch', who: 'player' }, { type: 'heal', target: 'player', amount: 40 }, { type: 'sound', name: 'powerup' }, { type: 'remove', target: 'me' })] }),
  lib('bouncepad', 'Bounce pad', 'Action', { kind: 'cylinder', size: [2.4, .2, 2.4], color: '#e2387a', finish: 'glow', physics: 'none', abilities: [{ type: 'bounce', power: 11 }] }),
  lib('gate', 'Swing gate', 'Action', { kind: 'box', size: [3.6, 1.5, .1], color: '#a8adab', texture: 'metal', finish: 'metal', physics: 'moves', weight: 70, abilities: [{ type: 'joined', how: 'hinge', edge: 'back', axis: 'up', closes: 1.5 }] }),
  lib('wreckingball', 'Wrecking ball', 'Action', { kind: 'ball', size: [2, 2, 2], color: '#2a2d30', finish: 'metal', bounce: .1, weight: 1500, abilities: [{ type: 'joined', how: 'rope', edge: 'top', length: 9 }], rules: [r({ type: 'start' }, { type: 'push', target: 'me', x: 9, y: 0, z: 0 })] }),
  lib('punchbag', 'Punching bag', 'Action', { kind: 'cylinder', size: [.45, 1.3, .45], color: '#8c2f22', finish: 'satin', physics: 'moves', weight: 35, abilities: [{ type: 'joined', how: 'rope', edge: 'top', length: 1.6 }] }),
  lib('mover', 'Moving platform', 'Action', { kind: 'box', size: [4, .4, 4], color: '#3f7fb5', texture: 'metal', finish: 'metal', abilities: [{ type: 'patrol', x: 8, y: 0, z: 0, seconds: 4 }] }),
  lib('zone', 'Trigger zone', 'Action', { kind: 'zone', rules: [r({ type: 'touch', who: 'player' }, { type: 'say', text: 'You found the zone' })] }),
  lib('finish', 'Finish zone', 'Action', { kind: 'zone', size: [6, 4, 6], rules: [r({ type: 'touch', who: 'player' }, { type: 'win', text: 'You made it!' })] }),
  lib('checkpoint', 'Checkpoint', 'Action', { kind: 'zone', size: [6, 4, 6], rules: [r({ type: 'touch', who: 'player' }, { type: 'checkpoint' }, { type: 'say', text: 'Checkpoint' }, { type: 'sound', name: 'beep' })] }),
  lib('lava', 'Hurt zone', 'Action', { kind: 'box', size: [6, .1, 6], color: '#ff5a1f', finish: 'glow', texture: 'rock', physics: 'none', rules: [r({ type: 'inside', who: 'player', seconds: .5 }, { type: 'hurt', target: 'player', amount: 15 })] }),

  lib('light', 'Lamp', 'Lights and effects', { kind: 'light' }), lib('spot', 'Spotlight', 'Lights and effects', { kind: 'light', spot: true, power: 120, reach: 40, color: '#ffffff' }),
  lib('fire', 'Fire', 'Lights and effects', { kind: 'effect', effect: 'fire' }), lib('smoke', 'Smoke', 'Lights and effects', { kind: 'effect', effect: 'smoke' }),
  lib('sparks', 'Sparks', 'Lights and effects', { kind: 'effect', effect: 'sparks' }), lib('confetti', 'Confetti', 'Lights and effects', { kind: 'effect', effect: 'confetti' }),
];

// Field kinds the editor knows how to show: num, text, pick, yes, thing, scene, key, color
const num = (key, label, min, max, step, def, unit = '') => ({ key, label, type: 'num', min, max, step, def, unit });
const pick = (key, label, options, def) => ({ key, label, type: 'pick', options, def });
const WHO = { player: 'the player', car: 'any car', person: 'any person', anything: 'anything' };

export const EVENTS = {
  start: { label: 'the game starts', f: [] },
  touch: { label: 'touched by', f: [pick('who', '', WHO, 'player')] },
  inside: { label: 'something stays inside', f: [pick('who', '', WHO, 'player'), num('seconds', 'every', .1, 60, .1, .5, 'seconds')] },
  leave: { label: 'left by', f: [pick('who', '', WHO, 'player')] },
  crash: { label: 'hit harder than', f: [num('force', '', 1, 40, 1, 6, 'm/s')] },
  key: { label: 'a key is pressed', f: [{ key: 'key', label: '', type: 'key', def: 'e' }] },
  near: { label: 'the player is closer than', f: [num('distance', '', 1, 200, 1, 5, 'metres')] },
  every: { label: 'time passes, every', f: [num('seconds', '', .1, 600, .1, 2, 'seconds')] },
  reaches: { label: 'a number reaches', f: [{ key: 'name', label: '', type: 'var', def: 'score' }, num('amount', '', -9999, 9999, 1, 10)] },
  use: { label: 'the player presses E near this', f: [{ key: 'text', label: 'and it says', type: 'text', def: 'Talk' }] },
  clock: { label: 'the clock reaches', f: [num('hour', '', 0, 23.75, .25, 20, 'o\'clock, 0 to 24')] },
  daypart: { label: 'the sky reaches', f: [pick('part', '', DAYPARTS, 'sunset')] },
  newday: { label: 'a new day starts', f: [] },
  weather: { label: 'the weather turns to', f: [pick('name', '', KIND_NAMES, 'rain')] },
  temperature: { label: 'the temperature goes', f: [pick('way', '', { below: 'below', above: 'above' }, 'below'), num('degrees', '', -40, 130, 1, 32, '°F')] },
  wanted: { label: 'the police want the player at level', f: [num('level', '', 1, 5, 1, 1)] },
  busted: { label: 'the police catch the player', f: [] },
  signal: { label: 'a signal arrives', f: [{ key: 'name', label: '', type: 'signal', def: 'go' }] },
  broken: { label: 'this is broken or defeated', f: [] },
};
const TARGET = { key: 'target', label: '', type: 'thing', def: 'me' };
export const ACTIONS = {
  say: { label: 'Show a message', f: [{ key: 'text', label: '', type: 'text', def: 'Hello!' }, num('seconds', 'for', 1, 30, 1, 3, 'seconds')] },
  sound: { label: 'Play a sound', f: [{ key: 'name', label: '', type: 'sound', def: 'pickup' }] },
  add: { label: 'Add to a number', f: [{ key: 'name', label: '', type: 'var', def: 'score' }, num('amount', 'by', -9999, 9999, 1, 1)] },
  set: { label: 'Set a number', f: [{ key: 'name', label: '', type: 'var', def: 'score' }, num('amount', 'to', -9999, 9999, 1, 0)] },
  remove: { label: 'Remove', f: [TARGET] },
  explode: { label: 'Blow up', f: [TARGET, num('power', 'power', 1, 60, 1, 15)] },
  push: { label: 'Push', f: [{ ...TARGET, def: 'other' }, num('x', 'x', -100, 100, 1, 0), num('y', 'up', -100, 100, 1, 8), num('z', 'z', -100, 100, 1, 0)] },
  moveto: { label: 'Send to', f: [{ ...TARGET, def: 'player' }, { key: 'place', label: 'to where', type: 'thing', def: 'me' }] },
  slide: { label: 'Slide by', f: [TARGET, num('x', 'x', -500, 500, .5, 0), num('y', 'up', -500, 500, .5, 3), num('z', 'z', -500, 500, .5, 0), num('seconds', 'over', 0, 60, .1, 1, 'seconds')] },
  copy: { label: 'Make a copy of', f: [{ ...TARGET, def: '' }, { key: 'place', label: 'at', type: 'thing', def: 'me' }] },
  hurt: { label: 'Hurt', f: [{ ...TARGET, def: 'player' }, num('amount', 'by', 1, 1000, 1, 10)] },
  heal: { label: 'Heal', f: [{ ...TARGET, def: 'player' }, num('amount', 'by', 1, 1000, 1, 25)] },
  color: { label: 'Change color of', f: [TARGET, { key: 'color', label: 'to', type: 'color', def: '#d1452f' }] },
  show: { label: 'Show', f: [TARGET] },
  hide: { label: 'Hide', f: [TARGET] },
  signal: { label: 'Send a signal', f: [{ key: 'name', label: '', type: 'signal', def: 'go' }] },
  wait: { label: 'Wait', f: [num('seconds', '', .1, 600, .1, 1, 'seconds')] },
  checkpoint: { label: 'Save the player\'s place', f: [] },
  respawn: { label: 'Put the player back', f: [] },
  story: { label: 'Play a story', f: [{ key: 'name', label: '', type: 'story', def: '' }] },
  screen: { label: 'Show a screen', f: [{ key: 'name', label: '', type: 'screen', def: '' }] },
  closescreen: { label: 'Close the screen', f: [] },
  speak: { label: 'Say out loud', f: [{ key: 'text', label: '', type: 'text', def: 'Ladies and gentlemen, start your engines' }] },
  money: { label: 'Give money', f: [num('amount', '', -1e6, 1e6, 50, 100)] },
  wanted: { label: 'Set the police level', f: [num('level', 'to', 0, 5, 1, 1)] },
  weather: { label: 'Change the weather', f: [pick('name', 'to', WEATHERS, 'rain')] },
  clock: { label: 'Change the time', f: [pick('name', 'to', TIMES, 'night')] },
  hour: { label: 'Set the clock to', f: [num('hour', '', 0, 23.75, .25, 20, 'o\'clock, 0 to 24')] },
  skip: { label: 'Let time pass', f: [num('hours', '', .25, 240, .25, 8, 'hours'), num('seconds', 'in', .5, 60, .5, 3, 'seconds')] },
  daylength: { label: 'Make a day last', f: [num('minutes', '', 0, 240, 1, 12, 'minutes')] },
  season: { label: 'Change the season', f: [pick('name', 'to', SEASONS, 'winter')] },
  lens: { label: 'Camera effect', f: [pick('name', '', LENS, 'vignette'), num('amount', 'at', 0, 100, 5, 60, '%')] },
  wind: { label: 'Set the wind', f: [num('mph', 'to', 0, 100, 1, 30, 'mph'), pick('from', 'from', WINDS, '')] },
  slowmo: { label: 'Slow motion', f: [num('speed', 'speed', .1, 1, .05, .3), num('seconds', 'for', .2, 20, .1, 2, 'seconds')] },
  scene: { label: 'Go to scene', f: [{ key: 'name', label: '', type: 'scene', def: '' }] },
  win: { label: 'Win the game', f: [{ key: 'text', label: '', type: 'text', def: 'You win!' }] },
  lose: { label: 'Lose the game', f: [{ key: 'text', label: '', type: 'text', def: 'Game over' }] },
};
export const ABILITIES = {
  spin: { label: 'Spins', f: [num('speed', 'Speed', -720, 720, 5, 90, '°/s'), pick('axis', 'Around', { up: 'Up', side: 'Side', front: 'Front' }, 'up')] },
  bob: { label: 'Floats up and down', f: [num('height', 'Height', .05, 20, .05, .3, 'm'), num('speed', 'Speed', .1, 10, .1, 1)] },
  patrol: { label: 'Moves back and forth', f: [num('x', 'Along x', -200, 200, .5, 6, 'm'), num('y', 'Up', -200, 200, .5, 0, 'm'), num('z', 'Along z', -200, 200, .5, 0, 'm'), num('seconds', 'One way takes', .2, 120, .1, 3, 's')] },
  chase: { label: 'Follows the player', f: [num('speed', 'Speed', .5, 60, .5, 4, 'm/s'), num('range', 'Notices within', 1, 500, 1, 30, 'm')] },
  breaks: { label: 'Breaks when hit', f: [num('force', 'Hit needed', 1, 60, 1, 6, 'm/s'), { key: 'explode', label: 'Explodes', type: 'yes', def: false }] },
  boost: { label: 'Boosts cars', f: [num('power', 'Push', 1, 60, 1, 14, 'm/s')] },
  bounce: { label: 'Bounces things up', f: [num('power', 'Push', 1, 60, 1, 11, 'm/s')] },
  joined: { label: 'Joined to something', f: [{ key: 'to', label: 'Joined to', type: 'thing', def: '' }, pick('how', 'With', { hinge: 'A hinge', rope: 'A rope', spring: 'A spring', fixed: 'Glue' }, 'hinge'), pick('edge', 'At its', { left: 'Left side', right: 'Right side', front: 'Front', back: 'Back', top: 'Top', bottom: 'Bottom', middle: 'Middle' }, 'left'), pick('axis', 'Hinge turns', { up: 'Like a door', side: 'Over its side', front: 'Over its front' }, 'up'), num('closes', 'Swings shut', 0, 10, .5, 0), num('length', 'Rope length', .2, 60, .1, 5, 'm'), num('stiff', 'Spring strength', 1, 60, 1, 10), num('force', 'Comes off at', 0, 60, 1, 0, 'm/s')] },
  hours: { label: 'Only here at certain hours', f: [num('from', 'From', 0, 24, .25, 8, 'o\'clock'), num('to', 'Until', 0, 24, .25, 18, 'o\'clock')] },
  health: { label: 'Has health', f: [num('amount', 'Health', 1, 10000, 5, 50)] },
};

export const defaultsOf = (def, base = {}) => { const o = { ...base }; for (const f of def.f) if (o[f.key] === undefined) o[f.key] = f.def; return o; };
export function make(partial) { // fills in everything an object needs
  const kind = DEFAULTS[partial.kind] ? partial.kind : 'box';
  const o = { id: uid(), name: KIND_LABEL[kind], pos: [0, 0, 0], rot: [0, 0, 0], ...clone(DEFAULTS[kind]), ...clone(partial), kind };
  if (kind === 'player' || kind === 'person') o.style = tidyStyle(o.style); o.abilities ||= []; o.rules ||= []; o.script ||= '';
  for (const a of o.abilities) if (ABILITIES[a.type]) Object.assign(a, defaultsOf(ABILITIES[a.type], a));
  for (const q of o.rules) { q.when ||= { type: 'start' }; if (EVENTS[q.when.type]) q.when = defaultsOf(EVENTS[q.when.type], q.when); q.do = (q.do || []).map(a => ACTIONS[a.type] ? defaultsOf(ACTIONS[a.type], a) : a); }
  return o;
}
export const newWorld = () => ({ time: 'day', ground: 'grass', haze: .25, gravity: 9.8, mode: 'free', laps: 3, goal: 10, limit: 120, road: '', countdown: true, intro: '', music: '', weather: 'clear', cycle: 0, hour: 9, climate: 'mild', season: 'spring', seasonDays: 0, wind: -1, windFrom: '', pattern: 0, carry: false, soft: 'auto', traffic: 0, walkers: 0, signals: true, police: false, busted: 'fine', distance: 'quarter', tree: 'sportsman', burnout: true, staging: true, story: '', crash: 'full' });
export const newScene = (name = 'Scene 1') => ({ id: uid(), name, world: newWorld(), objects: [] });
export const newProject = name => ({ format: FORMAT, name, scenes: [newScene()], start: 0, numbers: { score: 0 }, hud: { score: false, health: false, map: true, dials: true, clock: false }, view: 'chase', gears: 'auto', look: 'none', lens: { vignette: .2, dof: 0, blur: .3, grain: 0, fringe: 0, adapt: 0 }, icon: '', announcer: false, screens: [], stories: [], sounds: [], career: { on: false } });
export function tidyProject(p) { // makes an older or hand-written file safe to open
  p.format = FORMAT; p.name = String(p.name || 'My game').slice(0, 60);
  p.scenes = (Array.isArray(p.scenes) && p.scenes.length ? p.scenes : [newScene()]).map((s, i) => ({ id: s.id || uid(), name: s.name || `Scene ${i + 1}`, world: { ...newWorld(), ...s.world }, objects: (s.objects || []).filter(o => o && DEFAULTS[o.kind]).map(make) }));
  for (const s of p.scenes) { const seen = new Set(); for (const o of s.objects) { if (seen.has(o.id)) o.id = uid(); seen.add(o.id); } }
  p.start = Math.min(Math.max(0, p.start | 0), p.scenes.length - 1);
  p.numbers = { score: 0, ...p.numbers }; p.hud = { score: false, health: false, map: true, dials: true, ...p.hud }; p.gears ||= 'auto'; p.look ||= 'none'; p.lens = tidyLens(p.lens); p.icon ||= ''; p.announcer = !!p.announcer;
  p.sounds = (Array.isArray(p.sounds) ? p.sounds : []).slice(0, 200).map(tidySound); for (const s of p.sounds) if (p.sounds.find(q => q.id === s.id) !== s) s.id = uid();
  p.career = tidyCareer(p.career); p.screens = (Array.isArray(p.screens) ? p.screens : []).map(tidyScreen); p.stories = (Array.isArray(p.stories) ? p.stories : []).map(tidyStory);
  return p;
}
export const modelsIn = p => [...new Set([...p.scenes.flatMap(s => s.objects.map(o => o.model)), ...(p.career?.on ? p.career.cars.map(c => c.model) : [])].filter(Boolean))];
export const freeName = (list, n) => { const base = n.replace(/ \d+$/, ''); if (!list.some(o => o.name === n)) return n; for (let i = 2; ; i++) if (!list.some(o => o.name === `${base} ${i}`)) return `${base} ${i}`; };

// Terrain heights travel as text: whole centimetres, two bytes each.
export function packHeights(h) { const b = new Uint8Array(new Int16Array(Array.from(h, x => Math.round(Math.max(-320, Math.min(320, x)) * 100))).buffer); let s = ''; for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096)); return btoa(s); }
export function unpackHeights(t, n) { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); const v = new Int16Array(b.buffer, 0, b.length >> 1); return v.length === n ? Float32Array.from(v, x => x / 100) : null; }
