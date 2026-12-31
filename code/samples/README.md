# Samples

| Script | Shows |
|---|---|
| [movement/mover.recp](movement/mover.recp) | Properties with ranges, input, vectors, `smooth_to`, units that work in both engines, an event |
| [inventory/inventory.recp](inventory/inventory.recp) | Lists, dictionaries, functions with defaults, `else` for missing entries, enums, `match` |
| [chase/chaser.recp](chase/chaser.recp) | A state machine, checking for `none`, `grid_path`, moving step by step |

The tests play all three in the reference interpreter, and in C++ made from them. The C++ is in [tests/golden/unreal](../tests/golden/unreal). 

**[Midnight Snack](game/README.md)** is a small complete game for Godot and Unreal, with everything it does in five scripts.
