import { build } from 'esbuild'; import fs from 'fs'; await build({ stdin: { contents: "export { guideText } from './src/ops.js'", resolveDir: '.' }, bundle: true, format: 'esm', platform: 'node', outfile: 'node_modules/.guide.mjs', logLevel: 'warning' }); const { guideText } = await import('../node_modules/.guide.mjs');
fs.writeFileSync('GUIDE FOR CLAUDE.md', `# Building games for Crate Engine

There are two ways to build a game.

1. **Live.** With the Crate Engine tools connected (new_game, look, change_game, test_game), make changes in the open editor. Test before saying it works.
2. **As a file.** Write a \`.crate\` file: a zip with \`game.json\` inside, and any models or sounds under \`files/\` (used in the game as \`assets/name.glb\`). A plain \`game.json\` also opens. Missing settings are filled in with the usual ones.

\`\`\`json
{ "name": "My game", "start": 0, "numbers": { "score": 0 }, "hud": { "score": true, "health": false, "map": true },
  "scenes": [ { "name": "Scene 1", "world": { "time": "day", "ground": "grass", "mode": "free" },
    "objects": [
      { "kind": "car", "name": "My car", "model": "lib/muscle.glb", "driver": "player", "pos": [0, 0, 0], "rot": [0, 0, 0] },
      { "kind": "box", "name": "Wall", "size": [8, 3, 0.4], "pos": [20, 1.5, 0], "texture": "brick",
        "abilities": [ { "type": "breaks", "force": 6 } ],
        "rules": [ { "when": { "type": "broken" }, "do": [ { "type": "add", "name": "score", "amount": 1 } ] } ], "script": "" } ] } ] }
\`\`\`

In a file, \`pos\` is the middle of a shape (a box 3 high standing on the ground has y 1.5) and the feet or wheels of everything else. \`rot\` is in degrees, and the middle number turns it. A road has \`points\`: [[x, y, z], ...]. In a file a rule keeps its actions under \`do\`; in a change, under \`actions\`. Built-in models are in \`lib/\`: muscle, sports, hotrod, truck, police, van, drag, man, woman, racer, thug, tree, pine, palm, bush (scale 0.13), rock, cone, barrier, tires, drum, crate, streetlight, grandstand, house, shop, tower, garage, gaspump, sedan, hatch, suv, super, classic, oldtruck, junker, mechanic, officer, boss, gasstation, diner, dealer, warehouse, office, v8, toolbox, floodlight, deadtree, waterbarrier. A start tree is the kind \`startree\` and a traffic light the kind \`trafficlight\`.

Beside \`scenes\`, a file can hold \`stories\`: [{name, steps}], \`screens\`: [{name, when, items}] and \`career\`: {on: true, cash, garage, strip, cars, events}, with the same fields as the changes below. \`world.story\` names the story that plays at the start of a scene. \`look\`, \`gears\` and \`announcer\` sit next to \`name\`.

## The format of live changes, and everything you can use

${guideText(true)}
`); console.log('guide written');
