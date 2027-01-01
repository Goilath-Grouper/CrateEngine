# Building games for Crate Engine

There are two ways to build a game.

1. **Live.** With the Crate Engine tools connected (new_game, look, change_game, test_game), make changes in the open editor. Test before saying it works.
2. **As a file.** Write a `.crate` file: a zip with `game.json` inside, and any models or sounds under `files/` (used in the game as `assets/name.glb`). A plain `game.json` also opens. Missing settings are filled in with the usual ones.

```json
{ "name": "My game", "start": 0, "numbers": { "score": 0 }, "hud": { "score": true, "health": false, "map": true },
  "scenes": [ { "name": "Scene 1", "world": { "time": "day", "ground": "grass", "mode": "free" },
    "objects": [
      { "kind": "car", "name": "My car", "model": "lib/muscle.glb", "driver": "player", "pos": [0, 0, 0], "rot": [0, 0, 0] },
      { "kind": "box", "name": "Wall", "size": [8, 3, 0.4], "pos": [20, 1.5, 0], "texture": "brick",
        "abilities": [ { "type": "breaks", "force": 6 } ],
        "rules": [ { "when": { "type": "broken" }, "do": [ { "type": "add", "name": "score", "amount": 1 } ] } ], "script": "" } ] } ] }
```

In a file, `pos` is the middle of a shape (a box 3 high standing on the ground has y 1.5) and the feet or wheels of everything else. `rot` is in degrees, and the middle number turns it. A road has `points`: [[x, y, z], ...]. In a file a rule keeps its actions under `do`; in a change, under `actions`. Built-in models are in `lib/`: muscle, sports, hotrod, truck, police, van, drag, man, woman, racer, thug, tree, pine, palm, bush (scale 0.13), rock, cone, barrier, tires, drum, crate, streetlight, grandstand, house, shop, tower, garage, gaspump, sedan, hatch, suv, super, classic, oldtruck, junker, mechanic, officer, boss, gasstation, diner, dealer, warehouse, office, v8, toolbox, floodlight, deadtree, waterbarrier. A start tree is the kind `startree` and a traffic light the kind `trafficlight`.

Beside `scenes`, a file can hold `stories`: [{name, steps}], `screens`: [{name, when, items}] and `career`: {on: true, cash, garage, strip, cars, events}, with the same fields as the changes below. `world.story` names the story that plays at the start of a scene. `look`, `gears` and `announcer` sit next to `name`.

## The format of live changes, and everything you can use

Crate Engine builds 3D games from objects placed in a scene. Distances are in metres. x is right on the map, z is down on the map, y is up. turn is degrees; at turn 0 cars, people and ramps face +x, and 90 faces -z. A car is about 4.7 long and 1.9 wide, a person is 1.8 tall, a road 11 wide.

CHANGES, done in order. Each is one object with "do":
- {"do":"add","what":ID,"name":"","x":0,"z":0,"y":height of its BOTTOM above the ground (leave out to sit on the ground),"turn":0,"size":[length x,height y,width z],"color":"#rrggbb","count":1,"layout":"line|circle|grid|scatter|road","spacing":4,"area":60,"set":{other settings}}. layout road puts copies along a road on both sides. scatter keeps off roads.
- {"do":"change","name":"","set":{settings, also x, y, z, turn, tilt, name}}   {"do":"remove","name":""}
- {"do":"road","name":"","points":[[x,z],[x,y,z]...],"loop":true,"width":12,"walls":"none|concrete|rail","surface":"asphalt|concrete|dirt|ice|wood","bank":0}. Use 6 to 16 points at least 25 apart for a loop, going round in order without crossing.
- {"do":"world","set":{"time":"morning|day|sunset|night|overcast","ground":"grass|asphalt|concrete|dirt|sand|snow|grid|none","haze":0 to 1,"gravity":9.8,"mode":"free|race|drag|garage|score|survive|derby","laps":3,"goal":10,"limit":seconds,"road":name of the race road,"intro":"message at the start","show_score":true,"show_health":true,"weather":"clear|rain|storm|snow|fog|changes","cycle":minutes a day lasts or 0,"traffic":cars driving around 0 to 20,"walkers":people walking 0 to 20,"signals":true puts lights where roads cross,"police":true,"busted":"fine|lose","distance":"eighth|thousand|quarter|half","tree":"sportsman|pro|flash","burnout":true,"staging":true}}
- {"do":"rule","name":object,"when":{"type":EVENT,...},"actions":[{"type":ACTION,...}]}
- {"do":"ability","name":object,"type":ABILITY,...}
- {"do":"script","name":object,"code":"..."} only for things rules can't do.
- {"do":"clear"} empties the scene.
- {"do":"scene","name":"","start_from":"empty|city|strip|desert|docks|circuit|garage|speedway|highway|snow|country|lot|arena"} adds another scene, ready-made or empty. Add "in":"scene name" to any change to work in that scene; the changes after it stay there.
- {"do":"group","names":["",""]} makes things move together in the editor.
- {"do":"game","set":{"look":"none|clear|vivid|movie|golden|steel|neon|street|bleached|film|tape|bw|noir","gears":"auto|manual","announcer":true,"start":"scene name"}} for the whole game.
- {"do":"story","name":"","at_start":true,"steps":[STEP,...]} writes a cutscene or talk, replacing one of the same name. at_start plays it when the scene starts.
- {"do":"screen","name":"","when":"title|play|none","items":[ITEM,...]} makes a menu, shop or set of gauges.
- {"do":"career","set":{"cash":500},"cars":[],"events":[]} turns on money, a garage, 25 cars to buy, parts, and a ladder of 72 rivals. It adds a garage and a drag strip if the game has none. {"do":"career","on":false} turns it off.
A name like "Tree" means every Tree, Tree 2, Tree 3.

WHAT TO ADD (ID: label)
box: Box; ball: Ball; cylinder: Cylinder; cone: Cone; wall: Wall; platform: Platform; water: Water; sign: Sign; road: Road; oval: Oval track; ramp: Jump ramp; bigramp: Big ramp; loop: Loop; boost: Boost pad; barrier: Concrete barrier; trafficcone: Traffic cone; tires: Tire stack; grandstand: Grandstand; startree: Starting tree; waterbarrier: Plastic barrier; floodlight: Floodlight; muscle: Muscle car; sports: Sports car; hotrod: Hot rod; truck: Pickup truck; police: Police car; van: Van; drag: Drag car; super: Supercar; hatch: Hatchback; sedan: Sedan; suv: SUV; classic: Classic coupe; oldtruck: Old pickup; junker: Rusty junker; player: Player; person: Person; enemy: Enemy; shooter: Shooter; mechanic: Mechanic; officer: Police officer; boss: Rival boss; tree: Oak tree; pine: Pine tree; palm: Palm tree; bush: Bush; rock: Rock; house: House; shop: Shop; tower: Apartments; garage: Garage; gaspump: Gas pump; streetlight: Street light; gasstation: Gas station; diner: Diner; dealer: Car dealer; warehouse: Warehouse; office: Office tower; deadtree: Dead tree; toolbox: Tool chest; v8: V8 engine; trafficlight: Traffic light; terrain: Hills; crate: Breakable crate; drum: Explosive barrel; coin: Coin; medkit: Health pack; bouncepad: Bounce pad; mover: Moving platform; zone: Trigger zone; finish: Finish zone; checkpoint: Checkpoint; lava: Hurt zone; light: Lamp; spot: Spotlight; fire: Fire; smoke: Smoke; sparks: Sparks; confetti: Confetti

SETTINGS BY KIND
shapes: color, finish (matte|satin|gloss|metal|chrome|glass|glow), texture (plain|grid|asphalt|concrete|brick|wood|metal|grass|dirt|sand|rock|snow|tiles|stripes|checker), physics (fixed|moves|none), weight (kg, 0 works it out), bounce, slip
car: driver (player|player2|computer|none), brain (race|ram|cruise), skill 0 to 1, power (hp), weight (kg), grip, drive (rear|front|all), nitro (seconds), tough, paint, lights, road
player: view (third|first|top), speed, jump (metres), gun (true|false), health
person: mind (stand|wander|chase|shoot|flee), speed, health, damage
road: width, loop, walls, surface, bank, lines, curbs   terrain: hills, seed, size   sign: text, back, color   light: color, power, reach, spot   effect: amount

EVENTS: start; touch: who (player|car|person|anything); inside: who (player|car|person|anything), seconds (number, usual 0.5); leave: who (player|car|person|anything); crash: force (number, usual 6); key: key (text); near: distance (number, usual 5); every: seconds (number, usual 2); reaches: name (text), amount (number, usual 10); use: text (text); wanted: level (number, usual 1); busted; signal: name (text); broken
ACTIONS: say: text (text), seconds (number, usual 3); sound: name (pickup|coin|jump|boing|crash|explosion|hit|shoot|win|lose|click|beep|horn|whoosh|powerup|door|cash|crowd|thunder|wrench|shift); add: name (text), amount (number, usual 1); set: name (text), amount (number, usual 0); remove: target (me|other|player|an object's name); explode: target (me|other|player|an object's name), power (number, usual 15); push: target (me|other|player|an object's name), x (number, usual 0), y (number, usual 8), z (number, usual 0); moveto: target (me|other|player|an object's name), place (me|other|player|an object's name); slide: target (me|other|player|an object's name), x (number, usual 0), y (number, usual 3), z (number, usual 0), seconds (number, usual 1); copy: target (me|other|player|an object's name), place (me|other|player|an object's name); hurt: target (me|other|player|an object's name), amount (number, usual 10); heal: target (me|other|player|an object's name), amount (number, usual 25); color: target (me|other|player|an object's name), color (text); show: target (me|other|player|an object's name); hide: target (me|other|player|an object's name); signal: name (text); wait: seconds (number, usual 1); checkpoint; respawn; story: name (text); screen: name (text); closescreen; speak: text (text); money: amount (number, usual 100); wanted: level (number, usual 1); weather: name (clear|rain|storm|snow|fog|changes); clock: name (morning|day|sunset|night|overcast); slowmo: speed (number, usual 0.3), seconds (number, usual 2); scene: name (text); win: text (text); lose: text (text)
ABILITIES: spin: speed (number, usual 90), axis (up|side|front); bob: height (number, usual 0.3), speed (number, usual 1); patrol: x (number, usual 6), y (number, usual 0), z (number, usual 0), seconds (number, usual 3); chase: speed (number, usual 4), range (number, usual 30); breaks: force (number, usual 6), explode (true|false); boost: power (number, usual 14); bounce: power (number, usual 11); health: amount (number, usual 50)

STORY STEPS: talk {who, text, shot, voice}; camera {who, shot, seconds, wait}; move {who, x, z or place, seconds, wait}; ask {text, options: [{text, go: mark name}]}; title {text, small, seconds}; wait {seconds}; fade {to: black|white|clear, seconds}; sound {name}; mark {name}; jump {name: mark name}; do {action: {type: ACTION, ...}}; end. who is player or an object's name. shot: close|wide|side|front|behind|low|above|orbit|track|keep.
Someone to talk to: {"do":"rule","name":"Mechanic","when":{"type":"use","text":"Talk"},"actions":[{"type":"story","name":"Hello"}]}
SCREEN ITEMS sit on a 1920 by 1080 page: {type, x, y, w, h, color, back (its background color or ""), size (of the letters), align (left|center|right), bold, font (plain|wide|tall|type|serif|hand), round}. type text {text}, and {cash} inside it shows that number; button {text, actions: [{type: play|quit|restart or any ACTION}], cost, costOf: number name}; number {source, text: "{} mph"}; bar and dial {source, max}; panel; picture {src}. source: speed|rpm|gear|nitro|condition|health|time|money|wanted|temp or a number's name. when title shows it before the game starts, play while playing, none only when an action opens it.
CAREER set: cash, pay (1 is normal), garage, strip, road (no prep races), town (scene names), start (first car), ladder, list, cup, bets, practice, jobs, sponsors, wear (true|false). cars: [{name, model ID, tier 0 to 5, power hp, weight kg, grip, drive, price, level, paint}]. events: [{name, scene, fee, prize, level}] send the player to a scene with their own car and pay if they win.

A game needs someone to play: a car with driver "player", or a player. Two players on one screen: one car with driver player and one with player2. mode drag needs a straight road 18 wide and at least 700 long, two cars side by side facing along it at z 4 and z -4, one of them driver computer, and a startree between the lanes; {"do":"scene","start_from":"strip"} has all of that. mode race needs a road with loop true, cars with driver "computer" and brain "race", placed one behind another just after the road's first point, facing along the road.

SCRIPTS are JavaScript. Each belongs to one object, which it calls me.
Events: onStart(() => {}); onUpdate(dt => {}) every frame, dt in seconds; onTouch(other => {}); onLeave(other => {}); onCrash((force, other) => {}); onKey("e", () => {}); onSignal("name", () => {}); onBroken(() => {})
Any object (me, other, player, game.find("Name")): .name .kind .x .y .z .speed .mph .health .color .visible .isPlayer .exists; .goTo(x,y,z) .move(x,y,z) .slide(x,y,z,seconds) .turn(degrees) .push(x,y,z) .hurt(n) .heal(n) .hide() .show() .remove() .explode(power) .distanceTo(other)
game: .score .time .player .slowmo (1 is normal); .say(text,seconds) .sound(name) .win(text) .lose(text) .restart() .scene(name) .signal(name) .find(name) .all("car") .copy(name,x,y,z) .explode(x,y,z,power) .after(seconds,fn) .every(seconds,fn) .random(a,b) .pick(list) .key("w") .get(number name) .set(number name,value) .checkpoint() .respawn() .shake(0 to 1) .save(name,value) .load(name,usual)
More of game: .money (career money, or the number cash) .weather ("rain") .clock ("night", or an hour like 18.5) .wanted (police level 0 to 5) .story(name) .screen(name) .closeScreen() .speak(text)
More events: onUse("Talk", () => {}) when the player presses E near me; onWanted(level => {}); onBusted(() => {})
