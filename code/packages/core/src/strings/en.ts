// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Every message Recipe can show, in English. IDs never change meaning and are never reused, so a translation is another
// table with the same keys. {name} marks a value filled in by the compiler.
//
// R1xxx writing    R2xxx names    R3xxx kinds of value    R4xxx advice (warnings)    R5xxx sidecar and graph    R6xxx while running    R7xxx building for an engine

export interface MessageText { text: string; help?: string }

export const en = {
  R1001: { text: 'Recipe does not use the character {char}.' },
  R1002: { text: 'This text never ends.', help: 'Add a closing " on the same line.' },
  R1003: { text: '{found} is not a number Recipe can read.', help: 'Write a digit on both sides of the dot, like 0.5 or 5.0.' },
  R1004: { text: 'Text can have \\n, \\t, \\", \\\\, \\{{ and \\}} after a backslash, not \\{found}.', help: 'Write \\\\ for a plain backslash.' },
  R1005: { text: 'This line is indented, but nothing above it starts a block.', help: 'Line it up with the line above.' },
  R1006: { text: 'This line does not line up with the lines around it.', help: 'Use the same indentation for every line of a block.' },
  R1007: { text: 'This {open} is never closed.', help: 'Add a {close} at the end.' },
  R1008: { text: 'Expected {expected}, but found {found}.' },
  R1009: { text: 'There is something extra after the end of this line: {found}.', help: 'Put each step on its own line.' },
  R1010: { text: 'A comment cannot go here.', help: 'Put it on its own line above, or write the bracket with one item per line.' },
  R1011: { text: '{found} is not needed in Recipe.', help: 'Remove it.' },
  R1012: { text: 'Recipe writes {found} as {want}.' },
  R1014: { text: 'This line works out a value but does nothing with it.', help: 'Did you mean to change something? Write it with one = and no brackets: score = 5' },
  R1015: { text: 'This line works out a value but does nothing with it.', help: 'Store it in a variable, or call a function.' },
  R1016: { text: 'A script starts with its name, like: script Player' },
  R1017: { text: 'A script has only one "script" line.' },
  R1018: { text: '{found} cannot be used as a name, because it means something in Recipe.', help: 'Pick another name, like {want}.' },
  R1019: { text: '{what} goes inside a function or an "on" block, not on its own.', help: 'Put it under "on start" or "on tick(dt)".' },
  R1020: { text: '{what} goes at the edge of the script, not inside a block.', help: 'Move it out of the block and remove its indentation.' },
  R1021: { text: 'Compare two values at a time.', help: 'Write it as two checks: a < x and x < b.' },
  R1022: { text: '{found} needs an "if" before it.' },
  R1023: { text: 'This goes too deep: more than {max} levels inside each other.', help: 'Split it into variables or functions.' },
  R1024: { text: 'Only a variable, a list or dictionary item, or a part like .x can be changed.' },
  R1026: { text: 'Text with a { } has nothing inside the brackets.', help: 'Put a value inside, or write \\{{ for a plain bracket.' },
  R1028: { text: 'There are two = in this line, so it is not clear what the second one does.', help: 'To store whether two values are the same, use brackets: won = (score = 10)' },
  R1027: { text: 'Under "match" there are only values, each with its own block, and "else".' },

  R2001: { text: 'There is no {what} called {name}.' },
  R2002: { text: 'There is no {what} called {name}.', help: 'Did you mean {want}?' },
  R2003: { text: 'There is already something called {name} in this script.', help: 'Pick another name, so it is always clear which one you mean.' },
  R2004: { text: '{name} is built into Recipe.', help: 'Pick another name.' },
  R2005: { text: '{name} has no value yet, so there is nothing to change.', help: 'Give it a first value: {name} = 0' },
  R2015: { text: '{name} only exists inside {where}.', help: 'To use it everywhere, give it its first value at the top of the script, outside every block.' },
  R2006: { text: '{name} is a function. Add brackets to call it: {name}(…).' },
  R2007: { text: '{name} is not a function, so it cannot be called.' },
  R2008: { text: 'There is no event called {name}.', help: 'Events: {list}.' },
  R2009: { text: '"on {name}" is in this script twice.', help: 'Put both in one block.' },
  R2010: { text: '"on {name}" needs the name of an input action, like: on {name} "jump"' },
  R2011: { text: '"on {name}" does not take a text.' },
  R2012: { text: '"on {name}" brings {want} value(s), but {found} are named here.' },
  R2016: { text: 'There is no script called {name} here.', help: 'on {name}.{event} waits for an event of another script. Check the name after "script" in that file.' },
  R2017: { text: '{script} has no event called {name}.', help: 'Its events: {list}.' },
  R2018: { text: '{script}.{name} sends a value of the enum {type}, which only {script} knows.', help: 'Send an int or a text instead.' },
  R2013: { text: '{name} is declared further down, so it has no value yet.', help: 'Move this line below it.' },
  R2014: { text: '{name} is an enum. Pick one of its values, like {want}.' },

  R3001: { text: 'This should be {want}, but it is {found}.' },
  R3002: { text: '{op} does not work with {left} and {right}.' },
  R3004: { text: 'Say what kind of value {name} holds, like: {name}: float' },
  R3005: { text: 'An empty {what} needs to know what goes in it.', help: 'For example: {want}' },
  R3006: { text: 'The items of this {what} are of different kinds: {left} and {right}.' },
  R3007: { text: '{name} takes {want} value(s), but gets {found}.' },
  R3008: { text: '{type} has no {name}.' },
  R3009: { text: '{type} has no {name}.', help: 'Did you mean {want}?' },
  R3010: { text: 'This might be none, so it cannot be used directly.', help: 'Check it first (if {name} != none), or give a fallback: {name} else …' },
  R3012: { text: '{name} is an input of this function, so it cannot change.', help: 'Copy it into a variable first: var my_{name} = {name}' },
  R3013: { text: 'Lists start at 1, so there is no item {found}.', help: 'The first item is (1). The last one is .last' },
  R3036: { text: '{name} is a list. It counts from 1 and uses round brackets.', help: 'The first item is {name}(1). For square brackets that count from 0, make it an array.' },
  R3037: { text: '{name} is an array. It counts from 0 and uses square brackets.', help: 'The first item is {name}[0]. For round brackets that count from 1, make it a list.' },
  R3038: { text: 'Arrays start at 0, so there is no item {found}.', help: 'The first item is [0]. The last one is .last' },
  R3014: { text: '{name} gives back {want} in one place and {found} in another.' },
  R3015: { text: '{name} does not give back a value on every path.', help: 'Add a return at the end.' },
  R3016: { text: '{word} only works inside a loop.' },
  R3017: { text: 'A step of 0 would never finish.' },
  R3018: { text: 'An actor can be missing, so its type is actor? and it starts as none.' },
  R3019: { text: 'A {what} value has to be fixed: numbers, text, other constants, and simple maths on them.', help: 'Set it in "on start" instead.' },
  R3020: { text: '{type} cannot be a dictionary key.', help: 'Keys can be text, int, an enum or an actor.' },
  R3021: { text: '{type} cannot be used in a for loop.', help: 'Use a list, a dictionary, or a range like: for i in 1 to 10' },
  R3022: { text: 'A list gives one or two names (item, or index, item), not {found}.' },
  R3023: { text: 'A dictionary gives two names: for value at key in …' },
  R3024: { text: 'A {what} has no value to give back here.' },
  R3025: { text: 'A case has to be a fixed value: a number, text, true, false or an enum value.' },
  R3026: { text: 'This case is in the match twice.' },
  R3027: { text: 'match works with int, text, bool and enum values, not {type}.' },
  R3028: { text: '{name} is too big for an int.', help: 'The biggest int is 2147483647. Write it as {name}.0 to use float.' },
  R3029: { text: 'A property range needs a number: {name} is {type}.' },
  R3030: { text: 'The range of {name} goes from high to low.', help: 'Write the smaller number first.' },
  R3031: { text: '{name} gives back nothing, so there is no value to use here.' },
  R3011: { text: '{name} is a constant, so it cannot change.', help: 'Use var instead of const if it has to.' },
  R3032: { text: 'A value with a default cannot come before one without.', help: 'Move {name} to the front.' },
  R3033: { text: 'This has to be true or false, but it is {found}.', help: 'Compare it with something, like: {want}' },
  R3034: { text: '{name} is set by the loop, so it cannot change here.' },
  R3035: { text: 'This part cannot be changed.' },

  R4001: { text: '{name} is never used.' },
  R4002: { text: 'Nothing after this line runs.' },
  R4003: { text: 'This block is empty.', help: 'Indent the lines that belong to it.' },
  R4004: { text: 'This match does not cover {list}.', help: 'Add a case for it, or an else.' },
  R4005: { text: 'The starting value of {name} is outside its range.' },
  R4006: { text: 'This loop never ends.', help: 'Add a "stop", or use a condition that changes.' },
  R4009: { text: 'This makes a new variable called {name}. Did you mean {want}?', help: 'If you want a new one, write: var {name} = …' },
  R4010: { text: '{name} and {other} differ only in capitals. Unreal does not look at capitals in names, so there they count as the same name.', help: 'Give one of them another name. If you meant the same one, write it the same way.' },
  R4011: { text: 'The keys "{name}" and "{other}" differ only in capitals. In Unreal they are the same key, so one replaces the other.', help: 'Pick another text for one of them.' },
  R4008: { text: '{name} is a position in {from}, which counts from {base}. {to} counts from {other}, so this is one off.', help: 'Go through {to} itself, or make both a list or both an array.' },
  R4007: { text: 'This is never none, so the part after "else" is never used.' },

  R5001: { text: 'This is not a Recipe sidecar file.' },
  R5002: { text: 'The sidecar file is damaged: {why}', help: 'It can be made again from the .recp file. Only the node positions are lost.' },
  R5003: { text: 'This file was made by a newer Recipe (file version {found}, this Recipe reads up to {max}).', help: 'Update Recipe.' },
  R5004: { text: 'The node graph is damaged: {why}' },
  R5005: { text: 'Problem at {path}: {why}' },

  R6001: { text: 'There is no item {index} in this list, which has {count}.' },
  R6002: { text: 'Divided by zero. The result is 0.' },
  R6003: { text: 'This loop ran {max} times, so it was stopped.' },
  R6004: { text: 'The functions call each other without end.' },
  R6005: { text: 'This whole number got too big for an int.' },
  R6006: { text: 'This actor no longer exists.' },
  R7001: { text: 'Unreal cannot keep {type} safely, because its actors could disappear unnoticed.', help: 'Use a plain list of actors.' },
  R7002: { text: 'An event cannot carry {type} in Unreal.', help: 'Send simple values, or a plain list of them.' },
  R7003: { text: 'An event can carry at most 9 values in Unreal, and {name} has {found}.' },

  R6007: { text: 'A step of 0 would never finish, so the loop was skipped.' },
} as const satisfies Record<string, MessageText>;

export type MessageId = keyof typeof en;

/**
 * Short phrases that fill holes in the messages above ("Expected {expected}"). The compiler passes them with an @ in front,
 * so a translation can replace them too.
 */
export const phrases = [
  'a name', 'a name after the dot', 'a name for the function', 'a name for the script', 'a plain text', 'a text', 'a text with values',
  'a type, like float or text', 'a value', 'a value name', 'an event, like start or tick', 'the name of an event', 'nothing', 'the end of the line',
  '":" between the key and the value', '"," or ")"', '"," or "]"', 'This line',
  'variable', 'function', 'type', 'event', 'list', 'array', 'dictionary', 'const', 'prop', 'value', '"on" block',
] as const;

/** A translation. Anything missing falls back to English. */
export type MessageTable = Partial<Record<MessageId, MessageText>> & { phrases?: Partial<Record<(typeof phrases)[number], string>> };
