# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

# Plays the scenarios of tests/support/scenarios.ts with generated scripts, in the running engine, and writes down what happened.
# scenarios.json comes from tests/support/godot.ts.
extends Node

const R := preload("res://gen/recipe_prelude.gd")

## Set when the scripts are C#.
var bridge: RefCounted

var notes: Array[String] = []
var lines: Array[String] = []
var emits: Array[String] = []
var problems: Array[String] = []
var restarts := 0


func _ready() -> void:
	R.on_message = heard
	if ResourceLoader.exists("res://Bridge.cs"):
		bridge = load("res://Bridge.cs").new()
		bridge.Listen(heard)
	var out: Array = []
	for scenario: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://scenarios.json")):
		out.append(await play(scenario))
	FileAccess.open("res://out.json", FileAccess.WRITE).store_string(JSON.stringify(out))
	R.on_message = Callable()
	if bridge:
		bridge.Quiet()
	get_tree().quit()


func heard(kind: String, text: String, node: String) -> void:
	if kind == "log":
		lines.append(text)
	elif kind == "restart":
		restarts += 1
	else:
		problems.append("%s @@ %s" % [text, node])


## JSON turns every number into a float.
func numbers(items: Variant) -> Variant:
	if items:
		for item: String in items:
			items[item] = int(items[item])
	return items


func set_clock(time: float) -> void:
	R.clock = time
	if bridge:
		bridge.SetClock(time)


func spot(at: Array) -> Vector3:
	return Vector3(at[0], at[2] if at.size() > 2 else 0.0, -at[1])


## Waits until the engine's own frames last this long.
func frames_of(dt: float) -> void:
	Engine.physics_ticks_per_second = roundi(1.0 / dt)
	while absf(get_physics_process_delta_time() - dt) > 0.0001:
		await get_tree().physics_frame


func play(scenario: Dictionary) -> Dictionary:
	notes = []; lines = []; emits = []; problems = []; restarts = 0
	set_clock(0.0)
	for action: String in ["left", "right", "forward", "back", "jump", "fire"]:
		if InputMap.has_action(action):
			Input.action_release(action)
	# Two frames, so nothing from the last scenario still counts as just pressed.
	await get_tree().physics_frame
	await get_tree().physics_frame
	var world := Node3D.new()
	add_child(world)
	var actors := {}
	for a: Dictionary in scenario.actors:
		var actor := Node3D.new()
		actor.name = a.name
		world.add_child(actor)
		actor.global_position = spot(a.at)
		if a.has("tag"):
			actor.add_to_group(a.tag)
		actors[a.name] = actor
	var scripts: Array[Node] = []
	for s: Dictionary in scenario.scripts:
		var node: Node = load("res://gen/" + s.file).new()
		node.name = "Script"
		for prop: String in s.props:
			node.set(prop, s.props[prop])
		if scripts.is_empty():
			for sent: Dictionary in s.events:
				node.connect(sent.signal, func(...args: Array) -> void:
					var texts: Array[String] = []
					for i in args.size():
						texts.append(R.show(args[i], numbers(sent.enums[i])))
					emits.append("emit %s(%s)" % [sent.name, ", ".join(texts)]))
		actors[s.actor].add_child(node)
		node.set_physics_process(false) # ticked below, in a fixed order
		scripts.append(node)
	var me: Node3D = actors["Me"]
	for step: Dictionary in scenario.steps:
		if step.has("tick"):
			await frames_of(step.dt)
			break
	for step: Dictionary in scenario.steps:
		if step.has("tick"):
			await frames_of(step.dt)
			for i: int in int(step.tick):
				await get_tree().physics_frame
				set_clock(R.clock + step.dt)
				for script in scripts:
					if is_instance_valid(script) and script.has_method("_physics_process" if not bridge else "_PhysicsProcess"):
						script._physics_process(get_physics_process_delta_time())
		elif step.has("press"):
			Input.action_press(step.press) # counts as just pressed in the next frame
		elif step.has("release"):
			Input.action_release(step.release)
		elif step.has("hold"):
			for action: String in ["left", "right", "forward", "back", "jump", "fire"]:
				if InputMap.has_action(action):
					if step.hold.has(action):
						Input.action_press(action)
					elif Input.is_action_pressed(action):
						Input.action_release(action)
		elif step.has("overlap"):
			scripts[0].call(scenario.overlap, actors[step.overlap])
		elif step.has("overlapEnd"):
			scripts[0].call(scenario.overlapEnd, actors[step.overlapEnd])
		elif step.has("put"):
			actors[step.put].global_position = spot(step.at)
		elif step.has("look"):
			var actor: Node3D = actors[step.look]
			var signs := actor.find_children("*", "Label3D", true, false)
			notes.append("%s: %s %s %d" % [step.look, signs[0].text if signs else "", "shown" if actor.visible else "hidden", restarts])
		elif step.has("destroy"):
			actors[step.destroy].queue_free()
		else:
			notes.append("%s: %s %s" % [step.where, R.show(me.global_position), R.show(R.forward(me))])
	for script in scripts:
		if is_instance_valid(script):
			script.get_parent().remove_child(script)
			script.queue_free()
	world.queue_free()
	return { "notes": notes, "lines": lines, "emits": emits, "problems": problems }
