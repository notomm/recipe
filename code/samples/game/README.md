# Midnight Snack

A small game with everything it does written in Recipe. You are a mouse in a dark kitchen: eat all the cheese, keep away from two cats that find their way around the furniture, then run back to your hole. The cats get a little faster with every piece you eat.

![The kitchen](../../../docs/images/game.png)

| Keys | |
|---|---|
| Arrows or WASD, gamepad stick | Run |
| Space, gamepad A | Start, dash, play again |

## Play it

**Godot 4.4 or newer:** in the Project Manager choose *Import*, pick `godot/project.godot`, and press Play (F5).

**Unreal Engine 5.9, with the C++ tools of Visual Studio:** open `unreal/MidnightSnack.uproject`, say *Yes* when it asks to build the missing module, and press Play. The level looks empty until then: an Unreal level is a file that only Unreal can write, so the furniture is put in place when the game starts. For another version, right-click the file and choose *Switch Unreal Engine version…*.

## The scripts

| Script | Is | Shows |
|---|---|---|
| [mouse.recp](scripts/mouse.recp) | The player | Keys, `smooth_to`, `move` along walls, a dash with a waiting time |
| [cat.recp](scripts/cat.recp) | The two cats | A state machine with `enum` and `match`, `grid_path`, listening to other scripts |
| [cheese.recp](scripts/cheese.recp) | Each piece of cheese | `on overlap`, sending an event, `destroy` |
| [hole.recp](scripts/hole.recp) | The way home | Waiting for an event, `set_text` |
| [game.recp](scripts/game.recp) | The rules | Score, lives, winning, losing, `set_visible`, `restart_level` |

No script knows the inside of another one. The cheese says `emit eaten(points)`; the rules count it, the cats get hungrier, and in Godot a sound plays.

## Change it

- **How it plays:** change a `.recp` file in `godot/scripts` or `unreal/Scripts`. With the Recipe addon or plugin in the project, saving is enough.
- **In this repository:** change the files in `scripts` or the plan in `level.txt`, then run `npm run game`. It copies the scripts to both engines, builds them, and makes the scene and the sounds.

There is no hand-written game code. `godot/recipe` and `unreal/Source/MidnightSnack/Recipe` are what Recipe made of the scripts. `KitchenGameMode.cpp` only puts things in their places. The Unreal version has no sounds.

Shapes, sounds and texts: see [CREDITS.md](CREDITS.md).
