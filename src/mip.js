// Sharper textures for upscaling. A picture drawn small picks blurrier textures than the big one would,
// so while upscaling is on every material is told to pick sharper ones. The jitter and blending smooth out the extra shimmer.
import { ShaderChunk as C } from 'three';
const put = (k, a, b) => { if (C[k].includes(a)) C[k] = C[k].split(a).join(b); };
C.common = '#ifndef MIPB\n#define MIPB 0.\n#endif\n' + C.common;
put('map_fragment', 'texture2D( map, vMapUv )', 'texture2D( map, vMapUv, MIPB )'); put('normal_fragment_maps', 'texture2D( normalMap, vNormalMapUv )', 'texture2D( normalMap, vNormalMapUv, MIPB * .5 )'); put('roughnessmap_fragment', 'texture2D( roughnessMap, vRoughnessMapUv )', 'texture2D( roughnessMap, vRoughnessMapUv, MIPB * .5 )');
export function mipBias(scene, bias) { // bias: 0, or below 0 for sharper. Answers how many materials changed
  const s = bias ? bias.toFixed(2) : ''; let n = 0; scene.traverse(o => { const m = o.material; if (!m) return; for (const k of Array.isArray(m) ? m : [m]) { if (!k.isMeshStandardMaterial && !k.isMeshBasicMaterial && !k.isMeshLambertMaterial && !k.isMeshPhongMaterial) continue; const d = k.defines ||= {}; if ((d.MIPB || '') === s) continue; if (s) d.MIPB = s; else delete d.MIPB; k.needsUpdate = true; n++; } }); return n;
}
