# Editor help

What an editor needs to be pleasant to write Recipe in, without any editor in it: words and their colours, indentation, suggestions, the inputs of a call, explanations, the nodes of a script, and the small text edits behind every change to a node.

The VS Code extension, the Godot addon, the Unreal plugin and the [node view](../node-view/README.md) all use this one package, so they behave the same.

`nodeChoices(state, place, query)` is the menu for a new node. With an empty query, the likely next nodes come first. Everything it offers can be added where it is offered without a new mistake; the tests hold it to that.
