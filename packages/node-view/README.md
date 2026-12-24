# Node view

One web component without a framework, `<recipe-node-view>`: the text and the nodes of a script, side by side. VS Code, the page of `recipe serve` and the tab in Unreal show it. The Godot addon draws the same nodes itself, because Godot has no browser inside.

```html
<script type="module" src="recipe-node-view.js"></script>
<recipe-node-view></recipe-node-view>
```

`npm run build` makes `dist/recipe-node-view.js`, one file with everything in it. To look around, serve the repository folder (for example `npx http-server .`) and open `/packages/node-view/demo/`.

| | |
|---|---|
| `value`, `scripts` | The text of the script, and the outlines of the other scripts, for their events |
| `panels="nodes"` | Only the nodes, for editors that have their own text |
| `bare` | Without the bar at the top |
| `look="unreal"` or `"kitchen"`, `names="recipe"` or `"blueprint"` | The two switches |
| Events `change`, `cursor`, `setting`, `save` | The user changed the script, moved, flipped a switch, pressed Ctrl+S |
| `reveal(line)`, `fit()`, `undo()`, `redo()` | From outside |

An edit on a node is a small edit of the text, so both sides always agree and nodes keep their lasting names.

## What it takes from Blueprint-style editors, and what it changes

Kept: a dark canvas, nodes with coloured headers, white wires for order, pins and wires in the colour of their type, pan and zoom.

| What gets in the way there | Here |
|---|---|
| Graphs turn into a tangle | Nodes place themselves. The next step goes **down**, what is inside goes **right**. That is the shape of the indented text, so order wires do not cross |
| Every sum and comparison is its own node | A value is written in its field: `dist(foe.pos, self.pos) > 5` |
| Value wires run everywhere | Names have the colour of their type. The wires of a name show when you point at it, or all at once with a button |
| An `if` takes many clicks | Click empty space, type `if foe = none`, Enter. Enter again, and the next one lands inside. Shift+Tab steps out |
| New nodes arrive empty and unconnected | The menu says where the node goes, and shows the wire. What most likely comes next is on top, and the inputs are filled in with names that fit: after `foe = find(…)` the first one is `if foe != none` |
| Moving steps means rewiring | Drag a node onto any +, or a wire from a pin onto the node |
| Comments are drawings that only the graph knows | A comment is a `#` line in the text. It covers its paragraph: every step until the next empty line or comment. Several steps get a titled box, a single one a bubble. Select nodes (drag a frame around them, or Shift+click) and press C; drag the title to move the whole group |
| Big graphs | Any step with something inside can be folded |

Two looks, switched with one click, over the same nodes:

- **Unreal style:** near-black bodies, glossy headers with colour fading out to the right, glowing pins. Drawn from scratch; no artwork of another editor is used.
- **Kitchen style:** the working look of the suite's programs: flat grey panels, 4 px corners, dark value fields, thin outline signs, the line grid of the viewports. Each kind of node has the accent of one program in its header. Pins sit on the edge of the node, and order wires are thin with a dark rim.

The text panel has what people expect from a code editor: colours, line numbers, problems underlined in place, indentation after `if`, `func` and the like (and back out after `return`, or for `else`), brackets and quotes in pairs, suggestions after two letters that never take Enter away from you (Tab takes the first one, Ctrl+Space shows them all), and the inputs of a call while you fill them in. These rules are in the [editor help](../language/README.md) package, shared by all editors.

Mouse: click empty space for the menu, drag over it to choose nodes. Right or middle button moves the view, the wheel zooms. Drag a wire out of a white pin (also `else`) to empty space for a new node there, or onto a node to move it there. Drag a value, such as a variable on the script's node, onto a field to use it, or to empty space for a new node that uses it.

Keys: Space or Enter opens the menu behind the chosen node. Ctrl+C, X, V and D copy, cut, paste and duplicate. Delete, C for a comment, F to see everything, arrows to walk around.

The menu itself is in [editor help](../language/README.md) (`nodeChoices`), so Godot has the same one. With a finger, dragging moves the view.

Names can be Recipe's words or Blueprint's. Both are settings of the view; the script does not change.

## Open

Placing nodes by hand. The sidecar can store positions, but the arrangement is what prevents the tangle. Proposal: automatic by default, with whole events and functions free to move.
