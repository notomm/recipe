# The sample game

You need `recipe-sample-game-<version>.zip`, which has the addon and the plugin in it, and [Node.js](https://nodejs.org) 22 or newer to change the scripts.

| | Do | You should see |
|---|---|---|
| 1 | Unzip. In Godot's Project Manager: *Import* ▸ `MidnightSnack/godot/project.godot`. Press F5 | The title over a dark kitchen |
| 2 | Space, then run with the arrows | The mouse runs, two cats walk around |
| 3 | Go near a cat | A red **!**, a sound, and it comes after you, around the furniture |
| 4 | Space while running | A short dash |
| 5 | Get caught | One life less, everyone goes back |
| 6 | Get caught until no life is left | "CAUGHT!" and the score. Space starts again |
| 7 | Eat all 11 pieces | The door is gone and the hole says HOME. Run in: "HOME SAFE!" |
| 8 | Stop. In the tab **Recipe** open `cat`, change `hunt_speed` to `1.0` on its node, save, play | Lazy cats |
| 9 | In Unreal: open `MidnightSnack/unreal/MidnightSnack.uproject`, *Yes* to building, press Play, click into the picture | The same game, without sounds. Steps 2 to 7 again |
| 10 | *Recipe ▸ Open Scripts and Nodes* ▸ `cat`, change `hunt_speed`, Ctrl+S, wait for Live Coding, play | Lazy cats |
