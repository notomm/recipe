# Gate report: Milestone 5, a game in Recipe

Result: **built. The Godot version is played from start to finish by a test; the Unreal version still has to be compiled and played on a PC with Unreal.** Written with AI, from the test runs of 24 December 2026 (Linux, Node 22.24, Godot 4.7.2).

![Midnight Snack](../images/game.png)

## Check it yourself

In the Recipe folder:

```
npm.cmd ci
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1
```

Then the [checklist](../testing/game.md), about 10 minutes.

## Built

- [Midnight Snack](../../code/samples/game/README.md): five scripts, the same for both engines, with a title, score, lives, winning, losing and starting again
- Three functions the game needed: `set_text`, `set_visible`, `restart_level`. They work in GDScript, C# and Unreal C++
- `npm run game` makes both projects from the scripts and a plan of the kitchen
- The Unreal style of the nodes in Godot, drawn again to match the other editors

## Checks

| Check | State |
|---|---|
| Lint and all automatic tests | 292 of 292 pass here |
| A program plays the game in Godot 4.7.2 with the keys: loses, starts again, wins | Passed here. Nine different rounds: all won, with one to three lives left |
| `set_text`, `set_visible`, `restart_level` do the same in the interpreter, GDScript, C# and C++ with stand-in headers | Passed here |
| Godot on Windows | **To do**: [checklist](../testing/game.md), steps 1 to 8 |
| Unreal: the game compiles | **To do**: `powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1` |
| Unreal: the game plays | **To do**: [checklist](../testing/game.md), steps 9 and 10. How bright the lights are is a guess until someone sees it |

## Known limits

- Unreal: no sounds, and the level is put together when the game starts, because only Unreal can write level files.
- Both versions use the engines' own shapes; there are no animations.
