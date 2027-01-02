// What a player can set for themselves. The game keeps them, and the settings menu is drawn from this list.
const LEVEL = { auto: 'Goes with the quality', off: 'Off', low: 'Low', medium: 'Medium', high: 'High' }, FX = { game: 'As the game has it', off: 'Off', low: 'A little', medium: 'Medium', high: 'A lot' };
export const PRESETS = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
export const UPSCALE = { off: 1, quality: .667, balanced: .58, speed: .5, most: .34 };
const pick = (label, def, options, note) => ({ type: 'pick', label, def, options, note }), yes = (label, def, note) => ({ type: 'yes', label, def, note }), slide = (label, def, min, max, step, show, note) => ({ type: 'slide', label, def, min, max, step, show, note }), pc = v => Math.round(v * 100) + '%';
export const PREFS = {
  Picture: {
    upscale: pick('Upscaling', 'off', { off: 'Off, full sharpness', quality: 'Quality', balanced: 'Balanced', speed: 'Performance', most: 'Ultra performance' }, 'Draws fewer pixels and fills in the rest, for more speed. Works on any graphics card.'),
    upWith: pick('Upscaling method', 'crate', { crate: 'Crate, rebuilt from earlier frames', fsr: 'AMD FSR 1' }, 'Used when Upscaling is on. Crate shows more detail. FSR 1 is lighter and leaves less of a trail behind moving things.'),
    aa: pick('Smooth edges', 'auto', { auto: 'Goes with the quality', off: 'Off', fxaa: 'FXAA, lightest', msaa2: 'MSAA 2x', msaa4: 'MSAA 4x', msaa8: 'MSAA 8x', taa: 'TAA, smoothest' }, 'Crate upscaling always uses TAA.'),
    sharpen: slide('Sharpness', 0, 0, 1, .05, pc), bright: slide('Brightness', 1, .5, 1.6, .05, pc), contrast: slide('Contrast', 1, .7, 1.4, .05, pc), color: slide('Color', 1, 0, 1.8, .05, pc), gamma: slide('Dark areas', 1, .7, 1.5, .05, pc, 'Higher shows more in the dark.'),
  },
  Display: {
    size: pick('Resolution', 'auto', { auto: 'The screen\'s own', '3840x2160': '3840 x 2160 (4K)', '2560x1440': '2560 x 1440', '1920x1080': '1920 x 1080', '1600x900': '1600 x 900', '1280x720': '1280 x 720', '5120x1440': '5120 x 1440 (32:9)', '3840x1600': '3840 x 1600 (21:9)', '3440x1440': '3440 x 1440 (21:9)', '2560x1080': '2560 x 1080 (21:9)' }, 'How many dots the game draws. In a window, the window takes this size.'),
    res: slide('Resolution scale', 1, .5, 2, .05, pc, 'Above 100% draws extra and shrinks it, for the sharpest picture. Below 100% is faster.'),
    wide: pick('On a very wide screen', 'auto', { auto: 'Keep the map and speed within 21:9', edge: 'Map and speed at the edges', mid: 'Map and speed near the middle' }, 'The view itself always fills the whole screen. With two players, a wide screen is split side by side.'),
    mode: pick('Shown as', 'window', { window: 'A window', full: 'Full screen' }, 'Full screen has no border and covers the whole monitor.'),
    screen: pick('Monitor', 'auto', { auto: 'The one the game is on', 1: 'Monitor 1', 2: 'Monitor 2', 3: 'Monitor 3', 4: 'Monitor 4', 5: 'Monitor 5', 6: 'Monitor 6' }),
    hdr: yes('HDR screen', false, 'Shows the sun, lights and sparks brighter than white. Needs an HDR screen with HDR turned on in Windows.'), hdrMax: slide('HDR highlights', 4, 1.5, 10, .5, v => v + 'x white'),
    cap: pick('Most frames a second', '0', { 0: 'No limit', 30: '30', 60: '60', 90: '90', 120: '120', 144: '144', 165: '165', 240: '240' }), fps: yes('Show frames a second', false), stats: yes('Show more numbers', false, 'How long a picture takes, its size, and how much is in it.'),
  },
  Detail: {
    shadows: pick('Shadows', 'auto', { ...LEVEL, ultra: 'Ultra' }), shadowFar: pick('How far shadows reach', 'auto', { near: 'Close by, sharper', auto: 'Normal', far: 'Far away' }), lamps: pick('Shadows from lamps', 'auto', { auto: 'Goes with the quality', 0: 'Off', 1: 'One lamp', 4: 'Four lamps' }), beams: pick('Shadows from headlights', 'auto', { auto: 'Goes with the quality', off: 'Off', on: 'On' }),
    ao: pick('Shading in corners', 'auto', LEVEL), mirror: pick('Reflections on your car', 'sky', { sky: 'The sky', live: 'Everything around it' }, 'Everything around it is drawn again for the paint, so it costs speed.'), surf: pick('Surface detail', 'auto', { auto: 'Goes with the quality', simple: 'Simple, faster', full: 'Full' }, 'Bumps, puddles and variation on walls, roads and ground.'), filter: pick('Texture sharpness far away', 'auto', { auto: 'Goes with the quality', 1: 'Low', 4: 'Medium', 8: 'High', 16: 'Highest' }),
    far: pick('Small things far away', 'auto', { auto: 'Goes with the quality', all: 'Always drawn', high: 'Most of them', medium: 'Some', low: 'Only big ones' }), bloom: pick('Glow around lights', 'game', FX), drops: pick('Rain, snow and dust', 'normal', { less: 'Less', normal: 'Normal', more: 'More' }), smoke: slide('Smoke, sparks and splashes', 1, 0, 2, .1, pc), marks: pick('Tire marks', 'long', { off: 'Off', short: 'Fade soon', long: 'Stay long' }), dirty: yes('Mud sticks to cars', true),
  },
  Camera: {
    fov: slide('Field of view', 0, -15, 30, 1, v => (v > 0 ? '+' : '') + v + '°'), shake: slide('Camera shake', 1, 0, 1.5, .05, pc), bob: yes('Head moves while walking', true),
    vignette: pick('Vignette', 'game', FX, 'Darker corners.'), dof: pick('Depth of field', 'game', FX, 'Blurs what isn\'t in focus.'), blur: pick('Motion blur', 'game', FX), grain: pick('Film grain', 'game', FX), fringe: pick('Color fringes', 'game', FX), rays: pick('Sun rays', 'game', FX, 'Light that streams past trees and houses.'), flare: pick('Lens flare', 'game', FX), adapt: pick('Eyes adjust to light', 'game', { game: 'As the game has it', off: 'Off', high: 'On' }),
  },
  Sound: {
    volume: slide('Everything', .8, 0, 1, .05, pc), music: slide('Music', 1, 0, 1, .05, pc), effects: slide('Effects', 1, 0, 1, .05, pc), engines: slide('Engines and tires', 1, 0, 1, .05, pc), nature: slide('Wind and rain', 1, 0, 1, .05, pc), voices: slide('Voices', 1, 0, 1, .05, pc), away: yes('Silent when you switch to another window', true),
  },
  Controls: {
    mouse: slide('Mouse speed', 1, .2, 3, .05, pc), invert: yes('Turn up and down around', false), pad: slide('Controller look speed', 1, .3, 3, .05, pc), dead: slide('Controller dead zone', .14, 0, .4, .02, pc), rumble: yes('Controller vibration', true),
  },
  Game: {
    gears: pick('Gears', 'game', { game: 'As the game has it', auto: 'Automatic', manual: 'Manual' }), speedIn: pick('Speed in', 'mph', { mph: 'Miles per hour', kmh: 'Kilometers per hour' }), tempIn: pick('Temperature in', 'f', { f: 'Fahrenheit', c: 'Celsius' }), look: pick('Picture look', 'game', {}), hud: yes('Show dials and numbers', true), map: yes('Show the track map', true), hudSize: slide('Size of dials and numbers', 1, .6, 1.5, .05, pc),
  },
  'Easier to see': {
    text: slide('Size of messages', 1, .8, 1.8, .05, pc), blind: pick('Help with color blindness', 'none', { none: 'Off', red: 'Hard to see red', green: 'Hard to see green', blue: 'Hard to see blue' }), calm: yes('Calmer flashes', false, 'Softens lightning and white flashes.'),
  },
};
export const DEFAULTS = Object.fromEntries(Object.values(PREFS).flatMap(g => Object.entries(g).map(([k, f]) => [k, f.def])));
// [what it does, the key it normally is, label]. A changed key acts as the normal one, so rules and scripts keep working
export const KEYS = [['w', 'Gas, walk forward'], ['s', 'Brake, walk back'], ['a', 'Steer or walk left'], ['d', 'Steer or walk right'], ['space', 'Handbrake, jump'], ['shift', 'Nitro, run'], ['e', 'Use, get in or out'], ['r', 'Reset the car'], ['c', 'Change the camera'], ['q', 'Look back'], ['h', 'Horn'], ['f', 'Winch'], ['x', 'Gear up'], ['z', 'Gear down']];
export const keyName = k => ({ space: 'Space', shift: 'Shift', control: 'Ctrl', alt: 'Alt', enter: 'Enter', tab: 'Tab', backspace: 'Backspace', arrowup: 'Up arrow', arrowdown: 'Down arrow', arrowleft: 'Left arrow', arrowright: 'Right arrow', capslock: 'Caps Lock' }[k] || String(k).toUpperCase());
export function tidyPrefs(s) { // whatever was saved, made safe
  const o = { ...DEFAULTS, binds: {} }; for (const g of Object.values(PREFS)) for (const [k, f] of Object.entries(g)) { const v = s?.[k]; if (v === undefined || v === null) continue; if (f.type === 'yes') o[k] = !!v; else if (f.type === 'slide') { if (Number.isFinite(+v)) o[k] = Math.min(f.max, Math.max(f.min, +v)); } else if (k === 'look' || f.options[v] !== undefined) o[k] = String(v); } for (const [k] of KEYS) if (typeof s?.binds?.[k] === 'string' && s.binds[k]) o.binds[k] = s.binds[k].slice(0, 20); return o;
}
export const keyMap = binds => { const m = {}, moved = new Set(Object.keys(binds).filter(k => binds[k] !== k)); for (const [k] of KEYS) { const at = binds[k] || k; if (at !== k) m[at] = k; } for (const k of moved) if (!m[k]) m[k] = ''; return m; }; // the key that was pressed, to the one the game should hear
const AMOUNT = { off: 0, low: .35, medium: .65, high: 1 };
export const amount = (v, game) => v === 'game' ? +game || 0 : AMOUNT[v] ?? 0;
// What a game's maker can set for everyone
export const LENS = { vignette: 'Vignette', dof: 'Depth of field', blur: 'Motion blur', grain: 'Film grain', fringe: 'Color fringes', rays: 'Sun rays', flare: 'Lens flare', adapt: 'Eyes adjust to light' };
export const tidyLens = l => Object.fromEntries(Object.keys(LENS).map(k => [k, Math.min(1, Math.max(0, +l?.[k] || 0))]));
