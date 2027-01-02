// What a game needs when it runs on a website instead of in its own window: a place for saves, photos as downloads, full screen.
const W = window.CRATE_WEB, mem = {}; let store = true;
export const web = !!W;
const key = () => 'crate game ' + W.id;
export const webPath = p => './' + (W.files[p] || p); // files get plain names online, because some sites are strict about them
export function loadSave() { try { return JSON.parse(localStorage.getItem(key()) || '{}') || {}; } catch { store = false; return {}; } }
export function keepSave(part) { // returns false when this browser won't keep anything
  Object.assign(mem, Object.keys(mem).length ? {} : loadSave()); for (const k in part) mem[k] = { ...mem[k], ...part[k] }; if (!store) return false; try { localStorage.setItem(key(), JSON.stringify(mem)); return true; } catch { store = false; return false; }
}
export function download(name, bytes) { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([bytes], { type: /png$/.test(name) ? 'image/png' : /mp4$/.test(name) ? 'video/mp4' : 'video/webm' })); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
export const fullOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
export const canFull = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
export async function fullscreen() { try { if (fullOn()) { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; } const e = document.documentElement; await (e.requestFullscreen || e.webkitRequestFullscreen).call(e, { navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape').catch(() => { }); } catch { } }
export function fitFor() { // where to start on a computer nobody knows anything about
  const phone = matchMedia('(pointer: coarse)').matches; return phone ? 'low' : 'medium';
}
export function webgl() { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }
